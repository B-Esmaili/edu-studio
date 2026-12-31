// Shared helpers for the physics module (Phase 11, PHYS-002/PHYS-003):
// prop readers and renderer-neutral geometry builders. No DOM, no randomness.

import type { Vec3 } from '../../core/ir/types.ts';
import type { DerivedItem } from '../../core/module/sdk.ts';

export type PropRecord = Record<string, unknown>;

export function record(value: unknown): PropRecord {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as PropRecord)
		: {};
}

export function num(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function vec2(value: unknown, fallback: [number, number]): [number, number] {
	if (
		Array.isArray(value) &&
		value.length === 2 &&
		typeof value[0] === 'number' &&
		typeof value[1] === 'number' &&
		Number.isFinite(value[0]) &&
		Number.isFinite(value[1])
	) {
		return [value[0], value[1]];
	}
	return fallback;
}

export function vec3(value: unknown, fallback: Vec3): Vec3 {
	if (
		Array.isArray(value) &&
		value.length === 3 &&
		typeof value[0] === 'number' &&
		typeof value[1] === 'number' &&
		typeof value[2] === 'number' &&
		Number.isFinite(value[0]) &&
		Number.isFinite(value[1]) &&
		Number.isFinite(value[2])
	) {
		return [value[0], value[1], value[2]];
	}
	return fallback;
}

export function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

export function colorOf(value: unknown): string | undefined {
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Arrow geometry from `from` to `to` with the given shaft/head sizes. */
export function arrowGeometry(
	from: Vec3,
	to: Vec3,
	shaftRadius: number,
	headRadius: number,
	headLength: number
): NonNullable<DerivedItem['geometry']> {
	return {
		kind: 'arrow',
		params: { from, to, shaftRadius, headRadius, headLength }
	};
}

/** Line geometry between two points. */
export function lineGeometry(from: Vec3, to: Vec3): NonNullable<DerivedItem['geometry']> {
	return { kind: 'line', params: { from, to } };
}

/** Polyline geometry through `points`. */
export function polylineGeometry(
	points: Vec3[],
	closed = false
): NonNullable<DerivedItem['geometry']> {
	return { kind: 'polyline', params: { points, closed } };
}

/** Unit sphere geometry scaled per item. */
export function sphereGeometry(): NonNullable<DerivedItem['geometry']> {
	return { kind: 'sphere', params: { radius: 1, widthSegments: 20, heightSegments: 12 } };
}

/** Line material with an optional color and width. */
export function lineMaterial(
	color: string | undefined,
	width: number
): DerivedItem['material'] | undefined {
	if (color === undefined && width <= 0) return undefined;
	return {
		...(color !== undefined ? { color } : {}),
		...(width > 0 ? { line: { width } } : {})
	};
}
