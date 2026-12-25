// Scene patch engine (IR-004, docs section 6.12). This is the only write path
// for documents. Every operation runs on a cloned working copy; if any op or
// the final validation fails, the patch returns ok:false, the original
// revision and no document. Nothing is half-applied.
//
// The engine lives in core/scene (like validate.ts) because it runs the
// validation gate, which needs core/expr and a module registry.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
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
	SceneId,
	SimulationSpec,
	TextureRef,
	TimelineGroup
} from '../ir/types.ts';
import {
	MAX_SCENE_ANIMATIONS,
	MAX_SCENE_NODES,
	sortDiagnostics,
	validateDocument,
	type ValidationEnv
} from './validate.ts';

/** Maximum number of operations in one patch (section 6.12). */
export const MAX_PATCH_OPS = 64;

/**
 * addNode input. `id` may be omitted when `auto: true` asks the patch engine to
 * generate an ID (section 6.2); generated IDs are returned in `createdIds`.
 */
export type PatchNodeInput = Omit<SceneNode, 'id'> & { id?: SceneId; auto?: boolean };

/** addAnimation input. `id` may be omitted when `auto: true` asks for a generated ID. */
export type PatchAnimationInput = Omit<AnimationSpec, 'id'> & { id?: SceneId; auto?: boolean };

/** Update patch for a parameter definition. ParameterDef is a union, so partial stops are distributed. */
export type ParameterPatch = ParameterDef extends infer P
	? P extends ParameterDef
		? Partial<Omit<P, 'id'>>
		: never
	: never;

export type ScenePatchOp =
	| { op: 'addNode'; parent?: SceneId; index?: number; node: PatchNodeInput; auto?: boolean }
	| { op: 'removeNode'; id: SceneId }
	| { op: 'replaceNode'; id: SceneId; node: SceneNode }
	| { op: 'setProperty'; id: SceneId; path: string; value: unknown }
	| { op: 'unsetProperty'; id: SceneId; path: string }
	| { op: 'reparent'; id: SceneId; parent?: SceneId; index?: number }
	| { op: 'addAnimation'; animation: PatchAnimationInput; auto?: boolean }
	| { op: 'updateAnimation'; id: SceneId; patch: Partial<Omit<AnimationSpec, 'id'>> }
	| { op: 'removeAnimation'; id: SceneId }
	| { op: 'addSimulation'; simulation: SimulationSpec }
	| { op: 'updateSimulation'; id: SceneId; patch: Partial<Omit<SimulationSpec, 'id'>> }
	| { op: 'removeSimulation'; id: SceneId }
	| { op: 'setParameter'; id: SceneId; patch: ParameterPatch }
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
	/** Must equal document.revision, else PATCH_BASE_REVISION_STALE. */
	baseRevision: number;
	ops: ScenePatchOp[];
}

export interface PatchResult {
	ok: boolean;
	/** Unchanged when ok is false. On success: baseRevision + 1. */
	revision: number;
	/** Present when ok is true. New document, input document is not changed. */
	document?: SceneDocument;
	/** Generated IDs keyed by document path, e.g. { "nodes.2": "n_sphere" }. */
	createdIds?: Record<string, SceneId>;
	/** Errors (ok=false), or warnings and info (ok=true). Deterministic order. */
	issues: Diagnostic[];
}

export type PatchEnv = ValidationEnv;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function sanitizeSlug(value: string): string {
	return value
		.replace(/[^a-zA-Z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.toLowerCase()
		.slice(0, 36);
}

/** Generated node IDs look like n_sphere, n_sphere_2 (readable slug, suffix on collision). */
function nodeIdStem(type: string): string {
	const tail = type.includes('.') ? type.slice(type.lastIndexOf('.') + 1) : type;
	return `n_${sanitizeSlug(tail) || 'node'}`;
}

/** Generated animation IDs look like anim_reveal, anim_camera_focus. */
function animationIdStem(kind: string): string {
	return `anim_${sanitizeSlug(kind) || 'anim'}`;
}

function walkNodes(nodes: readonly SceneNode[], visit: (node: SceneNode) => void): void {
	for (const node of nodes) {
		visit(node);
		if (node.children) walkNodes(node.children, visit);
	}
}

/** Every ID in the document (section 6.2: IDs are unique in the whole document). */
function collectIds(doc: SceneDocument): Set<string> {
	const ids = new Set<string>();
	walkNodes(doc.nodes, (node) => ids.add(node.id));
	for (const item of doc.parameters) ids.add(item.id);
	for (const item of doc.animations) ids.add(item.id);
	for (const item of doc.simulations) ids.add(item.id);
	for (const item of doc.timelineGroups ?? []) ids.add(item.id);
	for (const item of doc.interactions) ids.add(item.id);
	for (const item of doc.assets) ids.add(item.id);
	for (const key of Object.keys(doc.definitions.geometries ?? {})) ids.add(key);
	for (const key of Object.keys(doc.definitions.textures ?? {})) ids.add(key);
	return ids;
}

function generateId(doc: SceneDocument, stem: string): SceneId {
	const used = collectIds(doc);
	let candidate = stem;
	let suffix = 2;
	while (used.has(candidate)) {
		candidate = `${stem}_${suffix}`;
		suffix += 1;
	}
	return candidate;
}

function countNodes(nodes: readonly SceneNode[]): number {
	let total = 0;
	for (const node of nodes) total += 1 + (node.children ? countNodes(node.children) : 0);
	return total;
}

function subtreeNodes(node: SceneNode): SceneNode[] {
	const out: SceneNode[] = [];
	const visit = (current: SceneNode): void => {
		out.push(current);
		current.children?.forEach(visit);
	};
	visit(node);
	return out;
}

interface TreeNodeLocation {
	node: SceneNode;
	/** The array that holds the node (doc.nodes or a parent's children). */
	parentList: SceneNode[];
	index: number;
	/** Dotted path, e.g. "nodes.0" or "nodes.0.children.1". */
	path: string;
}

function findNodeLocation(doc: SceneDocument, id: SceneId): TreeNodeLocation | undefined {
	const search = (list: SceneNode[], basePath: string): TreeNodeLocation | undefined => {
		for (let i = 0; i < list.length; i++) {
			const node = list[i]!;
			const path = `${basePath}.${i}`;
			if (node.id === id) return { node, parentList: list, index: i, path };
			if (node.children) {
				const found = search(node.children, `${path}.children`);
				if (found) return found;
			}
		}
		return undefined;
	};
	return search(doc.nodes, 'nodes');
}

function interactionUsesNode(interaction: InteractionSpec, removed: ReadonlySet<string>): boolean {
	if (interaction.target !== undefined && removed.has(interaction.target)) return true;
	return (interaction.actions ?? []).some(
		(action) => action.action === 'toggleVisibility' && removed.has(action.node)
	);
}

// ---------------------------------------------------------------------------
// Operation context and diagnostics
// ---------------------------------------------------------------------------

interface PatchContext {
	working: SceneDocument;
	issues: Diagnostic[];
	createdIds: Record<string, SceneId>;
	/** Index of the operation being applied. */
	index: number;
}

function opInvalid(ctx: PatchContext, detail: string): void {
	ctx.issues.push(
		createDiagnostic('PATCH_OP_INVALID', {
			path: `ops/${ctx.index}`,
			params: { index: ctx.index, detail }
		})
	);
}

function targetMissing(ctx: PatchContext, id: string): void {
	ctx.issues.push(
		createDiagnostic('PATCH_TARGET_MISSING', {
			path: `ops/${ctx.index}`,
			params: { index: ctx.index, id }
		})
	);
}

function patchInvalid(issues: Diagnostic[], detail: string): void {
	issues.push(
		createDiagnostic('PATCH_OP_INVALID', {
			path: 'patch',
			params: { index: -1, detail: `patch: ${detail}` }
		})
	);
}

function readId(ctx: PatchContext, raw: Record<string, unknown>, key = 'id'): string | undefined {
	const value = raw[key];
	if (typeof value === 'string') return value;
	opInvalid(ctx, `"${key}" must be a string`);
	return undefined;
}

function readObject(
	ctx: PatchContext,
	raw: Record<string, unknown>,
	key: string
): Record<string, unknown> | undefined {
	const value = raw[key];
	if (isRecord(value)) return value;
	opInvalid(ctx, `"${key}" must be an object`);
	return undefined;
}

// ---------------------------------------------------------------------------
// Node operations
// ---------------------------------------------------------------------------

function applyAddNode(ctx: PatchContext, raw: Record<string, unknown>): void {
	const { working } = ctx;
	if (!isRecord(raw.node)) return opInvalid(ctx, '"node" must be an object');

	const auto = raw.auto === true || raw.node.auto === true;
	const node = cloneJson(raw.node) as Record<string, unknown>;
	delete node.auto;

	let generatedId: SceneId | undefined;
	if (auto) {
		generatedId = generateId(working, nodeIdStem(typeof node.type === 'string' ? node.type : ''));
		node.id = generatedId;
	} else if (typeof node.id !== 'string' || node.id.length === 0) {
		opInvalid(ctx, 'node.id is required unless auto is true');
		return;
	} else if (collectIds(working).has(node.id)) {
		ctx.issues.push(
			createDiagnostic('IR_ID_DUPLICATE', {
				path: `ops/${ctx.index}/node/id`,
				params: { id: node.id }
			})
		);
		return;
	}

	let targetList: SceneNode[];
	let basePath: string;
	if (raw.parent !== undefined) {
		if (typeof raw.parent !== 'string') return opInvalid(ctx, '"parent" must be a string');
		const parent = findNodeLocation(working, raw.parent);
		if (!parent) return targetMissing(ctx, raw.parent);
		parent.node.children ??= [];
		targetList = parent.node.children;
		basePath = `${parent.path}.children`;
	} else {
		targetList = working.nodes;
		basePath = 'nodes';
	}

	const index = raw.index === undefined ? targetList.length : raw.index;
	if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > targetList.length) {
		return opInvalid(
			ctx,
			`index ${String(raw.index)} is out of range for a list with ${targetList.length} entries`
		);
	}
	targetList.splice(index, 0, node as unknown as SceneNode);
	if (generatedId !== undefined) ctx.createdIds[`${basePath}.${index}`] = generatedId;
}

function applyRemoveNode(ctx: PatchContext, raw: Record<string, unknown>): void {
	const id = readId(ctx, raw);
	if (id === undefined) return;
	const location = findNodeLocation(ctx.working, id);
	if (!location) return targetMissing(ctx, id);

	const removedNodes = subtreeNodes(location.node);
	const removedIds = new Set(removedNodes.map((node) => node.id));
	location.parentList.splice(location.index, 1);

	// Cascade: animations targeting the node or a descendant, and interactions
	// that target or toggle the node. Cascade removals are info diagnostics.
	const removedItems: string[] = [];
	for (const node of removedNodes.slice(1)) removedItems.push(`node ${node.id}`);

	const removedAnimationIds = new Set<string>();
	ctx.working.animations = ctx.working.animations.filter((animation) => {
		if (!removedIds.has(animation.target)) return true;
		removedAnimationIds.add(animation.id);
		removedItems.push(`animation ${animation.id}`);
		return false;
	});
	ctx.working.interactions = ctx.working.interactions.filter((interaction) => {
		if (!interactionUsesNode(interaction, removedIds)) return true;
		removedItems.push(`interaction ${interaction.id}`);
		return false;
	});

	// Timeline groups that list a removed animation stay valid: prune the child
	// and drop the group when it has no children left (children need min 1).
	const groups = ctx.working.timelineGroups;
	if (groups && groups.length > 0 && removedAnimationIds.size > 0) {
		const droppedGroups = new Set<string>();
		const keptGroups: TimelineGroup[] = [];
		for (const group of groups) {
			const children = group.children.filter((child) => !removedAnimationIds.has(child));
			if (children.length === group.children.length) {
				keptGroups.push(group);
				continue;
			}
			if (children.length === 0) {
				droppedGroups.add(group.id);
				removedItems.push(`timeline group ${group.id}`);
				continue;
			}
			keptGroups.push({ ...group, children });
		}
		ctx.working.timelineGroups = keptGroups;
		if (droppedGroups.size > 0) {
			ctx.working.animations = ctx.working.animations.map((animation) => {
				if (animation.group === undefined || !droppedGroups.has(animation.group)) return animation;
				const { group: _group, ...rest } = animation;
				return rest as AnimationSpec;
			});
		}
	}

	if (removedItems.length > 0) {
		ctx.issues.push(
			createDiagnostic('PATCH_CASCADE_REMOVED', {
				path: `ops/${ctx.index}`,
				nodeId: id,
				params: { id, items: removedItems.join(', ') }
			})
		);
	}
}

function applyReplaceNode(ctx: PatchContext, raw: Record<string, unknown>): void {
	const id = readId(ctx, raw);
	if (id === undefined) return;
	if (!isRecord(raw.node)) return opInvalid(ctx, '"node" must be an object');
	if (raw.node.id !== id) return opInvalid(ctx, 'node.id must equal the replaced node id');
	const location = findNodeLocation(ctx.working, id);
	if (!location) return targetMissing(ctx, id);

	const node = cloneJson(raw.node) as Record<string, unknown>;
	delete node.auto;
	location.parentList[location.index] = node as unknown as SceneNode;
}

const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
const SEGMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const INDEX_RE = /^\d+$/;

function parsePropertyPath(ctx: PatchContext, raw: Record<string, unknown>): string[] | undefined {
	if (typeof raw.path !== 'string' || raw.path.length === 0) {
		opInvalid(ctx, '"path" must be a non-empty string');
		return undefined;
	}
	const path = raw.path;
	const segments = path.split('.');
	for (const segment of segments) {
		if (FORBIDDEN_SEGMENTS.has(segment) || !(SEGMENT_RE.test(segment) || INDEX_RE.test(segment))) {
			opInvalid(ctx, `path "${path}" has an invalid segment "${segment}"`);
			return undefined;
		}
	}
	if (segments[0] === 'id') {
		opInvalid(ctx, 'the node id cannot be changed; use replaceNode with the same id or reparent');
		return undefined;
	}
	return segments;
}

function applySetProperty(ctx: PatchContext, raw: Record<string, unknown>): void {
	const id = readId(ctx, raw);
	if (id === undefined) return;
	const segments = parsePropertyPath(ctx, raw);
	if (!segments) return;
	if (!Object.hasOwn(raw, 'value') || raw.value === undefined) {
		return opInvalid(ctx, '"value" is required; use unsetProperty to remove a value');
	}
	const location = findNodeLocation(ctx.working, id);
	if (!location) return targetMissing(ctx, id);

	const path = raw.path as string;
	let target: unknown = location.node;
	for (let i = 0; i < segments.length - 1; i++) {
		const segment = segments[i]!;
		if (Array.isArray(target)) {
			const at = Number(segment);
			if (!Number.isInteger(at) || at < 0 || at >= target.length) {
				return opInvalid(ctx, `path "${path}" has no element "${segment}"`);
			}
			target = target[at];
			continue;
		}
		if (!isRecord(target)) {
			return opInvalid(ctx, `path "${path}" passes through a non-object value at "${segment}"`);
		}
		const existing = target[segment];
		if (existing === undefined) {
			const container: Record<string, unknown> = {};
			target[segment] = container;
			target = container;
			continue;
		}
		if (!isRecord(existing) && !Array.isArray(existing)) {
			return opInvalid(ctx, `path "${path}" passes through a non-object value at "${segment}"`);
		}
		target = existing;
	}

	const last = segments[segments.length - 1]!;
	const value = cloneJson(raw.value);
	if (Array.isArray(target)) {
		const at = Number(last);
		if (!Number.isInteger(at) || at < 0 || at >= target.length) {
			return opInvalid(ctx, `path "${path}" has no element "${last}"`);
		}
		target[at] = value;
		return;
	}
	if (isRecord(target)) {
		target[last] = value;
		return;
	}
	opInvalid(ctx, `path "${path}" does not point into an object`);
}

function applyUnsetProperty(ctx: PatchContext, raw: Record<string, unknown>): void {
	const id = readId(ctx, raw);
	if (id === undefined) return;
	const segments = parsePropertyPath(ctx, raw);
	if (!segments) return;
	const path = raw.path as string;
	const location = findNodeLocation(ctx.working, id);
	if (!location) return targetMissing(ctx, id);

	const missing = (): void => targetMissing(ctx, `${id}.${path}`);
	let target: unknown = location.node;
	for (let i = 0; i < segments.length - 1; i++) {
		const segment = segments[i]!;
		if (Array.isArray(target)) {
			const at = Number(segment);
			if (!Number.isInteger(at) || at < 0 || at >= target.length) return missing();
			target = target[at];
			continue;
		}
		if (!isRecord(target) || !Object.hasOwn(target, segment)) return missing();
		target = target[segment];
	}

	const last = segments[segments.length - 1]!;
	if (!isRecord(target)) return missing();
	if (!Object.hasOwn(target, last)) return missing();
	delete target[last];
}

function applyReparent(ctx: PatchContext, raw: Record<string, unknown>): void {
	const id = readId(ctx, raw);
	if (id === undefined) return;
	const { working } = ctx;
	const location = findNodeLocation(working, id);
	if (!location) return targetMissing(ctx, id);

	let newParentNode: SceneNode | undefined;
	if (raw.parent !== undefined) {
		if (typeof raw.parent !== 'string') return opInvalid(ctx, '"parent" must be a string');
		const parentLocation = findNodeLocation(working, raw.parent);
		if (!parentLocation) return targetMissing(ctx, raw.parent);
		if (
			raw.parent === id ||
			subtreeNodes(location.node).some((node) => node.id === raw.parent)
		) {
			return opInvalid(ctx, 'a node cannot be reparented into itself or its own descendant');
		}
		newParentNode = parentLocation.node;
	}

	location.parentList.splice(location.index, 1);
	let targetList: SceneNode[];
	if (newParentNode) {
		newParentNode.children ??= [];
		targetList = newParentNode.children;
	} else {
		targetList = working.nodes;
	}

	const index = raw.index === undefined ? targetList.length : raw.index;
	if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > targetList.length) {
		return opInvalid(
			ctx,
			`index ${String(raw.index)} is out of range for a list with ${targetList.length} entries`
		);
	}
	targetList.splice(index, 0, location.node);
}

// ---------------------------------------------------------------------------
// List operations: animations, simulations, parameters, interactions
// ---------------------------------------------------------------------------

function addToList<T extends { id: string }>(
	ctx: PatchContext,
	list: readonly T[],
	raw: Record<string, unknown>,
	key: string
): T[] | undefined {
	const value = raw[key];
	if (!isRecord(value)) {
		opInvalid(ctx, `"${key}" must be an object`);
		return undefined;
	}
	const item = cloneJson(value) as Record<string, unknown>;
	if (typeof item.id !== 'string' || item.id.length === 0) {
		opInvalid(ctx, `${key}.id must be a string`);
		return undefined;
	}
	if (collectIds(ctx.working).has(item.id)) {
		ctx.issues.push(
			createDiagnostic('IR_ID_DUPLICATE', {
				path: `ops/${ctx.index}/${key}/id`,
				params: { id: item.id }
			})
		);
		return undefined;
	}
	return [...list, item as unknown as T];
}

function updateInList<T extends { id: string }>(
	ctx: PatchContext,
	list: readonly T[],
	raw: Record<string, unknown>
): T[] | undefined {
	const id = readId(ctx, raw);
	if (id === undefined) return undefined;
	const index = list.findIndex((item) => item.id === id);
	if (index === -1) {
		targetMissing(ctx, id);
		return undefined;
	}
	if (!isRecord(raw.patch)) {
		opInvalid(ctx, '"patch" must be an object');
		return undefined;
	}
	if (Object.hasOwn(raw.patch, 'id') && raw.patch.id !== id) {
		opInvalid(ctx, '"id" cannot change');
		return undefined;
	}
	const merged = {
		...list[index]!,
		...(cloneJson(raw.patch) as Record<string, unknown>),
		id
	} as unknown as T;
	const next = [...list];
	next[index] = merged;
	return next;
}

function removeFromList<T extends { id: string }>(
	ctx: PatchContext,
	list: readonly T[],
	raw: Record<string, unknown>
): T[] | undefined {
	const id = readId(ctx, raw);
	if (id === undefined) return undefined;
	const index = list.findIndex((item) => item.id === id);
	if (index === -1) {
		targetMissing(ctx, id);
		return undefined;
	}
	const next = [...list];
	next.splice(index, 1);
	return next;
}

function applyAddAnimation(ctx: PatchContext, raw: Record<string, unknown>): void {
	if (!isRecord(raw.animation)) return opInvalid(ctx, '"animation" must be an object');
	const auto = raw.auto === true || raw.animation.auto === true;
	const animation = cloneJson(raw.animation) as Record<string, unknown>;
	delete animation.auto;

	let generated: SceneId | undefined;
	if (auto) {
		generated = generateId(
			ctx.working,
			animationIdStem(typeof animation.kind === 'string' ? animation.kind : '')
		);
		animation.id = generated;
	} else if (typeof animation.id !== 'string' || animation.id.length === 0) {
		return opInvalid(ctx, 'animation.id is required unless auto is true');
	} else if (collectIds(ctx.working).has(animation.id)) {
		ctx.issues.push(
			createDiagnostic('IR_ID_DUPLICATE', {
				path: `ops/${ctx.index}/animation/id`,
				params: { id: animation.id }
			})
		);
		return;
	}

	ctx.working.animations.push(animation as unknown as AnimationSpec);
	if (generated !== undefined) {
		ctx.createdIds[`animations.${ctx.working.animations.length - 1}`] = generated;
	}
}

// ---------------------------------------------------------------------------
// Definitions and document fields
// ---------------------------------------------------------------------------

function applySetDefinition(ctx: PatchContext, raw: Record<string, unknown>): void {
	const id = readId(ctx, raw);
	if (id === undefined) return;
	const hasGeometry = raw.geometry !== undefined;
	const hasTexture = raw.texture !== undefined;
	if (hasGeometry === hasTexture) {
		return opInvalid(ctx, 'setDefinition needs exactly one of "geometry" or "texture"');
	}
	const definitions = ctx.working.definitions;
	if (hasGeometry) {
		definitions.geometries = {
			...(definitions.geometries ?? {}),
			[id]: cloneJson(raw.geometry) as GeometrySpec
		};
	} else {
		definitions.textures = {
			...(definitions.textures ?? {}),
			[id]: cloneJson(raw.texture) as TextureRef
		};
	}
}

function applyRemoveDefinition(ctx: PatchContext, raw: Record<string, unknown>): void {
	const id = readId(ctx, raw);
	if (id === undefined) return;
	const definitions = ctx.working.definitions;
	const hasGeometry =
		definitions.geometries !== undefined && Object.hasOwn(definitions.geometries, id);
	const hasTexture =
		definitions.textures !== undefined && Object.hasOwn(definitions.textures, id);
	if (!hasGeometry && !hasTexture) return targetMissing(ctx, id);
	if (hasGeometry && definitions.geometries) {
		const next = { ...definitions.geometries };
		delete next[id];
		definitions.geometries = next;
	}
	if (hasTexture && definitions.textures) {
		const next = { ...definitions.textures };
		delete next[id];
		definitions.textures = next;
	}
}

// ---------------------------------------------------------------------------
// Operation dispatch
// ---------------------------------------------------------------------------

function applyOp(ctx: PatchContext, raw: Record<string, unknown>): void {
	switch (raw.op) {
		case 'addNode':
			applyAddNode(ctx, raw);
			return;
		case 'removeNode':
			applyRemoveNode(ctx, raw);
			return;
		case 'replaceNode':
			applyReplaceNode(ctx, raw);
			return;
		case 'setProperty':
			applySetProperty(ctx, raw);
			return;
		case 'unsetProperty':
			applyUnsetProperty(ctx, raw);
			return;
		case 'reparent':
			applyReparent(ctx, raw);
			return;
		case 'addAnimation':
			applyAddAnimation(ctx, raw);
			return;
		case 'updateAnimation': {
			const next = updateInList(ctx, ctx.working.animations, raw);
			if (next) ctx.working.animations = next;
			return;
		}
		case 'removeAnimation': {
			const next = removeFromList(ctx, ctx.working.animations, raw);
			if (next) ctx.working.animations = next;
			return;
		}
		case 'addSimulation': {
			const next = addToList(ctx, ctx.working.simulations, raw, 'simulation');
			if (next) ctx.working.simulations = next;
			return;
		}
		case 'updateSimulation': {
			const next = updateInList(ctx, ctx.working.simulations, raw);
			if (next) ctx.working.simulations = next;
			return;
		}
		case 'removeSimulation': {
			const next = removeFromList(ctx, ctx.working.simulations, raw);
			if (next) ctx.working.simulations = next;
			return;
		}
		case 'setParameter': {
			const next = updateInList(ctx, ctx.working.parameters, raw);
			if (next) ctx.working.parameters = next;
			return;
		}
		case 'addParameter': {
			const next = addToList(ctx, ctx.working.parameters, raw, 'parameter');
			if (next) ctx.working.parameters = next;
			return;
		}
		case 'removeParameter': {
			const next = removeFromList(ctx, ctx.working.parameters, raw);
			if (next) ctx.working.parameters = next;
			return;
		}
		case 'addInteraction': {
			const next = addToList(ctx, ctx.working.interactions, raw, 'interaction');
			if (next) ctx.working.interactions = next;
			return;
		}
		case 'updateInteraction': {
			const next = updateInList(ctx, ctx.working.interactions, raw);
			if (next) ctx.working.interactions = next;
			return;
		}
		case 'removeInteraction': {
			const next = removeFromList(ctx, ctx.working.interactions, raw);
			if (next) ctx.working.interactions = next;
			return;
		}
		case 'setDefinition':
			applySetDefinition(ctx, raw);
			return;
		case 'removeDefinition':
			applyRemoveDefinition(ctx, raw);
			return;
		case 'setDefaultLocale': {
			if (typeof raw.locale !== 'string' || raw.locale.length === 0) {
				return opInvalid(ctx, '"locale" must be a non-empty string');
			}
			ctx.working.defaultLocale = raw.locale;
			return;
		}
		case 'setMeta': {
			const patch = readObject(ctx, raw, 'patch');
			if (!patch) return;
			ctx.working.meta = {
				...ctx.working.meta,
				...(cloneJson(patch) as Partial<SceneMeta>)
			} as SceneMeta;
			return;
		}
		case 'setSettings': {
			const patch = readObject(ctx, raw, 'patch');
			if (!patch) return;
			ctx.working.settings = {
				...ctx.working.settings,
				...(cloneJson(patch) as Partial<SceneSettings>)
			} as SceneSettings;
			return;
		}
		case 'setModules': {
			if (!Array.isArray(raw.modules)) return opInvalid(ctx, '"modules" must be an array');
			ctx.working.modules = cloneJson(raw.modules) as ModuleRequirement[];
			return;
		}
		default:
			opInvalid(ctx, `unknown op "${String(raw.op)}"`);
	}
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Apply a patch to a document. Never throws for bad patch input.
 *
 * Order of checks (docs section 16.5): patch syntax and op limit, then the
 * base revision, then the ops in order, then limits, then the validation gate.
 */
export function applyPatch(
	doc: SceneDocument,
	patch: ScenePatch,
	env: PatchEnv = {}
): PatchResult {
	const issues: Diagnostic[] = [];

	if (!isRecord(patch)) {
		patchInvalid(issues, 'patch must be an object');
		return { ok: false, revision: doc.revision, issues: sortDiagnostics(issues) };
	}
	const rawPatch = patch as unknown as Record<string, unknown>;
	const rawOps = rawPatch.ops;
	if (!Array.isArray(rawOps)) {
		patchInvalid(issues, '"ops" must be an array');
		return { ok: false, revision: doc.revision, issues: sortDiagnostics(issues) };
	}
	const baseRevision = rawPatch.baseRevision;
	if (typeof baseRevision !== 'number' || !Number.isInteger(baseRevision)) {
		patchInvalid(issues, '"baseRevision" must be an integer');
		return { ok: false, revision: doc.revision, issues: sortDiagnostics(issues) };
	}
	if (rawOps.length > MAX_PATCH_OPS) {
		issues.push(
			createDiagnostic('PATCH_LIMIT_EXCEEDED', {
				path: 'patch',
				params: { count: rawOps.length, limit: MAX_PATCH_OPS },
				hint: `Split the patch: it has ${rawOps.length} operations and the limit is ${MAX_PATCH_OPS}.`
			})
		);
		return { ok: false, revision: doc.revision, issues: sortDiagnostics(issues) };
	}
	if (baseRevision !== doc.revision) {
		issues.push(
			createDiagnostic('PATCH_BASE_REVISION_STALE', {
				path: 'patch',
				params: { expected: baseRevision, actual: doc.revision },
				hint: `Read the scene again (current revision ${doc.revision}) and retry.`
			})
		);
		return { ok: false, revision: doc.revision, issues: sortDiagnostics(issues) };
	}

	const working = cloneJson(doc);
	const createdIds: Record<string, SceneId> = {};
	const ctx: PatchContext = { working, issues, createdIds, index: 0 };

	for (let i = 0; i < rawOps.length; i++) {
		ctx.index = i;
		const rawOp: unknown = rawOps[i];
		if (!isRecord(rawOp) || typeof rawOp.op !== 'string') {
			opInvalid(ctx, 'operation must be an object with an "op" string');
			continue;
		}
		applyOp(ctx, rawOp);
	}
	ctx.index = 0;

	// Limits after the ops: node count and animation count (section 6.12).
	const nodeCount = countNodes(working.nodes);
	if (nodeCount > MAX_SCENE_NODES) {
		issues.push(
			createDiagnostic('PATCH_LIMIT_EXCEEDED', {
				path: 'nodes',
				params: { count: nodeCount, limit: MAX_SCENE_NODES },
				hint: `The scene has ${nodeCount} nodes; the limit is ${MAX_SCENE_NODES}.`
			})
		);
	}
	if (working.animations.length > MAX_SCENE_ANIMATIONS) {
		issues.push(
			createDiagnostic('PATCH_LIMIT_EXCEEDED', {
				path: 'animations',
				params: { count: working.animations.length, limit: MAX_SCENE_ANIMATIONS },
				hint: `The scene has ${working.animations.length} animations; the limit is ${MAX_SCENE_ANIMATIONS}.`
			})
		);
	}

	// Any error so far rolls the whole patch back.
	if (issues.some((diagnostic) => diagnostic.severity === 'error')) {
		return { ok: false, revision: doc.revision, issues: sortDiagnostics(issues) };
	}

	// Validation gate: the working document must validate against the registry.
	const validation = validateDocument(working, env.registry ? { registry: env.registry } : {});
	issues.push(...validation.issues);
	if (!validation.ok) {
		return { ok: false, revision: doc.revision, issues: sortDiagnostics(issues) };
	}

	working.revision = doc.revision + 1;
	return {
		ok: true,
		revision: working.revision,
		document: working,
		createdIds,
		issues: sortDiagnostics(issues)
	};
}
