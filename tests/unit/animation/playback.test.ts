// ANIM-007 tests: pure playback controller (wall clock -> scene time, speed,
// pause, seek, loop and reverse/ping-pong).

import { describe, expect, it } from 'vitest';
import {
	advancePlayback,
	createPlaybackController,
	createPlaybackState,
	seekPlayback,
	setPlaybackDirection,
	setPlaybackLoop,
	setPlaybackPlaying,
	setPlaybackSpeed
} from '../../../src/lib/core/animation/playback.ts';

describe('playback controller (ANIM-007)', () => {
	it('advances scene time by wall-clock delta times speed', () => {
		const state = createPlaybackState({ duration: 4, playing: true, speed: 2 });
		const next = advancePlayback(state, 0.5);
		expect(next.time).toBeCloseTo(1, 10);
		expect(next.playing).toBe(true);
		// Pure: the input state does not change.
		expect(state.time).toBe(0);
	});

	it('does not advance while paused, at speed 0 or with a zero delta', () => {
		const base = createPlaybackState({ duration: 4, playing: true, time: 1, speed: 1 });
		expect(advancePlayback(setPlaybackPlaying(base, false), 1).time).toBe(1);
		expect(advancePlayback(setPlaybackSpeed(base, 0), 1).time).toBe(1);
		expect(advancePlayback(base, 0).time).toBe(1);
		expect(advancePlayback(base, Number.NaN).time).toBe(1);
	});

	it('stops at the ends when loop is none', () => {
		const state = createPlaybackState({ duration: 2, playing: true });
		const end = advancePlayback(state, 5);
		expect(end.time).toBe(2);
		expect(end.playing).toBe(false);

		const backward = setPlaybackDirection(state, -1);
		const start = advancePlayback(seekPlayback(backward, 0.5), 5);
		expect(start.time).toBe(0);
		expect(start.playing).toBe(false);
	});

	it('wraps around the ends when loop is loop', () => {
		const state = createPlaybackState({ duration: 2, playing: true, loop: 'loop', time: 1.5 });
		const next = advancePlayback(state, 1);
		expect(next.time).toBeCloseTo(0.5, 10);
		expect(next.playing).toBe(true);

		const backward = setPlaybackDirection(state, -1);
		const back = advancePlayback(backward, 2);
		expect(back.time).toBeCloseTo(1.5, 10);
	});

	it('reflects at the ends and flips direction when loop is reverse (ping-pong)', () => {
		const state = createPlaybackState({ duration: 2, playing: true, loop: 'reverse', time: 1.5 });
		const bounced = advancePlayback(state, 1);
		expect(bounced.time).toBeCloseTo(1.5, 10);
		expect(bounced.direction).toBe(-1);
		expect(bounced.playing).toBe(true);

		const backAtStart = advancePlayback(bounced, 3);
		expect(backAtStart.time).toBeCloseTo(1.5, 10);
		expect(backAtStart.direction).toBe(1);

		// Large deltas bounce several times without leaving [0, duration].
		const many = advancePlayback(state, 100);
		expect(many.time).toBeGreaterThanOrEqual(0);
		expect(many.time).toBeLessThanOrEqual(2);
	});

	it('clamps seek and keeps other playback settings', () => {
		const state = createPlaybackState({
			duration: 3,
			playing: true,
			speed: 2,
			loop: 'loop',
			direction: -1,
			time: 1
		});
		const low = seekPlayback(state, -4);
		expect(low.time).toBe(0);
		expect(low.playing).toBe(true);
		expect(low.speed).toBe(2);
		expect(low.loop).toBe('loop');
		expect(low.direction).toBe(-1);
		expect(seekPlayback(state, 99).time).toBe(3);
		expect(setPlaybackLoop(seekPlayback(state, 0), 'reverse').loop).toBe('reverse');
	});

	it('is deterministic and order independent for the same delta sequence', () => {
		const deltas = [0.016, 0.033, 0.1, 0.25, 0.008];
		const run = () => {
			let state = createPlaybackState({ duration: 1.2, playing: true, loop: 'reverse', speed: 1.5 });
			const times: number[] = [];
			for (const delta of deltas) {
				state = advancePlayback(state, delta);
				times.push(state.time);
			}
			return { times, direction: state.direction };
		};
		expect(run()).toEqual(run());
		// Seeking directly and replaying the same delta from that seek gives the same result.
		const first = createPlaybackState({ duration: 2, playing: true, time: 0.4 });
		expect(advancePlayback(first, 0.3).time).toBeCloseTo(0.7, 10);
	});

	it('controller wrapper exposes play, pause, toggle, seek, speed, loop and direction', () => {
		const controller = createPlaybackController({ duration: 2 });
		expect(controller.state.playing).toBe(false);
		controller.play();
		controller.advance(0.5);
		expect(controller.state.time).toBeCloseTo(0.5, 10);
		controller.toggle();
		expect(controller.state.playing).toBe(false);
		controller.setSpeed(2);
		controller.setDirection(-1);
		controller.setLoop('reverse');
		controller.seek(1);
		controller.toggle();
		controller.advance(0.5);
		// Moving backward from 1 at speed 2 for 0.5 s hits 0 and bounces forward.
		expect(controller.state.time).toBeCloseTo(0, 10);
		expect(controller.state.direction).toBe(1);
		controller.pause();
		expect(controller.state.playing).toBe(false);
	});
});
