// Exact-size export frame renderer (EXPORT-002, docs section 18.3 steps 2-3).
// Uses the same binder, overlay renderer, text pipeline and fonts as the live
// preview and AI preview renderer. The export canvas is always rendered at
// exact export pixels (dpr = 1) and composed into one 2D canvas.

import * as THREE from 'three';
import type { SceneRuntime } from '../../core/scene/runtime.ts';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import type { FontProvider } from '../../core/text/types.ts';
import { LayoutCache } from '../../core/text/cache.ts';
import { applyCamera, SceneBinder } from '../threlte/binder.ts';

export interface ExportFrameRendererOptions {
	runtime: SceneRuntime;
	fonts: FontProvider;
	registry?: ModuleRegistry;
	width: number;
	height: number;
	contentLocale?: string;
	params?: Record<string, unknown>;
	hidden?: readonly string[];
}

export interface ExportFrameRenderer {
	/** Exact-size composed canvas (WebGL + overlay) for the last rendered frame. */
	readonly canvas: HTMLCanvasElement;
	/** Render one frame at scene time `time` and return the composed canvas. */
	renderAt(time: number): HTMLCanvasElement;
	dispose(): void;
}

export function createExportFrameRenderer(options: ExportFrameRendererOptions): ExportFrameRenderer {
	const width = Math.max(16, Math.round(options.width));
	const height = Math.max(16, Math.round(options.height));
	const glCanvas = document.createElement('canvas');
	glCanvas.width = width;
	glCanvas.height = height;
	const renderer = new THREE.WebGLRenderer({
		canvas: glCanvas,
		antialias: true,
		alpha: false,
		preserveDrawingBuffer: true
	});
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.shadowMap.enabled = false;
	renderer.setPixelRatio(1);
	renderer.setSize(width, height, false);

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(50, width / height, 0.01, 5000);
	const layoutCache = new LayoutCache();
	const binder = new SceneBinder(scene, {
		fonts: options.fonts,
		layoutCache,
		...(options.registry ? { registry: options.registry } : {})
	});
	const overlayCanvas = document.createElement('canvas');
	overlayCanvas.width = width;
	overlayCanvas.height = height;
	const overlayCtx = overlayCanvas.getContext('2d');
	const composeCanvas = document.createElement('canvas');
	composeCanvas.width = width;
	composeCanvas.height = height;
	const composeCtx = composeCanvas.getContext('2d');
	if (!overlayCtx || !composeCtx) {
		binder.dispose();
		renderer.dispose();
		throw new Error('Canvas2D is not available for export rendering.');
	}

	return {
		canvas: composeCanvas,
		renderAt(time: number): HTMLCanvasElement {
			const state = options.runtime.evaluate(time, options.params, {
				...(options.contentLocale ? { contentLocale: options.contentLocale } : {}),
				...(options.hidden && options.hidden.length > 0 ? { hidden: options.hidden } : {})
			});

			scene.background = new THREE.Color(state.background);
			binder.setDefinitions(options.runtime.compiled.definitions);
			binder.apply(state, { width, height });
			applyCamera(camera, state, width / height);
			renderer.render(scene, camera);

			overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
			overlayCtx.clearRect(0, 0, width, height);
			const overlayStats = binder.drawOverlay(overlayCtx, state, {
				width,
				height,
				sceneWidth: state.width,
				sceneHeight: state.height
			});
			void overlayStats;

			composeCtx.setTransform(1, 0, 0, 1, 0, 0);
			composeCtx.fillStyle = state.background;
			composeCtx.fillRect(0, 0, width, height);
			composeCtx.drawImage(glCanvas, 0, 0, width, height);
			composeCtx.drawImage(overlayCanvas, 0, 0, width, height);
			return composeCanvas;
		},
		dispose(): void {
			binder.dispose();
			renderer.dispose();
			renderer.forceContextLoss?.();
			glCanvas.width = 1;
			glCanvas.height = 1;
			overlayCanvas.width = 1;
			overlayCanvas.height = 1;
			composeCanvas.width = 1;
			composeCanvas.height = 1;
		}
	};
}
