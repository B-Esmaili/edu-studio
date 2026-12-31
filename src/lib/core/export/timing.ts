// Pure export timing logic (EXPORT-002, docs sections 18.3-18.4).
// Frames are stepped at exact times t = i / fps; no wall clock is involved.

import type { ExportPreset } from './presets.ts';

/** Keyframe interval in seconds (EXPORT-003: a keyframe every 2 s). */
export const KEYFRAME_INTERVAL_SECONDS = 2;
/** Warn above this duration because in-memory output grows with time (docs 18.4). */
export const LONG_EXPORT_SECONDS = 300;

export interface ExportPlan {
	width: number;
	height: number;
	fps: number;
	/** Timeline duration requested before frame rounding, in seconds. */
	sourceDuration: number;
	/** Number of encoded frames. Always at least 1 for a valid duration. */
	frameCount: number;
	/** Output duration in seconds: frameCount / fps. */
	duration: number;
	/** Frames between keyframes (2 seconds at the preset frame rate). */
	keyFrameIntervalFrames: number;
	/** True above LONG_EXPORT_SECONDS; callers show a localized warning. */
	longWarning: boolean;
}

/** Number of frames for a duration. Returns 0 for a non-finite or negative duration. */
export function frameCountFor(duration: number, fps: number): number {
	if (!Number.isFinite(duration) || !Number.isFinite(fps) || duration < 0 || fps <= 0) return 0;
	return Math.max(1, Math.round(duration * fps));
}

/** Time of frame `index` in seconds: i / fps. */
export function frameTime(index: number, fps: number): number {
	return index / fps;
}

/** Frame timestamp in integer microseconds (rounded), for VideoFrame APIs. */
export function frameTimestampUs(index: number, fps: number): number {
	return Math.round((index * 1_000_000) / fps);
}

/** Frame duration in integer microseconds (rounded). */
export function frameDurationUs(fps: number): number {
	return Math.round(1_000_000 / fps);
}

/** Frames between keyframes: round(2 s * fps), at least 1. */
export function keyFrameIntervalFrames(fps: number): number {
	return Math.max(1, Math.round(fps * KEYFRAME_INTERVAL_SECONDS));
}

/** True when frame `index` starts a new keyframe interval. */
export function isKeyFrame(index: number, fps: number): boolean {
	return index % keyFrameIntervalFrames(fps) === 0;
}

/** Build the deterministic plan for one export request. */
export function createExportPlan(preset: ExportPreset, sourceDuration: number): ExportPlan {
	const frameCount = frameCountFor(sourceDuration, preset.fps);
	const duration = frameCount === 0 ? 0 : frameCount / preset.fps;
	return {
		width: preset.width,
		height: preset.height,
		fps: preset.fps,
		sourceDuration: Number.isFinite(sourceDuration) ? Math.max(0, sourceDuration) : 0,
		frameCount,
		duration,
		keyFrameIntervalFrames: keyFrameIntervalFrames(preset.fps),
		longWarning: duration > LONG_EXPORT_SECONDS
	};
}
