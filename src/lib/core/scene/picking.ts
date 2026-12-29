// Pure ray and drag-plane helpers (INTERACT-003). The Threlte layer turns
// pointer coordinates into a ray; these functions intersect the drag plane.

import type { Vec3 } from '../ir/types.ts';

export type DragPlane = 'xy' | 'xz' | 'yz';

export function planeNormal(plane: DragPlane): Vec3 {
	if (plane === 'xz') return [0, 1, 0];
	if (plane === 'yz') return [1, 0, 0];
	return [0, 0, 1];
}

/** Plane coordinate used by scalar drag parameters: xy -> x, xz -> x, yz -> y. */
export function planeAxis(plane: DragPlane): 0 | 1 | 2 {
	return plane === 'yz' ? 1 : 0;
}

/**
 * Ray (origin + direction) against an axis-aligned plane through `point`.
 * Returns null when the ray is parallel to the plane or hits behind the origin.
 */
export function rayPlaneIntersection(
	origin: Vec3,
	direction: Vec3,
	plane: DragPlane,
	point: Vec3
): Vec3 | null {
	const normal = planeNormal(plane);
	const denominator =
		direction[0] * normal[0] + direction[1] * normal[1] + direction[2] * normal[2];
	if (!Number.isFinite(denominator) || Math.abs(denominator) < 1e-8) return null;
	const originDistance =
		(origin[0] - point[0]) * normal[0] +
		(origin[1] - point[1]) * normal[1] +
		(origin[2] - point[2]) * normal[2];
	const t = -originDistance / denominator;
	if (!Number.isFinite(t) || t <= 0) return null;
	const hit: Vec3 = [
		origin[0] + direction[0] * t,
		origin[1] + direction[1] * t,
		origin[2] + direction[2] * t
	];
	return hit.every((part) => Number.isFinite(part)) ? hit : null;
}

/** World-space delta from one drag-plane point to another, as (x, y, z). */
export function dragPlaneDelta(from: Vec3, to: Vec3): Vec3 {
	return [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
}

/** Scalar delta for a number parameter from a world-space drag delta. */
export function scalarDragDelta(plane: DragPlane, delta: Vec3): Vec3 {
	const axis = planeAxis(plane);
	return [delta[axis], 0, 0];
}
