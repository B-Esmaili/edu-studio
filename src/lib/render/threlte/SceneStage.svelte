<script lang="ts">
	import { onDestroy } from 'svelte';
	import * as THREE from 'three';
	import { useTask, useThrelte } from '@threlte/core';
	import type { Diagnostic } from '../../core/ir/diagnostics.ts';
	import type { CameraState, FrameState, OverlayFrame } from '../../core/scene/frame.ts';
	import type { FontProvider } from '../../core/text/index.ts';
	import { createGlyphPathCache } from '../overlay/canvasText.ts';
	import { drawOverlayFrame } from '../overlay/overlayRenderer.ts';
	import { SceneBinder } from './binder.ts';
	import type { FrameEvaluator, SceneViewApi } from './sceneViewApi.ts';

	interface Props {
		fonts: FontProvider;
		runtime?: FrameEvaluator;
		overlayCanvas?: HTMLCanvasElement | undefined;
		onerror?: (diagnostic: Diagnostic) => void;
		onapi?: (api: SceneViewApi) => void;
	}

	let { fonts, runtime, overlayCanvas, onerror, onapi }: Props = $props();

	const threlte = useThrelte();
	const paths = createGlyphPathCache();
	// Read the live fonts prop through a stable provider wrapper.
	const liveFonts: FontProvider = {
		getFont: (fontId, weight = 400) => fonts.getFont(fontId, weight),
		listFonts: () => fonts.listFonts()
	};

	let overlayFrame: OverlayFrame | null = null;
	let lastFrame: FrameState | null = null;
	let pendingFrame: FrameState | null = null;
	let disposed = false;
	// Camera state applied last. OrbitControls (RENDER-005) is adapter state;
	// the authored camera is applied only when its state changes, so a user
	// orbit is kept until the document camera changes.
	let appliedCameraKey: string | null = null;

	const binder = new SceneBinder(threlte.scene, liveFonts, {
		onOverlay: (frame) => {
			overlayFrame = frame;
		},
		onError: (diagnostic) => onerror?.(diagnostic)
	});

	function drawOverlay() {
		const canvas = overlayCanvas;
		const frame = overlayFrame;
		if (!canvas || !frame || canvas.width <= 0 || canvas.height <= 0) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		const dpr = Math.min(Math.max(threlte.dpr.current || 1, 1), 2);
		const cssWidth = canvas.clientWidth > 0 ? canvas.clientWidth : frame.width;
		const cssHeight = canvas.clientHeight > 0 ? canvas.clientHeight : frame.height;
		drawOverlayFrame(ctx, frame, liveFonts, {
			paths,
			dpr,
			targetWidth: cssWidth,
			targetHeight: cssHeight
		});
	}

	// Apply the camera resolved by the runtime (docs section 9.7 and 17.4).
	function applyCamera(state: CameraState) {
		const camera = threlte.camera.current;
		if (!camera) return;
		camera.position.set(state.position[0], state.position[1], state.position[2]);
		camera.up.set(state.up[0], state.up[1], state.up[2]);
		camera.lookAt(state.target[0], state.target[1], state.target[2]);
		if (camera instanceof THREE.PerspectiveCamera) {
			camera.fov = state.fov;
			camera.near = state.near;
			camera.far = state.far;
			camera.updateProjectionMatrix();
		} else if (camera instanceof THREE.OrthographicCamera) {
			camera.zoom = state.zoom;
			camera.updateProjectionMatrix();
		}
	}

	function renderNow(frame: FrameState) {
		if (disposed) return;
		lastFrame = frame;
		const cameraKey = JSON.stringify(frame.camera);
		if (cameraKey !== appliedCameraKey) {
			applyCamera(frame.camera);
			appliedCameraKey = cameraKey;
		}
		binder.apply(frame);
		overlayFrame = binder.overlayFrame;
		threlte.renderer.render(threlte.scene, threlte.camera.current);
		drawOverlay();
	}

	function setFrame(frame: FrameState) {
		pendingFrame = frame;
		threlte.invalidate();
	}

	function renderAt(time = 0): FrameState | null {
		const frame = runtime ? runtime.evaluate(time) : (pendingFrame ?? lastFrame);
		if (!frame) return null;
		pendingFrame = null;
		renderNow(frame);
		return frame;
	}

	function resize() {
		if (lastFrame) renderNow(lastFrame);
		else drawOverlay();
	}

	function redraw() {
		if (lastFrame) renderNow(lastFrame);
	}

	function renderFrame(frame: FrameState) {
		pendingFrame = null;
		renderNow(frame);
	}

	function capture(): HTMLCanvasElement | null {
		if (typeof document === 'undefined') return null;
		const gl = threlte.renderer.domElement;
		const out = document.createElement('canvas');
		out.width = gl.width;
		out.height = gl.height;
		const ctx = out.getContext('2d');
		if (!ctx) return null;
		if (overlayFrame) {
			ctx.fillStyle = overlayFrame.background;
			ctx.fillRect(0, 0, out.width, out.height);
		}
		ctx.drawImage(gl, 0, 0, out.width, out.height);
		const overlay = overlayCanvas;
		if (overlay && overlay.width > 0 && overlay.height > 0) {
			ctx.drawImage(overlay, 0, 0, out.width, out.height);
		}
		return out;
	}

	// Manual render task: runs only when a new FrameState was requested.
	useTask(
		() => {
			if (!pendingFrame) return;
			const frame = pendingFrame;
			pendingFrame = null;
			renderNow(frame);
		},
		{ stage: threlte.renderStage, autoInvalidate: false }
	);

	const api: SceneViewApi = { setFrame, renderFrame, renderAt, capture, resize, redraw };
	$effect(() => {
		onapi?.(api);
	});

	if (import.meta.env?.DEV && typeof window !== 'undefined') {
		(window as unknown as { __eduStudio?: unknown }).__eduStudio = {
			api,
			binder,
			renderer: threlte.renderer,
			scene: threlte.scene
		};
	}

	onDestroy(() => {
		disposed = true;
		binder.dispose();
		if (typeof window !== 'undefined') {
			const global = window as unknown as { __eduStudio?: unknown };
			if (global.__eduStudio) delete global.__eduStudio;
		}
	});
</script>
