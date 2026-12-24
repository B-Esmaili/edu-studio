// ANIM-002 tests: value interpolators (numbers, vectors, scale, rotation
// slerp, OKLab colors, step) and kind inference.

import { describe, expect, it } from 'vitest';
import {
	eulerToQuaternion,
	hexToOklab,
	inferKind,
	interpolateColor,
	interpolateRotation,
	interpolateScale,
	interpolateValue,
	interpolationKindFor,
	lerp,
	oklabToHex,
	oklabToSrgb,
	parseHexColor,
	quaternionSlerp,
	quaternionToEuler,
	srgbToOklab,
	stepValue,
	type Oklab,
	type Quaternion
} from '../../../src/lib/core/animation/interpolate.ts';
import { assertDeterministic, checkRepeatable } from '../../helpers/determinism.ts';

/** Distance between two rotations represented by quaternions (sign-insensitive). */
function quatDistance(a: Quaternion, b: Quaternion): number {
	const direct = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z, a.w - b.w);
	const flipped = Math.hypot(a.x + b.x, a.y + b.y, a.z + b.z, a.w + b.w);
	return Math.min(direct, flipped);
}

describe('interpolate - scalars, vectors and steps', () => {
	it('interpolates numbers linearly and extrapolates with overshoot', () => {
		expect(lerp(2, 6, 0.25)).toBe(3);
		expect(lerp(2, 6, 0)).toBe(2);
		expect(lerp(2, 6, 1)).toBe(6);
		expect(lerp(2, 6, 1.5)).toBe(8);
		expect(interpolateValue(2, 6, 0.5, 'number')).toBe(4);
	});

	it('steps booleans, strings and other values', () => {
		expect(stepValue('a', 'b', 0.999)).toBe('a');
		expect(stepValue('a', 'b', 1)).toBe('b');
		expect(interpolateValue(false, true, 0.5)).toBe(false);
		expect(interpolateValue(false, true, 1)).toBe(true);
		expect(interpolateValue('idle', 'run', 0.5)).toBe('idle');
		expect(interpolateValue('idle', 'run', 1)).toBe('run');
		expect(interpolateValue({ a: 1 }, { a: 2 }, 0.5)).toEqual({ a: 1 });
		expect(interpolateValue(false, true, 0.5, 'step')).toBe(false);
	});

	it('interpolates vec2 and vec3 component-wise', () => {
		expect(interpolateValue([0, 0, 0], [2, 4, 6], 0.5)).toEqual([1, 2, 3]);
		expect(interpolateValue([1, 2], [3, 6], 0.25)).toEqual([1.5, 3]);
		expect(interpolateValue([0, 0, 0], [2, 4, 6], 0.5, 'vec3')).toEqual([1, 2, 3]);
		// Mismatched shapes fall back to a step.
		expect(interpolateValue([0, 0], [1, 1, 1], 0.5)).toEqual([0, 0]);
		expect(interpolateValue([0, 0, 0], [1, 1, 1], 1)).toEqual([1, 1, 1]);
	});

	it('infers kinds from values and property paths', () => {
		expect(inferKind(1, 2)).toBe('number');
		expect(inferKind([0, 0], [1, 1])).toBe('vec2');
		expect(inferKind([0, 0, 0], [1, 1, 1])).toBe('vec3');
		expect(inferKind('#ff0000', '#0000ff')).toBe('color');
		expect(inferKind(true, false)).toBe('step');
		expect(inferKind('front', 'back')).toBe('step');
		expect(inferKind([1, 2, 3, 4], [1, 2, 3, 4])).toBe('step');
		expect(inferKind(1, [1, 1, 1])).toBe('step');

		expect(interpolationKindFor('transform.rotation', [0, 0, 0], [0, 0, 1])).toBe(
			'rotation'
		);
		expect(interpolationKindFor('transform.scale', 1, 2)).toBe('scale');
		expect(interpolationKindFor('transform.scale', [1, 1, 1], [2, 2, 2])).toBe('scale');
		expect(interpolationKindFor('transform.scale', 'a', 'b')).toBe('step');
		expect(interpolationKindFor('material.color', '#000000', '#ffffff')).toBe('color');
		expect(interpolationKindFor('opacity', 0, 1)).toBe('number');
		expect(interpolationKindFor(undefined, [0, 0, 0], [1, 1, 1])).toBe('vec3');
	});
});

describe('interpolate - scale', () => {
	it('interpolates numbers, vec3 and broadcast numbers', () => {
		expect(interpolateScale(1, 3, 0.5)).toBe(2);
		expect(interpolateValue(2, [2, 4, 2], 0.5, 'scale')).toEqual([2, 3, 2]);
		expect(interpolateValue([1, 1, 1], 3, 0.25, 'scale')).toEqual([1.5, 1.5, 1.5]);
		expect(interpolateValue([1, 2, 3], [3, 4, 5], 0.5, 'scale')).toEqual([2, 3, 4]);
		// Overshoot extrapolates like numbers and vectors.
		expect(interpolateValue(1, 2, 1.5, 'scale')).toBe(2.5);
		// Invalid shapes fall back to a step.
		expect(interpolateValue(1, 'x', 0.5, 'scale')).toBe(1);
		expect(interpolateValue(1, 'x', 1, 'scale')).toBe('x');
	});
});

describe('interpolate - rotation', () => {
	it('converts Euler XYZ to quaternions and back', () => {
		const cases: [number, number, number][] = [
			[0, 0, 0],
			[0.3, -0.4, 0.5],
			[1.2, 0.1, -2],
			[Math.PI / 2, 0, 0],
			[0, Math.PI / 2, 0]
		];
		for (const euler of cases) {
			const q = eulerToQuaternion(euler);
			const length = Math.hypot(q.x, q.y, q.z, q.w);
			expect(length).toBeCloseTo(1, 12);
			const back = quaternionToEuler(q);
			expect(quatDistance(eulerToQuaternion(back), q)).toBeLessThan(1e-9);
		}
		// Rotation matrix convention check: 90 degrees about z maps x to y.
		const qz = eulerToQuaternion([0, 0, Math.PI / 2]);
		const x = 1;
		const y = 0;
		// Rotate (1,0,0) by qz manually: v' = v + 2*q_vec x (q_vec x v + w*v).
		const ux = qz.x;
		const uy = qz.y;
		const uz = qz.z;
		const uw = qz.w;
		const tx = 2 * (uy * 0 - uz * 0);
		const ty = 2 * (uz * x - ux * 0);
		const tz = 0;
		const rx = x + uw * tx + (uy * tz - uz * ty);
		const ry = y + uw * ty + (uz * tx - ux * tz);
		expect(rx).toBeCloseTo(0, 12);
		expect(ry).toBeCloseTo(1, 12);
	});

	it('slers along the shortest arc and keeps exact endpoints', () => {
		const quarter = interpolateRotation([0, 0, 0], [0, 0, Math.PI / 2], 0.5) as number[];
		expect(quarter).toHaveLength(3);
		expect(
			quatDistance(eulerToQuaternion(quarter), eulerToQuaternion([0, 0, Math.PI / 4]))
		).toBeLessThan(1e-9);

		// 0 -> 270 degrees about z takes the -90 degree path, not +270.
		const long = interpolateRotation([0, 0, 0], [0, 0, (3 * Math.PI) / 2], 0.5) as number[];
		expect(
			quatDistance(eulerToQuaternion(long), eulerToQuaternion([0, 0, -Math.PI / 4]))
		).toBeLessThan(1e-9);

		const from = [0.1, 0.2, 0.3];
		const to = [0.4, 0.5, 0.6];
		const start = interpolateRotation(from, to, 0);
		const end = interpolateRotation(from, to, 1);
		expect(start).toEqual(from);
		expect(end).toEqual(to);
		expect(start).not.toBe(from);

		// Identical rotations use the linear fallback and stay normalized.
		const q = eulerToQuaternion([0.2, 0.3, 0.4]);
		const same = quaternionSlerp(q, q, 0.5);
		expect(quatDistance(same, q)).toBeLessThan(1e-12);

		// Invalid values fall back to a step.
		expect(interpolateRotation('a', 'b', 0.5)).toBe('a');
		expect(interpolateRotation([0, 0, 0], [1, 1], 0.5)).toEqual([0, 0, 0]);
	});
});

describe('interpolate - color (OKLab)', () => {
	it('converts sRGB hex to OKLab and back', () => {
		const red = hexToOklab('#ff0000')!;
		expect(red.l).toBeCloseTo(0.627955, 4);
		expect(red.a).toBeCloseTo(0.224863, 4);
		expect(red.b).toBeCloseTo(0.125846, 4);

		const white = hexToOklab('#ffffff')!;
		expect(white.l).toBeCloseTo(1, 5);
		expect(white.a).toBeCloseTo(0, 5);
		expect(white.b).toBeCloseTo(0, 5);

		const black = hexToOklab('#000000')!;
		expect(black.l).toBeCloseTo(0, 5);
		expect(black.a).toBeCloseTo(0, 5);
		expect(black.b).toBeCloseTo(0, 5);

		expect(hexToOklab('#00ff00')!.l).toBeCloseTo(0.86644, 3);
		expect(hexToOklab('#0000ff')!.b).toBeCloseTo(-0.311528, 3);

		expect(srgbToOklab(1, 0, 0).l).toBeCloseTo(red.l, 12);
		expect(oklabToSrgb(black)).toEqual([0, 0, 0]);
		expect(oklabToHex(red)).toBe('#ff0000');
		expect(oklabToHex(white)).toBe('#ffffff');
		expect(oklabToHex(black)).toBe('#000000');

		for (const hex of ['#ff0000', '#00ff00', '#0000ff', '#f87171', '#93c5fd', '#0f172a', '#123456']) {
			expect(oklabToHex(hexToOklab(hex)!)).toBe(hex);
		}
		// Alpha suffix round trip.
		expect(oklabToHex(hexToOklab('#ff000080')!, 128 / 255)).toBe('#ff000080');

		expect(parseHexColor('#nope')).toBeNull();
		expect(parseHexColor('#fff')).toBeNull();
		expect(parseHexColor('#AABBCC')).toEqual({ r: 170 / 255, g: 187 / 255, b: 204 / 255, a: 1 });
		expect(parseHexColor('#aabbcc80')!.a).toBeCloseTo(128 / 255, 12);
		expect(hexToOklab('red')).toBeNull();
	});

	it('mixes colors in OKLab and alpha linearly', () => {
		expect(interpolateColor('#ff0000', '#0000ff', 0)).toBe('#ff0000');
		expect(interpolateColor('#ff0000', '#0000ff', 1)).toBe('#0000ff');

		const mid = interpolateColor('#ff0000', '#0000ff', 0.5);
		expect(mid).toMatch(/^#[0-9a-f]{6}$/);
		expect(mid).not.toBe('#800080');
		const red = hexToOklab('#ff0000')!;
		const blue = hexToOklab('#0000ff')!;
		const expected: Oklab = {
			l: (red.l + blue.l) / 2,
			a: (red.a + blue.a) / 2,
			b: (red.b + blue.b) / 2
		};
		expect(mid).toBe(oklabToHex(expected));

		// Black to white in OKLab gives a mid gray near #636363 (OKLab L = 0.5).
		const gray = interpolateColor('#000000', '#ffffff', 0.5);
		expect(gray).toBe(oklabToHex({ l: 0.5, a: 0, b: 0 }));

		// Either input has alpha -> 8 digits; alpha is linear.
		const alphaMid = interpolateColor('#ff0000ff', '#0000ff00', 0.5);
		expect(alphaMid).toMatch(/^#[0-9a-f]{8}$/);
		expect(alphaMid.slice(7)).toBe('80');
		expect(interpolateColor('#ff000080', '#0000ff80', 0).slice(7)).toBe('80');

		// Invalid colors fall back to a step.
		expect(interpolateColor('red', 'blue', 0.5)).toBe('red');
		expect(interpolateColor('red', 'blue', 1)).toBe('blue');
	});

	it('dispatches colors and steps through interpolateValue', () => {
		expect(interpolateValue('#000000', '#ffffff', 0.5)).toBe(
			interpolateColor('#000000', '#ffffff', 0.5)
		);
		expect(interpolateValue('#000000', '#ffffff', 0.5, 'step')).toBe('#000000');
		expect(interpolateValue('#zzzzzz', '#ffffff', 0.5)).toBe('#zzzzzz');
	});
});

describe('interpolate - determinism', () => {
	it('gives the same values on repeated calls (TEST-003)', () => {
		assertDeterministic(
			checkRepeatable(() => [
				interpolateValue([0, 0, 0], [1, 2, 3], 0.37),
				interpolateValue([0, 0, 0], [0.2, 1.1, -0.4], 0.5, 'rotation'),
				interpolateValue(2, [2, 4, 2], 0.5, 'scale'),
				interpolateValue('#f87171', '#93c5fd', 0.37),
				interpolateValue(false, true, 0.37)
			])
		);
	});
});
