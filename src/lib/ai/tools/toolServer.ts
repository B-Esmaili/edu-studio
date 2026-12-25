// Client-side tool server for the 8 AI tools (AI-002, AI-003, AI-004).
// Never mutates the document except through apply_patch; every patch result
// is atomic and rebuilds the runtime only on success.

import { createDiagnostic, type Diagnostic } from '../../core/ir/diagnostics.ts';
import type { SceneDocument, SceneNode } from '../../core/ir/types.ts';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import type { FrameState, RenderItem, TextItemData } from '../../core/scene/frame.ts';
import { applyPatch, type ScenePatch, type ScenePatchOp } from '../../core/scene/patch.ts';
import {
	SceneCompileError,
	createSceneRuntime,
	type SceneRuntime
} from '../../core/scene/runtime.ts';
import { validateDocument } from '../../core/scene/validate.ts';
import type { FontProvider } from '../../core/text/index.ts';
import { isRecord, round, roundDeep } from '../round.ts';
import {
	isToolName,
	parseToolArguments,
	TOOL_DEFINITIONS,
	type ToolName
} from './toolSchemas.ts';

export const MAX_OUTPUT_ITEMS = 50;
export const MAX_MODEL_ISSUES = 20;

export interface PreviewRequest {
	runtime: SceneRuntime;
	revision: number;
	time: number;
	width?: number;
	height?: number;
	contentLocale?: string;
}

export interface PreviewResult {
	image: { ref: string; mime: string; dataUrl?: string };
	issues: Diagnostic[];
	stats?: { items: number; glyphs: number };
	ms?: number;
}

/** Preview renderer hook (AI-004). The browser binds it to <SceneView>. */
export interface PreviewRenderer {
	render(request: PreviewRequest): Promise<PreviewResult> | PreviewResult;
}

export interface ToolServerEvent {
	type: 'revision';
	revision: number;
	summary: { ops: number; addedNodes: number; removedNodes: number; addedAnimations: number };
}

export interface ToolServerOptions {
	document: SceneDocument;
	registry: ModuleRegistry;
	fonts: FontProvider;
	preview?: PreviewRenderer;
	maxIssues?: number;
	onEvent?: (event: ToolServerEvent) => void;
}

export interface CompactIssue {
	code: string;
	severity: string;
	path?: string;
	nodeId?: string;
	animationId?: string;
	hint?: string;
	suggestion?: unknown;
	params?: Diagnostic['params'];
}

export interface ToolError {
	code: string;
	message: string;
	hint?: string;
	suggestions?: string[];
}

/** Every tool returns a JSON object with an `ok` flag. */
export type ToolOutcome = Record<string, unknown> & { ok: boolean; error?: ToolError };

const OP_FIELDS: Record<ScenePatchOp['op'], readonly string[]> = {
	addNode: ['parent', 'index', 'node', 'auto'],
	removeNode: ['id'],
	replaceNode: ['id', 'node'],
	setProperty: ['id', 'path', 'value'],
	unsetProperty: ['id', 'path'],
	reparent: ['id', 'parent', 'index'],
	addAnimation: ['animation', 'auto'],
	updateAnimation: ['id', 'patch'],
	removeAnimation: ['id'],
	addSimulation: ['simulation'],
	updateSimulation: ['id', 'patch'],
	removeSimulation: ['id'],
	addParameter: ['parameter'],
	setParameter: ['id', 'patch'],
	removeParameter: ['id'],
	addInteraction: ['interaction'],
	updateInteraction: ['id', 'patch'],
	removeInteraction: ['id'],
	setDefinition: ['id', 'geometry', 'texture'],
	removeDefinition: ['id'],
	setDefaultLocale: ['locale'],
	setMeta: ['patch'],
	setSettings: ['patch'],
	setModules: ['modules']
};

const SEVERITY_RANK: Record<string, number> = { error: 3, warning: 2, info: 1 };

function compactIssues(
	issues: readonly Diagnostic[],
	minSeverity: 'error' | 'warning',
	limit: number
): { issues: CompactIssue[]; truncated: boolean } {
	const minRank = SEVERITY_RANK[minSeverity] ?? 2;
	const filtered = issues.filter((issue) => (SEVERITY_RANK[issue.severity] ?? 0) >= minRank);
	const list = filtered.slice(0, limit).map((issue) => ({
		code: issue.code,
		severity: issue.severity,
		...(issue.path !== undefined ? { path: issue.path } : {}),
		...(issue.nodeId !== undefined ? { nodeId: issue.nodeId } : {}),
		...(issue.animationId !== undefined ? { animationId: issue.animationId } : {}),
		...(issue.hint !== undefined ? { hint: issue.hint } : {}),
		...(issue.suggestion !== undefined ? { suggestion: issue.suggestion } : {}),
		...(issue.params !== undefined ? { params: issue.params } : {})
	}));
	return { issues: list, truncated: filtered.length > limit };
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

export function suggestIds(input: string, candidates: readonly string[], limit = 3): string[] {
	return [...candidates]
		.map((id) => ({ id, distance: editDistance(input, id) }))
		.filter((entry) => entry.distance <= Math.max(2, Math.floor(input.length / 3)))
		.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id))
		.slice(0, limit)
		.map((entry) => entry.id);
}

function countNodes(nodes: readonly SceneNode[]): { nodes: number; animations: number } {
	let count = 0;
	const visit = (list: readonly SceneNode[]): void => {
		for (const node of list) {
			count += 1;
			if (node.children) visit(node.children);
		}
	};
	visit(nodes);
	return { nodes: count, animations: 0 };
}

function asVec3(value: unknown): [number, number, number] | null {
	if (Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number')) {
		return [value[0], value[1], value[2]];
	}
	return null;
}

function decomposeWorld(world: readonly number[] | undefined): {
	position: [number, number, number];
	rotation: [number, number, number];
	scale: [number, number, number];
} | null {
	if (!world || world.length !== 16) return null;
	const m = world;
	const sx = Math.hypot(m[0]!, m[1]!, m[2]!);
	const sy = Math.hypot(m[4]!, m[5]!, m[6]!);
	const sz = Math.hypot(m[8]!, m[9]!, m[10]!);
	const r00 = sx > 0 ? m[0]! / sx : 1;
	const r10 = sx > 0 ? m[1]! / sx : 0;
	const r20 = sx > 0 ? m[2]! / sx : 0;
	const r01 = sy > 0 ? m[4]! / sy : 0;
	const r11 = sy > 0 ? m[5]! / sy : 1;
	const r21 = sy > 0 ? m[6]! / sy : 0;
	const r02 = sz > 0 ? m[8]! / sz : 0;
	const r12 = sz > 0 ? m[9]! / sz : 0;
	const r22 = sz > 0 ? m[10]! / sz : 1;
	const y = Math.asin(Math.max(-1, Math.min(1, r02)));
	let x: number;
	let z: number;
	if (Math.abs(r02) < 0.9999999) {
		x = Math.atan2(-r12, r22);
		z = Math.atan2(-r01, r00);
	} else {
		x = Math.atan2(r21, r11);
		z = 0;
	}
	// Negative determinant: one axis is mirrored.
	const det =
		r00 * (r11 * r22 - r12 * r21) -
		r01 * (r10 * r22 - r12 * r20) +
		r02 * (r10 * r21 - r11 * r20);
	const scale: [number, number, number] = [det < 0 ? -sx : sx, sy, sz];
	return {
		position: [m[12]!, m[13]!, m[14]!],
		rotation: [x, y, z],
		scale
	};
}

function geometryBounds(
	geometry: RenderItem['geometry']
): { min: [number, number, number]; max: [number, number, number] } | null {
	if (!geometry) return null;
	const raw = geometry as { kind?: string; params?: Record<string, unknown> };
	const params = raw.params ?? {};
	const centered = (half: [number, number, number]) => ({
		min: [-half[0], -half[1], -half[2]] as [number, number, number],
		max: [half[0], half[1], half[2]] as [number, number, number]
	});
	switch (raw.kind) {
		case 'sphere': {
			const r = typeof params.radius === 'number' ? params.radius : 1;
			return centered([r, r, r]);
		}
		case 'box': {
			const size = asVec3(params.size) ?? [1, 1, 1];
			return centered([size[0] / 2, size[1] / 2, size[2] / 2]);
		}
		case 'plane': {
			const w = typeof params.width === 'number' ? params.width : 2;
			const h = typeof params.height === 'number' ? params.height : 1;
			return centered([w / 2, h / 2, 0]);
		}
		case 'cylinder': {
			const r = Math.max(
				typeof params.radiusTop === 'number' ? params.radiusTop : 1,
				typeof params.radiusBottom === 'number' ? params.radiusBottom : 1
			);
			const h = typeof params.height === 'number' ? params.height : 1;
			return centered([r, h / 2, r]);
		}
		case 'torus': {
			const r = typeof params.radius === 'number' ? params.radius : 1;
			const tube = typeof params.tube === 'number' ? params.tube : 0.4;
			return centered([r + tube, r + tube, tube]);
		}
		case 'circle': {
			const r = typeof params.radius === 'number' ? params.radius : 1;
			return centered([r, r, 0]);
		}
		case 'ring': {
			const outer = typeof params.outerRadius === 'number' ? params.outerRadius : 1;
			return centered([outer, outer, 0]);
		}
		case 'polygon': {
			const points = Array.isArray(params.points) ? params.points : [];
			const xs: number[] = [];
			const ys: number[] = [];
			for (const point of points) {
				if (Array.isArray(point) && typeof point[0] === 'number' && typeof point[1] === 'number') {
					xs.push(point[0]);
					ys.push(point[1]);
				}
			}
			if (xs.length === 0) return null;
			return {
				min: [Math.min(...xs), Math.min(...ys), 0],
				max: [Math.max(...xs), Math.max(...ys), 0]
			};
		}
		case 'polyline': {
			const points = Array.isArray(params.points) ? params.points : [];
			const vectors = points.map(asVec3).filter((point): point is [number, number, number] => point !== null);
			if (vectors.length === 0) return null;
			return boundsOfPoints(vectors);
		}
		case 'line': {
			const from = asVec3(params.from) ?? [0, 0, 0];
			const to = asVec3(params.to) ?? [1, 0, 0];
			return boundsOfPoints([from as [number, number, number], to as [number, number, number]]);
		}
		case 'arrow': {
			const from = asVec3(params.from) ?? [0, 0, 0];
			const to = asVec3(params.to) ?? [1, 0, 0];
			return boundsOfPoints([from as [number, number, number], to as [number, number, number]]);
		}
		default:
			return null;
	}
}

function boundsOfPoints(points: readonly [number, number, number][]): {
	min: [number, number, number];
	max: [number, number, number];
} {
	const min: [number, number, number] = [Infinity, Infinity, Infinity];
	const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
	for (const point of points) {
		for (let i = 0; i < 3; i++) {
			if (point[i]! < min[i]!) min[i] = point[i]!;
			if (point[i]! > max[i]!) max[i] = point[i]!;
		}
	}
	return { min, max };
}

function textBounds(text: TextItemData): {
	min: [number, number, number];
	max: [number, number, number];
} {
	const layout = text.layout;
	return { min: [0, 0, 0], max: [layout.width, layout.height, 0] };
}

function sceneTree(node: SceneNode): Record<string, unknown> {
	const out: Record<string, unknown> = { id: node.id, type: node.type };
	if (node.props && Object.keys(node.props).length > 0) out.props = node.props;
	if (node.transform) out.transform = node.transform;
	if (node.material) out.material = node.material;
	if (node.space) out.space = node.space;
	if (node.visible !== undefined) out.visible = node.visible;
	if (node.opacity !== undefined) out.opacity = node.opacity;
	if (node.children && node.children.length > 0) out.children = node.children.map(sceneTree);
	return out;
}

/**
 * ToolServer holds the session document and runtime. Read tools never change
 * state; apply_patch is the only write path.
 */
export class ToolServer {
	private document: SceneDocument;
	private runtime: SceneRuntime;
	private readonly registry: ModuleRegistry;
	private readonly fonts: FontProvider;
	private readonly preview: PreviewRenderer | undefined;
	private readonly maxIssues: number;
	private readonly onEvent: ((event: ToolServerEvent) => void) | undefined;
	private readonly describeCache = new Map<string, unknown>();
	readonly previewHistory: PreviewResult[] = [];

	constructor(options: ToolServerOptions) {
		this.registry = options.registry;
		this.fonts = options.fonts;
		this.preview = options.preview;
		this.maxIssues = options.maxIssues ?? MAX_MODEL_ISSUES;
		this.onEvent = options.onEvent;
		this.document = options.document;
		this.runtime = createSceneRuntime(options.document, {
			fonts: options.fonts,
			registry: options.registry
		});
	}

	getDocument(): SceneDocument {
		return this.document;
	}

	getRuntime(): SceneRuntime {
		return this.runtime;
	}

	getRevision(): number {
		return this.document.revision;
	}

	/** Tool definitions for provider requests. */
	get toolDefinitions() {
		return TOOL_DEFINITIONS;
	}

	/** Capability descriptor of the registry (for the capability index). */
	getCapabilityDescriptor() {
		return this.registry.capabilityDescriptor();
	}

	async execute(name: string, input: unknown): Promise<ToolOutcome> {
		if (!isToolName(name)) {
			return {
				ok: false,
				error: {
					code: 'AI_TOOL_INVALID',
					message: `Unknown tool "${name}".`,
					suggestions: suggestIds(name, TOOL_DEFINITIONS.map((tool) => tool.name))
				}
			};
		}
		const parsed = parseToolArguments(name, input);
		if (!parsed.ok) {
			return {
				ok: false,
				error: { code: 'AI_TOOL_INVALID', message: `Invalid arguments for ${name}: ${parsed.message}` }
			};
		}
		const args = parsed.args;
		switch (name) {
			case 'discover_capabilities':
				return this.discoverCapabilities(args);
			case 'describe':
				return this.describeCapability(args);
			case 'search_examples':
				return this.searchExamples(args);
			case 'read_scene':
				return this.readScene(args);
			case 'apply_patch':
				return this.applyPatchOp(args);
			case 'validate_scene':
				return this.validateScene();
			case 'evaluate_at':
				return this.evaluateAt(args);
			case 'render_preview':
				return this.renderPreview(args);
		}
	}

	private discoverCapabilities(args: Record<string, unknown>): ToolOutcome {
		const descriptor = this.registry.capabilityDescriptor();
		const modulesWanted = args.modules as string[] | undefined;
		const kindsWanted = args.kinds as string[] | undefined;
		const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
		const mvpOnly = args.mvpOnly === true;
		const modules = descriptor.modules
			.filter((module) => !modulesWanted || modulesWanted.includes(module.id))
			.map((module) => ({
				id: module.id,
				version: module.version,
				title: module.title,
				summary: module.summary,
				namespaces: module.namespaces,
				examples: module.examples
			}));
		// Capabilities belong to a module by namespace prefix (for example
		// primitive.* belongs to core). Use the descriptor's namespaces.
		const moduleNamespaces = new Set<string>();
		for (const module of modules) {
			for (const namespace of module.namespaces) moduleNamespaces.add(namespace);
		}
		const entries: Array<Record<string, unknown>> = [];
		for (const [kind, list] of Object.entries(descriptor.kinds)) {
			if (kindsWanted && !kindsWanted.includes(kind)) continue;
			for (const entry of list) {
				if (mvpOnly && entry.mvp !== true) continue;
				const prefix = entry.id.split('.')[0] ?? '';
				if (!moduleNamespaces.has(prefix)) continue;
				const haystack = `${entry.id} ${entry.title} ${entry.summary} ${entry.tags.join(' ')}`.toLowerCase();
				if (query && !query.split(/\s+/).every((word) => haystack.includes(word))) continue;
				entries.push({
					id: entry.id,
					kind,
					title: entry.title,
					summary: entry.summary,
					tags: entry.tags,
					mvp: entry.mvp === true
				});
			}
		}
		entries.sort((a, b) => String(a.kind).localeCompare(String(b.kind)) || String(a.id).localeCompare(String(b.id)));
		const limited = entries.slice(0, MAX_OUTPUT_ITEMS);
		return {
			ok: true,
			modules,
			entries: limited,
			total: entries.length,
			more: entries.length - limited.length,
			limits: descriptor.limits
		};
	}

	private describeCapability(args: Record<string, unknown>): ToolOutcome {
		const id = String(args.id);
		const includeExamples = args.includeExamples === true || args.includeExamples === undefined;
		const cacheKey = `${id}:${includeExamples ? '1' : '0'}`;
		const cached = this.describeCache.get(cacheKey);
		if (cached !== undefined) return { ok: true, ...(cached as Record<string, unknown>) };
		const detail = this.registry.describe(id);
		if (!detail) {
			const descriptor = this.registry.capabilityDescriptor();
			const ids = Object.values(descriptor.kinds).flatMap((list) => list.map((entry) => entry.id));
			const suggestions = suggestIds(id, ids);
			return {
				ok: false,
				error: {
					code: 'AI_UNKNOWN_ID',
					message: `Capability "${id}" was not found.`,
					...(suggestions.length > 0
						? { hint: `Did you mean "${suggestions[0]}"?`, suggestions }
						: { hint: 'Call discover_capabilities to list ids.' })
				}
			};
		}
		const output: Record<string, unknown> = {
			id: detail.id,
			kind: detail.kind,
			title: detail.title,
			summary: detail.summary,
			tags: detail.tags,
			...(detail.jsonSchema !== undefined ? { jsonSchema: detail.jsonSchema } : {}),
			...(detail.docs !== undefined ? { docs: detail.docs } : {}),
			...(detail.animatablePaths !== undefined ? { animatablePaths: detail.animatablePaths } : {}),
			...(detail.constraints !== undefined ? { constraints: detail.constraints } : {}),
			...(includeExamples && detail.examples && detail.examples.length > 0
				? { examples: detail.examples.slice(0, 1) }
				: {})
		};
		this.describeCache.set(cacheKey, output);
		return { ok: true, ...output };
	}

	private searchExamples(args: Record<string, unknown>): ToolOutcome {
		const query = String(args.query);
		const module = typeof args.module === 'string' ? args.module : undefined;
		const limit = typeof args.limit === 'number' ? args.limit : 5;
		let examples = this.registry.listExamples(query);
		if (module !== undefined) examples = examples.filter((example) => example.module === module);
		const limited = examples.slice(0, limit);
		return {
			ok: true,
			examples: limited.map((example) => {
				const document = this.registry.getExample(example.id);
				return { ...example, ...(document?.document !== undefined ? { document: document.document } : {}) };
			}),
			total: examples.length,
			more: Math.max(0, examples.length - limited.length)
		};
	}

	private readScene(args: Record<string, unknown>): ToolOutcome {
		const include = args.include as string[] | undefined;
		const parts = new Set(
			include ?? ['tree', 'animations', 'params', 'interactions', 'simulations', 'settings']
		);
		const output: ToolOutcome = {
			ok: true,
			revision: this.document.revision,
			duration: round(this.runtime.duration),
			defaultLocale: this.document.defaultLocale
		};
		if (parts.has('settings')) output.settings = this.document.settings;
		if (parts.has('tree')) output.nodes = this.document.nodes.map(sceneTree);
		if (parts.has('animations')) {
			output.animations = this.document.animations;
			if ((this.document.timelineGroups ?? []).length > 0) {
				output.timelineGroups = this.document.timelineGroups;
			}
		}
		if (parts.has('params')) output.parameters = this.document.parameters;
		if (parts.has('interactions')) output.interactions = this.document.interactions;
		if (parts.has('simulations')) output.simulations = this.document.simulations;
		if (parts.has('issues')) {
			const validation = validateDocument(this.document, { registry: this.registry });
			const compact = compactIssues(validation.issues, 'warning', this.maxIssues);
			output.issues = compact.issues;
			output.issuesTruncated = compact.truncated;
		}
		return output;
	}

	private validateScene(): ToolOutcome {
		const validation = validateDocument(this.document, { registry: this.registry });
		const compact = compactIssues(validation.issues, 'warning', this.maxIssues);
		return {
			ok: validation.ok,
			revision: this.document.revision,
			issues: compact.issues,
			truncated: compact.truncated,
			stats: validation.stats
		};
	}

	private validateOps(ops: readonly unknown[]): Diagnostic[] {
		const issues: Diagnostic[] = [];
		ops.forEach((raw, index) => {
			if (!isRecord(raw)) {
				issues.push(
					createDiagnostic('PATCH_OP_INVALID', {
						path: `ops/${index}`,
						params: { id: `ops/${index}` },
						hint: 'Each op must be an object with an "op" field.'
					})
				);
				return;
			}
			const opName = raw.op;
			if (typeof opName !== 'string' || !(opName in OP_FIELDS)) {
				issues.push(
					createDiagnostic('PATCH_OP_INVALID', {
						path: `ops/${index}/op`,
						params: { id: String(opName) },
						hint: `Unknown op "${String(opName)}". Known ops: ${Object.keys(OP_FIELDS).join(', ')}.`
					})
				);
				return;
			}
			const allowed = new Set<string>(['op', ...OP_FIELDS[opName as ScenePatchOp['op']]]);
			for (const key of Object.keys(raw)) {
				if (allowed.has(key)) continue;
				issues.push(
					createDiagnostic('PATCH_OP_INVALID', {
						path: `ops/${index}/${key}`,
						params: { id: key },
						hint: `Unknown field "${key}" for op "${opName}".`
					})
				);
			}
		});
		return issues;
	}

	private async applyPatchOp(args: Record<string, unknown>): Promise<ToolOutcome> {
		const baseRevision = args.baseRevision as number;
		const ops = args.ops as unknown[];
		const minSeverity = (args.minSeverity as 'error' | 'warning' | undefined) ?? 'warning';
		const invalid = this.validateOps(ops);
		if (invalid.length > 0) return this.patchFailure(invalid, minSeverity);
		if (baseRevision !== this.document.revision) {
			const stale = createDiagnostic('PATCH_BASE_REVISION_STALE', {
				params: { base: baseRevision, current: this.document.revision },
				hint: `Revision is ${this.document.revision}, not ${baseRevision}. Call read_scene, then send the patch with the current revision.`
			});
			return {
				ok: false,
				revision: this.document.revision,
				currentRevision: this.document.revision,
				...compactIssues([stale], minSeverity, this.maxIssues)
			};
		}

		const result = applyPatch(
			this.document,
			{ baseRevision, ops: ops as ScenePatchOp[] } as ScenePatch,
			{ registry: this.registry }
		);
		if (!result.ok || !result.document) {
			const compact = compactIssues(result.issues, minSeverity, this.maxIssues);
			return { ok: false, revision: this.document.revision, ...compact };
		}

		let nextRuntime: SceneRuntime;
		try {
			nextRuntime = createSceneRuntime(result.document, {
				fonts: this.fonts,
				registry: this.registry
			});
		} catch (error) {
			const issues =
				error instanceof SceneCompileError
					? error.issues
					: [createDiagnostic('IR_SCHEMA', { params: { path: '(compile)' }, hint: String(error) })];
			const compact = compactIssues(issues, minSeverity, this.maxIssues);
			return { ok: false, revision: this.document.revision, ...compact };
		}

		const before = countNodes(this.document.nodes);
		const after = countNodes(result.document.nodes);
		const summary = {
			ops: ops.length,
			addedNodes: Math.max(0, after.nodes - before.nodes),
			removedNodes: Math.max(0, before.nodes - after.nodes),
			addedAnimations: Math.max(
				0,
				result.document.animations.length - this.document.animations.length
			)
		};
		this.document = result.document;
		this.runtime = nextRuntime;
		this.onEvent?.({ type: 'revision', revision: result.revision, summary });

		const compact = compactIssues(result.issues, minSeverity, this.maxIssues);
		return {
			ok: true,
			revision: result.revision,
			...(result.createdIds && Object.keys(result.createdIds).length > 0
				? { createdIds: result.createdIds }
				: {}),
			...compact,
			summary
		};
	}

	private patchFailure(
		issues: readonly Diagnostic[],
		minSeverity: 'error' | 'warning'
	): ToolOutcome {
		return {
			ok: false,
			revision: this.document.revision,
			currentRevision: this.document.revision,
			...compactIssues(issues, minSeverity, this.maxIssues)
		};
	}

	private evaluateAt(args: Record<string, unknown>): ToolOutcome {
		const time = args.time as number;
		const frame: FrameState = this.runtime.evaluate(time);
		const wanted = Array.isArray(args.nodes) ? new Set(args.nodes as string[]) : null;
		const matched = wanted
			? frame.items.filter((item) => wanted.has(item.nodeId) || wanted.has(item.key))
			: frame.items;
		const limited = matched.slice(0, MAX_OUTPUT_ITEMS);
		const items = limited.map((item) => {
			const world = decomposeWorld(item.world);
			const bounds = item.text ? textBounds(item.text) : geometryBounds(item.geometry);
			return roundDeep({
				key: item.key,
				nodeId: item.nodeId,
				space: item.space,
				world,
				visible: item.visible,
				opacity: item.opacity,
				bounds,
				...(item.text
					? {
							text: {
								width: item.text.layout.width,
								height: item.text.layout.height,
								lines: item.text.layout.lines.length
							}
						}
					: {})
			});
		});
		const simEntries = Object.entries(frame.sim);
		return roundDeep({
			ok: true,
			time: frame.time,
			revision: this.document.revision,
			camera: frame.camera,
			items,
			more: matched.length - limited.length,
			params: frame.params,
			...(simEntries.length > 0
				? { sim: simEntries.map(([id, snapshot]) => ({ id, ...(snapshot as object) })) }
				: {})
		}) as ToolOutcome;
	}

	private async renderPreview(args: Record<string, unknown>): Promise<ToolOutcome> {
		const time = args.time as number;
		if (!this.preview) {
			return {
				ok: false,
				error: {
					code: 'PREVIEW_FAILED',
					message: `Preview failed at time ${time}: no preview renderer is attached.`
				}
			};
		}
		const started = typeof performance !== 'undefined' ? performance.now() : 0;
		try {
			const rendered = await this.preview.render({
				runtime: this.runtime,
				revision: this.document.revision,
				time,
				...(typeof args.width === 'number' ? { width: args.width } : {}),
				...(typeof args.height === 'number' ? { height: args.height } : {}),
				...(typeof args.contentLocale === 'string' ? { contentLocale: args.contentLocale } : {})
			});
			const elapsed =
				rendered.ms ?? (typeof performance !== 'undefined' ? performance.now() - started : 0);
			this.previewHistory.push(rendered);
			const compact = compactIssues(rendered.issues, 'warning', this.maxIssues);
			return {
				ok: true,
				revision: this.document.revision,
				image: { ref: rendered.image.ref, mime: rendered.image.mime },
				...(rendered.stats !== undefined ? { stats: rendered.stats } : {}),
				...compact,
				ms: Math.round(elapsed)
			};
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			return {
				ok: false,
				error: {
					code: 'PREVIEW_FAILED',
					message: `Preview failed at time ${time}: ${detail}`,
					hint: 'The renderer stays on the last good revision.'
				}
			};
		}
	}
}

/** Names of the tools exposed to the model (re-export for tests). */
export const EIGHT_TOOL_NAMES: readonly ToolName[] = TOOL_DEFINITIONS.map(
	(tool) => tool.name as ToolName
);
