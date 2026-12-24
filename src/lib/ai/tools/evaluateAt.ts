// evaluate_at tool implementation (docs section 16.3, AI-002).
//
// Debugging view of a compiled scene at time t: node transforms (TRS, with
// parent composition), visibility, opacity and text block info. Pure: it never
// changes the document or the compiled scene. Geometry bounds and full text
// layout metrics need the geometry/text services and are reported as null or
// line counts here.

import type { CompiledScene } from '../../core/scene/compile.ts';
import type { NormalizedNode } from '../../core/scene/normalize.ts';
import { resolveLocalizedText } from '../../core/scene/normalize.ts';
import { compileExpression, evaluateExpression, type EvalEnv } from '../../core/expr/index.ts';
import { evaluateTrack } from '../../core/animation/tracks.ts';
import {
	eulerToQuaternion,
	quaternionToEuler,
	type Quaternion
} from '../../core/animation/interpolate.ts';
import type { ParameterDef } from '../../core/ir/types.ts';
import type { ModuleRegistry } from '../../core/module/sdk.ts';

export interface EvaluateAtRequest {
	time: number;
	nodes?: readonly string[];
	contentLocale?: string;
}

export interface WorldTransform {
	position: number[];
	rotation: number[];
	scale: number | number[];
}

export interface EvaluatedNode {
	key: string;
	nodeId: string;
	world: WorldTransform;
	visible: boolean;
	opacity: number;
	bounds: null;
	text?: { text: string; lang: string; dir: string; lines: number };
}

export interface EvaluateAtOutput {
	time: number;
	camera: {
		projection: 'perspective';
		position: number[];
		target: number[];
		up: number[];
		fov: number;
	};
	items: EvaluatedNode[];
	params: Record<string, unknown>;
	truncated: boolean;
}

const MAX_ITEMS = 200;
const DEFAULT_CAMERA = {
	projection: 'perspective' as const,
	position: [0, 4, 10],
	target: [0, 0, 0],
	up: [0, 1, 0],
	fov: 50
};

function round(value: number, digits = 4): number {
	if (!Number.isFinite(value)) return 0;
	const factor = 10 ** digits;
	const rounded = Math.round(value * factor) / factor;
	return rounded === 0 ? 0 : rounded;
}

function roundValue(value: unknown, digits = 4): unknown {
	if (typeof value === 'number') return round(value, digits);
	if (Array.isArray(value)) return value.map((item) => roundValue(item, digits));
	return value;
}

function cloneJson(value: unknown): unknown {
	if (value === null || typeof value !== 'object') return value;
	if (Array.isArray(value)) return value.map(cloneJson);
	const out: Record<string, unknown> = {};
	for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
		out[key] = cloneJson(child);
	}
	return out;
}

function defaultParameterValue(parameter: ParameterDef): unknown {
	const record = parameter as unknown as Record<string, unknown>;
	if (record.default !== undefined) return cloneJson(record.default);
	const type = typeof record.type === 'string' ? record.type : '';
	if (type === 'number') return 0;
	if (type === 'vec3') return [0, 0, 0];
	if (type === 'vec2') return [0, 0];
	if (type === 'boolean') return false;
	if (type === 'color') return '#000000';
	if (type === 'string') return '';
	return null;
}

function resolveParameters(compiled: CompiledScene): Record<string, unknown> {
	const params: Record<string, unknown> = {};
	for (const parameter of compiled.parameters) {
		params[parameter.id] = defaultParameterValue(parameter);
	}
	return params;
}

function isExprString(value: unknown): value is { $expr: string } {
	return (
		value !== null &&
		typeof value === 'object' &&
		!Array.isArray(value) &&
		typeof (value as Record<string, unknown>).$expr === 'string'
	);
}

function isSimRef(value: unknown): boolean {
	return (
		value !== null &&
		typeof value === 'object' &&
		!Array.isArray(value) &&
		(value as Record<string, unknown>).$sim !== undefined
	);
}

/** Resolve `{ $expr }` bindings in a value with the evaluation environment. */
function resolveBindings(
	value: unknown,
	env: EvalEnv,
	functionLookup: (name: string) => ReturnType<ModuleRegistry['getExpressionFunction']>,
	depth = 0
): unknown {
	if (depth > 32 || value === null || typeof value !== 'object') return value;
	if (isSimRef(value)) return value;
	if (isExprString(value)) {
		const compiled = compileExpression(value.$expr, { functionLookup });
		if (compiled.ast === null) return value;
		try {
			const result = evaluateExpression(compiled.ast, env);
			if (typeof result === 'number' && Number.isNaN(result)) return value;
			return result;
		} catch {
			return value;
		}
	}
	if (Array.isArray(value)) {
		if (value.some((item) => item === null || typeof item === 'object')) {
			return value.map((item) => resolveBindings(item, env, functionLookup, depth + 1));
		}
		return value;
	}
	const out: Record<string, unknown> = {};
	let changed = false;
	for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
		const resolved = resolveBindings(child, env, functionLookup, depth + 1);
		if (resolved !== child) changed = true;
		out[key] = resolved;
	}
	return changed ? out : value;
}

interface MutableNodeValues {
	transform: { position: number[]; rotation: number[]; scale: number | number[] };
	visible: boolean;
	opacity: number;
	material: { color: string; opacity: number; [key: string]: unknown };
	props: Record<string, unknown>;
}

function baseNodeValues(node: NormalizedNode): MutableNodeValues {
	const props =
		node.props !== null && typeof node.props === 'object' && !Array.isArray(node.props)
			? (cloneJson(node.props) as Record<string, unknown>)
			: {};
	// Node values can hold `$expr` / `$sim` bindings before resolution.
	const transform = node.transform as unknown as {
		position?: unknown;
		rotation?: unknown;
		scale?: unknown;
	};
	const material = node.material as unknown as Record<string, unknown>;
	return {
		transform: {
			position: Array.isArray(transform.position)
				? [...(transform.position as number[])]
				: [0, 0, 0],
			rotation: Array.isArray(transform.rotation)
				? [...(transform.rotation as number[])]
				: [0, 0, 0],
			scale: Array.isArray(transform.scale)
				? [...(transform.scale as number[])]
				: ((transform.scale as number | number[] | undefined) ?? 1)
		},
		visible: node.visible as unknown as boolean,
		opacity: node.opacity as unknown as number,
		material: {
			...(cloneJson(material) as Record<string, unknown>),
			color: material.color as string,
			opacity: material.opacity as number
		} as MutableNodeValues['material'],
		props
	};
}

function getPath(target: Record<string, unknown>, path: string): unknown {
	let current: unknown = target;
	for (const segment of path.split('.')) {
		if (current === null || typeof current !== 'object') return undefined;
		current = (current as Record<string, unknown>)[segment];
	}
	return current;
}

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
	const segments = path.split('.');
	let current: Record<string, unknown> = target;
	for (let i = 0; i < segments.length - 1; i++) {
		const segment = segments[i]!;
		const next = current[segment];
		if (next === null || typeof next !== 'object' || Array.isArray(next)) {
			current[segment] = {};
		}
		current = current[segment] as Record<string, unknown>;
	}
	current[segments[segments.length - 1]!] = value;
}

function asVec3(value: unknown, fallback: [number, number, number]): [number, number, number] {
	if (Array.isArray(value) && value.length === 3) {
		const [x, y, z] = value;
		if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number') return [x, y, z];
	}
	return fallback;
}

function asScaleVec(value: unknown): [number, number, number] {
	if (typeof value === 'number' && Number.isFinite(value)) return [value, value, value];
	if (Array.isArray(value) && value.length === 3) {
		const [x, y, z] = value;
		if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number') return [x, y, z];
	}
	return [1, 1, 1];
}

function multiplyQuaternion(a: Quaternion, b: Quaternion): Quaternion {
	return {
		x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
		y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
		z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
		w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
	};
}

function rotateVector(q: Quaternion, v: [number, number, number]): [number, number, number] {
	// v' = v + 2*q_vec x (q_vec x v + w*v)
	const qx = q.x;
	const qy = q.y;
	const qz = q.z;
	const qw = q.w;
	const tx = 2 * (qy * v[2] - qz * v[1]);
	const ty = 2 * (qz * v[0] - qx * v[2]);
	const tz = 2 * (qx * v[1] - qy * v[0]);
	return [
		v[0] + qw * tx + (qy * tz - qz * ty),
		v[1] + qw * ty + (qz * tx - qx * tz),
		v[2] + qw * tz + (qx * ty - qy * tx)
	];
}

interface WorldTrs {
	position: [number, number, number];
	quaternion: Quaternion;
	scale: [number, number, number];
}

const IDENTITY_WORLD: WorldTrs = {
	position: [0, 0, 0],
	quaternion: { x: 0, y: 0, z: 0, w: 1 },
	scale: [1, 1, 1]
};

function composeWorld(parent: WorldTrs, values: MutableNodeValues): WorldTrs {
	const localPos = asVec3(values.transform.position, [0, 0, 0]);
	const localRot = asVec3(values.transform.rotation, [0, 0, 0]);
	const localScale = asScaleVec(values.transform.scale);
	const scaled: [number, number, number] = [
		parent.scale[0] * localPos[0],
		parent.scale[1] * localPos[1],
		parent.scale[2] * localPos[2]
	];
	const rotated = rotateVector(parent.quaternion, scaled);
	const localQ = eulerToQuaternion(localRot);
	return {
		position: [
			parent.position[0] + rotated[0],
			parent.position[1] + rotated[1],
			parent.position[2] + rotated[2]
		],
		quaternion: multiplyQuaternion(parent.quaternion, localQ),
		scale: [
			parent.scale[0] * localScale[0],
			parent.scale[1] * localScale[1],
			parent.scale[2] * localScale[2]
		]
	};
}

function worldToJson(world: WorldTrs): WorldTransform {
	const rotation = quaternionToEuler(world.quaternion);
	const uniform =
		Math.abs(world.scale[0] - world.scale[1]) < 1e-9 &&
		Math.abs(world.scale[1] - world.scale[2]) < 1e-9;
	return {
		position: world.position.map((value) => round(value)),
		rotation: rotation.map((value) => round(value)),
		scale: uniform ? round(world.scale[0]) : world.scale.map((value) => round(value))
	};
}

function textInfo(
	values: MutableNodeValues,
	contentLocale: string,
	defaultLocale: string
): EvaluatedNode['text'] | undefined {
	const raw = values.props.text;
	if (raw === undefined) return undefined;
	if (
		typeof raw !== 'string' &&
		(raw === null || typeof raw !== 'object' || Array.isArray(raw))
	) {
		return undefined;
	}
	const record = raw as Record<string, unknown>;
	if (!(typeof raw === 'string' || 'text' in record || 'localized' in record)) return undefined;
	try {
		const resolved = resolveLocalizedText(raw as never, contentLocale, defaultLocale);
		return {
			text: resolved.text,
			lang: resolved.lang,
			dir: resolved.dir,
			lines: resolved.text.length === 0 ? 0 : resolved.text.split('\n').length
		};
	} catch {
		return undefined;
	}
}

/**
 * Evaluate the compiled scene at `time`. Items are authored nodes in document
 * order (with derived nodes after their owner), filtered by request.nodes when
 * given and capped at 200 items.
 */
export function evaluateCompiledAt(
	compiled: CompiledScene,
	request: EvaluateAtRequest
): EvaluateAtOutput {
	const time = Number.isFinite(request.time) ? Math.max(0, request.time) : 0;
	const params = resolveParameters(compiled);
	const contentLocale = request.contentLocale ?? compiled.contentLocale;
	const functionLookup = (_name: string) => undefined as ReturnType<ModuleRegistry['getExpressionFunction']>;

	// Pre-order list of authored nodes with parent links.
	interface Entry {
		node: NormalizedNode;
		parentIndex: number;
	}
	const authored: Entry[] = [];
	const flatten = (nodes: readonly NormalizedNode[], parentIndex: number): void => {
		for (const node of nodes) {
			const index = authored.length;
			authored.push({ node, parentIndex });
			if (node.children) flatten(node.children, index);
		}
	};
	flatten(compiled.nodes, -1);

	const values = new Map<string, MutableNodeValues>();
	const nodeSnapshots: Record<string, unknown> = {};
	for (const { node } of authored) {
		const base = baseNodeValues(node);
		values.set(node.id, base);
		nodeSnapshots[node.id] = cloneJson(base);
	}
	for (const [ownerId, derived] of Object.entries(compiled.derivedNodes)) {
		for (const node of derived) {
			const base = baseNodeValues(node as unknown as NormalizedNode);
			values.set(node.id, base);
			if (!(ownerId in nodeSnapshots)) nodeSnapshots[ownerId] = cloneJson(values.get(ownerId) ?? {});
		}
	}

	const baseEnv: EvalEnv = {
		params,
		time,
		duration: compiled.duration,
		node: nodeSnapshots
	};

	// Resolve $expr bindings on base values.
	for (const [id, nodeValues] of values) {
		const env: EvalEnv = { ...baseEnv, self: nodeValues };
		const resolved = resolveBindings(nodeValues, env, functionLookup) as MutableNodeValues;
		values.set(id, resolved);
	}

	// Apply property tracks in compiled order (later writes win).
	for (const track of compiled.tracks) {
		if (track.kind !== 'keys' && track.kind !== 'set') continue;
		if (track.property === undefined) continue;
		const target = values.get(track.target);
		if (!target) continue;
		const baseValue = getPath(target as unknown as Record<string, unknown>, track.property);
		const evaluation = evaluateTrack(track, time, { baseValue });
		if (!evaluation.active) continue;
		setPath(target as unknown as Record<string, unknown>, track.property, evaluation.value);
	}

	const filter = request.nodes !== undefined ? new Set(request.nodes) : null;
	const items: EvaluatedNode[] = [];
	let truncated = false;

	const pushItem = (
		key: string,
		nodeId: string,
		world: WorldTrs,
		nodeValues: MutableNodeValues
	): void => {
		if (filter !== null && !filter.has(nodeId) && !filter.has(key)) return;
		if (items.length >= MAX_ITEMS) {
			truncated = true;
			return;
		}
		const opacity =
			typeof nodeValues.opacity === 'number' ? nodeValues.opacity : 1;
		const materialOpacity =
			typeof nodeValues.material.opacity === 'number' ? nodeValues.material.opacity : 1;
		const visible = nodeValues.visible !== false;
		const text = textInfo(nodeValues, contentLocale, compiled.defaultLocale);
		items.push({
			key,
			nodeId,
			world: worldToJson(world),
			visible,
			opacity: round(opacity * materialOpacity),
			bounds: null,
			...(text !== undefined ? { text } : {})
		});
	};

	// Authored nodes in tree order, with derived nodes after their owner.
	const worlds: WorldTrs[] = [];
	authored.forEach((entry, index) => {
		const parentWorld = entry.parentIndex >= 0 ? worlds[entry.parentIndex]! : IDENTITY_WORLD;
		const nodeValues = values.get(entry.node.id)!;
		const world = composeWorld(parentWorld, nodeValues);
		worlds[index] = world;
		pushItem(entry.node.id, entry.node.id, world, nodeValues);
		const derived = compiled.derivedNodes[entry.node.id];
		if (derived) {
			for (const derivedNode of derived) {
				const derivedValues = values.get(derivedNode.id);
				if (!derivedValues) continue;
				const derivedWorld = composeWorld(world, derivedValues);
				pushItem(derivedNode.id, entry.node.id, derivedWorld, derivedValues);
			}
		}
	});

	const roundedParams: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(params)) roundedParams[key] = roundValue(value);

	return {
		time: round(time),
		camera: DEFAULT_CAMERA,
		items,
		params: roundedParams,
		truncated
	};
}
