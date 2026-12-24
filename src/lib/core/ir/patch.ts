// Atomic patch engine for scene documents (docs section 6.12, IR-004).
//
// The engine lives in core/ir, so it may not import core/scene (which holds the
// full validation pipeline and needs core/expr). Full validation is injected
// through `PatchEnv.validate`; without it, only the Zod schema is checked.
//
// Rules:
// - The input document is never changed. Ops run on a working copy.
// - Any error returns ok=false, the base revision, and all diagnostics.
// - On success the result is validated; errors roll back the whole patch.
// - On success revision = baseRevision + 1.

import { createDiagnostic, type Diagnostic, type DiagnosticCode } from './diagnostics.ts';
import { LOCALE_CODE_PATTERN, SCENE_ID_PATTERN, type SceneId } from './ids.ts';
import { SceneDocumentSchema } from './schema.ts';
import type {
	AnimationSpec,
	GeometrySpec,
	InteractionSpec,
	ModuleRequirement,
	ParameterDef,
	SceneDocument,
	SceneMeta,
	SceneNode,
	SceneSettings,
	SimulationSpec,
	TextureRef,
	TimelineGroup
} from './types.ts';

export const MAX_PATCH_OPS = 64;
export const MAX_PATCH_NODES = 2000;
export const MAX_PATCH_ANIMATIONS = 200;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Node input for addNode. With `auto: true`, the id is generated. */
export type SceneNodeInput = Omit<SceneNode, 'id'> & { id?: SceneId; auto?: boolean };

export type ScenePatchOp =
	| { op: 'addNode'; parent?: SceneId; index?: number; node: SceneNodeInput }
	| { op: 'removeNode'; id: SceneId }
	| { op: 'replaceNode'; id: SceneId; node: SceneNode }
	| { op: 'setProperty'; id: SceneId; path: string; value: unknown }
	| { op: 'unsetProperty'; id: SceneId; path: string }
	| { op: 'reparent'; id: SceneId; parent?: SceneId; index?: number }
	| { op: 'addAnimation'; animation: AnimationSpec }
	| { op: 'updateAnimation'; id: SceneId; patch: Partial<Omit<AnimationSpec, 'id'>> }
	| { op: 'removeAnimation'; id: SceneId }
	| { op: 'addSimulation'; simulation: SimulationSpec }
	| { op: 'updateSimulation'; id: SceneId; patch: Partial<Omit<SimulationSpec, 'id'>> }
	| { op: 'removeSimulation'; id: SceneId }
	| {
			op: 'setParameter';
			id: SceneId;
			patch: Partial<DistributiveOmit<ParameterDef, 'id'>>;
	  }
	| { op: 'addParameter'; parameter: ParameterDef }
	| { op: 'removeParameter'; id: SceneId }
	| { op: 'addInteraction'; interaction: InteractionSpec }
	| { op: 'updateInteraction'; id: SceneId; patch: Partial<Omit<InteractionSpec, 'id'>> }
	| { op: 'removeInteraction'; id: SceneId }
	| { op: 'setDefinition'; id: SceneId; geometry?: GeometrySpec; texture?: TextureRef }
	| { op: 'removeDefinition'; id: SceneId }
	| { op: 'setDefaultLocale'; locale: string }
	| { op: 'setMeta'; patch: Partial<SceneMeta> }
	| { op: 'setSettings'; patch: Partial<SceneSettings> }
	| { op: 'setModules'; modules: ModuleRequirement[] };

export interface ScenePatch {
	baseRevision: number;
	ops: ScenePatchOp[];
}

export interface PatchResult {
	ok: boolean;
	/** The original revision when ok=false; baseRevision + 1 when ok=true. */
	revision: number;
	document?: SceneDocument;
	/** Generated IDs keyed by op path, e.g. { "nodes.0": "n_vec_a" }. */
	createdIds?: Record<string, SceneId>;
	issues: Diagnostic[];
}

export interface PatchValidationResult {
	ok: boolean;
	issues: readonly Diagnostic[];
}

export interface PatchEnv {
	/** Passed through to the injected validator; not used by the engine itself. */
	registry?: unknown;
	/**
	 * Full document validator (for example validateDocument from core/scene).
	 * When omitted, the engine checks the Zod schema only.
	 */
	validate?: (doc: SceneDocument) => PatchValidationResult;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

interface IssueFields {
	path?: string;
	nodeId?: string;
	animationId?: string;
	params?: Record<string, string | number>;
	hint?: string;
}

function makeIssue(code: DiagnosticCode, fields: IssueFields = {}): Diagnostic {
	return createDiagnostic(code, {
		...(fields.path !== undefined ? { path: fields.path } : {}),
		...(fields.nodeId !== undefined ? { nodeId: fields.nodeId } : {}),
		...(fields.animationId !== undefined ? { animationId: fields.animationId } : {}),
		...(fields.hint !== undefined ? { hint: fields.hint } : {}),
		params: fields.params ?? {}
	});
}

/** Deterministic issue order: path, then code. */
function sortIssues(issues: readonly Diagnostic[]): Diagnostic[] {
	return [...issues].sort((a, b) => {
		const pathA = a.path ?? '';
		const pathB = b.path ?? '';
		if (pathA !== pathB) return pathA < pathB ? -1 : 1;
		if (a.code !== b.code) return a.code < b.code ? -1 : 1;
		return 0;
	});
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isIndex(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function cloneValue<T>(value: T): T {
	if (value === null || typeof value !== 'object') return value;
	return structuredClone(value);
}

function formatIssuePath(path: readonly PropertyKey[]): string {
	return path.map((part) => String(part)).join('/');
}

function schemaIssues(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Diagnostic[] {
	return issues.map((issue) => {
		const path = formatIssuePath(issue.path);
		return makeIssue('IR_SCHEMA', {
			...(path ? { path } : {}),
			params: { path: path || '(document)' },
			hint: issue.message
		});
	});
}

function invalidOp(index: number, detail: string, issues: Diagnostic[], path = `ops/${index}`): void {
	issues.push(
		makeIssue('PATCH_OP_INVALID', {
			path,
			params: { index, detail },
			hint: detail
		})
	);
}

function missingTarget(index: number, id: string, issues: Diagnostic[]): void {
	issues.push(
		makeIssue('PATCH_TARGET_MISSING', {
			path: `ops/${index}`,
			params: { index, id },
			hint: `No item has the id "${id}".`
		})
	);
}

function allowKeys(
	op: Record<string, unknown>,
	allowed: readonly string[],
	index: number,
	issues: Diagnostic[]
): boolean {
	for (const key of Object.keys(op)) {
		if (key !== 'op' && !allowed.includes(key)) {
			invalidOp(index, `unknown field "${key}"`, issues);
			return false;
		}
	}
	return true;
}

// ---------------------------------------------------------------------------
// ID generation and document scanning
// ---------------------------------------------------------------------------

function slugify(source: string): string {
	let text = source
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '');
	if (!text) text = 'node';
	if (text.length > 40) text = text.slice(0, 40).replace(/_+$/g, '');
	return text;
}

/** Generated ids look like "n_vec_a"; collisions get a numeric suffix ("n_vec_a_2"). */
function generateId(source: string, used: ReadonlySet<string>): string {
	const base = `n_${slugify(source)}`;
	if (!used.has(base)) return base;
	for (let n = 2; ; n++) {
		const candidate = `${base}_${n}`;
		if (!used.has(candidate)) return candidate;
	}
}

function collectSubtreeIds(node: SceneNode, out: string[] = []): string[] {
	out.push(node.id);
	if (Array.isArray(node.children)) {
		for (const child of node.children) collectSubtreeIds(child, out);
	}
	return out;
}

function countNodes(nodes: readonly SceneNode[]): number {
	let total = 0;
	const stack: SceneNode[] = [...nodes];
	while (stack.length > 0) {
		const node = stack.pop();
		if (!node) continue;
		total++;
		if (Array.isArray(node.children)) stack.push(...node.children);
	}
	return total;
}

function collectDocumentIds(doc: SceneDocument): Set<string> {
	const ids = new Set<string>();
	const walk = (nodes: readonly SceneNode[]): void => {
		for (const node of nodes) {
			ids.add(node.id);
			if (Array.isArray(node.children)) walk(node.children);
		}
	};
	walk(doc.nodes);
	doc.animations.forEach((item) => ids.add(item.id));
	doc.simulations.forEach((item) => ids.add(item.id));
	doc.parameters.forEach((item) => ids.add(item.id));
	doc.interactions.forEach((item) => ids.add(item.id));
	doc.assets.forEach((item) => ids.add(item.id));
	(doc.timelineGroups ?? []).forEach((item) => ids.add(item.id));
	Object.keys(doc.definitions.geometries ?? {}).forEach((key) => ids.add(key));
	Object.keys(doc.definitions.textures ?? {}).forEach((key) => ids.add(key));
	return ids;
}

interface NodeLocation {
	node: SceneNode;
	list: SceneNode[];
	index: number;
	parent?: SceneNode;
}

function findNodeLocation(nodes: SceneNode[], id: string, parent?: SceneNode): NodeLocation | undefined {
	for (let i = 0; i < nodes.length; i++) {
		const node = nodes[i];
		if (!node) continue;
		if (node.id === id) {
			return parent ? { node, list: nodes, index: i, parent } : { node, list: nodes, index: i };
		}
		if (Array.isArray(node.children)) {
			const found = findNodeLocation(node.children, id, node);
			if (found) return found;
		}
	}
	return undefined;
}

function registerNewNodeIds(
	root: SceneNode,
	existing: Set<string>,
	index: number,
	issues: Diagnostic[],
	skipRootId: boolean
): boolean {
	let ok = true;
	const visit = (node: SceneNode, isRoot: boolean): void => {
		if (!(isRoot && skipRootId)) {
			const id: unknown = node.id;
			if (typeof id !== 'string' || !SCENE_ID_PATTERN.test(id)) {
				issues.push(
					makeIssue('IR_ID_INVALID', {
						path: `ops/${index}`,
						params: { id: String(id) },
						hint: 'IDs start with a lowercase letter and use letters, digits, "_" or "-".'
					})
				);
				ok = false;
			} else if (existing.has(id)) {
				issues.push(
					makeIssue('IR_ID_DUPLICATE', {
						path: `ops/${index}`,
						params: { id },
						hint: `The id "${id}" is already used.`
					})
				);
				ok = false;
			} else {
				existing.add(id);
			}
		}
		if (Array.isArray(node.children)) {
			for (const child of node.children) visit(child, false);
		}
	};
	visit(root, true);
	return ok;
}

/** Drop timeline group children that no longer exist; drop empty groups. */
function pruneTimelineGroups(doc: SceneDocument): void {
	if (!doc.timelineGroups) return;
	let changed = true;
	while (changed) {
		changed = false;
		const groups = doc.timelineGroups;
		const animationIds = new Set(doc.animations.map((item) => item.id));
		const groupIds = new Set(groups.map((item) => item.id));
		const kept: TimelineGroup[] = [];
		for (const group of groups) {
			const children = group.children.filter(
				(child) => animationIds.has(child) || groupIds.has(child)
			);
			if (children.length === 0) {
				changed = true;
				continue;
			}
			if (children.length !== group.children.length) {
				changed = true;
				kept.push({ ...group, children });
			} else {
				kept.push(group);
			}
		}
		if (kept.length !== groups.length) changed = true;
		doc.timelineGroups = kept;
	}
}

// ---------------------------------------------------------------------------
// Property paths
// ---------------------------------------------------------------------------

function setAtPath(node: SceneNode, path: string, value: unknown): string | null {
	const parts = path.split('.');
	if (parts.length === 0 || parts.some((part) => part.length === 0)) {
		return `invalid property path "${path}"`;
	}
	if (parts[0] === 'id') return 'the node id cannot be changed';
	let current: unknown = node;
	for (let i = 0; i < parts.length - 1; i++) {
		const key = parts[i]!;
		const at = `"${parts.slice(0, i + 1).join('.')}"`;
		if (Array.isArray(current)) {
			const index = Number(key);
			if (!isIndex(index) || index >= current.length) return `${at} is not a valid index`;
			current = current[index];
		} else if (isRecord(current)) {
			const next = current[key];
			if (next === undefined) {
				const created: Record<string, unknown> = {};
				current[key] = created;
				current = created;
			} else if (next === null || typeof next !== 'object') {
				return `${at} is not an object`;
			} else {
				current = next;
			}
		} else {
			return `${at} is not an object`;
		}
	}
	const last = parts[parts.length - 1]!;
	if (Array.isArray(current)) {
		const index = Number(last);
		if (!isIndex(index) || index > current.length) return `"${path}" is not a valid index`;
		current[index] = cloneValue(value);
	} else if (isRecord(current)) {
		current[last] = cloneValue(value);
	} else {
		return `"${path}" is not inside an object`;
	}
	return null;
}

function unsetAtPath(node: SceneNode, path: string): string | null {
	const parts = path.split('.');
	if (parts.length === 0 || parts.some((part) => part.length === 0)) {
		return `invalid property path "${path}"`;
	}
	if (parts[0] === 'id') return 'the node id cannot be changed';
	let current: unknown = node;
	for (let i = 0; i < parts.length - 1; i++) {
		const key = parts[i]!;
		if (Array.isArray(current)) {
			const index = Number(key);
			if (!isIndex(index) || index >= current.length) {
				return `property path "${path}" was not found`;
			}
			current = current[index];
		} else if (isRecord(current)) {
			const next = current[key];
			if (next === undefined) return `property path "${path}" was not found`;
			current = next;
		} else {
			return `property path "${path}" was not found`;
		}
	}
	const last = parts[parts.length - 1]!;
	if (Array.isArray(current)) {
		const index = Number(last);
		if (!isIndex(index) || index >= current.length) {
			return `property path "${path}" was not found`;
		}
		current.splice(index, 1);
		return null;
	}
	if (isRecord(current)) {
		if (!(last in current)) return `property path "${path}" was not found`;
		delete current[last];
		return null;
	}
	return `property path "${path}" was not found`;
}

function applyPartialPatch(
	target: Record<string, unknown>,
	patch: unknown,
	index: number,
	issues: Diagnostic[],
	label: string
): boolean {
	if (!isRecord(patch)) {
		invalidOp(index, `the ${label} patch must be an object`, issues);
		return false;
	}
	if ('id' in patch) {
		invalidOp(index, `the ${label} id cannot be changed`, issues);
		return false;
	}
	for (const [key, value] of Object.entries(patch)) {
		target[key] = cloneValue(value);
	}
	return true;
}

// ---------------------------------------------------------------------------
// Patch entry point
// ---------------------------------------------------------------------------

export function applyPatch(doc: SceneDocument, patch: ScenePatch, env: PatchEnv = {}): PatchResult {
	const baseRevision =
		isRecord(doc) && typeof doc.revision === 'number' && Number.isInteger(doc.revision)
			? doc.revision
			: 0;

	const fail = (issues: readonly Diagnostic[]): PatchResult => ({
		ok: false,
		revision: baseRevision,
		issues: sortIssues(issues)
	});

	// The base document must be valid before ops can run on it.
	const parsedBase = SceneDocumentSchema.safeParse(doc);
	if (!parsedBase.success) {
		return fail(schemaIssues(parsedBase.error.issues));
	}

	// --- Stage 1: patch syntax and limits ---------------------------------
	const issues: Diagnostic[] = [];
	if (!isRecord(patch)) {
		issues.push(
			makeIssue('PATCH_OP_INVALID', {
				params: { index: -1, detail: 'the patch must be an object' },
				hint: 'Send { baseRevision, ops }.'
			})
		);
		return fail(issues);
	}
	if (
		typeof patch.baseRevision !== 'number' ||
		!Number.isInteger(patch.baseRevision) ||
		patch.baseRevision < 0
	) {
		issues.push(
			makeIssue('PATCH_OP_INVALID', {
				path: 'baseRevision',
				params: { index: -1, detail: 'baseRevision must be a non-negative integer' },
				hint: 'baseRevision must be a non-negative integer.'
			})
		);
		return fail(issues);
	}
	if (!Array.isArray(patch.ops)) {
		issues.push(
			makeIssue('PATCH_OP_INVALID', {
				path: 'ops',
				params: { index: -1, detail: 'ops must be an array' },
				hint: 'ops must be an array.'
			})
		);
		return fail(issues);
	}
	if (patch.ops.length > MAX_PATCH_OPS) {
		issues.push(
			makeIssue('PATCH_LIMIT_EXCEEDED', {
				path: 'ops',
				params: { count: patch.ops.length, limit: MAX_PATCH_OPS },
				hint: `Split the work into patches with at most ${MAX_PATCH_OPS} operations.`
			})
		);
		return fail(issues);
	}

	// --- Stage 2: revision -------------------------------------------------
	if (patch.baseRevision !== parsedBase.data.revision) {
		issues.push(
			makeIssue('PATCH_BASE_REVISION_STALE', {
				path: 'baseRevision',
				params: { expected: patch.baseRevision, actual: parsedBase.data.revision },
				hint: `Read the scene again; the current revision is ${parsedBase.data.revision}.`
			})
		);
		return fail(issues);
	}

	// --- Apply ops on a working copy --------------------------------------
	const working = structuredClone(parsedBase.data) as SceneDocument;
	const createdIds: Record<string, SceneId> = {};

	const ops = patch.ops as unknown[];
	for (let index = 0; index < ops.length; index++) {
		const raw = ops[index];
		if (!isRecord(raw)) {
			invalidOp(index, 'operation must be an object', issues);
			continue;
		}
		const opName = raw.op;
		if (typeof opName !== 'string') {
			invalidOp(index, 'operation name "op" must be a string', issues);
			continue;
		}
		try {
			applyOp(raw, opName, index, working, issues, createdIds);
		} catch {
			invalidOp(index, 'operation could not be applied', issues);
		}
	}

	if (issues.some((issue) => issue.severity === 'error')) {
		return fail(issues);
	}

	// --- Limits after the ops ---------------------------------------------
	const nodeCount = countNodes(working.nodes);
	if (nodeCount > MAX_PATCH_NODES) {
		issues.push(
			makeIssue('PATCH_LIMIT_EXCEEDED', {
				path: 'nodes',
				params: { count: nodeCount, limit: MAX_PATCH_NODES },
				hint: `The scene has ${nodeCount} nodes; the limit is ${MAX_PATCH_NODES}.`
			})
		);
	}
	if (working.animations.length > MAX_PATCH_ANIMATIONS) {
		issues.push(
			makeIssue('PATCH_LIMIT_EXCEEDED', {
				path: 'animations',
				params: { count: working.animations.length, limit: MAX_PATCH_ANIMATIONS },
				hint: `The scene has ${working.animations.length} animations; the limit is ${MAX_PATCH_ANIMATIONS}.`
			})
		);
	}
	if (issues.some((issue) => issue.severity === 'error')) {
		return fail(issues);
	}

	// --- Validate the resulting document ----------------------------------
	let validationIssues: readonly Diagnostic[] = [];
	if (env.validate) {
		const result = env.validate(working);
		if (!result.ok) return fail([...issues, ...result.issues]);
		validationIssues = result.issues;
	} else {
		const parsed = SceneDocumentSchema.safeParse(working);
		if (!parsed.success) return fail([...issues, ...schemaIssues(parsed.error.issues)]);
	}

	const revision = parsedBase.data.revision + 1;
	const document: SceneDocument = { ...working, revision };
	const result: PatchResult = {
		ok: true,
		revision,
		document,
		issues: sortIssues([...issues, ...validationIssues])
	};
	if (Object.keys(createdIds).length > 0) result.createdIds = createdIds;
	return result;
}

function applyOp(
	raw: Record<string, unknown>,
	opName: string,
	index: number,
	working: SceneDocument,
	issues: Diagnostic[],
	createdIds: Record<string, SceneId>
): void {
	switch (opName) {
		case 'addNode': {
			if (!allowKeys(raw, ['parent', 'index', 'node'], index, issues)) return;
			if (raw.parent !== undefined && typeof raw.parent !== 'string') {
				invalidOp(index, '"parent" must be a string', issues);
				return;
			}
			if (raw.index !== undefined && !isIndex(raw.index)) {
				invalidOp(index, '"index" must be a non-negative integer', issues);
				return;
			}
			if (!isRecord(raw.node)) {
				invalidOp(index, '"node" must be an object', issues);
				return;
			}
			const rawNode = raw.node;
			if (typeof rawNode.type !== 'string' || rawNode.type.length === 0) {
				invalidOp(index, '"node.type" must be a string', issues);
				return;
			}
			if (rawNode.auto !== undefined && typeof rawNode.auto !== 'boolean') {
				invalidOp(index, '"node.auto" must be a boolean', issues);
				return;
			}
			let nodeClone: Record<string, unknown>;
			try {
				nodeClone = structuredClone(rawNode) as Record<string, unknown>;
			} catch {
				invalidOp(index, '"node" is not valid JSON data', issues);
				return;
			}
			delete nodeClone.auto;
			const existing = collectDocumentIds(working);
			let generated = false;
			if (rawNode.auto === true) {
				const hint =
					typeof nodeClone.id === 'string' && nodeClone.id.length > 0 && nodeClone.id !== 'auto'
						? nodeClone.id
						: (rawNode.type.split('.').pop() ?? 'node');
				const id = generateId(hint, existing);
				nodeClone.id = id;
				existing.add(id);
				createdIds[`nodes.${index}`] = id;
				generated = true;
			} else if (typeof nodeClone.id !== 'string') {
				invalidOp(index, '"node.id" must be a string', issues);
				return;
			}
			if (nodeClone.children !== undefined && !Array.isArray(nodeClone.children)) {
				invalidOp(index, '"node.children" must be an array', issues);
				return;
			}
			const node = nodeClone as unknown as SceneNode;
			if (!registerNewNodeIds(node, existing, index, issues, generated)) return;

			let destination: SceneNode[];
			if (typeof raw.parent === 'string') {
				const parentLocation = findNodeLocation(working.nodes, raw.parent);
				if (!parentLocation) {
					missingTarget(index, raw.parent, issues);
					return;
				}
				if (parentLocation.node.children === undefined) parentLocation.node.children = [];
				destination = parentLocation.node.children;
			} else {
				destination = working.nodes;
			}
			const at = raw.index === undefined ? destination.length : raw.index;
			if (at > destination.length) {
				invalidOp(index, 'index out of range', issues);
				return;
			}
			destination.splice(at, 0, node);
			return;
		}

		case 'removeNode': {
			if (!allowKeys(raw, ['id'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const location = findNodeLocation(working.nodes, raw.id);
			if (!location) {
				missingTarget(index, raw.id, issues);
				return;
			}
			location.list.splice(location.index, 1);
			const removedNodeIds = collectSubtreeIds(location.node);
			const removedSet = new Set(removedNodeIds);
			const childIds = removedNodeIds.slice(1);

			const removedAnimations: string[] = [];
			working.animations = working.animations.filter((animation) => {
				if (removedSet.has(animation.target)) {
					removedAnimations.push(animation.id);
					return false;
				}
				return true;
			});
			const removedInteractions: string[] = [];
			working.interactions = working.interactions.filter((interaction) => {
				const referencesRemoved =
					(interaction.target !== undefined && removedSet.has(interaction.target)) ||
					(interaction.actions ?? []).some(
						(action) => action.action === 'toggleVisibility' && removedSet.has(action.node)
					);
				if (referencesRemoved) {
					removedInteractions.push(interaction.id);
					return false;
				}
				return true;
			});
			if (removedAnimations.length > 0) pruneTimelineGroups(working);

			const parts: string[] = [];
			for (const id of childIds) parts.push(`node ${id}`);
			for (const id of removedAnimations) parts.push(`animation ${id}`);
			for (const id of removedInteractions) parts.push(`interaction ${id}`);
			if (parts.length > 0) {
				issues.push(
					makeIssue('PATCH_CASCADE_REMOVED', {
						path: `ops/${index}`,
						nodeId: raw.id,
						params: { id: raw.id, items: parts.join(', ') }
					})
				);
			}
			return;
		}

		case 'replaceNode': {
			if (!allowKeys(raw, ['id', 'node'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			if (!isRecord(raw.node)) {
				invalidOp(index, '"node" must be an object', issues);
				return;
			}
			if (raw.node.auto !== undefined) {
				invalidOp(index, '"node.auto" is not allowed in replaceNode', issues);
				return;
			}
			if (typeof raw.node.id === 'string' && raw.node.id !== raw.id) {
				invalidOp(index, 'replaceNode cannot change the node id', issues);
				return;
			}
			if (typeof raw.node.type !== 'string' || raw.node.type.length === 0) {
				invalidOp(index, '"node.type" must be a string', issues);
				return;
			}
			const location = findNodeLocation(working.nodes, raw.id);
			if (!location) {
				missingTarget(index, raw.id, issues);
				return;
			}
			let nodeClone: Record<string, unknown>;
			try {
				nodeClone = structuredClone(raw.node) as Record<string, unknown>;
			} catch {
				invalidOp(index, '"node" is not valid JSON data', issues);
				return;
			}
			nodeClone.id = raw.id;
			if (nodeClone.children !== undefined && !Array.isArray(nodeClone.children)) {
				invalidOp(index, '"node.children" must be an array', issues);
				return;
			}
			const existing = collectDocumentIds(working);
			for (const id of collectSubtreeIds(location.node)) existing.delete(id);
			existing.add(raw.id);
			const node = nodeClone as unknown as SceneNode;
			if (!registerNewNodeIds(node, existing, index, issues, true)) return;
			location.list[location.index] = node;
			return;
		}

		case 'setProperty': {
			if (!allowKeys(raw, ['id', 'path', 'value'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			if (typeof raw.path !== 'string' || raw.path.length === 0) {
				invalidOp(index, '"path" must be a non-empty string', issues);
				return;
			}
			if (!Object.prototype.hasOwnProperty.call(raw, 'value')) {
				invalidOp(index, '"value" is required', issues);
				return;
			}
			const location = findNodeLocation(working.nodes, raw.id);
			if (!location) {
				missingTarget(index, raw.id, issues);
				return;
			}
			const error = setAtPath(location.node, raw.path, raw.value);
			if (error) invalidOp(index, error, issues);
			return;
		}

		case 'unsetProperty': {
			if (!allowKeys(raw, ['id', 'path'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			if (typeof raw.path !== 'string' || raw.path.length === 0) {
				invalidOp(index, '"path" must be a non-empty string', issues);
				return;
			}
			const location = findNodeLocation(working.nodes, raw.id);
			if (!location) {
				missingTarget(index, raw.id, issues);
				return;
			}
			const error = unsetAtPath(location.node, raw.path);
			if (error) invalidOp(index, error, issues);
			return;
		}

		case 'reparent': {
			if (!allowKeys(raw, ['id', 'parent', 'index'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			if (raw.parent !== undefined && typeof raw.parent !== 'string') {
				invalidOp(index, '"parent" must be a string', issues);
				return;
			}
			if (raw.index !== undefined && !isIndex(raw.index)) {
				invalidOp(index, '"index" must be a non-negative integer', issues);
				return;
			}
			const location = findNodeLocation(working.nodes, raw.id);
			if (!location) {
				missingTarget(index, raw.id, issues);
				return;
			}
			if (typeof raw.parent === 'string') {
				if (raw.parent === raw.id) {
					invalidOp(index, 'cannot reparent a node into itself', issues);
					return;
				}
				if (collectSubtreeIds(location.node).includes(raw.parent)) {
					invalidOp(index, 'cannot reparent a node into its own subtree', issues);
					return;
				}
				const parentLocation = findNodeLocation(working.nodes, raw.parent);
				if (!parentLocation) {
					missingTarget(index, raw.parent, issues);
					return;
				}
				location.list.splice(location.index, 1);
				if (parentLocation.node.children === undefined) parentLocation.node.children = [];
				const destination = parentLocation.node.children;
				const at = raw.index === undefined ? destination.length : raw.index;
				if (at > destination.length) {
					invalidOp(index, 'index out of range', issues);
					return;
				}
				destination.splice(at, 0, location.node);
			} else {
				location.list.splice(location.index, 1);
				const at = raw.index === undefined ? working.nodes.length : raw.index;
				if (at > working.nodes.length) {
					invalidOp(index, 'index out of range', issues);
					return;
				}
				working.nodes.splice(at, 0, location.node);
			}
			return;
		}

		case 'addAnimation': {
			if (!allowKeys(raw, ['animation'], index, issues)) return;
			if (!isRecord(raw.animation)) {
				invalidOp(index, '"animation" must be an object', issues);
				return;
			}
			const id = raw.animation.id;
			if (typeof id !== 'string') {
				invalidOp(index, '"animation.id" must be a string', issues);
				return;
			}
			if (!SCENE_ID_PATTERN.test(id)) {
				issues.push(
					makeIssue('IR_ID_INVALID', { path: `ops/${index}`, params: { id } })
				);
				return;
			}
			if (collectDocumentIds(working).has(id)) {
				issues.push(
					makeIssue('IR_ID_DUPLICATE', {
						path: `ops/${index}`,
						params: { id },
						hint: `The id "${id}" is already used.`
					})
				);
				return;
			}
			working.animations.push(cloneValue(raw.animation) as unknown as AnimationSpec);
			return;
		}

		case 'updateAnimation': {
			if (!allowKeys(raw, ['id', 'patch'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const at = working.animations.findIndex((item) => item.id === raw.id);
			if (at < 0) {
				missingTarget(index, raw.id, issues);
				return;
			}
			const target = working.animations[at] as unknown as Record<string, unknown>;
			applyPartialPatch(target, raw.patch, index, issues, 'animation');
			return;
		}

		case 'removeAnimation': {
			if (!allowKeys(raw, ['id'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const at = working.animations.findIndex((item) => item.id === raw.id);
			if (at < 0) {
				missingTarget(index, raw.id, issues);
				return;
			}
			working.animations.splice(at, 1);
			pruneTimelineGroups(working);
			return;
		}

		case 'addSimulation': {
			if (!allowKeys(raw, ['simulation'], index, issues)) return;
			if (!isRecord(raw.simulation)) {
				invalidOp(index, '"simulation" must be an object', issues);
				return;
			}
			const id = raw.simulation.id;
			if (typeof id !== 'string') {
				invalidOp(index, '"simulation.id" must be a string', issues);
				return;
			}
			if (!SCENE_ID_PATTERN.test(id)) {
				issues.push(makeIssue('IR_ID_INVALID', { path: `ops/${index}`, params: { id } }));
				return;
			}
			if (collectDocumentIds(working).has(id)) {
				issues.push(
					makeIssue('IR_ID_DUPLICATE', {
						path: `ops/${index}`,
						params: { id },
						hint: `The id "${id}" is already used.`
					})
				);
				return;
			}
			working.simulations.push(cloneValue(raw.simulation) as unknown as SimulationSpec);
			return;
		}

		case 'updateSimulation': {
			if (!allowKeys(raw, ['id', 'patch'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const at = working.simulations.findIndex((item) => item.id === raw.id);
			if (at < 0) {
				missingTarget(index, raw.id, issues);
				return;
			}
			const target = working.simulations[at] as unknown as Record<string, unknown>;
			applyPartialPatch(target, raw.patch, index, issues, 'simulation');
			return;
		}

		case 'removeSimulation': {
			if (!allowKeys(raw, ['id'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const at = working.simulations.findIndex((item) => item.id === raw.id);
			if (at < 0) {
				missingTarget(index, raw.id, issues);
				return;
			}
			working.simulations.splice(at, 1);
			return;
		}

		case 'setParameter': {
			if (!allowKeys(raw, ['id', 'patch'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const at = working.parameters.findIndex((item) => item.id === raw.id);
			if (at < 0) {
				missingTarget(index, raw.id, issues);
				return;
			}
			const target = working.parameters[at] as unknown as Record<string, unknown>;
			applyPartialPatch(target, raw.patch, index, issues, 'parameter');
			return;
		}

		case 'addParameter': {
			if (!allowKeys(raw, ['parameter'], index, issues)) return;
			if (!isRecord(raw.parameter)) {
				invalidOp(index, '"parameter" must be an object', issues);
				return;
			}
			const id = raw.parameter.id;
			if (typeof id !== 'string') {
				invalidOp(index, '"parameter.id" must be a string', issues);
				return;
			}
			if (!SCENE_ID_PATTERN.test(id)) {
				issues.push(makeIssue('IR_ID_INVALID', { path: `ops/${index}`, params: { id } }));
				return;
			}
			if (collectDocumentIds(working).has(id)) {
				issues.push(
					makeIssue('IR_ID_DUPLICATE', {
						path: `ops/${index}`,
						params: { id },
						hint: `The id "${id}" is already used.`
					})
				);
				return;
			}
			working.parameters.push(cloneValue(raw.parameter) as unknown as ParameterDef);
			return;
		}

		case 'removeParameter': {
			if (!allowKeys(raw, ['id'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const at = working.parameters.findIndex((item) => item.id === raw.id);
			if (at < 0) {
				missingTarget(index, raw.id, issues);
				return;
			}
			working.parameters.splice(at, 1);
			return;
		}

		case 'addInteraction': {
			if (!allowKeys(raw, ['interaction'], index, issues)) return;
			if (!isRecord(raw.interaction)) {
				invalidOp(index, '"interaction" must be an object', issues);
				return;
			}
			const id = raw.interaction.id;
			if (typeof id !== 'string') {
				invalidOp(index, '"interaction.id" must be a string', issues);
				return;
			}
			if (!SCENE_ID_PATTERN.test(id)) {
				issues.push(makeIssue('IR_ID_INVALID', { path: `ops/${index}`, params: { id } }));
				return;
			}
			if (collectDocumentIds(working).has(id)) {
				issues.push(
					makeIssue('IR_ID_DUPLICATE', {
						path: `ops/${index}`,
						params: { id },
						hint: `The id "${id}" is already used.`
					})
				);
				return;
			}
			working.interactions.push(cloneValue(raw.interaction) as unknown as InteractionSpec);
			return;
		}

		case 'updateInteraction': {
			if (!allowKeys(raw, ['id', 'patch'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const at = working.interactions.findIndex((item) => item.id === raw.id);
			if (at < 0) {
				missingTarget(index, raw.id, issues);
				return;
			}
			const target = working.interactions[at] as unknown as Record<string, unknown>;
			applyPartialPatch(target, raw.patch, index, issues, 'interaction');
			return;
		}

		case 'removeInteraction': {
			if (!allowKeys(raw, ['id'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const at = working.interactions.findIndex((item) => item.id === raw.id);
			if (at < 0) {
				missingTarget(index, raw.id, issues);
				return;
			}
			working.interactions.splice(at, 1);
			return;
		}

		case 'setDefinition': {
			if (!allowKeys(raw, ['id', 'geometry', 'texture'], index, issues)) return;
			if (typeof raw.id !== 'string' || raw.id.length === 0) {
				invalidOp(index, '"id" must be a non-empty string', issues);
				return;
			}
			if (!SCENE_ID_PATTERN.test(raw.id)) {
				issues.push(makeIssue('IR_ID_INVALID', { path: `ops/${index}`, params: { id: raw.id } }));
				return;
			}
			const hasGeometry = raw.geometry !== undefined;
			const hasTexture = raw.texture !== undefined;
			if (hasGeometry === hasTexture) {
				invalidOp(index, 'setDefinition needs exactly one of geometry or texture', issues);
				return;
			}
			const existing = collectDocumentIds(working);
			// Replacing the same definition key is allowed.
			for (const key of Object.keys(working.definitions.geometries ?? {})) existing.delete(key);
			for (const key of Object.keys(working.definitions.textures ?? {})) existing.delete(key);
			if (existing.has(raw.id)) {
				issues.push(
					makeIssue('IR_ID_DUPLICATE', {
						path: `ops/${index}`,
						params: { id: raw.id },
						hint: `The id "${raw.id}" is already used.`
					})
				);
				return;
			}
			if (hasGeometry) {
				if (!isRecord(raw.geometry)) {
					invalidOp(index, '"geometry" must be an object', issues);
					return;
				}
				if (working.definitions.geometries === undefined) working.definitions.geometries = {};
				working.definitions.geometries[raw.id] = cloneValue(raw.geometry) as unknown as GeometrySpec;
			} else {
				if (!isRecord(raw.texture)) {
					invalidOp(index, '"texture" must be an object', issues);
					return;
				}
				if (working.definitions.textures === undefined) working.definitions.textures = {};
				working.definitions.textures[raw.id] = cloneValue(raw.texture) as unknown as TextureRef;
			}
			return;
		}

		case 'removeDefinition': {
			if (!allowKeys(raw, ['id'], index, issues)) return;
			if (typeof raw.id !== 'string') {
				invalidOp(index, '"id" must be a string', issues);
				return;
			}
			const geometries = working.definitions.geometries;
			if (geometries && raw.id in geometries) {
				delete geometries[raw.id];
				if (Object.keys(geometries).length === 0) delete working.definitions.geometries;
				return;
			}
			const textures = working.definitions.textures;
			if (textures && raw.id in textures) {
				delete textures[raw.id];
				if (Object.keys(textures).length === 0) delete working.definitions.textures;
				return;
			}
			missingTarget(index, raw.id, issues);
			return;
		}

		case 'setDefaultLocale': {
			if (!allowKeys(raw, ['locale'], index, issues)) return;
			if (typeof raw.locale !== 'string' || !LOCALE_CODE_PATTERN.test(raw.locale)) {
				invalidOp(index, '"locale" must be a locale code such as "en" or "fa"', issues);
				return;
			}
			working.defaultLocale = raw.locale;
			return;
		}

		case 'setMeta': {
			if (!allowKeys(raw, ['patch'], index, issues)) return;
			if (!isRecord(raw.patch)) {
				invalidOp(index, '"patch" must be an object', issues);
				return;
			}
			const target = working.meta as unknown as Record<string, unknown>;
			for (const [key, value] of Object.entries(raw.patch)) target[key] = cloneValue(value);
			return;
		}

		case 'setSettings': {
			if (!allowKeys(raw, ['patch'], index, issues)) return;
			if (!isRecord(raw.patch)) {
				invalidOp(index, '"patch" must be an object', issues);
				return;
			}
			const target = working.settings as unknown as Record<string, unknown>;
			for (const [key, value] of Object.entries(raw.patch)) target[key] = cloneValue(value);
			return;
		}

		case 'setModules': {
			if (!allowKeys(raw, ['modules'], index, issues)) return;
			if (!Array.isArray(raw.modules)) {
				invalidOp(index, '"modules" must be an array', issues);
				return;
			}
			working.modules = cloneValue(raw.modules) as unknown as ModuleRequirement[];
			return;
		}

		default:
			invalidOp(index, `unknown operation "${opName}"`, issues);
	}
}
