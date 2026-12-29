<script lang="ts">
	import { useThrelte } from '@threlte/core';
	import * as THREE from 'three';
	import { SceneBinder, applyCamera } from './binder.ts';
	import type { SceneRuntime } from '../../core/scene/runtime.ts';
	import type { FontProvider } from '../../core/text/types.ts';
	import type { ModuleRegistry } from '../../core/module/sdk.ts';
	import type { FrameState } from '../../core/scene/frame.ts';
	import type { GeometryBuildCache } from '../../core/geometry/cache.ts';

	interface Props {
		runtime: SceneRuntime;
		fonts: FontProvider;
		time?: number;
		contentLocale?: string;
		params?: Record<string, unknown>;
		hidden?: readonly string[];
		highlight?: readonly string[];
		registry?: ModuleRegistry;
		geometryBuildCache?: GeometryBuildCache;
		overlay?: HTMLCanvasElement;
		width?: number;
		height?: number;
		onstats?: (stats: FrameState['stats']) => void;
		onready?: (api: SceneContentApi) => void;
	}

	export interface SceneContentApi {
		renderAt: (time: number) => void;
		capture: () => HTMLCanvasElement | null;
		getState: () => FrameState | null;
		/** Raycast the visible scene and return the nearest target node id. */
		pickNode: (clientX: number, clientY: number, nodeIds: readonly string[]) => string | null;
		/** World-space ray through a client point (for drag planes). */
		ray: (clientX: number, clientY: number) => { origin: [number, number, number]; direction: [number, number, number] } | null;
	}

	let {
		runtime,
		fonts,
		time = 0,
		contentLocale,
		params,
		hidden,
		highlight,
		registry,
		geometryBuildCache,
		overlay,
		width = 1280,
		height = 720,
		onstats,
		onready
	}: Props = $props();

	const threlte = useThrelte();
	const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.01, 5000);
	const raycaster = new THREE.Raycaster();
	let binder: SceneBinder | null = null;
	let lastState: FrameState | null = null;

	function renderNow(t: number): void {
		if (!binder || !overlay) return;
		const state = runtime.evaluate(t, params, {
			...(contentLocale ? { contentLocale } : {}),
			...(hidden && hidden.length > 0 ? { hidden } : {}),
			...(highlight && highlight.length > 0 ? { highlight } : {})
		});
		lastState = state;
		const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
		const renderWidth = Math.round(width * dpr);
		const renderHeight = Math.round(height * dpr);

		threlte.scene.background = new THREE.Color(state.background);
		threlte.renderer.setPixelRatio(dpr);
		threlte.renderer.setSize(width, height, false);
		binder.apply(state, { width: renderWidth, height: renderHeight });
		applyCamera(camera, state, width / height);

		overlay.width = renderWidth;
		overlay.height = renderHeight;
		const ctx = overlay.getContext('2d');
		if (ctx) {
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, renderWidth, renderHeight);
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			binder.drawOverlay(ctx, state, {
				width,
				height,
				sceneWidth: state.width,
				sceneHeight: state.height
			});
		}
		threlte.renderer.render(threlte.scene, camera);
		onstats?.(state.stats);
	}

	function capture(): HTMLCanvasElement | null {
		if (!overlay) return null;
		const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
		const out = document.createElement('canvas');
		out.width = Math.round(width * dpr);
		out.height = Math.round(height * dpr);
		const ctx = out.getContext('2d');
		if (!ctx) return null;
		if (lastState) {
			ctx.fillStyle = lastState.background;
			ctx.fillRect(0, 0, out.width, out.height);
		}
		ctx.drawImage(threlte.renderer.domElement, 0, 0, out.width, out.height);
		ctx.drawImage(overlay, 0, 0);
		return out;
	}

	function setRayFromClient(clientX: number, clientY: number): boolean {
		if (!binder) return false;
		const dom = threlte.renderer.domElement;
		const rect = dom.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return false;
		const ndc = new THREE.Vector2(
			((clientX - rect.left) / rect.width) * 2 - 1,
			-((clientY - rect.top) / rect.height) * 2 + 1
		);
		camera.updateMatrixWorld();
		raycaster.setFromCamera(ndc, camera);
		return true;
	}

	function pickNode(clientX: number, clientY: number, nodeIds: readonly string[]): string | null {
		if (nodeIds.length === 0 || !setRayFromClient(clientX, clientY) || !binder) return null;
		return binder.pick(raycaster, new Set(nodeIds));
	}

	function ray(
		clientX: number,
		clientY: number
	): { origin: [number, number, number]; direction: [number, number, number] } | null {
		if (!setRayFromClient(clientX, clientY)) return null;
		const { origin, direction } = raycaster.ray;
		return {
			origin: [origin.x, origin.y, origin.z],
			direction: [direction.x, direction.y, direction.z]
		};
	}

	// Create the binder for the current scene, fonts and overlay element.
	$effect(() => {
		const scene = threlte.scene;
		const fontProvider = fonts;
		void runtime;
		void overlay;
		const next = new SceneBinder(scene, {
			fonts: fontProvider,
			...(registry ? { registry } : {}),
			...(geometryBuildCache ? { geometryBuildCache } : {}),
			...(runtime.compiled.definitions ? { definitions: runtime.compiled.definitions } : {})
		});
		binder = next;
		renderNow(time);
		return () => {
			if (binder === next) binder = null;
			next.dispose();
		};
	});

	// Render whenever the frame inputs change.
	$effect(() => {
		void runtime;
		void fonts;
		void time;
		void contentLocale;
		void params;
		void hidden;
		void highlight;
		void registry;
		void overlay;
		void width;
		void height;
		renderNow(time);
	});

	$effect(() => {
		onready?.({ renderAt: renderNow, capture, getState: () => lastState, pickNode, ray });
	});

	export function renderAt(t: number): void {
		renderNow(t);
	}

	export function captureAt(): HTMLCanvasElement | null {
		return capture();
	}

	export function currentState(): FrameState | null {
		return lastState;
	}

	export function pickAt(clientX: number, clientY: number, nodeIds: readonly string[]): string | null {
		return pickNode(clientX, clientY, nodeIds);
	}

	export function rayAt(
		clientX: number,
		clientY: number
	): { origin: [number, number, number]; direction: [number, number, number] } | null {
		return ray(clientX, clientY);
	}
</script>
