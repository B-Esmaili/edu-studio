// Scene runtime (docs section 5.3). Owns one compiled scene revision and
// evaluates it at any time. Pure: no side effects on the document.

import type { SceneDocument } from '../ir/types.ts';
import type { Diagnostic } from '../ir/diagnostics.ts';
import { compileScene, type CompileEnv, type CompiledScene } from './compile.ts';
import { evaluateFrame, type EvaluateOptions } from './evaluate.ts';
import type { FrameState } from './frame.ts';
import type { ModuleRegistry } from '../module/sdk.ts';
import type { FontProvider, TextLayoutData } from '../text/types.ts';
import { layoutText } from '../text/layout.ts';
import { LayoutCache, layoutKey, layoutTextCached } from '../text/cache.ts';
import { LAYOUT_VERSION } from '../text/layout.ts';
import { resolveLocalizedText } from './normalize.ts';

export interface SceneRuntimeOptions {
	registry?: ModuleRegistry;
	limits?: CompileEnv['limits'];
	fonts?: FontProvider;
	/** Default viewer content locale; can be overridden per evaluate call. */
	contentLocale?: string;
	/** Optional shared layout cache. */
	layoutCache?: LayoutCache;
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
}

export interface SceneRuntime {
	readonly document: SceneDocument;
	readonly compiled: CompiledScene;
	readonly revision: number;
	readonly duration: number;
	readonly issues: readonly Diagnostic[];
	evaluate(time: number, params?: Record<string, unknown>, options?: RuntimeEvaluateOptions): FrameState;
	inspectSimulations(time: number, params?: Record<string, unknown>): unknown[];
	layoutText(
		nodeId: string,
		time: number,
		params?: Record<string, unknown>,
		options?: RuntimeEvaluateOptions
	): ResolvedNodeText | null;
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
				...(opts.registry ? { registry: opts.registry } : {}),
				...(contentLocale ? { contentLocale } : {})
			};
			return evaluateFrame(compiled, time, evaluateOptions);
		},

		inspectSimulations(): unknown[] {
			return [];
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
		}
	};
	return runtime;
}
