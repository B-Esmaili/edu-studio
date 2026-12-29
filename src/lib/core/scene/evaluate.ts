// Frame evaluation (docs sections 5.3 and 9.6, ANIM-002/RENDER-001).
// evaluateFrame(compiled, time, opts) is pure: the same compiled scene, time and
// parameters always give the same FrameState. No accumulated frame state.

import { compileExpression, evaluateExpression, type EvalEnv } from '../expr/index.ts';
import { evaluateTrack } from '../animation/tracks.ts';
import { eulerToQuaternion, type Quaternion } from '../animation/interpolate.ts';
import { composeMatrix, multiplyMatrix4 } from '../geometry/compose/transform.ts';
import {
	buildGeometrySpecCached,
	createGeometryBuildCache,
	type GeometryBuildCache
} from '../geometry/cache.ts';
import type { BuiltGeometry } from '../geometry/primitives.ts';
import { createGeometryBuildOptions } from './geometryEval.ts';
import {
	checkMorphCompatibility,
	geometryForPrimitive,
	resolveMorphTarget
} from './nodeGeometry.ts';
import { resolveLocalizedText, type NormalizedNode } from './normalize.ts';
import { resolveParametersFromDefinitions } from './parameters.ts';
import type { CompiledScene } from './compile.ts';
import type { GeometrySpec, ParameterDef, Space, TextDirection } from '../ir/types.ts';
import type { ModuleRegistry, SimValue } from '../module/sdk.ts';
import type {
	CameraState,
	FrameState,
	LeaderLine,
	MathPlacement,
	RenderItem,
	ResolvedLight,
	ResolvedMaterial,
	SimSnapshot,
	TextPlacement
} from './frame.ts';
import { evaluateSimulations, lookupOutputPath, lookupSimOutput, simOutputsById } from './simulate.ts';
import type { TextBox, TextTypography } from './frameTypes.ts';
import type { FontProvider, TextLayoutInput } from '../text/types.ts';
import { LayoutCache, layoutTextCached } from '../text/cache.ts';
import { LAYOUT_VERSION } from '../text/layout.ts';
import { resolveDirection } from '../text/bidi.ts';
import { isPersianLocale } from '../text/normalize.ts';
import { DEFAULT_FONT_FAMILY, DEFAULT_MATERIAL_COLOR } from './normalize.ts';

export type Vec3 = [number, number, number];

export interface EvaluateOptions {
	/** Parameter overrides on top of document defaults. */
	params?: Record<string, unknown>;
	/** Node ids hidden by viewer interactions (toggleVisibility). */
	hidden?: readonly string[];
	/** Node ids highlighted by viewer hover interactions. */
	highlight?: readonly string[];
	/** Content locale override (viewer switch). */
	contentLocale?: string;
	/** Module registry for expression functions and evaluator node types. */
	registry?: ModuleRegistry;
	/** Fonts for text layout and missing-glyph counting. Without fonts, counts are 0. */
	fonts?: FontProvider;
	/** Optional shared layout cache (used when fonts are given). */
	layoutCache?: LayoutCache;
	/** Optional shared geometry build cache for morph compatibility checks. */
	geometryBuildCache?: GeometryBuildCache;
	/** Precomputed simulation snapshots (runtime runner). Without it, simulations run once here. */
	sim?: Record<string, SimSnapshot>;
}

/** Layout input for a resolved text placement (shared by evaluate, overlay and preview). */
export function textLayoutInput(placement: TextPlacement): TextLayoutInput {
	const typo = placement.typography;
	return {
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
}

export const DEFAULT_CAMERA_POSITION: Vec3 = [0, 4, 10];
export const DEFAULT_CAMERA_TARGET: Vec3 = [0, 0, 0];
export const DEFAULT_CAMERA_FOV = 50;

const DEFAULT_MATERIAL: ResolvedMaterial = {
	color: DEFAULT_MATERIAL_COLOR,
	opacity: 1,
	unlit: true,
	metalness: 0,
	roughness: 1,
	emissive: null,
	side: 'front',
	depthTest: true,
	line: null
};

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson(value: unknown): unknown {
	if (value === null || typeof value !== 'object') return value;
	if (Array.isArray(value)) return value.map(cloneJson);
	const out: Record<string, unknown> = {};
	for (const [key, child] of Object.entries(value as Record<string, unknown>)) out[key] = cloneJson(child);
	return out;
}

function asVec3(value: unknown, fallback: Vec3): Vec3 {
	if (Array.isArray(value) && value.length === 3) {
		const [x, y, z] = value;
		if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number') {
			if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) return [x, y, z];
		}
	}
	return fallback;
}

function asScaleVec(value: unknown): Vec3 {
	if (typeof value === 'number' && Number.isFinite(value)) return [value, value, value];
	if (Array.isArray(value) && value.length === 3) {
		const [x, y, z] = value;
		if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number') return [x, y, z];
	}
	return [1, 1, 1];
}

function asNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
	return typeof value === 'boolean' ? value : fallback;
}

function asString(value: unknown, fallback: string): string {
	return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function multiplyQuaternion(a: Quaternion, b: Quaternion): Quaternion {
	return {
		x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
		y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
		z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
		w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
	};
}

function rotateVector(q: Quaternion, v: Vec3): Vec3 {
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

export interface WorldTrs {
	position: Vec3;
	quaternion: Quaternion;
	scale: Vec3;
}

export const IDENTITY_TRS: WorldTrs = {
	position: [0, 0, 0],
	quaternion: { x: 0, y: 0, z: 0, w: 1 },
	scale: [1, 1, 1]
};

export function composeTrs(parent: WorldTrs, position: Vec3, rotation: Vec3, scale: Vec3): WorldTrs {
	const scaled: Vec3 = [
		parent.scale[0] * position[0],
		parent.scale[1] * position[1],
		parent.scale[2] * position[2]
	];
	const rotated = rotateVector(parent.quaternion, scaled);
	const localQ = eulerToQuaternion(rotation);
	return {
		position: [
			parent.position[0] + rotated[0],
			parent.position[1] + rotated[1],
			parent.position[2] + rotated[2]
		],
		quaternion: multiplyQuaternion(parent.quaternion, localQ),
		scale: [
			parent.scale[0] * scale[0],
			parent.scale[1] * scale[1],
			parent.scale[2] * scale[2]
		]
	};
}

/** Column-major 4x4 matrix from world TRS. */
export function trsToMatrix(world: WorldTrs): Float32Array {
	const { x, y, z, w } = world.quaternion;
	const [sx, sy, sz] = world.scale;
	const x2 = x + x;
	const y2 = y + y;
	const z2 = z + z;
	const xx = x * x2;
	const xy = x * y2;
	const xz = x * z2;
	const yy = y * y2;
	const yz = y * z2;
	const zz = z * z2;
	const wx = w * x2;
	const wy = w * y2;
	const wz = w * z2;
	const m = new Float32Array(16);
	m[0] = (1 - (yy + zz)) * sx;
	m[1] = (xy + wz) * sx;
	m[2] = (xz - wy) * sx;
	m[3] = 0;
	m[4] = (xy - wz) * sy;
	m[5] = (1 - (xx + zz)) * sy;
	m[6] = (yz + wx) * sy;
	m[7] = 0;
	m[8] = (xz + wy) * sz;
	m[9] = (yz - wx) * sz;
	m[10] = (1 - (xx + yy)) * sz;
	m[11] = 0;
	m[12] = world.position[0];
	m[13] = world.position[1];
	m[14] = world.position[2];
	m[15] = 1;
	return m;
}

function multiplyMatrices(a: Float32Array, b: Float32Array): Float32Array {
	const out = new Float32Array(16);
	for (let col = 0; col < 4; col++) {
		for (let row = 0; row < 4; row++) {
			let sum = 0;
			for (let k = 0; k < 4; k++) sum += a[k * 4 + row]! * b[col * 4 + k]!;
			out[col * 4 + row] = sum;
		}
	}
	return out;
}

// ---------------------------------------------------------------------------
// Parameters and expressions
// ---------------------------------------------------------------------------

function defaultParameterValue(parameter: ParameterDef): unknown {
	const record = parameter as unknown as Record<string, unknown>;
	if (record.default !== undefined) return cloneJson(record.default);
	const type = typeof record.type === 'string' ? record.type : '';
	if (type === 'number') return 0;
	if (type === 'vec3') return [0, 0, 0];
	if (type === 'boolean') return false;
	if (type === 'color') return '#000000';
	if (type === 'enum') return '';
	return null;
}

export function resolveParameters(
	compiled: CompiledScene,
	overrides: Record<string, unknown> = {}
): Record<string, unknown> {
	const params = resolveParametersFromDefinitions(compiled.parameters, overrides);
	// Unknown override keys stay available for callers that pass extra values.
	for (const [key, value] of Object.entries(overrides)) {
		if (!Object.prototype.hasOwnProperty.call(params, key)) params[key] = cloneJson(value);
	}
	return params;
}

function isExprString(value: unknown): value is { $expr: string } {
	return isRecord(value) && typeof value.$expr === 'string';
}

function resolveBindings(
	value: unknown,
	env: EvalEnv,
	functionLookup: (name: string) => ReturnType<ModuleRegistry['getExpressionFunction']>,
	depth = 0
): unknown {
	if (depth > 32 || value === null || typeof value !== 'object') return value;
	if (isRecord(value) && isRecord(value.$sim)) {
		const binding = value.$sim;
		const simId = typeof binding.sim === 'string' ? binding.sim : null;
		const path = typeof binding.path === 'string' ? binding.path : null;
		const outputs = isRecord(env.sim) ? (env.sim as Record<string, Record<string, SimValue>>) : null;
		if (simId === null || path === null || outputs === null) return value;
		const resolved = lookupOutputPath(outputs[simId], path);
		return resolved === undefined ? value : resolved;
	}
	if (isRecord(value) && value.$sim !== undefined) return value;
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
	const record = value as Record<string, unknown>;
	let changed = false;
	const out: Record<string, unknown> = {};
	for (const [key, child] of Object.entries(record)) {
		// Geometry specs keep their own expressions (u/v, curve x) for the geometry evaluators.
		if (key === 'geometry' && isRecord(child) && typeof child.kind === 'string') {
			out[key] = child;
			continue;
		}
		const resolved = resolveBindings(child, env, functionLookup, depth + 1);
		if (resolved !== child) changed = true;
		out[key] = resolved;
	}
	return changed ? out : value;
}

// ---------------------------------------------------------------------------
// Node values
// ---------------------------------------------------------------------------

interface MutableNodeValues {
	transform: { position: unknown; rotation: unknown; scale: unknown };
	visible: unknown;
	opacity: unknown;
	material: Record<string, unknown>;
	props: Record<string, unknown>;
}

function baseNodeValues(node: NormalizedNode | Record<string, unknown>): MutableNodeValues {
	const source = node as unknown as Record<string, unknown>;
	const props = isRecord(source.props) ? (cloneJson(source.props) as Record<string, unknown>) : {};
	const transform = isRecord(source.transform) ? source.transform : {};
	const material = isRecord(source.material) ? (cloneJson(source.material) as Record<string, unknown>) : {};
	return {
		transform: {
			position: cloneJson(transform.position ?? [0, 0, 0]),
			rotation: cloneJson(transform.rotation ?? [0, 0, 0]),
			scale: cloneJson(transform.scale ?? 1)
		},
		visible: source.visible ?? true,
		opacity: source.opacity ?? 1,
		material: {
			color: DEFAULT_MATERIAL_COLOR,
			opacity: 1,
			unlit: true,
			...material
		},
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
		if (next === null || typeof next !== 'object' || Array.isArray(next)) current[segment] = {};
		current = current[segment] as Record<string, unknown>;
	}
	current[segments[segments.length - 1]!] = value;
}

// ---------------------------------------------------------------------------
// Node type mapping
// ---------------------------------------------------------------------------

function isLineGeometry(spec: GeometrySpec): boolean {
	if (spec.kind === 'line' || spec.kind === 'polyline') return true;
	if (spec.kind === 'circle') return (spec.params?.filled ?? true) === false;
	return false;
}

function resolveMaterial(values: MutableNodeValues): ResolvedMaterial {
	const material = values.material;
	const line = isRecord(material.line)
		? {
				width: asNumber(material.line.width, 1),
				dashed: asBoolean(material.line.dashed, false),
				dashSize: asNumber(material.line.dashSize, 0.05),
				gapSize: asNumber(material.line.gapSize, 0.02)
			}
		: null;
	const side = material.side === 'back' || material.side === 'double' ? material.side : 'front';
	return {
		color: asString(material.color, DEFAULT_MATERIAL_COLOR),
		opacity: asNumber(material.opacity, 1),
		unlit: asBoolean(material.unlit, true),
		metalness: asNumber(material.metalness, 0),
		roughness: asNumber(material.roughness, 1),
		emissive: typeof material.emissive === 'string' ? material.emissive : null,
		side,
		depthTest: asBoolean(material.depthTest, true),
		line
	};
}

/** Project a world point to screen pixels; null when behind the camera. */
function projectPoint(
	camera: CameraState,
	width: number,
	height: number,
	point: Vec3
): [number, number] | null {
	const fx = camera.target[0] - camera.position[0];
	const fy = camera.target[1] - camera.position[1];
	const fz = camera.target[2] - camera.position[2];
	const fLen = Math.hypot(fx, fy, fz);
	if (!(fLen > 1e-9)) return null;
	const f: Vec3 = [fx / fLen, fy / fLen, fz / fLen];
	const rx = f[1] * camera.up[2] - f[2] * camera.up[1];
	const ry = f[2] * camera.up[0] - f[0] * camera.up[2];
	const rz = f[0] * camera.up[1] - f[1] * camera.up[0];
	const rLen = Math.hypot(rx, ry, rz);
	if (!(rLen > 1e-9)) return null;
	const right: Vec3 = [rx / rLen, ry / rLen, rz / rLen];
	const up: Vec3 = [
		right[1] * f[2] - right[2] * f[1],
		right[2] * f[0] - right[0] * f[2],
		right[0] * f[1] - right[1] * f[0]
	];
	const vx = point[0] - camera.position[0];
	const vy = point[1] - camera.position[1];
	const vz = point[2] - camera.position[2];
	const xv = vx * right[0] + vy * right[1] + vz * right[2];
	const yv = vx * up[0] + vy * up[1] + vz * up[2];
	const zv = vx * f[0] + vy * f[1] + vz * f[2];
	if (!(zv > 1e-6)) return null;
	const zoom = camera.zoom > 0 ? camera.zoom : 1;
	const tan = Math.tan((camera.fov * Math.PI) / 360) / zoom;
	if (!(tan > 1e-9)) return null;
	const aspect = height > 0 ? width / height : 1;
	const ndcX = xv / (zv * tan * aspect);
	const ndcY = yv / (zv * tan);
	return [(ndcX * 0.5 + 0.5) * width, (1 - (ndcY * 0.5 + 0.5)) * height];
}

function transformPoint(matrix: Float32Array, point: Vec3): Vec3 {
	return [
		matrix[0]! * point[0] + matrix[4]! * point[1] + matrix[8]! * point[2] + matrix[12]!,
		matrix[1]! * point[0] + matrix[5]! * point[1] + matrix[9]! * point[2] + matrix[13]!,
		matrix[2]! * point[0] + matrix[6]! * point[1] + matrix[10]! * point[2] + matrix[14]!
	];
}

function resolveTextPlacement(
	values: MutableNodeValues,
	space: Space,
	contentLocale: string,
	defaultLocale: string
): TextPlacement | null {
	const rawText = values.props.text;
	if (rawText === undefined) return null;
	if (typeof rawText !== 'string' && !isRecord(rawText)) return null;
	const record = isRecord(rawText) ? rawText : {};
	if (!(typeof rawText === 'string' || 'text' in record || 'localized' in record)) return null;
	let resolved: { text: string; lang: string; dir: TextDirection };
	try {
		resolved = resolveLocalizedText(rawText as never, contentLocale, defaultLocale);
	} catch {
		return null;
	}
	const typo = isRecord(values.props.typography) ? values.props.typography : {};
	const lang = typeof typo.lang === 'string' && typo.lang.length > 0 ? typo.lang : resolved.lang;
	const requestedDir = (typo.dir ?? resolved.dir) as 'auto' | TextDirection;
	const dir = resolveDirection(requestedDir, lang);
	const size = Math.max(0.0001, asNumber(typo.size, space === 'screen' ? 28 : 0.5));
	const typography: TextTypography = {
		size,
		weight: asNumber(typo.weight, 400),
		fontFamily: asString(typo.fontFamily, DEFAULT_FONT_FAMILY),
		lineHeight: asNumber(typo.lineHeight, isPersianLocale(lang) ? 1.6 : 1.5),
		align: typo.align === 'center' || typo.align === 'end' ? typo.align : 'start',
		wrap: typo.wrap === undefined ? typeof typo.maxWidth === 'number' : typo.wrap === true,
		lang,
		dir
	};
	if (typeof typo.maxWidth === 'number' && typo.maxWidth > 0) typography.maxWidth = typo.maxWidth;
	const rawBox = isRecord(values.props.box) ? values.props.box : {};
	const box: TextBox = {};
	if (Array.isArray(rawBox.anchor) && rawBox.anchor.length === 2) {
		box.anchor = [asNumber(rawBox.anchor[0], 0.5), asNumber(rawBox.anchor[1], 0.5)];
	}
	if (rawBox.anchorX === 'start' || rawBox.anchorX === 'center' || rawBox.anchorX === 'end') {
		box.anchorX = rawBox.anchorX;
	}
	if (
		rawBox.anchorY === 'top' ||
		rawBox.anchorY === 'middle' ||
		rawBox.anchorY === 'bottom' ||
		rawBox.anchorY === 'baseline'
	) {
		box.anchorY = rawBox.anchorY;
	}
	if (typeof rawBox.billboard === 'boolean') box.billboard = rawBox.billboard;
	return {
		text: resolved.text,
		lang,
		dir,
		typography,
		box,
		glyphCount: Array.from(resolved.text).length
	};
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

interface NodeOpState {
	create: { start: number; active: boolean; progress: number } | null;
	destroy: { start: number; active: boolean; progress: number } | null;
	draw?: number;
	reveal?: number;
	revealUnit?: 'word' | 'grapheme';
	highlight?: number;
	/** MathLayout part selectors: reveal progress keyed by selector. */
	partReveal?: Record<string, number>;
	/** MathLayout part selectors: highlight progress keyed by selector. */
	partHighlight?: Record<string, number>;
	morph?: { to: unknown; progress: number };
}

function emptyOpState(): NodeOpState {
	return { create: null, destroy: null };
}

export function evaluateFrame(
	compiled: CompiledScene,
	time: number,
	opts: EvaluateOptions = {}
): FrameState {
	const safeTime = Number.isFinite(time) ? Math.max(0, time) : 0;
	const params = resolveParameters(compiled, opts.params ?? {});
	const contentLocale = opts.contentLocale ?? compiled.contentLocale;
	const registry = opts.registry;
	const functionLookup = (name: string) => registry?.getExpressionFunction(name);
	const simSnapshots = opts.sim ?? evaluateSimulations(compiled, safeTime, params, registry);
	const definitions = compiled.definitions;
	const buildOptions = createGeometryBuildOptions(registry);
	const buildCache = opts.geometryBuildCache ?? createGeometryBuildCache();
	const geometryResolver = (key: string) => definitions[key];

	interface Entry {
		node: NormalizedNode;
		parentIndex: number;
		derivedOf: number | null;
		order: number;
	}
	const authored: Entry[] = [];
	const flatten = (nodes: readonly NormalizedNode[], parentIndex: number): void => {
		for (const node of nodes) {
			const index = authored.length;
			authored.push({ node, parentIndex, derivedOf: null, order: index });
			if (node.children) flatten(node.children, index);
		}
	};
	flatten(compiled.nodes, -1);

	const derivedEntries: Entry[] = [];
	for (let i = 0; i < authored.length; i++) {
		const entry = authored[i]!;
		const derived = compiled.derivedNodes[entry.node.id];
		if (!derived) continue;
		for (const node of derived) {
			derivedEntries.push({
				node: node as unknown as NormalizedNode,
				parentIndex: i,
				derivedOf: i,
				order: authored.length + derivedEntries.length
			});
		}
	}

	const values = new Map<string, MutableNodeValues>();
	const snapshots: Record<string, unknown> = {};
	for (const { node } of [...authored, ...derivedEntries]) {
		const base = baseNodeValues(node);
		values.set(node.id, base);
		snapshots[node.id] = cloneJson(base);
	}
	// `core.repeat` transforms may use `index`, so keep their raw bindings and
	// resolve them per instance instead of in the general binding pass.
	const repeatTransforms = new Map<string, unknown>();
	for (const { node } of [...authored, ...derivedEntries]) {
		if (node.type !== 'core.repeat') continue;
		const props = values.get(node.id)?.props;
		if (props && props.transform !== undefined) repeatTransforms.set(node.id, cloneJson(props.transform));
	}

	const baseEnv: EvalEnv = {
		params,
		time: safeTime,
		duration: compiled.duration,
		node: snapshots,
		sim: simOutputsById(simSnapshots)
	};

	const opStates = new Map<string, NodeOpState>();
	const focusTracks: Array<{ target: string; start: number; end: number; padding: number; instant: boolean; order: number; progress: number; active: boolean }> = [];

	for (const track of compiled.tracks) {
		const target = values.get(track.target);
		const kind = track.kind;
		if (kind === 'keys' || kind === 'set') {
			if (track.property === undefined || !target) continue;
			const baseValue = getPath(target as unknown as Record<string, unknown>, track.property);
			const evaluation = evaluateTrack(track, safeTime, { baseValue });
			if (!evaluation.active) continue;
			setPath(target as unknown as Record<string, unknown>, track.property, evaluation.value);
			continue;
		}
		const evaluation = evaluateTrack(track, safeTime, {});
		if (kind === 'create' || kind === 'destroy') {
			const state = opStates.get(track.target) ?? emptyOpState();
			const phase = {
				start: track.start,
				active: evaluation.active,
				progress: evaluation.active ? evaluation.progress : 1
			};
			if (kind === 'create') state.create = phase;
			else state.destroy = phase;
			opStates.set(track.target, state);
			continue;
		}
		if (!target) continue;
		if (kind === 'draw') {
			if (!evaluation.active) continue;
			const state = opStates.get(track.target) ?? emptyOpState();
			state.draw = evaluation.progress;
			opStates.set(track.target, state);
		} else if (kind === 'reveal') {
			if (!evaluation.active) continue;
			const state = opStates.get(track.target) ?? emptyOpState();
			if (track.part !== undefined) {
				state.partReveal = { ...(state.partReveal ?? {}), [track.part]: evaluation.progress };
			} else {
				state.reveal = evaluation.progress;
				state.revealUnit = track.unit ?? 'word';
			}
			opStates.set(track.target, state);
		} else if (kind === 'highlight') {
			if (!evaluation.active) continue;
			const state = opStates.get(track.target) ?? emptyOpState();
			if (track.part !== undefined) {
				state.partHighlight = { ...(state.partHighlight ?? {}), [track.part]: evaluation.progress };
			} else {
				state.highlight = evaluation.progress;
			}
			opStates.set(track.target, state);
		} else if (kind === 'morph') {
			if (!target || !evaluation.active) continue;
			const state = opStates.get(track.target) ?? emptyOpState();
			state.morph = { to: track.to, progress: evaluation.progress };
			opStates.set(track.target, state);
		} else if (kind === 'camera.focus') {
			if (!evaluation.active && !evaluation.held) continue;
			if (!(safeTime >= track.start)) continue;
			focusTracks.push({
				target: track.target,
				start: track.start,
				end: track.end,
				padding: track.padding ?? 1,
				instant: track.instant === true,
				order: track.order,
				progress: evaluation.active ? evaluation.progress : 1,
				active: true
			});
		}
	}

	// Expressions run after animation tracks (blueprint section 3.3 order):
	// `node["x"]` and `self` see track values, and a binding overrides a track
	// on the same property. Snapshots update after each node, so later nodes
	// see the results of earlier bindings.
	for (const [id, nodeValues] of values) snapshots[id] = cloneJson(nodeValues);
	for (const [id, nodeValues] of values) {
		const env: EvalEnv = { ...baseEnv, self: nodeValues as unknown as Record<string, unknown> };
		const resolved = resolveBindings(nodeValues, env, functionLookup) as MutableNodeValues;
		values.set(id, resolved);
		snapshots[id] = cloneJson(resolved);
	}

	const worlds = new Map<string, WorldTrs>();
	const resolveWorld = (entry: Entry): WorldTrs => {
		const cached = worlds.get(entry.node.id);
		if (cached) return cached;
		const nodeValues = values.get(entry.node.id)!;
		const parentWorld =
			entry.parentIndex >= 0 ? resolveWorld(authored[entry.parentIndex]!) : IDENTITY_TRS;
		const world = composeTrs(
			parentWorld,
			asVec3(nodeValues.transform.position, [0, 0, 0]),
			asVec3(nodeValues.transform.rotation, [0, 0, 0]),
			asScaleVec(nodeValues.transform.scale)
		);
		worlds.set(entry.node.id, world);
		return world;
	};

	const items: RenderItem[] = [];
	let cameraNode: { position: Vec3; target: Vec3; up: Vec3; fov: number; zoom: number } | null = null;
	const lights: ResolvedLight[] = [];
	let glyphs = 0;
	let instances = 0;
	interface PendingScreen {
		kind: 'label' | 'callout' | 'legend';
		nodeId: string;
		key: string;
		base: RenderItem;
		values: MutableNodeValues;
		matrix: Float32Array;
	}
	const pendingScreens: PendingScreen[] = [];

	const pushItem = (
		entry: Entry,
		key: string,
		nodeId: string,
		world: WorldTrs,
		nodeValues: MutableNodeValues,
		extra: Partial<RenderItem> = {}
	): void => {
		const type = entry.node.type;
		if (type === 'core.camera') {
			const props = nodeValues.props;
			if (props.active !== false && cameraNode === null) {
				cameraNode = {
					position: asVec3(props.position, world.position),
					target: asVec3(props.target, DEFAULT_CAMERA_TARGET),
					up: asVec3(props.up, [0, 1, 0]),
					fov: Math.max(1, asNumber(props.fov, DEFAULT_CAMERA_FOV)),
					zoom: asNumber(props.zoom, 1)
				};
			}
			return;
		}
		if (type === 'core.light') {
			const props = nodeValues.props;
			const kind = props.kind === 'ambient' || props.kind === 'point' ? props.kind : 'directional';
			lights.push({
				nodeId,
				kind,
				color: asString(props.color, '#ffffff'),
				intensity: asNumber(props.intensity, kind === 'ambient' ? 0.4 : 1),
				position: world.position,
				target: asVec3(props.target, [0, 0, 0])
			});
			return;
		}
		if (type === 'core.group') return;

		const material = resolveMaterial(nodeValues);
		const ops = opStates.get(nodeId);
		let opacity = asNumber(nodeValues.opacity, 1) * material.opacity;
		let visible = nodeValues.visible !== false;
		if (ops?.create) {
			if (safeTime < ops.create.start) visible = false;
			else if (ops.create.active) opacity *= Math.max(0, Math.min(1, ops.create.progress));
		}
		if (ops?.destroy) {
			if (safeTime > ops.destroy.start) {
				if (ops.destroy.active) opacity *= Math.max(0, 1 - ops.destroy.progress);
				else opacity = 0;
				if (ops.destroy.active && ops.destroy.progress >= 1) visible = false;
			}
		}
		opacity = Math.max(0, Math.min(1, opacity));

		const base: RenderItem = {
			key,
			nodeId,
			type,
			space: entry.node.space as Space,
			world: trsToMatrix(world),
			material,
			opacity,
			visible,
			order: entry.order,
			...(ops?.draw !== undefined ? { drawProgress: Math.max(0, Math.min(1, ops.draw)) } : {}),
			...(ops?.reveal !== undefined ? { reveal: Math.max(0, Math.min(1, ops.reveal)) } : {}),
			...(ops?.reveal !== undefined && ops.revealUnit !== undefined ? { revealUnit: ops.revealUnit } : {}),
			...(ops?.highlight !== undefined ? { highlight: Math.max(0, Math.min(1, ops.highlight)) } : {}),
			...extra
		};

		if (type === 'core.math') {
			const props = nodeValues.props;
			const tex = asString(props.tex, '');
			if (tex.length === 0) return;
			const display = props.display !== false;
			const typo = isRecord(props.typography) ? props.typography : {};
			const space = entry.node.space as Space;
			const align =
				typo.align === 'start' || typo.align === 'end'
					? typo.align
					: display
						? 'center'
						: (typo.align === 'center' ? 'center' : 'start');
			const rawBox = isRecord(props.box) ? props.box : {};
			const anchor: [number, number] = Array.isArray(rawBox.anchor)
				? [asNumber(rawBox.anchor[0], 0.5), asNumber(rawBox.anchor[1], 0.5)]
				: [0.5, 0.5];
			const partEffects: NonNullable<MathPlacement['partEffects']> = {};
			for (const [part, reveal] of Object.entries(ops?.partReveal ?? {})) {
				partEffects[part] = { ...(partEffects[part] ?? {}), reveal };
			}
			for (const [part, highlight] of Object.entries(ops?.partHighlight ?? {})) {
				partEffects[part] = { ...(partEffects[part] ?? {}), highlight };
			}
			const placement: MathPlacement = {
				source: {
					tex,
					display,
					...(typeof props.fallback === 'string' && props.fallback.length > 0
						? { fallback: props.fallback }
						: {})
				},
				size: Math.max(0.0001, asNumber(typo.size, space === 'screen' ? 32 : 0.6)),
				align,
				fontFamily: asString(typo.fontFamily, DEFAULT_FONT_FAMILY),
				weight: asNumber(typo.weight, 400),
				lang: typeof typo.lang === 'string' && typo.lang.length > 0 ? typo.lang : contentLocale,
				...(space === 'screen' ? { anchor } : {}),
				...(Object.keys(partEffects).length > 0 ? { partEffects } : {})
			};
			items.push({ ...base, math: placement });
			return;
		}

		if (type === 'core.label' || type === 'core.callout' || type === 'core.legend') {
			pendingScreens.push({
				kind: type === 'core.label' ? 'label' : type === 'core.callout' ? 'callout' : 'legend',
				nodeId,
				key,
				base: { ...base, space: 'screen' },
				values: nodeValues,
				matrix: base.world
			});
			return;
		}

		if (type === 'core.text') {
			const text = resolveTextPlacement(nodeValues, entry.node.space as Space, contentLocale, compiled.defaultLocale);
			if (!text) return;
			glyphs += text.glyphCount;
			items.push({ ...base, text });
			return;
		}

		// `core.repeat`: one render item with an instance matrix list computed from the index.
		if (type === 'core.repeat') {
			const props = nodeValues.props;
			if (!isRecord(props.geometry)) return;
			const geometry = props.geometry as GeometrySpec;
			const count = Math.max(0, Math.min(10000, Math.floor(asNumber(props.count, 4))));
			if (count === 0) return;
			const layout = props.layout === 'grid' || props.layout === 'circle' ? props.layout : 'line';
			const step = asVec3(props.step, layout === 'grid' ? [1, 0, 1] : [1, 0, 0]);
			const columns = Math.max(1, Math.floor(asNumber(props.columns, Math.ceil(Math.sqrt(count)))));
			const radius = Math.max(0, asNumber(props.radius, 1));
			const rawTransform = repeatTransforms.get(nodeId);
			const matrices = new Float32Array(count * 16);
			for (let index = 0; index < count; index++) {
				let placementPosition: Vec3;
				if (layout === 'grid') {
					const col = index % columns;
					const row = Math.floor(index / columns);
					placementPosition = [col * step[0], 0, row * step[2]];
				} else if (layout === 'circle') {
					const angle = (index / count) * Math.PI * 2;
					placementPosition = [Math.cos(angle) * radius, 0, Math.sin(angle) * radius];
				} else {
					placementPosition = [index * step[0], index * step[1], index * step[2]];
				}
				let local = composeMatrix();
				if (rawTransform !== undefined) {
					const env: EvalEnv = {
						...baseEnv,
						self: nodeValues as unknown as Record<string, unknown>,
						index
					};
					const resolved = resolveBindings(rawTransform, env, functionLookup);
					const record = isRecord(resolved) ? resolved : {};
					local = composeMatrix({
						position: asVec3(record.position, [0, 0, 0]),
						rotation: asVec3(record.rotation, [0, 0, 0]),
						scale: asScaleVec(record.scale)
					});
				}
				matrices.set(
					multiplyMatrix4(composeMatrix({ position: placementPosition }), local),
					index * 16
				);
			}
			instances += count;
			items.push({ ...base, geometry, instances: matrices });
			return;
		}

		// Primitive node types.
		let geometry: GeometrySpec | null = geometryForPrimitive(type, nodeValues.props);
		if (geometry === null && isRecord(nodeValues.props.geometry)) {
			geometry = nodeValues.props.geometry as GeometrySpec;
		}
		if (geometry !== null) {
			if (geometry.kind === 'instances') {
				instances += Math.max(0, geometry.transforms.length);
			}
			const line = isLineGeometry(geometry);
			const resolvedMaterial: ResolvedMaterial = {
				...material,
				line: line ? material.line ?? { width: 1, dashed: false, dashSize: 0.05, gapSize: 0.02 } : material.line
			};
			let morph: RenderItem['morph'];
			if (ops?.morph) {
				const targetSpec = resolveMorphTarget(
					ops.morph.to,
					authored.map((item) => ({ node: item.node })),
					definitions
				);
				if (targetSpec) {
					const compatibility = checkMorphCompatibility(
						geometry,
						targetSpec,
						definitions,
						buildOptions,
						buildCache
					);
					if (compatibility.ok) {
						morph = {
							from: geometry,
							to: targetSpec,
							progress: Math.max(0, Math.min(1, ops.morph.progress))
						};
					}
				}
			}
			items.push({ ...base, material: resolvedMaterial, geometry, ...(morph ? { morph } : {}) });
			return;
		}

		// Evaluator-backed node types (module SDK).
		const def = registry?.getNodeType(type);
		if (def?.evaluate) {
			try {
				const derivedItems = def.evaluate(entry.node as Parameters<typeof def.evaluate>[0], {
					time: safeTime,
					duration: compiled.duration,
					props: nodeValues.props,
					params,
					sim: (simId: string, path: string): SimValue | undefined =>
						lookupSimOutput(simSnapshots, simId, path)
				});
				for (const derived of derivedItems) {
					if (!derived.geometry) continue;
					const localWorld = composeTrs(
						world,
						asVec3(derived.transform?.position, [0, 0, 0]),
						asVec3(derived.transform?.rotation, [0, 0, 0]),
						asScaleVec(derived.transform?.scale ?? 1)
					);
					items.push({
						...base,
						key: `${nodeId}/${derived.slot}`,
						world: trsToMatrix(localWorld),
						geometry: derived.geometry,
						opacity: opacity * asNumber(derived.opacity, 1),
						visible: visible && derived.visible !== false,
						...(derived.material ? { material: { ...material, ...(derived.material as object) } } : {})
					});
				}
			} catch {
				// Evaluator failures do not break the frame.
			}
		}
	};

	// Authored nodes in tree order, with derived nodes after their owner.
	for (let i = 0; i < authored.length; i++) {
		const entry = authored[i]!;
		const nodeValues = values.get(entry.node.id)!;
		const world = resolveWorld(entry);
		pushItem(entry, entry.node.id, entry.node.id, world, nodeValues);
		for (const derivedEntry of derivedEntries) {
			if (derivedEntry.derivedOf !== i) continue;
			const derivedValues = values.get(derivedEntry.node.id)!;
			const derivedWorld = composeTrs(
				world,
				asVec3(derivedValues.transform.position, [0, 0, 0]),
				asVec3(derivedValues.transform.rotation, [0, 0, 0]),
				asScaleVec(derivedValues.transform.scale)
			);
			worlds.set(derivedEntry.node.id, derivedWorld);
			pushItem(derivedEntry, derivedEntry.node.id, entry.node.id, derivedWorld, derivedValues);
		}
	}

	// World-space bounds of a node subtree (geometry, instances and text),
	// used by camera.focus. Overlapping items widen the box.
	const subtreeBounds = (targetId: string): { min: Vec3; max: Vec3 } | null => {
		const subtree = new Set<string>();
		for (let i = 0; i < authored.length; i++) {
			let cursor = i;
			let inside = false;
			while (cursor >= 0) {
				if (authored[cursor]!.node.id === targetId) {
					inside = true;
					break;
				}
				cursor = authored[cursor]!.parentIndex;
			}
			if (inside) subtree.add(authored[i]!.node.id);
		}
		if (subtree.size === 0) return null;
		const min: Vec3 = [Infinity, Infinity, Infinity];
		const max: Vec3 = [-Infinity, -Infinity, -Infinity];
		const addPoint = (x: number, y: number, z: number, m: ArrayLike<number>): void => {
			const wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
			const wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
			const wz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
			if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) return;
			if (wx < min[0]) min[0] = wx;
			if (wy < min[1]) min[1] = wy;
			if (wz < min[2]) min[2] = wz;
			if (wx > max[0]) max[0] = wx;
			if (wy > max[1]) max[1] = wy;
			if (wz > max[2]) max[2] = wz;
		};
		const addBox = (bMin: Vec3, bMax: Vec3, m: ArrayLike<number>): void => {
			for (let c = 0; c < 8; c++) {
				addPoint(
					c & 1 ? bMax[0] : bMin[0],
					c & 2 ? bMax[1] : bMin[1],
					c & 4 ? bMax[2] : bMin[2],
					m
				);
			}
		};
		for (const item of items) {
			if (!subtree.has(item.nodeId) || item.space === 'screen') continue;
			if (item.text) {
				const placement = item.text;
				const halfW = Math.max(0.2, placement.glyphCount * 0.3) * placement.typography.size;
				const halfH = placement.typography.size * 0.6;
				addBox([-halfW, -halfH, 0], [halfW, halfH, 0], item.world);
				continue;
			}
			const spec = item.morph?.from ?? item.geometry;
			if (!spec) continue;
			const built = buildGeometrySpecCached(spec, geometryResolver, buildOptions, buildCache);
			if (!built) continue;
			if (built.kind === 'line') {
				const points = built.data.points;
				const lineMin: Vec3 = [Infinity, Infinity, Infinity];
				const lineMax: Vec3 = [-Infinity, -Infinity, -Infinity];
				for (let i = 0; i + 2 < points.length; i += 3) {
					for (let axis = 0; axis < 3; axis++) {
						const value = points[i + axis]!;
						if (value < lineMin[axis]!) lineMin[axis] = value;
						if (value > lineMax[axis]!) lineMax[axis] = value;
					}
				}
				if (Number.isFinite(lineMin[0])) addBox(lineMin, lineMax, item.world);
				continue;
			}
			const bounds = built.data.bounds;
			if (built.kind === 'instanced') {
				for (let i = 0; i + 15 < built.matrices.length; i += 16) {
					addBox(bounds.min, bounds.max, multiplyMatrices(item.world, built.matrices.subarray(i, i + 16)));
				}
			} else if (item.instances) {
				for (let i = 0; i + 15 < item.instances.length; i += 16) {
					addBox(bounds.min, bounds.max, multiplyMatrices(item.world, item.instances.subarray(i, i + 16)));
				}
			} else {
				addBox(bounds.min, bounds.max, item.world);
			}
		}
		if (!Number.isFinite(min[0]) || !Number.isFinite(max[0])) return null;
		return { min, max };
	};

	// Camera: active camera node or default, then camera.focus tracks.
	let camera: CameraState = cameraNode
		? {
				projection: 'perspective',
				position: [...(cameraNode as { position: Vec3 }).position] as Vec3,
				target: [...(cameraNode as { target: Vec3 }).target] as Vec3,
				up: [...(cameraNode as { up: Vec3 }).up] as Vec3,
				fov: (cameraNode as { fov: number }).fov,
				zoom: (cameraNode as { zoom: number }).zoom
			}
		: {
				projection: 'perspective',
				position: [...DEFAULT_CAMERA_POSITION] as Vec3,
				target: [...DEFAULT_CAMERA_TARGET] as Vec3,
				up: [0, 1, 0],
				fov: DEFAULT_CAMERA_FOV,
				zoom: 1
			};

	if (focusTracks.length > 0) {
		focusTracks.sort((a, b) => a.order - b.order);
		const focus = focusTracks[focusTracks.length - 1]!;
		const bounds = subtreeBounds(focus.target);
		if (bounds) {
			const eased = focus.instant ? 1 : focus.progress;
			const center: Vec3 = [
				(bounds.min[0] + bounds.max[0]) / 2,
				(bounds.min[1] + bounds.max[1]) / 2,
				(bounds.min[2] + bounds.max[2]) / 2
			];
			const halfDiagonal = 0.5 * Math.hypot(
				bounds.max[0] - bounds.min[0],
				bounds.max[1] - bounds.min[1],
				bounds.max[2] - bounds.min[2]
			);
			const radius = Math.max(0.01, halfDiagonal);
			const padding = Math.max(0.05, focus.padding);
			const fovRad = (camera.fov * Math.PI) / 180;
			const distance = (radius / Math.max(0.05, Math.sin(fovRad / 2))) * padding;
			// Keep the current view direction from the camera to its target.
			let dx = camera.position[0] - camera.target[0];
			let dy = camera.position[1] - camera.target[1];
			let dz = camera.position[2] - camera.target[2];
			let length = Math.hypot(dx, dy, dz);
			if (!(length > 1e-6)) {
				dx = 0;
				dy = 0.35;
				dz = 1;
				length = Math.hypot(dx, dy, dz);
			}
			const endPos: Vec3 = [
				center[0] + (dx / length) * distance,
				center[1] + (dy / length) * distance,
				center[2] + (dz / length) * distance
			];
			const startPos: Vec3 = [...camera.position] as Vec3;
			const startTarget: Vec3 = [...camera.target] as Vec3;
			const lerp = (a: number, b: number): number => a + (b - a) * eased;
			camera = {
				...camera,
				target: [lerp(startTarget[0], center[0]), lerp(startTarget[1], center[1]), lerp(startTarget[2], center[2])],
				position: [lerp(startPos[0], endPos[0]), lerp(startPos[1], endPos[1]), lerp(startPos[2], endPos[2])]
			};
		}
	}

	// World-anchored labels, callouts and legends (RENDER-009): projected after
	// the final camera (including camera.focus) is known.
	if (pendingScreens.length > 0) {
		const stageWidth = Math.max(1, compiled.settings.width);
		const stageHeight = Math.max(1, compiled.settings.height);
		const projectWorld = (point: Vec3, matrix?: Float32Array): [number, number] | null => {
			const world = matrix ? transformPoint(matrix, point) : point;
			return projectPoint(camera, stageWidth, stageHeight, world);
		};
		const targetWorld = (target: unknown, matrix: Float32Array, local?: Vec3): Vec3 => {
			if (local) return transformPoint(matrix, local);
			if (typeof target === 'string') {
				const nodeWorld = worlds.get(target);
				if (nodeWorld) return nodeWorld.position;
			}
			return transformPoint(matrix, [0, 0, 0]);
		};
		for (const pending of pendingScreens) {
			const props = pending.values.props;
			if (pending.kind === 'label') {
				const pointLocal = asVec3(props.point, [0, 0, 0]);
				const hasPoint = Array.isArray(props.point);
				const pointWorld = hasPoint
					? transformPoint(pending.matrix, pointLocal)
					: targetWorld(props.target, pending.matrix);
				const projected = projectWorld(pointWorld);
				if (!projected) continue;
				const placement = resolveTextPlacement(pending.values, 'screen', contentLocale, compiled.defaultLocale);
				if (!placement) continue;
				const rawTypo = isRecord(props.typography) ? props.typography : {};
				if (typeof rawTypo.size !== 'number') placement.typography.size = 16;
				const offsetRaw = props.offset;
				const offset: [number, number] =
					Array.isArray(offsetRaw) && offsetRaw.length === 2
						? [asNumber(offsetRaw[0], 0), asNumber(offsetRaw[1], -24)]
						: [0, -24];
				const dx = (placement.dir === 'rtl' ? -1 : 1) * offset[0];
				const nx = (projected[0] + dx) / stageWidth;
				const ny = (projected[1] + offset[1]) / stageHeight;
				const box = placement.box;
				placement.box = {
					...box,
					anchor: [nx, ny],
					anchorX: box.anchorX ?? 'center',
					anchorY: box.anchorY ?? 'middle'
				};
				const leader: LeaderLine | undefined = props.leader === true
					? {
							x1: projected[0] / stageWidth,
							y1: projected[1] / stageHeight,
							x2: nx,
							y2: ny,
							color: pending.base.material.color,
							width: 1.5
						}
					: undefined;
				glyphs += placement.glyphCount;
				items.push({ ...pending.base, text: placement, ...(leader ? { leader } : {}) });
				continue;
			}
			if (pending.kind === 'callout') {
				const tempValues: MutableNodeValues = {
					...pending.values,
					props: { ...props, box: {} }
				};
				const placement = resolveTextPlacement(tempValues, 'screen', contentLocale, compiled.defaultLocale);
				if (!placement) continue;
				const rawTypo = isRecord(props.typography) ? props.typography : {};
				if (typeof rawTypo.size !== 'number') placement.typography.size = 18;
				const anchor: [number, number] = Array.isArray(props.anchor)
					? [asNumber(props.anchor[0], 0.78), asNumber(props.anchor[1], 0.28)]
					: [0.78, 0.28];
				placement.box = {
					...placement.box,
					anchor,
					anchorX: placement.box.anchorX ?? 'center',
					anchorY: placement.box.anchorY ?? 'middle'
				};
				let leader: LeaderLine | undefined;
				const hasTarget = props.target !== undefined || props.targetPoint !== undefined;
				if (hasTarget || props.leader === true) {
					const targetPoint = Array.isArray(props.targetPoint)
						? transformPoint(pending.matrix, asVec3(props.targetPoint, [0, 0, 0]))
						: targetWorld(props.target, pending.matrix);
					const projected = projectWorld(targetPoint);
					if (projected) {
						leader = {
							x1: projected[0] / stageWidth,
							y1: projected[1] / stageHeight,
							x2: anchor[0],
							y2: anchor[1],
							color: pending.base.material.color,
							width: 1.5
						};
					}
				}
				const panel = {
					padding: Math.max(0, asNumber(props.padding, 14)),
					color: pending.base.material.color,
					fill: 'rgba(15, 23, 42, 0.86)'
				};
				glyphs += placement.glyphCount;
				items.push({
					...pending.base,
					text: placement,
					panel,
					...(leader ? { leader } : {})
				});
				continue;
			}
			// Legend rows with color swatches.
			const rawItems = Array.isArray(props.items) ? props.items : [];
			if (rawItems.length === 0) continue;
			const typo = isRecord(props.typography) ? props.typography : {};
			const size = typeof typo.size === 'number' && typo.size > 0 ? typo.size : 16;
			const anchor: [number, number] = Array.isArray(props.anchor)
				? [asNumber(props.anchor[0], 0.92), asNumber(props.anchor[1], 0.1)]
				: [0.92, 0.1];
			const rowGap = Math.max(0, asNumber(props.rowGap, 0.35));
			let rowCursor = anchor[1];
			rawItems.forEach((rawItem, index) => {
				if (!isRecord(rawItem) || rawItem.label === undefined) return;
				const tempValues: MutableNodeValues = {
					...pending.values,
					props: {
						text: rawItem.label,
						typography: { ...typo, size },
						box: { anchor: [anchor[0], rowCursor] }
					}
				};
				const placement = resolveTextPlacement(tempValues, 'screen', contentLocale, compiled.defaultLocale);
				if (!placement) return;
				const box = placement.box;
				placement.box = {
					...box,
					anchor: [anchor[0], rowCursor],
					anchorX: box.anchorX ?? (placement.dir === 'rtl' ? 'end' : 'start'),
					anchorY: box.anchorY ?? 'top'
				};
				rowCursor += (size * (placement.typography.lineHeight + rowGap)) / stageHeight;
				glyphs += placement.glyphCount;
				items.push({
					...pending.base,
					key: `${pending.key}/row-${index}`,
					text: placement,
					swatch: asString(rawItem.color, '#ffffff')
				});
			});
		}
	}

	const hidden = opts.hidden && opts.hidden.length > 0 ? new Set(opts.hidden) : null;
	if (hidden) {
		for (const item of items) {
			for (const id of hidden) {
				if (item.nodeId === id || item.key === id || item.key.startsWith(`${id}/`)) {
					item.visible = false;
					break;
				}
			}
		}
	}

	const highlighted = opts.highlight && opts.highlight.length > 0 ? new Set(opts.highlight) : null;
	if (highlighted) {
		for (const item of items) {
			for (const id of highlighted) {
				if (item.nodeId === id || item.key === id || item.key.startsWith(`${id}/`)) {
					item.highlight = Math.max(item.highlight ?? 0, 1);
					break;
				}
			}
		}
	}

	if (lights.length === 0) {
		lights.push(
			{ nodeId: 'default-ambient', kind: 'ambient', color: '#ffffff', intensity: 0.6, position: [0, 0, 0], target: [0, 0, 0] },
			{ nodeId: 'default-directional', kind: 'directional', color: '#ffffff', intensity: 1.2, position: [5, 10, 7], target: [0, 0, 0] }
		);
	}

	// Real missing-glyph count for all text items (screen and world) when fonts
	// are given. Layouts are shared through the cache with the renderer.
	let missingGlyphs = 0;
	if (opts.fonts) {
		const cache = opts.layoutCache ?? new LayoutCache();
		for (const item of items) {
			if (!item.text) continue;
			const layout = layoutTextCached(cache, opts.fonts, textLayoutInput(item.text), LAYOUT_VERSION);
			missingGlyphs += layout.missing.length;
		}
	}

	return {
		time: safeTime,
		params,
		camera,
		lights,
		items,
		sim: simSnapshots,
		stats: { items: items.length, glyphs, instances, missingGlyphs },
		background: compiled.settings.background,
		width: compiled.settings.width,
		height: compiled.settings.height,
		contentLocale,
		missingGlyphs
	};
}

export { isRecord };
