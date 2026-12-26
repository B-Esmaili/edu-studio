// Neutral geometry primitives (GEOM-001, docs sections 7.2 and 8.1).
// Builders return renderer-neutral buffers. Curves live in curves.ts and
// neutral extrusion in compose/extrude.ts (GEOM-002, GEOM-003).

import type { GeometrySpec, PrimitiveGeometry } from '../ir/types.ts';
import { evaluateCurve, type CurveOptions, type Vec2 } from './curves.ts';
import { circleProfile, extrudeProfiles, type ExtrudeProfile } from './compose/extrude.ts';
import {
	buildParametricSurface,
	buildPoints,
	buildTube,
	loftLoops,
	revolveContour,
	sweepContour,
	type MeshBuffers,
	type ParametricEvaluator
} from './compose/ops.ts';
import {
	bakeLineMatrix,
	bakeMeshMatrix,
	composeMatrix,
	type TrsInput
} from './compose/transform.ts';

export type Vec3 = [number, number, number];

export interface GeometryData {
	positions: Float32Array;
	normals: Float32Array;
	indices: Uint32Array;
	/** 0..1 draw range support for lines stored as indices. */
	bounds: { min: Vec3; max: Vec3 };
}

export interface LineData {
	points: Float32Array;
	closed: boolean;
}

export type BuiltGeometry =
	| { kind: 'mesh'; data: GeometryData }
	| { kind: 'line'; data: LineData }
	| { kind: 'instanced'; data: GeometryData; /** Column-major 4x4 per instance. */ matrices: Float32Array };

class MeshBuilder {
	positions: number[] = [];
	normals: number[] = [];
	indices: number[] = [];

	vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
		const index = this.positions.length / 3;
		this.positions.push(x, y, z);
		this.normals.push(nx, ny, nz);
		return index;
	}

	tri(a: number, b: number, c: number): void {
		this.indices.push(a, b, c);
	}

	quad(a: number, b: number, c: number, d: number): void {
		this.tri(a, b, c);
		this.tri(a, c, d);
	}

	build(): BuiltGeometry {
		const positions = new Float32Array(this.positions);
		const normals = new Float32Array(this.normals);
		const min: Vec3 = [Infinity, Infinity, Infinity];
		const max: Vec3 = [-Infinity, -Infinity, -Infinity];
		for (let i = 0; i < positions.length; i += 3) {
			const x = positions[i]!;
			const y = positions[i + 1]!;
			const z = positions[i + 2]!;
			if (x < min[0]) min[0] = x;
			if (y < min[1]) min[1] = y;
			if (z < min[2]) min[2] = z;
			if (x > max[0]) max[0] = x;
			if (y > max[1]) max[1] = y;
			if (z > max[2]) max[2] = z;
		}
		if (!Number.isFinite(min[0])) {
			min[0] = min[1] = min[2] = 0;
			max[0] = max[1] = max[2] = 0;
		}
		return {
			kind: 'mesh',
			data: { positions, normals, indices: new Uint32Array(this.indices), bounds: { min, max } }
		};
	}
}

export function buildSphere(radius = 1, widthSegments = 32, heightSegments = 16): BuiltGeometry {
	const b = new MeshBuilder();
	const w = Math.max(3, Math.floor(widthSegments));
	const h = Math.max(2, Math.floor(heightSegments));
	for (let y = 0; y <= h; y++) {
		const v = y / h;
		const phi = v * Math.PI;
		const sinPhi = Math.sin(phi);
		const cosPhi = Math.cos(phi);
		for (let x = 0; x <= w; x++) {
			const u = x / w;
			const theta = u * Math.PI * 2;
			const nx = -Math.cos(theta) * sinPhi;
			const ny = cosPhi;
			const nz = Math.sin(theta) * sinPhi;
			b.vertex(nx * radius, ny * radius, nz * radius, nx, ny, nz);
		}
	}
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const a = y * (w + 1) + x;
			const c = a + w + 1;
			if (y !== 0) b.tri(a, c, a + 1);
			if (y !== h - 1) b.tri(a + 1, c, c + 1);
		}
	}
	return b.build();
}

export function buildBox(size: Vec3 = [1, 1, 1]): BuiltGeometry {
	const [sx, sy, sz] = size;
	const hx = sx / 2;
	const hy = sy / 2;
	const hz = sz / 2;
	const b = new MeshBuilder();
	const faces: Array<{ n: Vec3; corners: Vec3[] }> = [
		{ n: [0, 0, 1], corners: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
		{ n: [0, 0, -1], corners: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
		{ n: [1, 0, 0], corners: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
		{ n: [-1, 0, 0], corners: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
		{ n: [0, 1, 0], corners: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
		{ n: [0, -1, 0], corners: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] }
	];
	for (const face of faces) {
		const [n0, n1, n2, n3] = face.corners as [Vec3, Vec3, Vec3, Vec3];
		const a = b.vertex(...n0, ...face.n);
		const c = b.vertex(...n1, ...face.n);
		const d = b.vertex(...n2, ...face.n);
		const e = b.vertex(...n3, ...face.n);
		b.quad(a, c, d, e);
	}
	return b.build();
}

export function buildPlane(width = 1, height = 1, segments: [number, number] = [1, 1]): BuiltGeometry {
	const b = new MeshBuilder();
	const sx = Math.max(1, Math.floor(segments[0]));
	const sy = Math.max(1, Math.floor(segments[1]));
	for (let y = 0; y <= sy; y++) {
		for (let x = 0; x <= sx; x++) {
			b.vertex((x / sx - 0.5) * width, (y / sy - 0.5) * height, 0, 0, 0, 1);
		}
	}
	for (let y = 0; y < sy; y++) {
		for (let x = 0; x < sx; x++) {
			const a = y * (sx + 1) + x;
			const c = a + sx + 1;
			b.quad(a, a + 1, c + 1, c);
		}
	}
	return b.build();
}

export function buildCylinder(
	radiusTop = 0.5,
	radiusBottom = 0.5,
	height = 1,
	radialSegments = 32,
	openEnded = false
): BuiltGeometry {
	const b = new MeshBuilder();
	const seg = Math.max(3, Math.floor(radialSegments));
	const half = height / 2;
	const slope = (radiusBottom - radiusTop) / height;
	for (let i = 0; i <= seg; i++) {
		const theta = (i / seg) * Math.PI * 2;
		const sin = Math.sin(theta);
		const cos = Math.cos(theta);
		const ny = slope;
		const len = Math.hypot(1, ny);
		b.vertex(radiusTop * sin, half, radiusTop * cos, sin / len, ny / len, cos / len);
		b.vertex(radiusBottom * sin, -half, radiusBottom * cos, sin / len, ny / len, cos / len);
	}
	for (let i = 0; i < seg; i++) {
		const top = i * 2;
		const bottom = top + 1;
		const nextTop = top + 2;
		const nextBottom = top + 3;
		b.tri(top, bottom, nextTop);
		b.tri(nextTop, bottom, nextBottom);
	}
	if (!openEnded) {
		const topCenter = b.vertex(0, half, 0, 0, 1, 0);
		const bottomCenter = b.vertex(0, -half, 0, 0, -1, 0);
		const topRing: number[] = [];
		const bottomRing: number[] = [];
		for (let i = 0; i < seg; i++) {
			const theta = (i / seg) * Math.PI * 2;
			topRing.push(b.vertex(radiusTop * Math.sin(theta), half, radiusTop * Math.cos(theta), 0, 1, 0));
			bottomRing.push(
				b.vertex(radiusBottom * Math.sin(theta), -half, radiusBottom * Math.cos(theta), 0, -1, 0)
			);
		}
		for (let i = 0; i < seg; i++) {
			const next = (i + 1) % seg;
			if (radiusTop > 0) b.tri(topCenter, topRing[next]!, topRing[i]!);
			if (radiusBottom > 0) b.tri(bottomCenter, bottomRing[i]!, bottomRing[next]!);
		}
	}
	return b.build();
}

function sub(a: Vec3, b: Vec3): Vec3 {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a: Vec3, b: Vec3): Vec3 {
	return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalize(a: Vec3): Vec3 {
	const len = Math.hypot(a[0], a[1], a[2]);
	if (len < 1e-12) return [0, 1, 0];
	return [a[0] / len, a[1] / len, a[2] / len];
}
/** Transform a built mesh in place (rotation + translation). */
function appendMesh(target: MeshBuilder, source: GeometryData, origin: Vec3, axis: Vec3): void {
	// Build an orthonormal basis where local +Y maps to the axis.
	const up = normalize(axis);
	const ref: Vec3 = Math.abs(up[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
	const right = normalize(cross(ref, up));
	const forward = cross(up, right);
	const base = target.positions.length / 3;

	const count = source.positions.length / 3;
	for (let i = 0; i < count; i++) {
		const x = source.positions[i * 3]!;
		const y = source.positions[i * 3 + 1]!;
		const z = source.positions[i * 3 + 2]!;
		const wx = origin[0] + right[0] * x + up[0] * y + forward[0] * z;
		const wy = origin[1] + right[1] * x + up[1] * y + forward[1] * z;
		const wz = origin[2] + right[2] * x + up[2] * y + forward[2] * z;
		const nx = source.normals[i * 3]!;
		const ny = source.normals[i * 3 + 1]!;
		const nz = source.normals[i * 3 + 2]!;
		const wnx = right[0] * nx + up[0] * ny + forward[0] * nz;
		const wny = right[1] * nx + up[1] * ny + forward[1] * nz;
		const wnz = right[2] * nx + up[2] * ny + forward[2] * nz;
		target.vertex(wx, wy, wz, wnx, wny, wnz);
	}
	for (let i = 0; i < source.indices.length; i += 3) {
		target.tri(source.indices[i]! + base, source.indices[i + 1]! + base, source.indices[i + 2]! + base);
	}
}

export function buildArrow(
	from: Vec3 = [0, 0, 0],
	to: Vec3 = [1, 0, 0],
	shaftRadius = 0.02,
	headRadius = 0.06,
	headLength = 0.16
): BuiltGeometry {
	const delta = sub(to, from);
	const length = Math.hypot(delta[0], delta[1], delta[2]);
	if (length < 1e-9) {
		return {
			kind: 'line',
			data: { points: new Float32Array([...from, ...to]), closed: false }
		};
	}
	const axis = normalize(delta);
	const head = Math.min(headLength, length * 0.6);
	const shaftLen = Math.max(0.0001, length - head);
	const b = new MeshBuilder();
	const shaft = buildCylinder(shaftRadius, shaftRadius, shaftLen, 16, false);
	if (shaft.kind === 'mesh') {
		const mid: Vec3 = [
			from[0] + axis[0] * (shaftLen / 2),
			from[1] + axis[1] * (shaftLen / 2),
			from[2] + axis[2] * (shaftLen / 2)
		];
		appendMesh(b, shaft.data, mid, axis);
	}
	const headMesh = buildCylinder(0, headRadius, head, 16, false);
	if (headMesh.kind === 'mesh') {
		const mid: Vec3 = [
			from[0] + axis[0] * (shaftLen + head / 2),
			from[1] + axis[1] * (shaftLen + head / 2),
			from[2] + axis[2] * (shaftLen + head / 2)
		];
		appendMesh(b, headMesh.data, mid, axis);
	}
	return b.build();
}

export function buildPolyline(points: readonly Vec3[], closed = false): BuiltGeometry {
	const flat: number[] = [];
	for (const point of points) flat.push(point[0], point[1], point[2]);
	if (closed && points.length > 0) {
		const first = points[0]!;
		flat.push(first[0], first[1], first[2]);
	}
	return { kind: 'line', data: { points: new Float32Array(flat), closed } };
}

export function buildCircle(
	radius = 1,
	startAngle = 0,
	endAngle = Math.PI * 2,
	segments = 48,
	filled = true
): BuiltGeometry {
	const seg = Math.max(3, Math.floor(segments));
	if (!filled) {
		const points: Vec3[] = [];
		for (let i = 0; i <= seg; i++) {
			const angle = startAngle + ((endAngle - startAngle) * i) / seg;
			points.push([Math.cos(angle) * radius, Math.sin(angle) * radius, 0]);
		}
		return buildPolyline(points, Math.abs(endAngle - startAngle - Math.PI * 2) < 1e-6);
	}
	const b = new MeshBuilder();
	const center = b.vertex(0, 0, 0, 0, 0, 1);
	const ring: number[] = [];
	for (let i = 0; i <= seg; i++) {
		const angle = startAngle + ((endAngle - startAngle) * i) / seg;
		ring.push(b.vertex(Math.cos(angle) * radius, Math.sin(angle) * radius, 0, 0, 0, 1));
	}
	for (let i = 0; i < seg; i++) b.tri(center, ring[i]!, ring[i + 1]!);
	return b.build();
}

export function buildPolygon(points: readonly [number, number][], filled = true): BuiltGeometry {
	if (!filled) return buildPolyline(points.map(([x, y]) => [x, y, 0]), true);
	const b = new MeshBuilder();
	for (const [x, y] of points) b.vertex(x, y, 0, 0, 0, 1);
	for (let i = 1; i < points.length - 1; i++) b.tri(0, i, i + 1);
	return b.build();
}

export function buildTorus(
	radius = 1,
	tube = 0.25,
	radialSegments = 24,
	tubularSegments = 48
): BuiltGeometry {
	const b = new MeshBuilder();
	const r = Math.max(3, Math.floor(radialSegments));
	const t = Math.max(3, Math.floor(tubularSegments));
	for (let i = 0; i <= t; i++) {
		const u = (i / t) * Math.PI * 2;
		const cosU = Math.cos(u);
		const sinU = Math.sin(u);
		for (let j = 0; j <= r; j++) {
			const v = (j / r) * Math.PI * 2;
			const cosV = Math.cos(v);
			const sinV = Math.sin(v);
			b.vertex(
				(radius + tube * cosV) * cosU,
				(radius + tube * cosV) * sinU,
				tube * sinV,
				cosV * cosU,
				cosV * sinU,
				sinV
			);
		}
	}
	for (let i = 0; i < t; i++) {
		for (let j = 0; j < r; j++) {
			const a = i * (r + 1) + j;
			const c = a + r + 1;
			b.tri(a, c, a + 1);
			b.tri(a + 1, c, c + 1);
		}
	}
	return b.build();
}

export function buildRing(
	innerRadius = 0.8,
	outerRadius = 1,
	segments = 64,
	filled = true
): BuiltGeometry {
	const seg = Math.max(3, Math.floor(segments));
	if (!filled) {
		const points: Vec3[] = [];
		for (let i = 0; i <= seg; i++) {
			const angle = (i / seg) * Math.PI * 2;
			points.push([Math.cos(angle) * outerRadius, Math.sin(angle) * outerRadius, 0]);
		}
		return buildPolyline(points, true);
	}
	const b = new MeshBuilder();
	for (let i = 0; i <= seg; i++) {
		const angle = (i / seg) * Math.PI * 2;
		const cos = Math.cos(angle);
		const sin = Math.sin(angle);
		b.vertex(cos * outerRadius, sin * outerRadius, 0, 0, 0, 1);
		b.vertex(cos * innerRadius, sin * innerRadius, 0, 0, 0, 1);
	}
	for (let i = 0; i < seg; i++) {
		const outerA = i * 2;
		const innerA = outerA + 1;
		const outerB = outerA + 2;
		const innerB = outerA + 3;
		b.tri(outerA, innerA, outerB);
		b.tri(outerB, innerA, innerB);
	}
	return b.build();
}

/** 2D profiles of a geometry spec for `extrude`, `revolve` and `sweep`. */
export function profileFromSpec(
	spec: GeometrySpec,
	resolveRef: GeometryResolver | undefined,
	depth: number
): ExtrudeProfile[] | null {
	if (depth > 16) return null;
	if (spec.kind === 'ref') {
		const target = resolveRef?.(spec.ref);
		return target ? profileFromSpec(target, resolveRef, depth + 1) : null;
	}
	switch (spec.kind) {
		case 'polygon': {
			if (spec.params.filled === false || (spec.params.triangulate && spec.params.triangulate !== 'earcut')) return null;
			return [{ outer: spec.params.points }];
		}
		case 'circle': {
			const params = spec.params ?? {};
			if (params.filled === false) return null;
			const radius = params.radius ?? 1;
			const start = params.startAngle ?? 0;
			const end = params.endAngle ?? Math.PI * 2;
			if (Math.abs(end - start - Math.PI * 2) > 1e-6) return null;
			return [circleProfile(radius, start, end, params.segments ?? 48)];
		}
		case 'ring': {
			const params = spec.params ?? {};
			if (params.filled === false) return null;
			const inner = params.innerRadius ?? 0.8;
			const outer = params.outerRadius ?? 1;
			const segments = params.segments ?? 64;
			return [
				{
					outer: circleProfile(outer, 0, Math.PI * 2, segments).outer,
					holes: [circleProfile(inner, 0, Math.PI * 2, segments).outer]
				}
			];
		}
		case 'merge': {
			const profiles: ExtrudeProfile[] = [];
			for (const child of spec.of) {
				const childProfiles = profileFromSpec(child, resolveRef, depth + 1);
				if (!childProfiles) return null;
				profiles.push(...childProfiles);
			}
			return profiles;
		}
		default:
			return null;
	}
}

export type GeometryResolver = (key: string) => GeometrySpec | undefined;

export interface BuildGeometryOptions extends CurveOptions {
	/** Extrusion depth for `extrude` specs; the spec value wins. */
	depth?: number;
	/** Expression evaluator for `parametricSurface` and `parametric` specs (u, v -> vec3). */
	evalParametric?: ParametricEvaluator;
	/** Object that identifies the evaluator set (for example the module registry) in build cache keys. */
	cacheScope?: object;
}

function asMeshBuilt(data: MeshBuffers | null): BuiltGeometry | null {
	return data ? { kind: 'mesh', data } : null;
}

/** Closed 3D loop of a loft section spec. */
function sectionLoop(
	spec: GeometrySpec,
	resolveRef: GeometryResolver | undefined,
	depth: number,
	options: BuildGeometryOptions
): Vec3[] | null {
	if (depth > 16) return null;
	if (spec.kind === 'ref') {
		const target = resolveRef?.(spec.ref);
		return target ? sectionLoop(target, resolveRef, depth + 1, options) : null;
	}
	switch (spec.kind) {
		case 'curve': {
			const result = evaluateCurve(spec.params.curve, options);
			return result.ok ? result.curve.points : null;
		}
		case 'polyline':
			return spec.params.points.map((p): Vec3 => [p[0], p[1], p[2]]);
		case 'polygon':
			return spec.params.points.map((p): Vec3 => [p[0], p[1], 0]);
		case 'circle': {
			const params = spec.params ?? {};
			const profile = circleProfile(
				params.radius ?? 1,
				params.startAngle ?? 0,
				params.endAngle ?? Math.PI * 2,
				params.segments ?? 48
			);
			return profile.outer.map((p): Vec3 => [p[0], p[1], 0]);
		}
		case 'ring': {
			const params = spec.params ?? {};
			const profile = circleProfile(params.outerRadius ?? 1, 0, Math.PI * 2, params.segments ?? 64);
			return profile.outer.map((p): Vec3 => [p[0], p[1], 0]);
		}
		case 'merge': {
			for (const child of spec.of) {
				const loop = sectionLoop(child, resolveRef, depth + 1, options);
				if (loop) return loop;
			}
			return null;
		}
		default:
			return null;
	}
}

/** Build a GeometrySpec. Returns null for kinds outside the current subset. */
export function buildGeometrySpec(
	spec: GeometrySpec,
	resolveRef?: GeometryResolver,
	depth = 0,
	options: BuildGeometryOptions = {}
): BuiltGeometry | null {
	if (depth > 16) return null;
	if (spec.kind === 'ref') {
		const target = resolveRef?.(spec.ref);
		return target ? buildGeometrySpec(target, resolveRef, depth + 1) : null;
	}
	switch (spec.kind) {
		case 'sphere': {
			const params = spec.params ?? {};
			return buildSphere(params.radius ?? 1, params.widthSegments ?? 32, params.heightSegments ?? 16);
		}
		case 'box': {
			const params = spec.params ?? {};
			return buildBox(params.size ?? [1, 1, 1]);
		}
		case 'plane': {
			const params = spec.params ?? {};
			return buildPlane(params.width ?? 1, params.height ?? 1, params.segments ?? [1, 1]);
		}
		case 'cylinder': {
			const params = spec.params ?? {};
			return buildCylinder(
				params.radiusTop ?? 0.5,
				params.radiusBottom ?? 0.5,
				params.height ?? 1,
				params.radialSegments ?? 32,
				params.openEnded ?? false
			);
		}
		case 'circle': {
			const params = spec.params ?? {};
			return buildCircle(
				params.radius ?? 1,
				params.startAngle ?? 0,
				params.endAngle ?? Math.PI * 2,
				params.segments ?? 48,
				params.filled ?? true
			);
		}
		case 'polygon':
			return buildPolygon(spec.params.points, spec.params.filled ?? true);
		case 'polyline':
			return buildPolyline(spec.params.points, spec.params.closed ?? false);
		case 'line': {
			const params = spec.params ?? {};
			return buildPolyline([params.from ?? [0, 0, 0], params.to ?? [1, 0, 0]]);
		}
		case 'arrow': {
			const params = spec.params ?? {};
			return buildArrow(
				params.from ?? [0, 0, 0],
				params.to ?? [1, 0, 0],
				params.shaftRadius ?? (params.flat ? 0.012 : 0.02),
				params.headRadius ?? (params.flat ? 0.04 : 0.06),
				params.headLength ?? (params.flat ? 0.12 : 0.16)
			);
		}
		case 'torus': {
			const params = spec.params ?? {};
			return buildTorus(
				params.radius ?? 1,
				params.tube ?? 0.25,
				params.radialSegments ?? 24,
				params.tubularSegments ?? 48
			);
		}
		case 'ring': {
			const params = spec.params ?? {};
			return buildRing(
				params.innerRadius ?? 0.8,
				params.outerRadius ?? 1,
				params.segments ?? 64,
				params.filled ?? true
			);
		}
		case 'curve': {
			const result = evaluateCurve(spec.params.curve, options);
			if (!result.ok) return null;
			if (spec.params.as === 'tube') {
				return asMeshBuilt(buildTube(result.curve.points, 0.02, 8, result.curve.closed));
			}
			return buildPolyline(result.curve.points, result.curve.closed);
		}
		case 'tube': {
			const params = spec.params;
			const result = evaluateCurve(params.curve, options);
			if (!result.ok) return null;
			const closed = params.closed ?? result.curve.closed;
			return asMeshBuilt(
				buildTube(result.curve.points, params.radius ?? 0.02, params.radialSegments ?? 8, closed)
			);
		}
		case 'points': {
			return asMeshBuilt(buildPoints(spec.params.points, spec.params.size ?? 0.04));
		}
		case 'extrude': {
			const profiles = profileFromSpec(spec.of, resolveRef, depth + 1);
			if (!profiles) return null;
			const result = extrudeProfiles(profiles, spec.depth, spec.bevel ?? 0);
			return result.ok ? { kind: 'mesh', data: result.data } : null;
		}
		case 'revolve': {
			const profiles = profileFromSpec(spec.of, resolveRef, depth + 1);
			const contour: Vec2[] | undefined = profiles?.[0]?.outer;
			if (!contour) return null;
			const [a, b] = spec.axis;
			return asMeshBuilt(
				revolveContour(contour, a, b, spec.angle ?? Math.PI * 2, spec.segments ?? 32)
			);
		}
		case 'sweep': {
			const profiles = profileFromSpec(spec.profile, resolveRef, depth + 1);
			const contour = profiles?.[0]?.outer;
			if (!contour) return null;
			const path = evaluateCurve(spec.path, options);
			if (!path.ok) return null;
			const result = sweepContour(contour, path.curve.points, path.curve.closed, spec.twist ?? 0);
			return asMeshBuilt(result);
		}
		case 'loft': {
			const loops: Vec3[][] = [];
			for (const section of spec.sections) {
				const loop = sectionLoop(section, resolveRef, depth + 1, options);
				if (!loop) return null;
				loops.push(loop);
			}
			return asMeshBuilt(loftLoops(loops));
		}
		case 'parametricSurface': {
			const params = spec.params;
			if (!options.evalParametric) return null;
			return asMeshBuilt(
				buildParametricSurface(
					params.position.$expr,
					options.evalParametric,
					params.uRange ?? [0, 1],
					params.vRange ?? [0, 1],
					params.segments ?? [64, 32]
				)
			);
		}
		case 'parametric': {
			if (!options.evalParametric) return null;
			return asMeshBuilt(
				buildParametricSurface(
					spec.position.$expr,
					options.evalParametric,
					spec.u,
					spec.v ?? [0, 1],
					spec.segments
				)
			);
		}
		case 'transform': {
			const built = buildGeometrySpec(spec.of, resolveRef, depth + 1, options);
			if (!built) return null;
			if (built.kind === 'mesh') {
				const data = bakeMeshMatrix(built.data, spec.matrix);
				return data ? { kind: 'mesh', data } : null;
			}
			if (built.kind === 'line') {
				const data = bakeLineMatrix(built.data, spec.matrix);
				return data ? { kind: 'line', data } : null;
			}
			return null;
		}
		case 'instances': {
			const built = buildGeometrySpec(spec.of, resolveRef, depth + 1, options);
			if (built?.kind !== 'mesh') return null;
			const transforms = spec.transforms as TrsInput[];
			const matrices = new Float32Array(transforms.length * 16);
			for (let i = 0; i < transforms.length; i++) {
				matrices.set(composeMatrix(transforms[i]), i * 16);
			}
			return { kind: 'instanced', data: built.data, matrices };
		}
		case 'merge': {
			const b = new MeshBuilder();
			for (const child of spec.of) {
				const built = buildGeometrySpec(child, resolveRef, depth + 1);
				if (built?.kind !== 'mesh') continue;
				const base = b.positions.length / 3;
				b.positions.push(...built.data.positions);
				b.normals.push(...built.data.normals);
				for (const index of built.data.indices) b.indices.push(index + base);
			}
			return b.build();
		}
		default:
			return null;
	}
}

/** Deterministic 32-bit FNV-1a hash of a geometry spec, as 8 hex digits. */
export function geometryHash(spec: unknown): string {
	const text = stableGeometryJson(spec);
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash.toString(16).padStart(8, '0');
}

/** Canonical JSON text for a geometry spec (sorted keys, undefined dropped). */
export function stableGeometryJson(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
	if (Array.isArray(value)) return `[${value.map(stableGeometryJson).join(',')}]`;
	const record = value as Record<string, unknown>;
	const keys = Object.keys(record)
		.filter((key) => record[key] !== undefined)
		.sort();
	return `{${keys.map((key) => `${JSON.stringify(key)}:${stableGeometryJson(record[key])}`).join(',')}}`;
}

export type { PrimitiveGeometry };
