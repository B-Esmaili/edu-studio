// ANIM-002 tests: track evaluation (keys, set, fill, relative, loops, steps,
// rotation/color properties, operation progress).

import { describe, expect, it } from 'vitest';
import type { ResolvedTrack } from '../../../src/lib/core/animation/compile.ts';
import { interpolateColor } from '../../../src/lib/core/animation/interpolate.ts';
import {
	evaluateTrack,
	trackPhase
} from '../../../src/lib/core/animation/tracks.ts';
import {
	assertDeterministic,
	checkRepeatable,
	checkSeekVsStep
} from '../../helpers/determinism.ts';

const LINEAR = { name: 'linear' } as const;

function makeTrack(overrides: Partial<ResolvedTrack> = {}): ResolvedTrack {
	return {
		animationId: 'a1',
		order: 0,
		target: 'box',
		kind: 'keys',
		property: 'opacity',
		start: 0,
		end: 2,
		ease: LINEAR,
		keys: [
			{ at: 0, to: 0, ease: LINEAR },
			{ at: 1, to: 10, ease: LINEAR }
		],
		relative: false,
		fill: 'hold',
		priority: 0,
		...overrides
	};
}

describe('evaluateTrack - keys', () => {
	it('interpolates key segments and applies the destination key ease', () => {
		const track = makeTrack({
			keys: [
				{ at: 0, to: 0, ease: LINEAR },
				{ at: 0.5, to: 4, ease: { name: 'easeOutQuad' } },
				{ at: 1, to: 10, ease: LINEAR }
			]
		});
		// Track window [0, 2]: time 2 * progress.
		expect(evaluateTrack(track, 0).value).toBe(0);
		// time 0.5 -> progress 0.25 -> segment [0, 0.5] local 0.5
		// easeOutQuad(0.5) = 0.75 -> 0 + 4 * 0.75 = 3
		expect(evaluateTrack(track, 0.5).value).toBeCloseTo(3, 12);
		// At a key time the value is that key's `to`.
		expect(evaluateTrack(track, 1).value).toBe(4);
		// time 1.5 -> progress 0.75 -> segment [0.5, 1] local 0.5 -> 7
		expect(evaluateTrack(track, 1.5).value).toBeCloseTo(7, 12);
		expect(evaluateTrack(track, 2).value).toBe(10);
	});

	it('uses from or baseValue before the first key and keeps a single key', () => {
		const track = makeTrack({
			start: 1,
			end: 3,
			keys: [
				{ at: 0.5, to: 10, ease: LINEAR },
				{ at: 1, to: 20, ease: LINEAR }
			]
		});
		// time 1.5 -> progress 0.25 < first key 0.5
		expect(evaluateTrack(track, 1.5, { baseValue: 7 }).value).toBe(7);
		expect(evaluateTrack(makeTrack({ ...track, from: 2 }), 1.5, { baseValue: 7 }).value).toBe(2);
		// At the first key the value becomes key.to (no mix from base).
		expect(evaluateTrack(track, 2, { baseValue: 7 }).value).toBe(10);

		const single = makeTrack({ keys: [{ at: 0.5, to: 9, ease: LINEAR }] });
		expect(evaluateTrack(single, 0.5, { baseValue: 3 }).value).toBe(3);
		expect(evaluateTrack(single, 1, { baseValue: 3 }).value).toBe(9);
		expect(evaluateTrack(single, 2, { baseValue: 3 }).value).toBe(9);
	});

	it('evaluates out-of-order keys in sorted order defensively', () => {
		const track = makeTrack({
			keys: [
				{ at: 1, to: 10, ease: LINEAR },
				{ at: 0, to: 0, ease: LINEAR }
			]
		});
		expect(evaluateTrack(track, 1).value).toBeCloseTo(5, 12);
	});

	it('applies fill hold and fill none after the window', () => {
		const track = makeTrack({ start: 1, end: 2 });
		const before = evaluateTrack(track, 0.5);
		expect(before).toEqual({ active: false, held: false, progress: 0 });
		expect(before.value).toBeUndefined();

		const held = evaluateTrack(track, 5);
		expect(held.active).toBe(true);
		expect(held.held).toBe(true);
		expect(held.progress).toBe(1);
		expect(held.value).toBe(10);

		const none = evaluateTrack(makeTrack({ start: 1, end: 2, fill: 'none' }), 5);
		expect(none).toEqual({ active: false, held: false, progress: 0 });
		expect(none.value).toBeUndefined();
	});

	it('extrapolates overshoot eases for numbers but steps for booleans', () => {
		const back = makeTrack({
			end: 1,
			keys: [
				{ at: 0, to: 0, ease: LINEAR },
				{ at: 1, to: 1, ease: { name: 'easeOutBack' } }
			]
		});
		expect(evaluateTrack(back, 0.8).value as number).toBeGreaterThan(1);

		const flag = makeTrack({
			property: 'visible',
			keys: [
				{ at: 0, to: false, ease: LINEAR },
				{ at: 0.5, to: true, ease: LINEAR },
				{ at: 1, to: false, ease: LINEAR }
			]
		});
		// time 0.5 -> progress 0.25: still in the [0, 0.5] segment
		expect(evaluateTrack(flag, 0.5).value).toBe(false);
		expect(evaluateTrack(flag, 1).value).toBe(true);
		// time 1.9 -> progress 0.95: still in the [0.5, 1] segment
		expect(evaluateTrack(flag, 1.9).value).toBe(true);
		expect(evaluateTrack(flag, 2).value).toBe(false);

		const label = makeTrack({
			property: 'props.label',
			keys: [
				{ at: 0, to: 'a', ease: LINEAR },
				{ at: 1, to: 'b', ease: { name: 'easeInExpo' } }
			]
		});
		// Step ignores the ease and changes only at the end of the segment.
		expect(evaluateTrack(label, 1.9).value).toBe('a');
		expect(evaluateTrack(label, 2).value).toBe('b');
	});

	it('uses rotation slerp and OKLab color for those property paths', () => {
		const rotation = makeTrack({
			property: 'transform.rotation',
			keys: [
				{ at: 0, to: [0, 0, 0], ease: LINEAR },
				{ at: 1, to: [0, 0, Math.PI / 2], ease: LINEAR }
			]
		});
		const mid = evaluateTrack(rotation, 1).value as number[];
		expect(mid[0]).toBeCloseTo(0, 6);
		expect(mid[1]).toBeCloseTo(0, 6);
		expect(mid[2]).toBeCloseTo(Math.PI / 4, 6);

		const color = makeTrack({
			property: 'material.color',
			keys: [
				{ at: 0, to: '#ff0000', ease: LINEAR },
				{ at: 1, to: '#0000ff', ease: LINEAR }
			]
		});
		expect(evaluateTrack(color, 0).value).toBe('#ff0000');
		expect(evaluateTrack(color, 2).value).toBe('#0000ff');
		expect(evaluateTrack(color, 1).value).toBe(
			interpolateColor('#ff0000', '#0000ff', 0.5)
		);
	});

	it('adds relative offsets to the base value', () => {
		const number = makeTrack({
			relative: true,
			keys: [
				{ at: 0, to: 1, ease: LINEAR },
				{ at: 1, to: 3, ease: LINEAR }
			]
		});
		expect(evaluateTrack(number, 0, { baseValue: 10 }).value).toBe(11);
		expect(evaluateTrack(number, 1, { baseValue: 10 }).value).toBe(12);
		expect(evaluateTrack(number, 2, { baseValue: 10 }).value).toBe(13);

		const vector = makeTrack({
			property: 'transform.position',
			relative: true,
			keys: [
				{ at: 0, to: [1, 0, 0], ease: LINEAR },
				{ at: 1, to: [3, 0, 0], ease: LINEAR }
			]
		});
		expect(evaluateTrack(vector, 1, { baseValue: [10, 20, 30] }).value).toEqual([12, 20, 30]);

		// Without a base value the offsets stay as written.
		expect(evaluateTrack(number, 0).value).toBe(1);
	});
});

describe('evaluateTrack - set tracks', () => {
	it('applies to at start and holds regardless of fill', () => {
		const track = makeTrack({
			kind: 'set',
			property: 'visible',
			start: 2,
			end: 2,
			keys: [],
			to: true,
			from: false,
			fill: 'none'
		});
		expect(evaluateTrack(track, 1.99)).toEqual({ active: false, held: false, progress: 0 });
		expect(evaluateTrack(track, 2)).toEqual({
			active: true,
			held: false,
			progress: 1,
			value: true
		});
		expect(evaluateTrack(track, 50).value).toBe(true);
	});

	it('supports relative set values', () => {
		const track = makeTrack({
			kind: 'set',
			start: 0,
			end: 0,
			keys: [],
			to: 3,
			relative: true
		});
		expect(evaluateTrack(track, 0, { baseValue: 10 }).value).toBe(13);
		expect(evaluateTrack(track, 0).value).toBe(3);
	});
});

describe('evaluateTrack - loops', () => {
	function looping(overrides: Partial<ResolvedTrack> = {}): ResolvedTrack {
		return makeTrack({
			start: 0,
			end: 1,
			keys: [
				{ at: 0, to: 0, ease: LINEAR },
				{ at: 1, to: 10, ease: LINEAR }
			],
			...overrides
		});
	}

	it('restarts the window for each iteration and holds after a finite count', () => {
		const track = looping({ loop: { count: 2, mode: 'restart' } });
		expect(evaluateTrack(track, 0.25).value).toBeCloseTo(2.5, 12);
		expect(evaluateTrack(track, 0.5).value).toBeCloseTo(5, 12);
		expect(evaluateTrack(track, 1.25).value).toBeCloseTo(2.5, 12);
		expect(evaluateTrack(track, 1.999).value).toBeCloseTo(9.99, 12);

		const held = evaluateTrack(track, 2.5);
		expect(held.active).toBe(true);
		expect(held.held).toBe(true);
		expect(held.progress).toBe(1);
		expect(held.value).toBe(10);

		const none = evaluateTrack(
			looping({ loop: { count: 2, mode: 'restart' }, fill: 'none' }),
			2.5
		);
		expect(none.active).toBe(false);
		expect(none.value).toBeUndefined();
	});

	it('mirrors every second iteration in reverse mode', () => {
		const track = looping({ loop: { count: 2, mode: 'reverse' } });
		expect(evaluateTrack(track, 0.25).value).toBeCloseTo(2.5, 12);
		expect(evaluateTrack(track, 1.25).value).toBeCloseTo(7.5, 12);
		expect(evaluateTrack(track, 1.75).value).toBeCloseTo(2.5, 12);
		// Two iterations (forward, reverse) end at the start value.
		const held = evaluateTrack(track, 2.5);
		expect(held.held).toBe(true);
		expect(held.progress).toBe(0);
		expect(held.value).toBe(0);

		// An odd count ends on a forward iteration.
		const odd = looping({ loop: { count: 3, mode: 'reverse' } });
		expect(evaluateTrack(odd, 2.25).value).toBeCloseTo(2.5, 12);
		expect(evaluateTrack(odd, 3.5).value).toBe(10);
	});

	it('never ends for infinite loops', () => {
		const restart = looping({ loop: { count: 'infinite', mode: 'restart' }, fill: 'none' });
		expect(evaluateTrack(restart, 100.25).value).toBeCloseTo(2.5, 12);
		expect(evaluateTrack(restart, 101.999).value).toBeCloseTo(9.99, 12);

		const reverse = looping({ loop: { count: 'infinite', mode: 'reverse' }, fill: 'none' });
		// Iteration 100 is even (forward); iteration 101 is odd (reversed).
		expect(evaluateTrack(reverse, 100.25).value).toBeCloseTo(2.5, 12);
		expect(evaluateTrack(reverse, 101.25).value).toBeCloseTo(7.5, 12);
	});

	it('reports iteration and reversal in trackPhase', () => {
		const track = looping({ loop: { count: 'infinite', mode: 'reverse' } });
		expect(trackPhase(track, 0.25)).toEqual({
			active: true,
			held: false,
			progress: 0.25,
			iteration: 0,
			reversed: false
		});
		expect(trackPhase(track, 1.25)).toEqual({
			active: true,
			held: false,
			progress: 0.75,
			iteration: 1,
			reversed: true
		});
		// Loop boundaries start the next iteration at local 0.
		expect(trackPhase(track, 1).progress).toBe(1);
		expect(trackPhase(track, 1).iteration).toBe(1);
	});
});

describe('evaluateTrack - operation progress', () => {
	it('returns eased window progress and applies fill to operations', () => {
		const draw = makeTrack({
			kind: 'draw',
			start: 1,
			end: 3,
			ease: { name: 'easeInQuad' },
			keys: []
		});
		const mid = evaluateTrack(draw, 2);
		expect(mid.active).toBe(true);
		expect(mid.held).toBe(false);
		expect(mid.progress).toBeCloseTo(0.25, 12);
		expect(mid.value).toBeUndefined();

		expect(evaluateTrack(draw, 3).progress).toBe(1);
		const held = evaluateTrack(draw, 4);
		expect(held.active).toBe(true);
		expect(held.held).toBe(true);
		expect(held.progress).toBe(1);

		const none = evaluateTrack(
			makeTrack({ kind: 'draw', start: 1, end: 3, keys: [], fill: 'none' }),
			4
		);
		expect(none.active).toBe(false);
		expect(none.progress).toBe(0);
		expect(evaluateTrack(draw, 0.5).active).toBe(false);
	});
});

describe('evaluateTrack - determinism', () => {
	it('gives the same result on repeat, different orders and seek vs step (TEST-003)', () => {
		const tracks: ResolvedTrack[] = [
			makeTrack(),
			makeTrack({
				animationId: 'a2',
				kind: 'draw',
				start: 0.5,
				end: 1.5,
				ease: { cubicBezier: [0.25, 0.1, 0.25, 1] },
				keys: []
			}),
			makeTrack({
				animationId: 'a3',
				property: 'material.color',
				keys: [
					{ at: 0, to: '#ff0000', ease: LINEAR },
					{ at: 1, to: '#0000ff', ease: LINEAR }
				]
			}),
			makeTrack({
				animationId: 'a4',
				property: 'transform.rotation',
				keys: [
					{ at: 0, to: [0, 0, 0], ease: LINEAR },
					{ at: 1, to: [0.2, 1.1, -0.4], ease: LINEAR }
				],
				loop: { count: 2, mode: 'reverse' }
			})
		];

		assertDeterministic(
			checkRepeatable(() =>
				tracks.map((track, index) => evaluateTrack(track, 0.75, { baseValue: index }))
			),
			checkSeekVsStep(
				(time) => tracks.map((track) => evaluateTrack(track, time)),
				[0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5]
			)
		);
	});
});
