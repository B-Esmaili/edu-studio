// Scene runtime (docs section 5.3). Owns one compiled scene revision and
// evaluates it at any time. Pure: no side effects on the document.

import type { SceneDocument } from '../ir/types.ts';
import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import { compileScene, type CompileEnv, type CompiledScene } from './compile.ts';
import { evaluateFrame, resolveParameters, type EvaluateOptions } from './evaluate.ts';
import { SimulationRunner } from './simulate.ts';
import type { FrameState } from './frame.ts';
import type { ModuleRegistry } from '../module/sdk.ts';
import type { FontProvider, TextLayoutData, TextLayoutInput } from '../text/types.ts';
import { layoutText } from '../text/layout.ts';
import { LayoutCache, layoutKey, layoutTextCached } from '../text/cache.ts';
import { LAYOUT_VERSION } from '../text/layout.ts';
import { resolveLocalizedText } from './normalize.ts';
import {
	checkGeometrySpec,
	createGeometryBuildCache,
	createGeometryDiagnosticsCache,
	type GeometryBuildCache,
	type GeometryDiagnosticsCache
} from '../geometry/checks.ts';
import { createGeometryBuildOptions } from './geometryEval.ts';

export {
	createGeometryBuildCache,
	createGeometryDiagnosticsCache,
	type GeometryBuildCache,
	type GeometryDiagnosticsCache
};



export interface SceneRuntimeOptions {
	registry?: ModuleRegistry;
	limits?: CompileEnv['limits'];
	fonts?: FontProvider;
	/** Default viewer content locale; can be overridden per evaluate call. */
	contentLocale?: string;
	/** Optional shared layout cache. */
	layoutCache?: LayoutCache;
	/** Optional shared geometry diagnostics cache (reuses specs across runtimes). */
	geometryDiagnosticsCache?: GeometryDiagnosticsCache;
	/** Optional shared geometry build cache (reused by the binder too). */
	geometryBuildCache?: GeometryBuildCache;
}

export interface ResolvedNodeText {
	nodeId: string;
	text: string;
	lang: string;
	dir: 'ltr' | 'rtl';
	layout: TextLayoutData | null;
}

export interface RuntimeEvaluateOptions {
	/** Viewer content locale switch (does not recompile). */
	contentLocale?: string;
	/** Node ids hidden by viewer interactions (toggleVisibility). */
	hidden?: readonly string[];
	/** Node ids highlighted by viewer hover interactions. */
	highlight?: readonly string[];
}

export interface RuntimeProfile {
	/** Wall-clock time of one evaluate call in milliseconds (PERF-002). */
	evaluateMs: number;
	items: number;
	glyphs: number;
	instances: number;
	missingGlyphs: number;
	geometryBuild: { entries: number; hits: number; misses: number; maxEntries: number };
	geometryDiagnostics: { entries: number; maxEntries: number };
}

export interface SceneRuntime {
	readonly document: SceneDocument;
	readonly compiled: CompiledScene;
	readonly revision: number;
	readonly duration: number;
	readonly issues: readonly Diagnostic[];
	evaluate(time: number, params?: Record<string, unknown>, options?: RuntimeEvaluateOptions): FrameState;
	inspectSimulations(time: number, params?: Record<string, unknown>): unknown[];
	/** Drop cached simulation checkpoints for one simulation or all (INTERACT-004). */
	resetSimulations(simId?: string): void;
	layoutText(
		nodeId: string,
		time: number,
		params?: Record<string, unknown>,
		options?: RuntimeEvaluateOptions
	): ResolvedNodeText | null;
	/**
	 * Text diagnostics from shaping the scene text with the loaded fonts:
	 * TEXT_GLYPH_MISSING and TEXT_OVERFLOW. Empty when no fonts are set.
	 */
	textDiagnostics(
		time?: number,
		params?: Record<string, unknown>,
		options?: RuntimeEvaluateOptions
	): Diagnostic[];
	/**
	 * Geometry diagnostics for the evaluated frame: degenerate specs, bad normals
	 * or curves, self-intersections and the per-spec vertex limit.
	 */
	geometryDiagnostics(
		time?: number,
		params?: Record<string, unknown>,
		options?: RuntimeEvaluateOptions
	): Diagnostic[];
	/**
	 * One profiling evaluation (PERF-002): frame time plus geometry cache hit
	 * counters. The returned numbers depend on wall clock and are not part of
	 * FrameState.
	 */
	profile(
		time?: number,
		params?: Record<string, unknown>,
		options?: RuntimeEvaluateOptions
	): RuntimeProfile;
}

export class SceneCompileError extends Error {
	readonly issues: Diagnostic[];
	constructor(issues: Diagnostic[]) {
		const summary = issues
			.filter((issue) => issue.severity === 'error')
			.slice(0, 5)
			.map((issue) => issue.code)
			.join(', ');
		super(`Scene compile failed: ${summary || 'unknown error'}`);
		this.name = 'SceneCompileError';
		this.issues = issues;
	}
}

/** Compile a document and return a runtime. Throws SceneCompileError on compile errors. */
export function createSceneRuntime(doc: SceneDocument, opts: SceneRuntimeOptions = {}): SceneRuntime {
	const env: CompileEnv = {
		...(opts.registry ? { registry: opts.registry } : {}),
		...(opts.limits ? { limits: opts.limits } : {})
	};
	const result = compileScene(doc, env);
	if (!result.ok || !result.compiled) throw new SceneCompileError(result.issues);
	const compiled = result.compiled;
	const cache = opts.layoutCache ?? new LayoutCache();
	const geometryDiagnosticsCache = opts.geometryDiagnosticsCache ?? createGeometryDiagnosticsCache();
	const geometryBuildCache = opts.geometryBuildCache ?? createGeometryBuildCache();
	const simulationRunner = new SimulationRunner(compiled, opts.registry);
	const simSnapshotsFor = (time: number, params?: Record<string, unknown>) =>
		simulationRunner.evaluate(time, resolveParameters(compiled, params ?? {}));

	const findNode = (nodeId: string): { props: Record<string, unknown>; space: string } | null => {
		const search = (nodes: typeof compiled.nodes): { props: Record<string, unknown>; space: string } | null => {
			for (const node of nodes) {
				if (node.id === nodeId) {
					return {
						props: (node.props ?? {}) as Record<string, unknown>,
						space: node.space
					};
				}
				if (node.children) {
					const hit = search(node.children);
					if (hit) return hit;
				}
			}
			return null;
		};
		return search(compiled.nodes);
	};

	const nodePaths = new Map<string, string>();
	const walkPaths = (nodes: typeof compiled.nodes, base: string): void => {
		nodes.forEach((node, index) => {
			const path = `${base}/${index}`;
			nodePaths.set(node.id, path);
			if (node.children) walkPaths(node.children, `${path}/children`);
		});
	};
	walkPaths(compiled.nodes, 'nodes');

	const runtime: SceneRuntime = {
		document: doc,
		compiled,
		revision: compiled.revision,
		duration: compiled.duration,
		issues: result.issues,

		evaluate(
			time: number,
			params?: Record<string, unknown>,
			options?: RuntimeEvaluateOptions
		): FrameState {
			const contentLocale = options?.contentLocale ?? opts.contentLocale;
			const evaluateOptions: EvaluateOptions = {
				...(params ? { params } : {}),
				...(options?.hidden && options.hidden.length > 0 ? { hidden: options.hidden } : {}),
				...(options?.highlight && options.highlight.length > 0 ? { highlight: options.highlight } : {}),
				...(opts.registry ? { registry: opts.registry } : {}),
				...(contentLocale ? { contentLocale } : {}),
				...(opts.fonts ? { fonts: opts.fonts } : {}),
				layoutCache: cache,
				geometryBuildCache,
				sim: simSnapshotsFor(time, params)
			};
			return evaluateFrame(compiled, time, evaluateOptions);
		},

		inspectSimulations(time = 0, params?: Record<string, unknown>): unknown[] {
			return Object.values(simSnapshotsFor(time, params));
		},

		resetSimulations(simId?: string): void {
			simulationRunner.reset(simId);
		},

		layoutText(
			nodeId: string,
			_time: number,
			_params?: Record<string, unknown>,
			options?: RuntimeEvaluateOptions
		): ResolvedNodeText | null {
			const node = findNode(nodeId);
			if (!node) return null;
			const raw = node.props.text;
			if (raw === undefined) return null;
			const locale = options?.contentLocale ?? opts.contentLocale ?? compiled.contentLocale;
			const resolved = resolveLocalizedText(raw as never, locale, compiled.defaultLocale);
			const typo = (node.props.typography ?? {}) as Record<string, unknown>;
			const input = {
				text: resolved.text,
				lang: typeof typo.lang === 'string' ? typo.lang : resolved.lang,
				dir: (typo.dir ?? resolved.dir) as 'auto' | 'ltr' | 'rtl',
				typography: {
					size: node.space === 'screen' ? 28 : 0.5,
					weight: 400,
					...typo
				}
			};
			if (!opts.fonts) return { nodeId, text: resolved.text, lang: resolved.lang, dir: resolved.dir, layout: null };
			const key = layoutKey(input, LAYOUT_VERSION);
			const cached = cache.get(key);
			const layout = cached ?? layoutTextCached(cache, opts.fonts, input, LAYOUT_VERSION);
			return { nodeId, text: resolved.text, lang: resolved.lang, dir: resolved.dir, layout };
		},

		textDiagnostics(
			time = 0,
			params?: Record<string, unknown>,
			options?: RuntimeEvaluateOptions
		): Diagnostic[] {
			const fonts = opts.fonts;
			if (!fonts) return [];
			const contentLocale = options?.contentLocale ?? opts.contentLocale;
			const frame = evaluateFrame(compiled, time, {
				...(params ? { params } : {}),
				...(opts.registry ? { registry: opts.registry } : {}),
				...(contentLocale ? { contentLocale } : {}),
				sim: simSnapshotsFor(time, params)
			});
			const out: Diagnostic[] = [];
			let missingCount = 0;
			for (const item of frame.items) {
				const placement = item.text;
				if (!placement) continue;
				const typo = placement.typography;
				const input: TextLayoutInput = {
					text: placement.text,
					lang: placement.lang,
					dir: placement.dir,
					typography: {
						size: typo.size,
						weight: typo.weight,
						fontFamily: typo.fontFamily,
						lineHeight: typo.lineHeight,
						align: typo.align,
						wrap: typo.wrap,
						...(typo.maxWidth !== undefined ? { maxWidth: typo.maxWidth } : {}),
						lang: placement.lang,
						dir: placement.dir
					}
				};
				const layout = layoutTextCached(cache, fonts, input, LAYOUT_VERSION);
				const nodePath = nodePaths.get(item.nodeId) ?? `nodes/${item.nodeId}`;
				const textPath = `${nodePath}/props/text`;
				for (const missing of layout.missing) {
					if (missingCount >= 50) break;
					missingCount++;
					out.push(
						createDiagnostic('TEXT_GLYPH_MISSING', {
							path: textPath,
							nodeId: item.nodeId,
							params: { font: missing.fontId, char: missing.char, index: missing.index }
						})
					);
				}
				if (layout.overflow) {
					out.push(
						createDiagnostic('TEXT_OVERFLOW', {
							path: textPath,
							nodeId: item.nodeId,
							params: { path: textPath, width: Number(layout.maxLineWidth.toFixed(2)) }
						})
					);
				}
			}
			return out;
		},

		geometryDiagnostics(
			time = 0,
			params?: Record<string, unknown>,
			options?: RuntimeEvaluateOptions
		): Diagnostic[] {
			const contentLocale = options?.contentLocale ?? opts.contentLocale;
			const frame = evaluateFrame(compiled, time, {
				...(params ? { params } : {}),
				...(opts.registry ? { registry: opts.registry } : {}),
				...(contentLocale ? { contentLocale } : {}),
				geometryBuildCache,
				sim: simSnapshotsFor(time, params)
			});
			const buildOptions = createGeometryBuildOptions(opts.registry);
			const resolver = (key: string) => compiled.definitions[key];
			const out: Diagnostic[] = [];
			for (const item of frame.items) {
				if (!item.geometry || item.text) continue;
				const nodePath = nodePaths.get(item.nodeId) ?? `nodes/${item.nodeId}`;
				const geomPath = `${nodePath}/props/geometry`;
				for (const issue of checkGeometrySpec(item.geometry, resolver, buildOptions, geomPath, 0, geometryDiagnosticsCache, geometryBuildCache)) {
					out.push({
						...issue,
						nodeId: item.nodeId,
						params: { ...(issue.params ?? {}), id: item.nodeId }
					});
				}
			}
			return out;
		},

		profile(
			time = 0,
			params?: Record<string, unknown>,
			options?: RuntimeEvaluateOptions
		): RuntimeProfile {
			const contentLocale = options?.contentLocale ?? opts.contentLocale;
			const started = performance.now();
			const frame = evaluateFrame(compiled, time, {
				...(params ? { params } : {}),
				...(opts.registry ? { registry: opts.registry } : {}),
				...(contentLocale ? { contentLocale } : {}),
				...(opts.fonts ? { fonts: opts.fonts } : {}),
				layoutCache: cache,
				geometryBuildCache,
				sim: simSnapshotsFor(time, params)
			});
			const evaluateMs = performance.now() - started;
			return {
				evaluateMs,
				items: frame.stats.items,
				glyphs: frame.stats.glyphs,
				instances: frame.stats.instances,
				missingGlyphs: frame.stats.missingGlyphs,
				geometryBuild: {
					entries: geometryBuildCache.entries.size,
					hits: geometryBuildCache.hits,
					misses: geometryBuildCache.misses,
					maxEntries: geometryBuildCache.maxEntries
				},
				geometryDiagnostics: {
					entries: geometryDiagnosticsCache.entries.size,
					maxEntries: geometryDiagnosticsCache.maxEntries
				}
			};
		}
	};
	return runtime;
}
