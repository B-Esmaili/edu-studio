// Neutral geometry primitives (Phase 1 adapter path, docs sections 7.2 and 8.1).
// Builders return renderer-neutral buffers. The full composition engine is
// Phase 4 (GEOM-001..007).

import type { GeometrySpec, PrimitiveGeometry } from '../ir/types.ts';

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
	| { kind: 'line'; data: LineData };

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

export type GeometryResolver = (key: string) => GeometrySpec | undefined;

/** Build a GeometrySpec. Returns null for kinds outside the Phase 1 subset. */
export function buildGeometrySpec(
	spec: GeometrySpec,
	resolveRef?: GeometryResolver,
	depth = 0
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
	const text = stableJson(spec);
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash.toString(16).padStart(8, '0');
}

function stableJson(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
	if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
	const record = value as Record<string, unknown>;
	const keys = Object.keys(record)
		.filter((key) => record[key] !== undefined)
		.sort();
	return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`;
}

export type { PrimitiveGeometry };
