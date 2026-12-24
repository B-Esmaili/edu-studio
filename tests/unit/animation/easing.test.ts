// ANIM-002 tests: easing library (named eases and the cubic-bezier solver).

import { describe, expect, it } from 'vitest';
import {
	NAMED_EASES,
	NAMED_EASE_FUNCTIONS,
	applyEase,
	cubicBezierEase,
	easingFunction,
	isNamedEase
} from '../../../src/lib/core/animation/easing.ts';
import { assertDeterministic, checkRepeatable } from '../../helpers/determinism.ts';

const SAMPLES = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];

describe('easing - named eases', () => {
	it('lists the 12 named eases and maps each one', () => {
		expect(NAMED_EASES).toEqual([
			'linear',
			'easeInQuad',
			'easeOutQuad',
			'easeInOutQuad',
			'easeInCubic',
			'easeOutCubic',
			'easeInOutCubic',
			'easeInOutSine',
			'easeOutBack',
			'easeOutExpo',
			'easeInExpo',
			'smoothstep'
		]);
		for (const name of NAMED_EASES) {
			expect(typeof NAMED_EASE_FUNCTIONS[name]).toBe('function');
			expect(isNamedEase(name)).toBe(true);
		}
		expect(isNamedEase('bogus')).toBe(false);
	});

	it('has exact endpoints for every named ease', () => {
		for (const name of NAMED_EASES) {
			const ease = NAMED_EASE_FUNCTIONS[name];
			expect(ease(0)).toBeCloseTo(0, 12);
			expect(ease(1)).toBeCloseTo(1, 12);
		}
	});

	it('computes reference values', () => {
		expect(NAMED_EASE_FUNCTIONS.linear(0.25)).toBe(0.25);
		expect(NAMED_EASE_FUNCTIONS.easeInQuad(0.5)).toBe(0.25);
		expect(NAMED_EASE_FUNCTIONS.easeOutQuad(0.5)).toBe(0.75);
		expect(NAMED_EASE_FUNCTIONS.easeInOutQuad(0.25)).toBe(0.125);
		expect(NAMED_EASE_FUNCTIONS.easeInOutQuad(0.75)).toBe(0.875);
		expect(NAMED_EASE_FUNCTIONS.easeInCubic(0.5)).toBe(0.125);
		expect(NAMED_EASE_FUNCTIONS.easeOutCubic(0.5)).toBe(0.875);
		expect(NAMED_EASE_FUNCTIONS.easeInOutCubic(0.25)).toBe(0.0625);
		expect(NAMED_EASE_FUNCTIONS.easeInOutCubic(0.75)).toBe(0.9375);
		expect(NAMED_EASE_FUNCTIONS.easeInOutSine(0.5)).toBeCloseTo(0.5, 12);
		expect(NAMED_EASE_FUNCTIONS.easeOutExpo(0.5)).toBeCloseTo(1 - 2 ** -5, 12);
		expect(NAMED_EASE_FUNCTIONS.easeInExpo(0.5)).toBeCloseTo(2 ** -5, 12);
		expect(NAMED_EASE_FUNCTIONS.smoothstep(0.25)).toBe(0.15625);
		// easeOutBack overshoots above 1 before settling back.
		expect(NAMED_EASE_FUNCTIONS.easeOutBack(0.75)).toBeGreaterThan(1);
		expect(NAMED_EASE_FUNCTIONS.easeOutBack(0.75)).toBeLessThan(1.2);
	});

	it('is monotonic and stays inside [0, 1] for non-overshoot eases', () => {
		const bounded = NAMED_EASES.filter((name) => name !== 'easeOutBack');
		for (const name of bounded) {
			const ease = NAMED_EASE_FUNCTIONS[name];
			let previous = ease(0);
			for (const u of SAMPLES.slice(1)) {
				const value = ease(u);
				expect(value).toBeGreaterThanOrEqual(previous - 1e-12);
				expect(value).toBeGreaterThanOrEqual(-1e-12);
				expect(value).toBeLessThanOrEqual(1 + 1e-12);
				previous = value;
			}
		}
	});

	it('applies ease specs with input clamping and linear fallback', () => {
		expect(applyEase({ name: 'easeOutQuad' }, 0.5)).toBe(0.75);
		expect(applyEase({ name: 'easeInCubic' }, -0.5)).toBe(0);
		expect(applyEase({ name: 'easeInCubic' }, 2)).toBe(1);
		expect(applyEase({ name: 'easeInCubic' }, Number.NaN)).toBe(0);
		expect(applyEase(undefined, 0.3)).toBe(0.3);
		expect(applyEase({ name: 'misspelled' as never }, 0.4)).toBe(0.4);
		expect(applyEase({ cubicBezier: [0, 0, 1, 1] }, 0.4)).toBeCloseTo(0.4, 6);
		expect(easingFunction(undefined)(0.6)).toBe(0.6);
	});
});

describe('easing - cubic bezier', () => {
	it('matches linear when the control points are linear', () => {
		const linear = cubicBezierEase(0, 0, 1, 1);
		for (const u of SAMPLES) {
			expect(linear(u)).toBeCloseTo(u, 6);
		}
	});

	it('matches the CSS ease curve and is monotonic', () => {
		const ease = cubicBezierEase(0.25, 0.1, 0.25, 1);
		expect(ease(0)).toBe(0);
		expect(ease(1)).toBe(1);
		expect(ease(0.5)).toBeCloseTo(0.8024, 3);
		let previous = ease(0);
		for (let i = 1; i <= 20; i++) {
			const value = ease(i / 20);
			expect(value).toBeGreaterThanOrEqual(previous);
			previous = value;
		}
	});

	it('allows y overshoot and clamps x controls to [0, 1]', () => {
		const overshoot = cubicBezierEase(0, 0, 1, 1.4);
		expect(overshoot(0.9)).toBeGreaterThan(1);
		expect(cubicBezierEase(-1, 0, 2, 1)(0.3)).toBeCloseTo(
			cubicBezierEase(0, 0, 1, 1)(0.3),
			6
		);
		// Non-finite controls fall back to linear.
		expect(cubicBezierEase(Number.NaN, 0, 1, 1)(0.4)).toBe(0.4);
	});

	it('is deterministic for repeated calls (TEST-003)', () => {
		assertDeterministic(
			checkRepeatable(() =>
				SAMPLES.map((u) => applyEase({ cubicBezier: [0.3, 0.1, 0.2, 0.9] }, u))
			)
		);
	});
});
