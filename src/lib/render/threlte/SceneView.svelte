<script lang="ts">
	import { Canvas } from '@threlte/core';
	import * as THREE from 'three';
	import SceneContent, { type SceneContentApi } from './SceneContent.svelte';
	import type { SceneRuntime } from '../../core/scene/runtime.ts';
	import type { FontProvider } from '../../core/text/types.ts';
	import type { ModuleRegistry } from '../../core/module/sdk.ts';
	import type { FrameState } from '../../core/scene/frame.ts';
	import type { GeometryBuildCache } from '../../core/geometry/cache.ts';
	import { dev } from '$app/env';

	interface Props {
		runtime: SceneRuntime;
		fonts: FontProvider;
		time?: number;
		contentLocale?: string;
		registry?: ModuleRegistry;
		geometryBuildCache?: GeometryBuildCache;
		width?: number;
		height?: number;
		onstats?: (stats: FrameState['stats']) => void;
	}

	let {
		runtime,
		fonts,
		time = 0,
		contentLocale,
		registry,
		geometryBuildCache,
		width = 1280,
		height = 720,
		onstats
	}: Props = $props();

	let overlay: HTMLCanvasElement | undefined = $state();
	let api: SceneContentApi | null = null;

	function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
		return new THREE.WebGLRenderer({
			canvas,
			antialias: true,
			alpha: false,
			preserveDrawingBuffer: true
		});
	}

	function handleReady(next: SceneContentApi): void {
		api = next;
		if (dev && typeof window !== 'undefined') {
			(window as unknown as { __eduStudio?: unknown }).__eduStudio = {
				runtime,
				renderAt: (t: number) => next.renderAt(t),
				capture: () => next.capture(),
				getState: () => next.getState()
			};
		}
	}

	export function renderAt(t: number = time): void {
		api?.renderAt(t);
	}

	export function capture(): HTMLCanvasElement | null {
		return api?.capture() ?? null;
	}

	export function getState(): FrameState | null {
		return api?.getState() ?? null;
	}
</script>

<div class="scene-view" style:aspect-ratio={`${width} / ${height}`}>
	<Canvas
		autoRender={false}
		createRenderer={createRenderer}
		toneMapping={THREE.NoToneMapping}
		colorSpace={THREE.SRGBColorSpace}
		dpr={[1, 2]}
	>
		<SceneContent
			{runtime}
			{fonts}
			{time}
			{contentLocale}
			{registry}
			{geometryBuildCache}
			{overlay}
			{width}
			{height}
			{onstats}
			onready={handleReady}
		/>
	</Canvas>
	<canvas
		class="overlay"
		bind:this={overlay}
		style:aspect-ratio={`${width} / ${height}`}
		aria-hidden="true"
	></canvas>
</div>

<style>
	.scene-view {
		position: relative;
		inline-size: 100%;
		max-inline-size: 100%;
		overflow: hidden;
		border-radius: 0.5rem;
		background: #0f172a;
	}

	.overlay {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		pointer-events: none;
	}
</style>
