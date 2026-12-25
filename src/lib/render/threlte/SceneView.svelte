<script lang="ts">
	import { T, Canvas } from '@threlte/core';
	import { OrbitControls } from '@threlte/extras';
	import { WebGLRenderer } from 'three';
	import type { Diagnostic } from '../../core/ir/diagnostics.ts';
	import type { FrameState } from '../../core/scene/frame.ts';
	import type { FontProvider } from '../../core/text/index.ts';
	import { resizeOverlayCanvas } from '../overlay/overlayRenderer.ts';
	import SceneStage from './SceneStage.svelte';
	import type { FrameEvaluator, SceneViewApi } from './sceneViewApi.ts';

	interface Props {
		fonts: FontProvider;
		runtime?: FrameEvaluator;
		frame?: FrameState | null;
		onerror?: (diagnostic: Diagnostic) => void;
		onready?: (api: SceneViewApi) => void;
		/** OrbitControls for the user camera (RENDER-005); adapter state only. */
		orbit?: boolean;
	}

	let { fonts, runtime, frame = null, onerror, onready, orbit = true }: Props = $props();

	let overlayCanvas = $state<HTMLCanvasElement | undefined>();
	let api: SceneViewApi | undefined;
	let ready = $state(false);

	function createRenderer(canvas: HTMLCanvasElement) {
		return new WebGLRenderer({
			canvas,
			alpha: true,
			antialias: true,
			preserveDrawingBuffer: true,
			powerPreference: 'high-performance'
		});
	}

	function handleApi(next: SceneViewApi) {
		api = next;
		ready = true;
		onready?.(next);
	}

	function observeSize(node: HTMLElement) {
		if (typeof ResizeObserver === 'undefined') return;
		const update = (width: number, height: number) => {
			if (!overlayCanvas || width <= 0 || height <= 0) return;
			const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
			resizeOverlayCanvas(overlayCanvas, width, height, dpr);
			api?.resize();
		};
		const observer = new ResizeObserver((entries) => {
			const rect = entries[0]?.contentRect;
			if (rect) update(rect.width, rect.height);
		});
		observer.observe(node);
		update(node.clientWidth, node.clientHeight);
		return () => observer.disconnect();
	}

	$effect(() => {
		if (frame && ready) api?.setFrame(frame);
	});
</script>

<div class="scene-view" {@attach observeSize}>
	<Canvas autoRender={false} renderMode="manual" dpr={[1, 2]} {createRenderer}>
		<T.PerspectiveCamera makeDefault position={[0, 4, 10]} fov={45} />
		<T.AmbientLight intensity={1} />
		<SceneStage {fonts} {runtime} {overlayCanvas} {onerror} onapi={handleApi} />
		{#if orbit}
			<OrbitControls enableDamping={false} onchange={() => api?.redraw()} />
		{/if}
	</Canvas>
	<canvas bind:this={overlayCanvas} class="overlay" width="1280" height="720"></canvas>
</div>

<style>
	.scene-view {
		position: relative;
		width: 100%;
		height: 100%;
		min-height: 240px;
		overflow: hidden;
		background: #0f172a;
		touch-action: none;
	}

	.overlay {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
</style>
