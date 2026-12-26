// Neutral geometry composition and later primitive builders (GEOM-007, docs
// sections 7.2, 7.3 and 8.2). Every builder returns renderer-neutral buffers
// with finite positions, unit normals, ccw triangles and bounds. No Three.js
// types are used here (ADR-003).

import type { Vec2, Vec3 } from '../curves.ts';

export interface MeshBuffers {
	positions: Float32Array;
	normals: Float32Array;
	indices: Uint32Array;
	bounds: { min: Vec3; max: Vec3 };
}

export type ParametricEvaluator = (source: string, u: number, v: number) => Vec3 | null;

const EPSILON = 1e-12;
const MAX_SEGMENTS = 256;

function sub(a: Vec3, b: Vec3): Vec3 {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add(a: Vec3, b: Vec3): Vec3 {
	return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(a: Vec3, s: number): Vec3 {
	return [a[0] * s, a[1] * s, a[2] * s];
}

function dot(a: Vec3, b: Vec3): number {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
	return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(a: Vec3): Vec3 {
	const len = Math.hypot(a[0], a[1], a[2]);
	if (len < EPSILON) return [0, 1, 0];
	return [a[0] / len, a[1] / len, a[2] / len];
}

function boundsOf(positions: Float32Array): { min: Vec3; max: Vec3 } {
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
	return { min, max };
}

/** Build mesh buffers, with area-weighted smooth vertex normals when none are given. */
function finishMesh(positions: number[], indices: number[], explicitNormals?: number[]): MeshBuffers {
	const pos = new Float32Array(positions);
	const idx = new Uint32Array(indices);
	let normals: Float32Array;
	if (explicitNormals && explicitNormals.length === positions.length) {
		normals = new Float32Array(explicitNormals);
	} else {
		const acc = new Float64Array(positions.length);
		for (let i = 0; i < idx.length; i += 3) {
			const a = idx[i]!;
			const b = idx[i + 1]!;
			const c = idx[i + 2]!;
			const ax = pos[a * 3]!;
			const ay = pos[a * 3 + 1]!;
			const az = pos[a * 3 + 2]!;
			const nx = (pos[b * 3 + 1]! - ay) * (pos[c * 3 + 2]! - az) - (pos[b * 3 + 2]! - az) * (pos[c * 3 + 1]! - ay);
			const ny = (pos[b * 3 + 2]! - az) * (pos[c * 3]! - ax) - (pos[b * 3]! - ax) * (pos[c * 3 + 2]! - az);
			const nz = (pos[b * 3]! - ax) * (pos[c * 3 + 1]! - ay) - (pos[b * 3 + 1]! - ay) * (pos[c * 3]! - ax);
			acc[a * 3] += nx;
			acc[a * 3 + 1] += ny;
			acc[a * 3 + 2] += nz;
			acc[b * 3] += nx;
			acc[b * 3 + 1] += ny;
			acc[b * 3 + 2] += nz;
			acc[c * 3] += nx;
			acc[c * 3 + 1] += ny;
			acc[c * 3 + 2] += nz;
		}
		normals = new Float32Array(positions.length);
		for (let i = 0; i < positions.length; i += 3) {
			const x = acc[i]!;
			const y = acc[i + 1]!;
			const z = acc[i + 2]!;
			const len = Math.hypot(x, y, z);
			if (len > EPSILON) {
				normals[i] = x / len;
				normals[i + 1] = y / len;
				normals[i + 2] = z / len;
			} else {
				normals[i + 1] = 1;
			}
		}
	}
	return { positions: pos, normals, indices: idx, bounds: boundsOf(pos) };
}

/** Parallel-transport frames along a polyline: tangent, normal, binormal. */
function curveFrames(points: readonly Vec3[]): { tangent: Vec3; normal: Vec3; binormal: Vec3 }[] {
	const count = points.length;
	const frames: { tangent: Vec3; normal: Vec3; binormal: Vec3 }[] = [];
	let previousTangent: Vec3 | null = null;
	let normal: Vec3 | null = null;
	for (let i = 0; i < count; i++) {
		const prev = points[Math.max(0, i - 1)]!;
		const next = points[Math.min(count - 1, i + 1)]!;
		let tangent: Vec3;
		if (i === 0) tangent = normalize(sub(points[1] ?? points[0]!, points[0]!));
		else if (i === count - 1) tangent = normalize(sub(points[count - 1]!, points[count - 2]!));
		else tangent = normalize(sub(next, prev));
		if (!normal) {
			const ref: Vec3 = Math.abs(tangent[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
			normal = normalize(cross(ref, tangent));
		} else if (previousTangent) {
			// Project the old normal onto the plane of the new tangent.
			const projected = sub(normal, scale(tangent, dot(normal, tangent)));
			normal = Math.hypot(projected[0], projected[1], projected[2]) < 1e-8
				? normalize(cross(Math.abs(tangent[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], tangent))
				: normalize(projected);
		}
		const binormal = normalize(cross(tangent, normal));
		frames.push({ tangent, normal, binormal });
		previousTangent = tangent;
	}
	return frames;
}

function pointLoop(points: readonly Vec3[]): { points: Vec3[]; closed: boolean } {
	const count = points.length;
	if (count > 1) {
		const first = points[0]!;
		const last = points[count - 1]!;
		if (Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) < 1e-9) {
			return { points: points.slice(0, -1), closed: true };
		}
	}
	return { points: points.slice(), closed: false };
}

/** Tube along a polyline (used by `tube` and `curve as tube`). */
export function buildTube(
	curvePoints: readonly Vec3[],
	radius: number,
	radialSegments: number,
	closed: boolean
): MeshBuffers | null {
	if (!Number.isFinite(radius) || radius <= 0) return null;
	const ring = Math.max(3, Math.min(MAX_SEGMENTS, Math.floor(radialSegments)));
	const loop = pointLoop(curvePoints);
	let points = loop.points;
	const isClosed = closed || loop.closed;
	if (points.length < 2) return null;
	if (isClosed) points = [...points, points[0]!];
	const frames = curveFrames(points);
	const ringCount = isClosed ? points.length - 1 : points.length;
	const positions: number[] = [];
	const indices: number[] = [];
	const pushVertex = (p: Vec3): number => {
		const index = positions.length / 3;
		positions.push(p[0], p[1], p[2]);
		return index;
	};
	for (let i = 0; i < ringCount; i++) {
		const center = points[i]!;
		const { normal, binormal } = frames[i]!;
		for (let j = 0; j < ring; j++) {
			const angle = (j / ring) * Math.PI * 2;
			const offset = add(scale(normal, Math.cos(angle) * radius), scale(binormal, Math.sin(angle) * radius));
			pushVertex(add(center, offset));
		}
	}
	const segments = isClosed ? ringCount : ringCount - 1;
	for (let i = 0; i < segments; i++) {
		const next = (i + 1) % ringCount;
		for (let j = 0; j < ring; j++) {
			const jNext = (j + 1) % ring;
			const a = i * ring + j;
			const b = next * ring + j;
			const c = i * ring + jNext;
			const d = next * ring + jNext;
			indices.push(a, c, b, b, c, d);
		}
	}
	if (!isClosed) {
		// Flat end caps with their own vertices.
		const startCenter = pushVertex(points[0]!);
		const startRing: number[] = [];
		const endCenter = pushVertex(points[ringCount - 1]!);
		const endRing: number[] = [];
		for (let j = 0; j < ring; j++) {
			startRing.push(pushVertex([
				positions[(0 * ring + j) * 3]!,
				positions[(0 * ring + j) * 3 + 1]!,
				positions[(0 * ring + j) * 3 + 2]!
			]));
		}
		const lastBase = (ringCount - 1) * ring;
		for (let j = 0; j < ring; j++) {
			endRing.push(pushVertex([
				positions[(lastBase + j) * 3]!,
				positions[(lastBase + j) * 3 + 1]!,
				positions[(lastBase + j) * 3 + 2]!
			]));
		}
		for (let j = 0; j < ring; j++) {
			const next = (j + 1) % ring;
			indices.push(startCenter, startRing[next]!, startRing[j]!);
			indices.push(endCenter, endRing[j]!, endRing[next]!);
		}
	}
	return finishMesh(positions, indices);
}

/** Sweep a 2D profile contour along a 3D path curve, with optional total twist. */
export function sweepContour(
	contour: readonly Vec2[],
	pathPoints: readonly Vec3[],
	closedPath: boolean,
	twist = 0
): MeshBuffers | null {
	if (contour.length < 2) return null;
	const loop = pointLoop(pathPoints);
	let points = loop.points;
	const isClosed = closedPath || loop.closed;
	if (points.length < 2) return null;
	if (isClosed) points = [...points, points[0]!];
	const frames = curveFrames(points);
	const ringCount = isClosed ? points.length - 1 : points.length;
	const ring = contour.length;
	const cumulative: number[] = [0];
	for (let i = 1; i < points.length; i++) {
		const d = sub(points[i]!, points[i - 1]!);
		cumulative.push(cumulative[i - 1]! + Math.hypot(d[0], d[1], d[2]));
	}
	const total = cumulative[cumulative.length - 1] ?? 0;
	const positions: number[] = [];
	const indices: number[] = [];
	const pushVertex = (p: Vec3): number => {
		const index = positions.length / 3;
		positions.push(p[0], p[1], p[2]);
		return index;
	};
	for (let i = 0; i < ringCount; i++) {
		const center = points[i]!;
		const { normal, binormal } = frames[i]!;
		const t = total > 0 ? (cumulative[i] ?? 0) / total : 0;
		const angle = twist * t;
		const cosT = Math.cos(angle);
		const sinT = Math.sin(angle);
		for (const [px, py] of contour) {
			const rx = px * cosT - py * sinT;
			const ry = px * sinT + py * cosT;
			pushVertex(add(center, add(scale(normal, rx), scale(binormal, ry))));
		}
	}
	const segments = isClosed ? ringCount : ringCount - 1;
	for (let i = 0; i < segments; i++) {
		const next = (i + 1) % ringCount;
		for (let j = 0; j < ring; j++) {
			const jNext = (j + 1) % ring;
			const a = i * ring + j;
			const b = next * ring + j;
			const c = i * ring + jNext;
			const d = next * ring + jNext;
			indices.push(a, c, b, b, c, d);
		}
	}
	if (!isClosed) {
		const centroid = (base: number): Vec3 => {
			let x = 0;
			let y = 0;
			let z = 0;
			for (let j = 0; j < ring; j++) {
				x += positions[(base + j) * 3]!;
				y += positions[(base + j) * 3 + 1]!;
				z += positions[(base + j) * 3 + 2]!;
			}
			return [x / ring, y / ring, z / ring];
		};
		const startCenter = pushVertex(centroid(0));
		const startRing: number[] = [];
		for (let j = 0; j < ring; j++) {
			startRing.push(pushVertex([
				positions[j * 3]!,
				positions[j * 3 + 1]!,
				positions[j * 3 + 2]!
			]));
		}
		const lastBase = (ringCount - 1) * ring;
		const endCenter = pushVertex(centroid(lastBase));
		const endRing: number[] = [];
		for (let j = 0; j < ring; j++) {
			endRing.push(pushVertex([
				positions[(lastBase + j) * 3]!,
				positions[(lastBase + j) * 3 + 1]!,
				positions[(lastBase + j) * 3 + 2]!
			]));
		}
		for (let j = 0; j < ring; j++) {
			const next = (j + 1) % ring;
			indices.push(startCenter, startRing[next]!, startRing[j]!);
			indices.push(endCenter, endRing[j]!, endRing[next]!);
		}
	}
	return finishMesh(positions, indices);
}

/** Revolve a 2D profile (x = radius, y = height along the axis) around an axis. */
export function revolveContour(
	contour: readonly Vec2[],
	axisStart: Vec3,
	axisEnd: Vec3,
	angle: number,
	segments: number
): MeshBuffers | null {
	if (contour.length < 3) return null;
	if (!Number.isFinite(angle) || angle === 0) return null;
	// A revolve profile is a closed 2D loop. Drop a repeated closing point and
	// normalize to CCW so the surface normals point out of the solid.
	let outline: Vec2[] = contour.slice();
	const first = outline[0]!;
	const last = outline[outline.length - 1]!;
	if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9) outline = outline.slice(0, -1);
	if (outline.length < 3) return null;
	let area2 = 0;
	for (let i = 0; i < outline.length; i++) {
		const p = outline[i]!;
		const q = outline[(i + 1) % outline.length]!;
		area2 += p[0] * q[1] - q[0] * p[1];
	}
	if (area2 < 0) outline = outline.reverse();
	const axis = normalize(sub(axisEnd, axisStart));
	const ref: Vec3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
	const u = normalize(cross(ref, axis));
	const v = cross(axis, u);
	const seg = Math.max(3, Math.min(MAX_SEGMENTS, Math.floor(segments)));
	const full = Math.abs(Math.abs(angle) - Math.PI * 2) < 1e-6;
	const ringCount = full ? seg : seg + 1;
	const positions: number[] = [];
	const indices: number[] = [];
	for (let i = 0; i < outline.length; i++) {
		const [radius, height] = outline[i]!;
		for (let j = 0; j < ringCount; j++) {
			const theta = (angle * j) / seg;
			const radial = add(scale(u, Math.cos(theta) * radius), scale(v, Math.sin(theta) * radius));
			const p = add(axisStart, add(scale(axis, height), radial));
			positions.push(p[0], p[1], p[2]);
		}
	}
	for (let i = 0; i < outline.length; i++) {
		const nextProfile = (i + 1) % outline.length;
		for (let j = 0; j < seg; j++) {
			const jNext = full ? (j + 1) % ringCount : j + 1;
			const a = i * ringCount + j;
			const b = i * ringCount + jNext;
			const c = nextProfile * ringCount + j;
			const d = nextProfile * ringCount + jNext;
			indices.push(a, b, c, c, b, d);
		}
	}
	return finishMesh(positions, indices);
}

/** Resample a closed 3D loop to `count` points at equal arc length. */
function resampleLoop(points: readonly Vec3[], count: number): Vec3[] {
	const cumulative: number[] = [0];
	for (let i = 1; i < points.length; i++) {
		const d = sub(points[i]!, points[i - 1]!);
		cumulative.push(cumulative[i - 1]! + Math.hypot(d[0], d[1], d[2]));
	}
	const first = points[0]!;
	const last = points[points.length - 1]!;
	const closeGap = Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]);
	const total = (cumulative[cumulative.length - 1] ?? 0) + closeGap;
	if (total < EPSILON) return [];
	const out: Vec3[] = [];
	let segment = 0;
	const closedPoints = [...points, first];
	for (let i = 0; i < count; i++) {
		const target = (i / count) * total;
		while (segment < closedPoints.length - 2 && cumulative[segment + 1]! < target) segment++;
		const a = closedPoints[segment]!;
		const b = closedPoints[segment + 1]!;
		const start = cumulative[segment]!;
		const span = (cumulative[segment + 1] ?? total) - start;
		const t = span > EPSILON ? Math.min(1, Math.max(0, (target - start) / span)) : 0;
		out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
	}
	return out;
}

/** Skin between ordered closed loops (loft). Loops are resampled to one point count. */
export function loftLoops(loops: readonly (readonly Vec3[])[], segments = 64): MeshBuffers | null {
	if (loops.length < 2) return null;
	const ring = Math.max(3, Math.min(MAX_SEGMENTS, Math.floor(segments)));
	const sampled = loops.map((loop) => resampleLoop(loop, ring));
	if (sampled.some((loop) => loop.length !== ring)) return null;
	const positions: number[] = [];
	const indices: number[] = [];
	const pushVertex = (p: Vec3): number => {
		const index = positions.length / 3;
		positions.push(p[0], p[1], p[2]);
		return index;
	};
	const sectionCount = sampled.length;
	for (let i = 0; i < sectionCount; i++) {
		for (let j = 0; j < ring; j++) pushVertex(sampled[i]![j]!);
	}
	for (let i = 0; i < sectionCount - 1; i++) {
		for (let j = 0; j < ring; j++) {
			const jNext = (j + 1) % ring;
			const a = i * ring + j;
			const b = (i + 1) * ring + j;
			const c = i * ring + jNext;
			const d = (i + 1) * ring + jNext;
			indices.push(a, c, b, b, c, d);
		}
	}
	// Fan caps at the first and last loops.
	const cap = (section: number, flip: boolean): void => {
		const loop = sampled[section]!;
		let cx = 0;
		let cy = 0;
		let cz = 0;
		for (const p of loop) {
			cx += p[0];
			cy += p[1];
			cz += p[2];
		}
		const center = pushVertex([cx / ring, cy / ring, cz / ring]);
		const base = positions.length / 3;
		for (const p of loop) pushVertex(p);
		for (let j = 0; j < ring; j++) {
			const next = (j + 1) % ring;
			if (flip) indices.push(center, base + next, base + j);
			else indices.push(center, base + j, base + next);
		}
	};
	cap(0, true);
	cap(sectionCount - 1, false);
	return finishMesh(positions, indices);
}

/** Grid surface from a parametric position expression in `u` and `v`. */
export function buildParametricSurface(
	expr: string,
	evaluate: ParametricEvaluator,
	uRange: readonly [number, number],
	vRange: readonly [number, number],
	segments: readonly [number, number]
): MeshBuffers | null {
	const su = Math.max(2, Math.min(MAX_SEGMENTS, Math.floor(segments[0])));
	const sv = Math.max(2, Math.min(MAX_SEGMENTS, Math.floor(segments[1])));
	const positions: number[] = [];
	const indices: number[] = [];
	for (let i = 0; i <= su; i++) {
		const u = uRange[0] + ((uRange[1] - uRange[0]) * i) / su;
		for (let j = 0; j <= sv; j++) {
			const v = vRange[0] + ((vRange[1] - vRange[0]) * j) / sv;
			let point: Vec3 | null;
			try {
				point = evaluate(expr, u, v);
			} catch {
				return null;
			}
			if (!point || point.length !== 3 || !point.every(Number.isFinite)) return null;
			positions.push(point[0], point[1], point[2]);
		}
	}
	for (let i = 0; i < su; i++) {
		for (let j = 0; j < sv; j++) {
			const a = i * (sv + 1) + j;
			const b = (i + 1) * (sv + 1) + j;
			const c = i * (sv + 1) + j + 1;
			const d = (i + 1) * (sv + 1) + j + 1;
			indices.push(a, b, c, c, b, d);
		}
	}
	return finishMesh(positions, indices);
}

/** Point cloud: one small cube of edge `size` per point. */
export function buildPoints(points: readonly Vec3[], size = 0.04): MeshBuffers | null {
	if (points.length === 0) return null;
	const half = Math.max(1e-6, size) / 2;
	const faces: Array<{ n: Vec3; corners: Vec3[] }> = [
		{ n: [0, 0, 1], corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
		{ n: [0, 0, -1], corners: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
		{ n: [1, 0, 0], corners: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
		{ n: [-1, 0, 0], corners: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
		{ n: [0, 1, 0], corners: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
		{ n: [0, -1, 0], corners: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] }
	];
	const positions: number[] = [];
	const normals: number[] = [];
	const indices: number[] = [];
	for (const point of points) {
		if (!point.every(Number.isFinite)) return null;
		for (const face of faces) {
			const base = positions.length / 3;
			for (const corner of face.corners) {
				positions.push(
					point[0] + corner[0]! * half,
					point[1] + corner[1]! * half,
					point[2] + corner[2]! * half
				);
				normals.push(face.n[0], face.n[1], face.n[2]);
			}
			indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
		}
	}
	return finishMesh(positions, indices, normals);
}
