// Scene runtime (IR-006, docs section 5.3): compiles a document once and
// evaluates it on demand. The document is immutable; a new revision produces
// a new runtime. Never imports DOM or renderer code.

import type { Diagnostic } from '../ir/diagnostics.ts';
import type { SceneId } from '../ir/ids.ts';
import type { SceneDocument } from '../ir/types.ts';
import type { TextAlign, TextLayoutData } from '../text/index.ts';
import { compileScene, type CompileEnv, type CompiledScene, type CompiledText } from './compile.ts';
import { evaluateFrame, type ParamOverrides } from './evaluate.ts';
import type { FrameState, SimSnapshot } from './frame.ts';

export type SceneRuntimeOptions = CompileEnv;

/** Resolved text block returned by SceneRuntime.layoutText (docs section 5.3). */
export interface ResolvedText {
	nodeId: SceneId;
	layout: TextLayoutData;
	fontId: string;
	weight: number;
	size: number;
	lang: string;
	dir: 'auto' | 'ltr' | 'rtl';
	align: TextAlign;
	color: string;
	opacity: number;
}

export interface SceneRuntime {
	readonly document: SceneDocument;
	readonly compiled: CompiledScene;
	readonly revision: number;
	/** Total duration in seconds: explicit timeline duration or latest animation end. */
	readonly duration: number;
	/** Pure. Same document + time + params -> same FrameState. */
	evaluate(time: number, params?: ParamOverrides): FrameState;
	/** Simulation snapshots at time (empty until the simulation runtime lands). */
	inspectSimulations(time: number, params?: ParamOverrides): SimSnapshot[];
	/** Conventional text layout lookup used by tools and renderers. */
	layoutText(nodeId: SceneId, time: number, params?: ParamOverrides): ResolvedText;
}

/** Thrown by createSceneRuntime when the document cannot compile. */
export class SceneCompileError extends Error {
	constructor(
		readonly issues: Diagnostic[],
		message: string
	) {
		super(message);
		this.name = 'SceneCompileError';
	}
}

function collectCompiledText(compiled: CompiledScene): Map<SceneId, CompiledText> {
	const texts = new Map<SceneId, CompiledText>();
	for (const node of compiled.nodes) {
		if (node.text) texts.set(node.id, node.text);
		for (const derived of node.derived) {
			if (derived.text) texts.set(derived.id, derived.text);
		}
	}
	return texts;
}

/** Build a runtime from an already compiled scene. */
export function createRuntimeFromCompiled(compiled: CompiledScene): SceneRuntime {
	const texts = collectCompiledText(compiled);

	const evaluate = (time: number, params?: ParamOverrides): FrameState =>
		evaluateFrame(compiled, time, params ? { params } : {});

	return {
		document: compiled.document,
		compiled,
		revision: compiled.revision,
		duration: compiled.duration,
		evaluate,
		inspectSimulations: () => [],
		layoutText(nodeId, time, params) {
			const frame = evaluate(time, params);
			const item = frame.items.find((entry) => entry.nodeId === nodeId && entry.text !== undefined);
			const text = texts.get(nodeId);
			if (!item?.text || !text) {
				throw new Error(`Node "${nodeId}" has no text layout.`);
			}
			return {
				nodeId,
				layout: item.text.layout,
				fontId: item.text.fontId,
				weight: item.text.weight,
				size: item.text.size,
				lang: text.lang,
				dir: text.dir,
				align: text.align,
				color: item.text.color,
				opacity: item.text.opacity
			};
		}
	};
}

/**
 * Compile the document and return a runtime. Throws SceneCompileError with all
 * diagnostics when the document does not compile.
 */
export function createSceneRuntime(doc: SceneDocument, opts: SceneRuntimeOptions): SceneRuntime {
	const result = compileScene(doc, opts);
	if (!result.ok || !result.compiled) {
		const first = result.issues.find((issue) => issue.severity === 'error') ?? result.issues[0];
		const detail = first
			? `${first.code}${first.path ? ` at ${first.path}` : ''}`
			: 'unknown error';
		throw new SceneCompileError(result.issues, `Scene compile failed: ${detail}`);
	}
	return createRuntimeFromCompiled(result.compiled);
}
