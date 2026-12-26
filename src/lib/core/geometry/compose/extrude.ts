// Neutral extrusion and triangulation (GEOM-003, docs sections 8.2 and 8.5).
//
// Profiles are closed 2D contours in the XY plane. Each profile has one outer
// contour and optional holes. Caps are triangulated with earcut; walls are
// generated per contour edge. The result is a closed shell that extrudes along
// Z from -depth/2 to +depth/2 (centered) and uses counter-clockwise front
// faces with flat normals. No Three.js types are used here (ADR-003).

import earcut from 'earcut';
import { createDiagnostic, type Diagnostic } from '../../ir/diagnostics.ts';
import type { Vec2, Vec3 } from '../curves.ts';

export interface ExtrudeProfile {
	outer: Vec2[];
	holes?: Vec2[][];
}

export interface ExtrudeMeshData {
	positions: Float32Array;
	normals: Float32Array;
	indices: Uint32Array;
	bounds: { min: Vec3; max: Vec3 };
}

export type ExtrudeResult =
	| { ok: true; data: ExtrudeMeshData; issues: Diagnostic[] }
	| { ok: false; issues: Diagnostic[] };

const EPSILON = 1e-12;
const SELF_INTERSECTION_MAX_POINTS = 512;

function degenerate(path: string, hint: string): Diagnostic {
	return createDiagnostic('GEOM_DEGENERATE', { path, hint });
}

export function signedArea(points: readonly Vec2[]): number {
	let area = 0;
	for (let i = 0; i < points.length; i++) {
		const a = points[i]!;
		const b = points[(i + 1) % points.length]!;
		area += a[0] * b[1] - b[0] * a[1];
	}
	return area / 2;
}

function cleanContour(points: readonly Vec2[]): Vec2[] {
	const out: Vec2[] = [];
	for (const point of points) {
		if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) return [];
		const last = out[out.length - 1];
		if (last && Math.abs(last[0] - point[0]) < EPSILON && Math.abs(last[1] - point[1]) < EPSILON) continue;
		out.push([point[0], point[1]]);
	}
	while (
		out.length > 1 &&
		Math.abs(out[0]![0] - out[out.length - 1]![0]) < EPSILON &&
		Math.abs(out[0]![1] - out[out.length - 1]![1]) < EPSILON
	) {
		out.pop();
	}
	return out;
}

function orient(points: Vec2[], counterClockwise: boolean): Vec2[] {
	const area = signedArea(points);
	if (area === 0) return points;
	return area > 0 === counterClockwise ? points : [...points].reverse();
}

function segmentsProperlyIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
	const orient2 = (p: Vec2, q: Vec2, r: Vec2): number =>
		(q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
	const d1 = orient2(a, b, c);
	const d2 = orient2(a, b, d);
	const d3 = orient2(c, d, a);
	const d4 = orient2(c, d, b);
	return ((d1 > EPSILON && d2 < -EPSILON) || (d1 < -EPSILON && d2 > EPSILON)) &&
		((d3 > EPSILON && d4 < -EPSILON) || (d3 < -EPSILON && d4 > EPSILON));
}

function hasSelfIntersection(contour: readonly Vec2[]): boolean {
	const n = contour.length;
	if (n > SELF_INTERSECTION_MAX_POINTS) return false;
	for (let i = 0; i < n; i++) {
		const a = contour[i]!;
		const b = contour[(i + 1) % n]!;
		for (let j = i + 2; j < n; j++) {
			if (i === 0 && j === n - 1) continue;
			if (segmentsProperlyIntersect(a, b, contour[j]!, contour[(j + 1) % n]!)) return true;
		}
	}
	return false;
}

function pointInPolygon(point: Vec2, polygon: readonly Vec2[]): boolean {
	let inside = false;
	for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
		const a = polygon[i]!;
		const b = polygon[j]!;
		if (a[1] > point[1] !== b[1] > point[1]) {
			const x = ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0];
			if (point[0] < x) inside = !inside;
		}
	}
	return inside;
}

const TOUCH_TOLERANCE = 1e-9;

/** True when point p lies on the closed segment a-b, within the touch tolerance. */
function pointOnSegment(p: Vec2, a: Vec2, b: Vec2): boolean {
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const length = Math.hypot(dx, dy);
	if (length < EPSILON) return Math.hypot(p[0] - a[0], p[1] - a[1]) <= TOUCH_TOLERANCE;
	const cross = dx * (p[1] - a[1]) - dy * (p[0] - a[0]);
	if (Math.abs(cross) / length > TOUCH_TOLERANCE) return false;
	const dot = (p[0] - a[0]) * dx + (p[1] - a[1]) * dy;
	return dot >= -TOUCH_TOLERANCE * length && dot <= length * length + TOUCH_TOLERANCE * length;
}

/** True when point p lies on any edge of a closed contour. */
function pointOnContour(p: Vec2, contour: readonly Vec2[]): boolean {
	for (let i = 0; i < contour.length; i++) {
		if (pointOnSegment(p, contour[i]!, contour[(i + 1) % contour.length]!)) return true;
	}
	return false;
}

/** True when an inner contour leaves or touches its outer contour. */
function contourEscapes(inner: readonly Vec2[], outer: readonly Vec2[]): boolean {
	for (const point of inner) {
		if (!pointInPolygon(point, outer) || pointOnContour(point, outer)) return true;
	}
	for (const point of outer) if (pointOnContour(point, inner)) return true;
	for (let i = 0; i < inner.length; i++) {
		const i0 = inner[i]!;
		const i1 = inner[(i + 1) % inner.length]!;
		for (let j = 0; j < outer.length; j++) {
			if (segmentsProperlyIntersect(i0, i1, outer[j]!, outer[(j + 1) % outer.length]!)) return true;
		}
	}
	return false;
}

/** True when two closed contours overlap or touch: containment, vertex or edge contact, crossing. */
function contoursOverlap(a: readonly Vec2[], b: readonly Vec2[]): boolean {
	for (const point of a) if (pointInPolygon(point, b) || pointOnContour(point, b)) return true;
	for (const point of b) if (pointInPolygon(point, a) || pointOnContour(point, a)) return true;
	for (let i = 0; i < a.length; i++) {
		const a0 = a[i]!;
		const a1 = a[(i + 1) % a.length]!;
		for (let j = 0; j < b.length; j++) {
			if (segmentsProperlyIntersect(a0, a1, b[j]!, b[(j + 1) % b.length]!)) return true;
		}
	}
	return false;
}

class ShellBuilder {
	positions: number[] = [];
	normals: number[] = [];
	indices: number[] = [];

	vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
		const index = this.positions.length / 3;
		this.positions.push(x, y, z);
		this.normals.push(nx, ny, nz);
		return index;
	}

	build(): ExtrudeMeshData {
		const positions = new Float32Array(this.positions);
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
			positions,
			normals: new Float32Array(this.normals),
			indices: new Uint32Array(this.indices),
			bounds: { min, max }
		};
	}
}

/**
 * Extrude closed 2D profiles along Z by `depth`.
 * Outer contours are normalized to counter-clockwise and holes to clockwise.
 */
/** Offset a closed contour into the solid by `distance` with miter joints. */
function insetContour(points: readonly Vec2[], distance: number): Vec2[] {
	const count = points.length;
	const out: Vec2[] = [];
	for (let i = 0; i < count; i++) {
		const prev = points[(i - 1 + count) % count]!;
		const point = points[i]!;
		const next = points[(i + 1) % count]!;
		const e1x = point[0] - prev[0];
		const e1y = point[1] - prev[1];
		const e2x = next[0] - point[0];
		const e2y = next[1] - point[1];
		const l1 = Math.hypot(e1x, e1y);
		const l2 = Math.hypot(e2x, e2y);
		if (l1 < EPSILON || l2 < EPSILON) {
			out.push([point[0], point[1]]);
			continue;
		}
		// Outward normals of the contour (right-hand normal of each edge).
		const n1x = e1y / l1;
		const n1y = -e1x / l1;
		const n2x = e2y / l2;
		const n2y = -e2x / l2;
		let ax = n1x + n2x;
		let ay = n1y + n2y;
		const al = Math.hypot(ax, ay);
		if (al < EPSILON) {
			ax = n1x;
			ay = n1y;
		} else {
			ax /= al;
			ay /= al;
		}
		const denom = Math.max(0.25, ax * n1x + ay * n1y);
		const offset = distance / denom;
		out.push([point[0] - ax * offset, point[1] - ay * offset]);
	}
	return out;
}

interface Point3 {
	x: number;
	y: number;
	z: number;
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
	const len = Math.hypot(x, y, z);
	if (len < EPSILON) return [0, 0, 1];
	return [x / len, y / len, z / len];
}

export function extrudeProfiles(
	profiles: readonly ExtrudeProfile[],
	depth: number,
	bevel = 0
): ExtrudeResult {
	const issues: Diagnostic[] = [];
	if (!Number.isFinite(depth) || depth <= 0) {
		return { ok: false, issues: [degenerate('depth', 'Extrusion depth must be a positive number.')] };
	}
	if (!Number.isFinite(bevel) || bevel < 0) {
		return { ok: false, issues: [degenerate('bevel', 'Bevel must be a non-negative number.')] };
	}
	if (bevel > 0 && bevel * 2 >= depth) {
		return { ok: false, issues: [degenerate('bevel', 'Bevel must be smaller than half the extrusion depth.')] };
	}
	if (profiles.length === 0) {
		return { ok: false, issues: [degenerate('of', 'Extrusion needs at least one closed profile.')] };
	}
	const front = depth / 2;
	const back = -depth / 2;
	const shell = new ShellBuilder();

	const addCaps = (capContours: Vec2[][], frontZ: number, backZ: number): void => {
		const flat: number[] = [];
		for (const contour of capContours) {
			for (const [x, y] of contour) flat.push(x, y);
		}
		const holeStart: number[] = [];
		let offset = capContours[0]!.length;
		for (const hole of capContours.slice(1)) {
			holeStart.push(offset);
			offset += hole.length;
		}
		const triangles = earcut(flat, holeStart.length > 0 ? holeStart : undefined, 2);
		const frontBase = shell.positions.length / 3;
		for (let i = 0; i < flat.length; i += 2) {
			shell.vertex(flat[i]!, flat[i + 1]!, frontZ, 0, 0, 1);
		}
		const backBase = shell.positions.length / 3;
		for (let i = 0; i < flat.length; i += 2) {
			shell.vertex(flat[i]!, flat[i + 1]!, backZ, 0, 0, -1);
		}
		for (let i = 0; i < triangles.length; i += 3) {
			let a = triangles[i]!;
			let b = triangles[i + 1]!;
			let c = triangles[i + 2]!;
			const pa = flat[a * 2]!;
			const pb = flat[b * 2]!;
			const pc = flat[c * 2]!;
			const qa = flat[a * 2 + 1]!;
			const qb = flat[b * 2 + 1]!;
			const qc = flat[c * 2 + 1]!;
			const area2 = (pb - pa) * (qc - qa) - (qb - qa) * (pc - pa);
			if (Math.abs(area2) < EPSILON) continue;
			if (area2 < 0) [b, c] = [c, b];
			shell.indices.push(frontBase + a, frontBase + b, frontBase + c);
			shell.indices.push(backBase + a, backBase + c, backBase + b);
		}
	};

	const addWalls = (wallContours: Vec2[][], frontZ: number, backZ: number): void => {
		for (const contour of wallContours) {
			for (let i = 0; i < contour.length; i++) {
				const p = contour[i]!;
				const q = contour[(i + 1) % contour.length]!;
				const dx = q[0] - p[0];
				const dy = q[1] - p[1];
				const edgeLength = Math.hypot(dx, dy);
				if (edgeLength < EPSILON) continue;
				const nx = dy / edgeLength;
				const ny = -dx / edgeLength;
				const a = shell.vertex(p[0], p[1], frontZ, nx, ny, 0);
				const b = shell.vertex(p[0], p[1], backZ, nx, ny, 0);
				const c = shell.vertex(q[0], q[1], backZ, nx, ny, 0);
				const d = shell.vertex(q[0], q[1], frontZ, nx, ny, 0);
				shell.indices.push(a, b, c, a, c, d);
			}
		}
	};

	for (let profileIndex = 0; profileIndex < profiles.length; profileIndex++) {
		const profile = profiles[profileIndex]!;
		const outer = orient(cleanContour(profile.outer), true);
		if (outer.length < 3) {
			return { ok: false, issues: [degenerate(`profiles/${profileIndex}`, 'The outer contour needs at least three points.')] };
		}
		if (Math.abs(signedArea(outer)) < EPSILON) {
			return { ok: false, issues: [degenerate(`profiles/${profileIndex}`, 'The outer contour has zero area.')] };
		}
		if (hasSelfIntersection(outer)) {
			issues.push(
				createDiagnostic('GEOM_SELF_INTERSECTION', {
					path: `profiles/${profileIndex}`,
					hint: 'The contour crosses itself. earcut may drop triangles; split or fix the outline.'
				})
			);
		}
		const holes: Vec2[][] = [];
		for (const [holeIndex, rawHole] of (profile.holes ?? []).entries()) {
			const hole = orient(cleanContour(rawHole), false);
			if (hole.length < 3 || Math.abs(signedArea(hole)) < EPSILON) {
				return {
					ok: false,
					issues: [degenerate(`profiles/${profileIndex}/holes/${holeIndex}`, 'A hole needs at least three points and non-zero area.')]
				};
			}
			if (hasSelfIntersection(hole)) {
				issues.push(
					createDiagnostic('GEOM_SELF_INTERSECTION', {
						path: `profiles/${profileIndex}/holes/${holeIndex}`,
						hint: 'The hole contour crosses itself. earcut may drop triangles; fix the hole outline.'
					})
				);
			}
			if (!pointInPolygon(hole[0]!, outer)) {
				return {
					ok: false,
					issues: [degenerate(`profiles/${profileIndex}/holes/${holeIndex}`, 'A hole must lie inside its outer contour.')]
				};
			}
			holes.push(hole);
		}

		const contours: Vec2[][] = [outer, ...holes];
		if (bevel > 0) {
			const insetOuter = orient(insetContour(outer, bevel), true);
			if (insetOuter.length < 3 || signedArea(insetOuter) <= EPSILON) {
				return {
					ok: false,
					issues: [degenerate(`profiles/${profileIndex}`, 'The bevel is too large for this contour.')]
				};
			}
			const insetHoles = holes.map((hole) => orient(insetContour(hole, bevel), false));
			if (insetHoles.some((hole) => hole.length < 3 || signedArea(hole) >= -EPSILON)) {
				return {
					ok: false,
					issues: [degenerate(`profiles/${profileIndex}`, 'The bevel is too large for a hole contour.')]
				};
			}
			// Bevel moves the outer edge in and each hole edge out. Reject bevels
			// where a cap hole reaches the cap outer contour or another hole.
			for (let holeIndex = 0; holeIndex < insetHoles.length; holeIndex++) {
				const insetHole = insetHoles[holeIndex]!;
				if (contourEscapes(insetHole, insetOuter)) {
					return {
						ok: false,
						issues: [
							degenerate(
								`profiles/${profileIndex}/holes/${holeIndex}`,
								'The bevel is too large: the hole reaches the inset outer contour.'
							)
						]
					};
				}
				for (let other = holeIndex + 1; other < insetHoles.length; other++) {
					if (contoursOverlap(insetHole, insetHoles[other]!)) {
						return {
							ok: false,
							issues: [
								degenerate(
									`profiles/${profileIndex}/holes/${holeIndex}`,
									'The bevel is too large: two hole contours meet.'
								)
							]
						};
					}
				}
			}
			const capContours: Vec2[][] = [insetOuter, ...insetHoles];
			addCaps(capContours, front, back);
			const wallFront = front - bevel;
			const wallBack = back + bevel;
			addWalls(contours, wallFront, wallBack);
			// Chamfer bands between the full contour and the inset cap contour.
			for (let contourIndex = 0; contourIndex < contours.length; contourIndex++) {
				const full = contours[contourIndex]!;
				const inset = capContours[contourIndex]!;
				for (let i = 0; i < full.length; i++) {
					const j = (i + 1) % full.length;
					const fp = full[i]!;
					const fq = full[j]!;
					const ip = inset[i]!;
					const iq = inset[j]!;
					const f0: Point3 = { x: fp[0], y: fp[1], z: wallFront };
					const f1: Point3 = { x: fq[0], y: fq[1], z: wallFront };
					const i0: Point3 = { x: ip[0], y: ip[1], z: front };
					const i1: Point3 = { x: iq[0], y: iq[1], z: front };
					const fn = normalize3(
						(f1.y - f0.y) * (i1.z - f0.z) - (f1.z - f0.z) * (i1.y - f0.y),
						(f1.z - f0.z) * (i1.x - f0.x) - (f1.x - f0.x) * (i1.z - f0.z),
						(f1.x - f0.x) * (i1.y - f0.y) - (f1.y - f0.y) * (i1.x - f0.x)
					);
					const a = shell.vertex(f0.x, f0.y, f0.z, fn[0], fn[1], fn[2]);
					const b = shell.vertex(f1.x, f1.y, f1.z, fn[0], fn[1], fn[2]);
					const c = shell.vertex(i1.x, i1.y, i1.z, fn[0], fn[1], fn[2]);
					const d = shell.vertex(i0.x, i0.y, i0.z, fn[0], fn[1], fn[2]);
					shell.indices.push(a, b, c, a, c, d);
					const b0: Point3 = { x: fp[0], y: fp[1], z: wallBack };
					const b1: Point3 = { x: fq[0], y: fq[1], z: wallBack };
					const bi0: Point3 = { x: ip[0], y: ip[1], z: back };
					const bi1: Point3 = { x: iq[0], y: iq[1], z: back };
					const bn = normalize3(
						(bi1.y - b0.y) * (b1.z - b0.z) - (bi1.z - b0.z) * (b1.y - b0.y),
						(bi1.z - b0.z) * (b1.x - b0.x) - (bi1.x - b0.x) * (b1.z - b0.z),
						(bi1.x - b0.x) * (b1.y - b0.y) - (bi1.y - b0.y) * (b1.x - b0.x)
					);
					const ba = shell.vertex(b0.x, b0.y, b0.z, bn[0], bn[1], bn[2]);
					const bb = shell.vertex(bi1.x, bi1.y, bi1.z, bn[0], bn[1], bn[2]);
					const bc = shell.vertex(b1.x, b1.y, b1.z, bn[0], bn[1], bn[2]);
					const bd = shell.vertex(bi0.x, bi0.y, bi0.z, bn[0], bn[1], bn[2]);
					shell.indices.push(ba, bb, bc, ba, bd, bb);
				}
			}
			continue;
		}
		addCaps(contours, front, back);
		// Walls: one flat quad per contour edge. Outer is CCW, holes are CW, so
		// the right-hand normal (dy, -dx) points out of the solid for both.
		addWalls(contours, front, back);
	}

	const data = shell.build();
	if (data.indices.length === 0) {
		return { ok: false, issues: [degenerate('of', 'The profile produced no triangles.')] };
	}
	return { ok: true, data, issues };
}

/** Build a filled circle profile (outer contour in XY). */
export function circleProfile(
	radius: number,
	startAngle = 0,
	endAngle = Math.PI * 2,
	segments = 48
): ExtrudeProfile {
	const steps = Math.max(3, Math.floor(segments));
	const sweep = endAngle - startAngle;
	const outer: Vec2[] = [];
	for (let i = 0; i < steps; i++) {
		const angle = startAngle + (sweep * i) / steps;
		outer.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
	}
	return { outer };
}

/** Signed volume of a closed mesh, using the sum of signed tetrahedra. */
export function meshVolume(data: ExtrudeMeshData): number {
	let volume = 0;
	const p = data.positions;
	for (let i = 0; i < data.indices.length; i += 3) {
		const a = data.indices[i]! * 3;
		const b = data.indices[i + 1]! * 3;
		const c = data.indices[i + 2]! * 3;
		const ax = p[a]!, ay = p[a + 1]!, az = p[a + 2]!;
		const bx = p[b]!, by = p[b + 1]!, bz = p[b + 2]!;
		const cx = p[c]!, cy = p[c + 1]!, cz = p[c + 2]!;
		volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
	}
	return volume;
}
