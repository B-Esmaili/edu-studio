// AI tool server: executes the 8 tools over one scene session (docs sections
// 16.3-16.5, AI-002/AI-003).
//
// Tool handlers are read-only except `apply_patch`, which wraps the atomic
// patch engine. A failed patch leaves the document and revision unchanged.
// `render_preview` calls an injected preview renderer so tests and evals can
// run without a browser; the real app injects the Threlte + overlay renderer.

import type { Diagnostic } from '../../core/ir/diagnostics.ts';
import { createDiagnostic } from '../../core/ir/diagnostics.ts';
import type { SceneDocument } from '../../core/ir/types.ts';
import { applyPatch, type PatchEnv, type ScenePatchOp } from '../../core/ir/patch.ts';
import { compileScene, type CompiledScene } from '../../core/scene/compile.ts';
import { validateDocument, type ValidationRegistry } from '../../core/scene/validate.ts';
import type {
	CapabilityDetail,
	CapabilityEntry,
	ModuleRegistry
} from '../../core/module/sdk.ts';
import type { ToolCall, ToolDefinition } from '../providers/provider.ts';
import { compactIssues, mergeIssues } from './diagnostics.ts';
import { readScene } from './readScene.ts';
import { evaluateCompiledAt } from './evaluateAt.ts';
import {
	applyPatchInput,
	describeInput,
	discoverCapabilitiesInput,
	evaluateAtInput,
	exportToolDefinitions,
	readSceneInput,
	renderPreviewInput,
	searchExamplesInput,
	validateSceneInput
} from './toolSchemas.ts';

export interface PreviewRequest {
	document: SceneDocument;
	compiled: CompiledScene;
	time: number;
	width: number;
	height: number;
	contentLocale: string;
}

export interface PreviewRenderResult {
	image: { ref: string; mime: string };
	stats?: Record<string, number>;
}

export interface PreviewRenderer {
	render(request: PreviewRequest): PreviewRenderResult | Promise<PreviewRenderResult>;
}

export interface ToolServerOptions {
	document: SceneDocument;
	registry?: ModuleRegistry;
	preview?: PreviewRenderer;
	/** Locale for diagnostic messages. Default 'en'. */
	locale?: string;
}

export interface ToolServerState {
	document: SceneDocument;
	revision: number;
	compiled: CompiledScene | null;
	issues: readonly Diagnostic[];
}

export type ToolResult = { ok: boolean; [key: string]: unknown };

export interface ToolServer {
	readonly definitions: ToolDefinition[];
	readonly revision: number;
	readonly document: SceneDocument;
	readonly compiled: CompiledScene | null;
	readonly issues: readonly Diagnostic[];
	getState(): ToolServerState;
	execute(call: ToolCall): Promise<ToolResult>;
}

const MAX_DISCOVER_ENTRIES = 100;
const MAX_DESCRIBE_EXAMPLES = 2;

interface SchemaIssue {
	path: readonly PropertyKey[];
	message: string;
}

function invalidArguments(tool: string, issues: readonly SchemaIssue[]): ToolResult {
	return {
		ok: false,
		error: 'INVALID_ARGUMENTS',
		tool,
		issues: {
			issues: issues.slice(0, 20).map((issue) => ({
				path: issue.path.map((part) => String(part)).join('.'),
				message: issue.message
			})),
			truncated: issues.length > 20,
			total: issues.length
		}
	};
}

function editDistance(a: string, b: string): number {
	const rows = a.length + 1;
	const cols = b.length + 1;
	const table: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
	for (let i = 0; i < rows; i++) table[i]![0] = i;
	for (let j = 0; j < cols; j++) table[0]![j] = j;
	for (let i = 1; i < rows; i++) {
		for (let j = 1; j < cols; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			table[i]![j] = Math.min(
				table[i - 1]![j]! + 1,
				table[i]![j - 1]! + 1,
				table[i - 1]![j - 1]! + cost
			);
		}
	}
	return table[a.length]![b.length]!;
}

function closeIds(input: string, candidates: readonly string[], limit = 5): string[] {
	const needle = input.toLowerCase();
	const threshold = Math.max(2, Math.floor(needle.length / 3));
	return candidates
		.map((candidate) => ({ candidate, distance: editDistance(needle, candidate.toLowerCase()) }))
		.filter((item) => item.distance <= threshold)
		.sort((a, b) => a.distance - b.distance || (a.candidate < b.candidate ? -1 : 1))
		.slice(0, limit)
		.map((item) => item.candidate);
}

function allEntries(registry: ModuleRegistry | undefined): Array<CapabilityEntry & { kind: string }> {
	if (!registry) return [];
	const descriptor = registry.capabilityDescriptor();
	const out: Array<CapabilityEntry & { kind: string }> = [];
	for (const kind of ['node', 'animation', 'simulation', 'interaction', 'operation'] as const) {
		for (const entry of descriptor.kinds[kind]) out.push({ ...entry, kind });
	}
	return out;
}

function moduleOf(id: string): string {
	const dot = id.indexOf('.');
	return dot > 0 ? id.slice(0, dot) : id;
}

export function createToolServer(options: ToolServerOptions): ToolServer {
	const registry = options.registry;
	const locale = options.locale ?? 'en';
	let document = options.document;
	let compiled: CompiledScene | null = null;
	let stateIssues: Diagnostic[] = [];
	let compiledReady = false;
	const describeCache = new Map<string, CapabilityDetail>();
	let exampleDocuments: Map<string, unknown> | null = null;

	const validationEnv = registry
		? { registry: registry as unknown as ValidationRegistry }
		: {};

	const ensureCompiled = (): void => {
		if (compiledReady) return;
		compiledReady = true;
		const result = compileScene(document, registry ? { registry } : {});
		if (result.ok && result.compiled) {
			compiled = result.compiled;
			stateIssues = mergeIssues(result.issues);
		} else {
			compiled = null;
			stateIssues = mergeIssues(result.issues);
		}
	};

	const compileNow = (): void => {
		compiledReady = true;
		const result = compileScene(document, registry ? { registry } : {});
		compiled = result.ok && result.compiled ? result.compiled : null;
		stateIssues = mergeIssues(result.issues);
	};

	const describeCached = (id: string): CapabilityDetail | undefined => {
		const cached = describeCache.get(id);
		if (cached !== undefined) return cached;
		const detail = registry?.describe(id);
		if (detail !== undefined) describeCache.set(id, detail);
		return detail;
	};

	const getExampleDocuments = (): Map<string, unknown> => {
		if (exampleDocuments !== null) return exampleDocuments;
		const map = new Map<string, unknown>();
		for (const entry of allEntries(registry)) {
			const detail = describeCached(entry.id);
			if (!detail?.examples) continue;
			for (const example of detail.examples) {
				map.set(example.id, example.document);
				map.set(`${moduleOf(entry.id)}.${example.id}`, example.document);
				map.set(`${entry.id}.${example.id}`, example.document);
			}
		}
		exampleDocuments = map;
		return map;
	};

	const handlers: Record<string, (args: unknown) => Promise<ToolResult> | ToolResult> = {
		async discover_capabilities(args) {
			const parsed = discoverCapabilitiesInput.safeParse(args);
			if (!parsed.success) return invalidArguments('discover_capabilities', parsed.error.issues);
			const data = parsed.data;
			if (!registry) {
				return { ok: true, modules: [], entries: [], truncated: false };
			}
			const descriptor = registry.capabilityDescriptor();
			const moduleFilter = data.modules !== undefined ? new Set(data.modules) : null;
			const kindFilter = data.kinds !== undefined ? new Set(data.kinds) : null;
			const words = (data.query ?? '')
				.toLowerCase()
				.split(/\s+/)
				.filter((word) => word.length > 0);
			const entries: Array<Record<string, unknown>> = [];
			const usedModules = new Set<string>();
			let truncated = false;
			for (const kind of ['node', 'animation', 'simulation', 'interaction', 'operation'] as const) {
				if (kindFilter !== null && !kindFilter.has(kind)) continue;
				for (const entry of descriptor.kinds[kind]) {
					const module = moduleOf(entry.id);
					if (moduleFilter !== null && !moduleFilter.has(module)) continue;
					if (data.mvpOnly === true && entry.mvp !== true) continue;
					if (words.length > 0) {
						const text =
							`${entry.id} ${entry.title} ${entry.summary} ${entry.tags.join(' ')}`.toLowerCase();
						if (!words.every((word) => text.includes(word))) continue;
					}
					if (entries.length >= MAX_DISCOVER_ENTRIES) {
						truncated = true;
						break;
					}
					usedModules.add(module);
					entries.push({
						id: entry.id,
						kind,
						title: entry.title,
						summary: entry.summary,
						tags: entry.tags,
						...(entry.mvp !== undefined ? { mvp: entry.mvp } : {})
					});
				}
				if (truncated) break;
			}
			const modules = descriptor.modules
				.filter((module) => (moduleFilter === null ? true : moduleFilter.has(module.id)))
				.filter((module) => moduleFilter !== null || usedModules.has(module.id) || entries.length === 0)
				.map((module) => ({
					id: module.id,
					version: module.version,
					title: module.title,
					summary: module.summary
				}));
			return { ok: true, modules, entries, truncated };
		},

		describe(args) {
			const parsed = describeInput.safeParse(args);
			if (!parsed.success) return invalidArguments('describe', parsed.error.issues);
			const data = parsed.data;
			const detail = registry ? describeCached(data.id) : undefined;
			if (!detail) {
				const suggestions = closeIds(
					data.id,
					allEntries(registry).map((entry) => entry.id)
				);
				return {
					ok: false,
					error: 'UNKNOWN_CAPABILITY',
					id: data.id,
					suggestions,
					...(suggestions.length > 0
						? { hint: `Use describe on one of: ${suggestions.join(', ')}.` }
						: {})
				};
			}
			const examples =
				data.includeExamples === true && detail.examples && detail.examples.length > 0
					? detail.examples.slice(0, MAX_DESCRIBE_EXAMPLES).map((example) => ({
							id: example.id,
							title: example.title,
							...(example.summary !== undefined ? { summary: example.summary } : {}),
							document: example.document
						}))
					: undefined;
			return {
				ok: true,
				id: detail.id,
				kind: detail.kind,
				title: detail.title,
				summary: detail.summary,
				tags: detail.tags,
				...(detail.jsonSchema !== undefined ? { jsonSchema: detail.jsonSchema } : {}),
				...(detail.docs !== undefined ? { docs: detail.docs } : {}),
				...(detail.animatablePaths !== undefined
					? { animatablePaths: detail.animatablePaths }
					: {}),
				...(detail.constraints !== undefined ? { constraints: detail.constraints } : {}),
				...(examples !== undefined ? { examples } : {})
			};
		},

		search_examples(args) {
			const parsed = searchExamplesInput.safeParse(args);
			if (!parsed.success) return invalidArguments('search_examples', parsed.error.issues);
			const data = parsed.data;
			const limit = data.limit ?? 5;
			let summaries = registry ? registry.listExamples(data.query) : [];
			if (data.module !== undefined) {
				summaries = summaries.filter((summary) => summary.module === data.module);
			}
			const shown = summaries.slice(0, limit);
			const documents = data.includeDocument === true ? getExampleDocuments() : null;
			const examples = shown.map((summary) => {
				const document = documents?.get(summary.id) ?? documents?.get(`${summary.module}.${summary.id}`);
				return {
					id: summary.id,
					title: summary.title,
					module: summary.module,
					...(summary.summary !== undefined ? { summary: summary.summary } : {}),
					...(document !== undefined ? { document } : {})
				};
			});
			return {
				ok: true,
				examples,
				total: summaries.length,
				truncated: summaries.length > shown.length
			};
		},

		read_scene(args) {
			const parsed = readSceneInput.safeParse(args);
			if (!parsed.success) return invalidArguments('read_scene', parsed.error.issues);
			const data = parsed.data;
			const include = data.include;
			const needsCompiled =
				include === undefined ||
				include.includes('issues') ||
				include.includes('animations');
			if (needsCompiled) ensureCompiled();
			const summary = readScene(document, {
				...(include !== undefined ? { include } : {}),
				issues: stateIssues,
				...(compiled !== null ? { duration: compiled.duration } : {})
			});
			return { ok: true, ...summary };
		},

		validate_scene(args) {
			const parsed = validateSceneInput.safeParse(args);
			if (!parsed.success) return invalidArguments('validate_scene', parsed.error.issues);
			const result = validateDocument(document, validationEnv);
			stateIssues = mergeIssues(result.issues);
			return {
				ok: result.ok,
				issues: compactIssues(result.issues, { locale }),
				stats: result.stats
			};
		},

		evaluate_at(args) {
			const parsed = evaluateAtInput.safeParse(args);
			if (!parsed.success) return invalidArguments('evaluate_at', parsed.error.issues);
			const data = parsed.data;
			ensureCompiled();
			if (compiled === null) {
				return {
					ok: false,
					issues: compactIssues(stateIssues, { minSeverity: 'error', locale })
				};
			}
			const output = evaluateCompiledAt(compiled, {
				time: data.time,
				...(data.nodes !== undefined ? { nodes: data.nodes } : {})
			});
			return { ok: true, ...output };
		},

		async render_preview(args) {
			const parsed = renderPreviewInput.safeParse(args);
			if (!parsed.success) return invalidArguments('render_preview', parsed.error.issues);
			const data = parsed.data;
			ensureCompiled();
			if (compiled === null) {
				return {
					ok: false,
					issues: compactIssues(stateIssues, { minSeverity: 'error', locale })
				};
			}
			const width = data.width ?? compiled.settings.width;
			const height = data.height ?? compiled.settings.height;
			const contentLocale = data.contentLocale ?? compiled.contentLocale;
			if (!options.preview) {
				const diagnostic = createDiagnostic('PREVIEW_FAILED', {
					path: 'render_preview',
					params: { time: data.time, detail: 'No preview renderer is configured.' },
					hint: 'Connect the scene renderer before calling render_preview.'
				});
				return {
					ok: false,
					issues: compactIssues([diagnostic], { locale }),
					stats: compiled.stats
				};
			}
			const started = performance.now();
			try {
				const rendered = await options.preview.render({
					document,
					compiled,
					time: data.time,
					width,
					height,
					contentLocale
				});
				const ms = Math.round(performance.now() - started);
				return {
					ok: true,
					image: rendered.image,
					issues: compactIssues(stateIssues, { locale }),
					stats: { ...compiled.stats, ...(rendered.stats ?? {}) },
					ms
				};
			} catch (error) {
				const detail = error instanceof Error ? error.message : String(error);
				const diagnostic = createDiagnostic('PREVIEW_FAILED', {
					path: 'render_preview',
					params: { time: data.time, detail },
					hint: 'The renderer failed for this state. The last good revision is still active.'
				});
				return {
					ok: false,
					issues: compactIssues([diagnostic], { locale }),
					stats: compiled.stats
				};
			}
		},

		apply_patch(args) {
			const parsed = applyPatchInput.safeParse(args);
			if (!parsed.success) return invalidArguments('apply_patch', parsed.error.issues);
			const data = parsed.data;
			const env: PatchEnv = {
				...(registry ? { registry } : {}),
				validate: (candidate) => {
					const result = validateDocument(candidate, validationEnv);
					return { ok: result.ok, issues: result.issues };
				}
			};
			const result = applyPatch(
				document,
				{ baseRevision: data.baseRevision, ops: data.ops as ScenePatchOp[] },
				env
			);
			if (result.ok && result.document) {
				document = result.document;
				compileNow();
				const merged = mergeIssues(result.issues, stateIssues);
				stateIssues = merged;
				return {
					ok: true,
					revision: document.revision,
					...(result.createdIds !== undefined ? { createdIds: result.createdIds } : {}),
					issues: compactIssues(merged, {
						...(data.minSeverity !== undefined ? { minSeverity: data.minSeverity } : {}),
						locale
					})
				};
			}
			const merged = mergeIssues(result.issues);
			const stale = merged.some((issue) => issue.code === 'PATCH_BASE_REVISION_STALE');
			return {
				ok: false,
				revision: document.revision,
				currentRevision: document.revision,
				...(stale
					? { hint: 'Call read_scene to get the current revision, then retry with that baseRevision.' }
					: {}),
				issues: compactIssues(merged, {
					...(data.minSeverity !== undefined ? { minSeverity: data.minSeverity } : {}),
					locale
				})
			};
		}
	};

	const definitions = exportToolDefinitions();

	return {
		definitions,
		get revision() {
			return document.revision;
		},
		get document() {
			return document;
		},
		get compiled() {
			ensureCompiled();
			return compiled;
		},
		get issues() {
			ensureCompiled();
			return stateIssues;
		},
		getState() {
			ensureCompiled();
			return { document, revision: document.revision, compiled, issues: stateIssues };
		},
		async execute(call: ToolCall): Promise<ToolResult> {
			const handler = handlers[call.name];
			if (!handler) {
				return {
					ok: false,
					error: 'UNKNOWN_TOOL',
					tool: call.name,
					hint: `Known tools: ${Object.keys(handlers).join(', ')}.`
				};
			}
			return handler(call.arguments);
		}
	};
}
