// Playback controller (docs sections 9.2 and 17.4, ANIM-007).
//
// Pure, deterministic mapping from wall-clock time to scene time. The document
// never stores playback state: speed, direction, loop mode, pause and seek are
// viewer state. The same delta sequence always gives the same scene time.

export type PlaybackLoopMode = 'none' | 'loop' | 'reverse';

export interface PlaybackState {
	/** Scene time in seconds, always inside [0, duration]. */
	time: number;
	/** True while the controller advances. */
	playing: boolean;
	/** Speed multiplier (>= 0). 0 pauses time but keeps `playing` true. */
	speed: number;
	/** Play direction: 1 forward, -1 backward. */
	direction: 1 | -1;
	/** Loop mode: none stops at the end, loop wraps, reverse ping-pongs. */
	loop: PlaybackLoopMode;
	/** Scene duration in seconds. */
	duration: number;
}

export interface PlaybackOptions {
	duration: number;
	time?: number;
	playing?: boolean;
	speed?: number;
	direction?: 1 | -1;
	loop?: PlaybackLoopMode;
}

function clampTime(time: number, duration: number): number {
	if (!Number.isFinite(time)) return 0;
	if (!(duration > 0)) return 0;
	return Math.max(0, Math.min(duration, time));
}

/** Create a playback state with safe defaults. */
export function createPlaybackState(options: PlaybackOptions): PlaybackState {
	const duration = Number.isFinite(options.duration) && options.duration > 0 ? options.duration : 0;
	const speed =
		typeof options.speed === 'number' && Number.isFinite(options.speed)
			? Math.max(0, options.speed)
			: 1;
	return {
		time: clampTime(options.time ?? 0, duration),
		playing: options.playing ?? false,
		speed,
		direction: options.direction === -1 ? -1 : 1,
		loop: options.loop ?? 'none',
		duration
	};
}

/**
 * Advance scene time by `deltaSeconds` of wall-clock time.
 * - `loop: 'none'`: stops at 0 or duration and sets `playing` false.
 * - `loop: 'loop'`: wraps around the ends without changing direction.
 * - `loop: 'reverse'`: reflects at each end and flips `direction`.
 * Pure: returns a new state and never changes the input.
 */
export function advancePlayback(state: PlaybackState, deltaSeconds: number): PlaybackState {
	const delta =
		typeof deltaSeconds === 'number' && Number.isFinite(deltaSeconds) && deltaSeconds > 0
			? deltaSeconds
			: 0;
	if (!state.playing || delta === 0 || state.speed === 0 || !(state.duration > 0)) {
		return { ...state, time: clampTime(state.time, state.duration) };
	}
	const duration = state.duration;
	const distance = delta * state.speed;
	const direction = state.direction;

	if (state.loop === 'none') {
		const next = state.time + direction * distance;
		if (next >= duration) return { ...state, time: duration, playing: false };
		if (next <= 0) return { ...state, time: 0, playing: false };
		return { ...state, time: next };
	}

	if (state.loop === 'loop') {
		const raw = state.time + direction * distance;
		const wrapped = ((raw % duration) + duration) % duration;
		return { ...state, time: wrapped === 0 ? 0 : wrapped };
	}

	// Ping-pong: bounce between 0 and duration; each bounce flips direction.
	let time = state.time;
	let dir = direction;
	let remaining = distance;
	let guard = 0;
	while (remaining > 1e-12 && guard++ < 10000) {
		const target = time + dir * remaining;
		if (target >= duration) {
			remaining -= Math.max(0, duration - time);
			time = duration;
			dir = -1;
		} else if (target <= 0) {
			remaining -= Math.max(0, time);
			time = 0;
			dir = 1;
		} else {
			time = target;
			remaining = 0;
		}
	}
	return { ...state, time, direction: dir };
}

/** Seek to a time inside [0, duration]; keeps playing/speed/loop. */
export function seekPlayback(state: PlaybackState, time: number): PlaybackState {
	return { ...state, time: clampTime(time, state.duration) };
}

/** Start or pause playback. */
export function setPlaybackPlaying(state: PlaybackState, playing: boolean): PlaybackState {
	return { ...state, playing };
}

/** Change speed (>= 0). */
export function setPlaybackSpeed(state: PlaybackState, speed: number): PlaybackState {
	const next = Number.isFinite(speed) ? Math.max(0, speed) : state.speed;
	return { ...state, speed: next };
}

/** Change direction (1 forward, -1 backward). */
export function setPlaybackDirection(state: PlaybackState, direction: 1 | -1): PlaybackState {
	return { ...state, direction: direction === -1 ? -1 : 1 };
}

/** Change loop mode. */
export function setPlaybackLoop(state: PlaybackState, loop: PlaybackLoopMode): PlaybackState {
	return { ...state, loop };
}

/**
 * Stateful wrapper around the pure functions. `advance(delta)` updates the
 * state and returns it; `snapshot()` returns the current state.
 */
export interface PlaybackController {
	readonly state: PlaybackState;
	play(): PlaybackState;
	pause(): PlaybackState;
	toggle(): PlaybackState;
	seek(time: number): PlaybackState;
	setSpeed(speed: number): PlaybackState;
	setDirection(direction: 1 | -1): PlaybackState;
	setLoop(loop: PlaybackLoopMode): PlaybackState;
	/** Advance by a wall-clock delta in seconds. */
	advance(deltaSeconds: number): PlaybackState;
}

export function createPlaybackController(options: PlaybackOptions): PlaybackController {
	let state = createPlaybackState(options);
	const set = (next: PlaybackState): PlaybackState => {
		state = next;
		return state;
	};
	return {
		get state() {
			return state;
		},
		play: () => set(setPlaybackPlaying(state, true)),
		pause: () => set(setPlaybackPlaying(state, false)),
		toggle: () => set(setPlaybackPlaying(state, !state.playing)),
		seek: (time) => set(seekPlayback(state, time)),
		setSpeed: (speed) => set(setPlaybackSpeed(state, speed)),
		setDirection: (direction) => set(setPlaybackDirection(state, direction)),
		setLoop: (loop) => set(setPlaybackLoop(state, loop)),
		advance: (delta) => set(advancePlayback(state, delta))
	};
}
