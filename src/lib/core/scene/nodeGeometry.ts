// Node geometry resolution and morph compatibility checks (ANIM-006, docs
// section 9.8). Shared by frame evaluation and validation so both layers agree
// on which geometry a node carries and which morph pairs are compatible.

import type { GeometrySpec } from '../ir/types.ts';
import {
	buildGeometrySpec,
	stableGeometryJson,
	type BuildGeometryOptions,
	type BuiltGeometry,
	type GeometryResolver
} from '../geometry/primitives.ts';
import { buildGeometrySpecCached, type GeometryBuildCache } from '../geometry/cache.ts';

type Vec3 = [number, number, number];

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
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

/** Geometry spec carried by a primitive node type, or null for other types. */
export function geometryForPrimitive(type: string, props: Record<string, unknown>): GeometrySpec | null {
	switch (type) {
		case 'primitive.sphere':
			return { kind: 'sphere', params: { ...(typeof props.radius === 'number' ? { radius: props.radius } : {}) } };
		case 'primitive.box':
			return { kind: 'box', ...(Array.isArray(props.size) ? { params: { size: props.size as Vec3 } } : {}) };
		case 'primitive.plane':
			return {
				kind: 'plane',
				params: {
					...(typeof props.width === 'number' ? { width: props.width } : {}),
					...(typeof props.height === 'number' ? { height: props.height } : {})
				}
			};
		case 'primitive.arrow':
			return {
				kind: 'arrow',
				params: {
					from: asVec3(props.from, [0, 0, 0]),
					to: asVec3(props.to, [1, 0, 0]),
					...(typeof props.shaftRadius === 'number'
						? { shaftRadius: props.shaftRadius }
						: typeof props.thickness === 'number'
							? { shaftRadius: props.thickness }
							: {}),
					...(typeof props.headRadius === 'number' ? { headRadius: props.headRadius } : {}),
					...(typeof props.headLength === 'number' ? { headLength: props.headLength } : {}),
					...(props.flat === true ? { flat: true } : {})
				}
			};
		case 'primitive.line':
			return {
				kind: 'line',
				params: {
					from: asVec3(props.from, [0, 0, 0]),
					to: asVec3(props.to, [1, 0, 0])
				}
			};
		case 'primitive.circle':
			return {
				kind: 'circle',
				params: {
					...(typeof props.radius === 'number' ? { radius: props.radius } : {}),
					...(typeof props.startAngle === 'number' ? { startAngle: props.startAngle } : {}),
					...(typeof props.endAngle === 'number' ? { endAngle: props.endAngle } : {}),
					...(typeof props.filled === 'boolean' ? { filled: props.filled } : {})
				}
			};
		default:
			return null;
	}
}

/** Geometry spec of a node: explicit `props.geometry`, else the primitive mapping. */
export function nodeGeometrySpec(
	type: string,
	props: Record<string, unknown>
): GeometrySpec | null {
	if (isRecord(props.geometry) && typeof props.geometry.kind === 'string') {
		return props.geometry as unknown as GeometrySpec;
	}
	return geometryForPrimitive(type, props);
}

export interface NodeGeometryEntry {
	node: { id: string; type: string; props?: Record<string, unknown> };
}

/**
 * Resolve a morph destination. `to` is a geometry definition key, a node id,
 * or an inline geometry spec. Returns null when it cannot be resolved.
 */
export function resolveMorphTarget(
	to: unknown,
	nodes: ReadonlyMap<string, NodeGeometryEntry> | readonly NodeGeometryEntry[],
	definitions: Record<string, GeometrySpec> | undefined,
	depth = 0
): GeometrySpec | null {
	if (depth > 4 || to === null || to === undefined) return null;
	if (typeof to === 'string') {
		const ref = definitions?.[to];
		if (ref) return ref;
		const list = Array.isArray(nodes) ? nodes : [...(nodes as ReadonlyMap<string, NodeGeometryEntry>).values()];
		const entry = list.find((candidate) => candidate.node.id === to);
		if (!entry) return null;
		const props = isRecord(entry.node.props) ? entry.node.props : {};
		const spec = nodeGeometrySpec(entry.node.type, props);
		return spec ? resolveSpecRefs(spec, definitions, depth) : null;
	}
	if (isRecord(to) && typeof to.kind === 'string') {
		return to as unknown as GeometrySpec;
	}
	return null;
}

/** Follow a top-level `ref` spec through definitions (for kind/segment checks). */
function unwrapRef(spec: GeometrySpec, definitions: Record<string, GeometrySpec> | undefined, depth = 0): GeometrySpec {
	if (depth > 8 || spec.kind !== 'ref') return spec;
	const target = definitions?.[spec.ref];
	return target ? unwrapRef(target, definitions, depth + 1) : spec;
}

function resolveSpecRefs(spec: GeometrySpec, definitions: Record<string, GeometrySpec> | undefined, depth = 0): GeometrySpec {
	return depth > 8 ? spec : unwrapRef(spec, definitions, 0);
}

export interface MorphCompatibility {
	ok: boolean;
	reason?: string;
	from?: BuiltGeometry;
	to?: BuiltGeometry;
}

function indexArrayMatches(a: Uint32Array, b: Uint32Array): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}

/**
 * Check whether two geometry specs can morph (docs section 9.8):
 * - both build as meshes,
 * - same vertex count and identical index topology,
 * - both are the same spec kind, or both are `parametricSurface`/`curve`
 *   specs with equal segments.
 * Builds both specs (through `cache` when given) and returns them on success.
 */
export function checkMorphCompatibility(
	fromSpec: GeometrySpec,
	toSpec: GeometrySpec,
	definitions: Record<string, GeometrySpec> | undefined,
	options: BuildGeometryOptions,
	cache?: GeometryBuildCache
): MorphCompatibility {
	const resolver: GeometryResolver | undefined = definitions
		? (key: string) => definitions[key]
		: undefined;
	const build = (spec: GeometrySpec): BuiltGeometry | null =>
		cache
			? buildGeometrySpecCached(spec, resolver, options, cache)
			: buildGeometrySpec(spec, resolver, 0, options);
	const from = build(fromSpec);
	const to = build(toSpec);
	if (!from || !to) return { ok: false, reason: 'missing' };
	if (from.kind !== 'mesh' || to.kind !== 'mesh') return { ok: false, reason: 'not-mesh' };
	const a = from.data;
	const b = to.data;
	if (a.positions.length === 0 || a.positions.length !== b.positions.length) {
		return { ok: false, reason: 'vertex-count' };
	}
	if (!indexArrayMatches(a.indices, b.indices)) return { ok: false, reason: 'topology' };
	const aResolved = unwrapRef(fromSpec, definitions);
	const bResolved = unwrapRef(toSpec, definitions);
	const aKind = aResolved.kind;
	const bKind = bResolved.kind;
	if (aKind !== bKind) {
		const flexible = new Set(['parametricSurface', 'curve']);
		if (!(flexible.has(aKind) && flexible.has(bKind))) {
			return { ok: false, reason: 'kind' };
		}
	}
	if (aKind === 'parametricSurface' && bKind === 'parametricSurface') {
		const aSeg =
			(aResolved.kind === 'parametricSurface' ? aResolved.params.segments : undefined) ?? [64, 32];
		const bSeg =
			(bResolved.kind === 'parametricSurface' ? bResolved.params.segments : undefined) ?? [64, 32];
		if (aSeg[0] !== bSeg[0] || aSeg[1] !== bSeg[1]) return { ok: false, reason: 'segments' };
	}
	if (stableGeometryJson(fromSpec) !== stableGeometryJson(toSpec)) {
		if (aKind === 'curve' || bKind === 'curve') {
			// Curve topology is already checked by built indices; different segment
			// counts give different vertex counts above.
		}
	}
	return { ok: true, from, to };
}
