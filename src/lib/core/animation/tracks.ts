// Property track evaluation: keyframes and set tracks (docs sections 9.2-9.5,
// ANIM-002).
//
// Pure functions of (track, time, baseValue). No state and no caches.
// Tracks are applied in compile order (ANIM-001); a later write replaces an
// earlier value. Operation tracks (create, destroy, draw, reveal, morph,
// highlight, camera.focus) use the same phase logic and read `progress`.

import type { ResolvedTrack } from './compile.ts';
import { applyEase, clampUnit } from './easing.ts';
import {
	interpolateValue,
	interpolationKindFor,
	type InterpolationKind
} from './interpolate.ts';

export interface TrackPhase {
	/** True when time is inside the track window (or a loop iteration). */
	active: boolean;
	/** True when time is after the window and fill is 'hold'. */
	held: boolean;
	/** Un-eased progress in [0, 1] of the current window iteration. */
	progress: number;
	/** 0-based loop iteration (0 when the track does not loop). */
	iteration: number;
	/** True when this iteration is mirrored (loop.mode 'reverse', odd iteration). */
	reversed: boolean;
}

export interface TrackEvaluation {
	/** True when the track writes a value at this time (active or held). */
	active: boolean;
	/** True when the written value comes from fill 'hold' after the window. */
	held: boolean;
	/** Eased window progress in [0, 1]; operation kinds (draw, create, ...) read this. */
	progress: number;
	/** Written value for keys and set tracks; undefined for other kinds or no write. */
	value?: unknown;
}

export interface TrackOptions {
	/** Value before this track writes (defaults, bindings, earlier tracks). */
	baseValue?: unknown;
	/** Override the interpolation kind (default comes from the property path). */
	kind?: InterpolationKind;
}

const IDLE_PHASE: TrackPhase = {
	active: false,
	held: false,
	progress: 0,
	iteration: 0,
	reversed: false
};

/**
 * Time window phase of a track at `time`.
 * - Before `start`: inactive.
 * - Inside `[start, end]`: active, progress 0..1.
 * - After `end` with fill 'hold': held (final value stays).
 * - After `end` with fill 'none': inactive (previous value restored).
 * - `loop`: repeats the window. `restart` starts from 0 each iteration;
 *   `reverse` mirrors every second iteration (odd iterations play backward).
 *   A finite `loop.count` includes the first pass; after it, fill applies with
 *   the final iteration's end progress. Infinite loops never end.
 * - A zero-length window applies at `start` and holds.
 */
export function trackPhase(track: ResolvedTrack, time: number): TrackPhase {
	const start = track.start;
	const duration = track.end - track.start;
	if (!(time >= start)) return IDLE_PHASE;

	if (!(duration > 0)) {
		return { active: true, held: false, progress: 1, iteration: 0, reversed: false };
	}

	const loop = track.loop;
	if (loop !== undefined) {
		const { count: rawCount, mode } = loop;
		const infinite = rawCount === 'infinite';
		const count = infinite ? Number.POSITIVE_INFINITY : rawCount;
		const offset = time - start;
		const windowLength = duration * count;
		if (offset < windowLength) {
			const rawIteration = Math.floor(offset / duration);
			const iteration = infinite ? rawIteration : Math.min(rawIteration, count - 1);
			const local = offset - iteration * duration;
			const reversed = mode === 'reverse' && iteration % 2 === 1;
			const progress = reversed ? 1 - local / duration : local / duration;
			return {
				active: true,
				held: false,
				progress: clampUnit(progress),
				iteration,
				reversed
			};
		}
		// After the finite loop window.
		const lastIteration = count - 1;
		const reversed = mode === 'reverse' && lastIteration % 2 === 1;
		if (track.fill === 'hold') {
			return {
				active: false,
				held: true,
				progress: reversed ? 0 : 1,
				iteration: lastIteration,
				reversed
			};
		}
		return { active: false, held: false, progress: 0, iteration: lastIteration, reversed };
	}

	if (time <= track.end) {
		const progress = clampUnit((time - start) / duration);
		return { active: true, held: false, progress, iteration: 0, reversed: false };
	}
	if (track.fill === 'hold') {
		return { active: false, held: true, progress: 1, iteration: 0, reversed: false };
	}
	return IDLE_PHASE;
}

function sortKeys(keys: ResolvedTrack['keys']): ResolvedTrack['keys'] {
	for (let i = 1; i < keys.length; i++) {
		if (keys[i]!.at < keys[i - 1]!.at) {
			return [...keys].sort((a, b) => a.at - b.at);
		}
	}
	return keys;
}

/** Add a relative offset to the base value (number or vector). */
function offsetValue(track: ResolvedTrack, base: unknown, value: unknown): unknown {
	if (!track.relative || base === undefined) return value;
	if (typeof base === 'number' && typeof value === 'number') return base + value;
	if (Array.isArray(base) && Array.isArray(value) && base.length === value.length) {
		const out: number[] = [];
		for (let i = 0; i < base.length; i++) {
			const left = base[i];
			const right = value[i];
			if (
				typeof left !== 'number' ||
				typeof right !== 'number' ||
				!Number.isFinite(left) ||
				!Number.isFinite(right)
			) {
				return value;
			}
			out.push(left + right);
		}
		return out;
	}
	return value;
}

/**
 * Keyframe value at window progress `progress` in [0, 1]:
 * - Before the first key: `from ?? baseValue` (constant).
 * - At or after the last key: the last key's `to`.
 * - Between keys: linear in segment progress u = (p - key.at) / (next.at - key.at),
 *   with the destination key's ease applied to u, then the kind's interpolator.
 * - `relative: true` adds offsets to baseValue for every key destination.
 * - Step kinds ignore the ease and change only at the end of the segment.
 */
function evaluateKeys(
	track: ResolvedTrack,
	progress: number,
	options: TrackOptions
): unknown {
	const keys = sortKeys(track.keys);
	const base = options.baseValue;
	if (keys.length === 0) return track.from !== undefined ? track.from : base;
	const first = keys[0]!;
	if (progress < first.at) {
		return track.from !== undefined ? track.from : base;
	}

	let index = 0;
	for (let i = 1; i < keys.length; i++) {
		if (keys[i]!.at <= progress) index = i;
		else break;
	}
	const key = keys[index]!;
	if (index === keys.length - 1) return offsetValue(track, base, key.to);

	const next = keys[index + 1]!;
	const span = next.at - key.at;
	const local = span > 0 ? clampUnit((progress - key.at) / span) : 1;
	const fromValue = offsetValue(track, base, key.to);
	const toValue = offsetValue(track, base, next.to);
	if (local >= 1) return toValue;
	const kind = options.kind ?? interpolationKindFor(track.property, fromValue, toValue);
	if (kind === 'step') return interpolateValue(fromValue, toValue, local, kind);
	const eased = applyEase(next.ease ?? track.ease, local);
	return interpolateValue(fromValue, toValue, eased, kind);
}

/**
 * Evaluate one resolved track at `time`.
 * - `set`: writes `to` from `start` onward and holds (duration is normally 0).
 * - `keys`: writes the keyframe value inside the window and on hold; with
 *   fill 'none' it stops writing after `end`.
 * - Operation kinds (create, destroy, draw, reveal, morph, highlight,
 *   camera.focus): write no value; `progress` is the eased window progress.
 */
export function evaluateTrack(
	track: ResolvedTrack,
	time: number,
	options: TrackOptions = {}
): TrackEvaluation {
	if (track.kind === 'set') {
		if (!(time >= track.start)) {
			return { active: false, held: false, progress: 0 };
		}
		const value =
			track.to === undefined
				? options.baseValue
				: offsetValue(track, options.baseValue, track.to);
		return { active: true, held: false, progress: 1, value };
	}

	const phase = trackPhase(track, time);
	const writes = phase.active || phase.held;
	const progress = writes ? applyEase(track.ease, phase.progress) : 0;
	const evaluation: TrackEvaluation = {
		active: writes,
		held: phase.held,
		progress
	};
	if (writes && track.kind === 'keys') {
		evaluation.value = evaluateKeys(track, phase.progress, options);
	}
	return evaluation;
}
