// Public handle of <SceneView> (RENDER-003). The runtime provides a
// FrameEvaluator; tests can also supply a fixed FrameState.

import type { FrameState } from '../../core/scene/frame.ts';

export interface FrameEvaluator {
	evaluate(time: number): FrameState;
}

export interface SceneViewApi {
	/** Schedule one manual render of a frame state (no background loop). */
	setFrame(frame: FrameState): void;
	/** Render one frame state synchronously (AI preview and export hooks). */
	renderFrame(frame: FrameState): void;
	/** Evaluate at time, apply and render synchronously. Returns the frame. */
	renderAt(time?: number): FrameState | null;
	/** Compose the WebGL canvas and overlay canvas into a new canvas. */
	capture(): HTMLCanvasElement | null;
	/** Re-render after a container resize. */
	resize(): void;
	/** Re-render the last frame (for example after OrbitControls moved the camera). */
	redraw(): void;
}
