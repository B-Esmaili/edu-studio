// Real preview renderer for the AI render_preview tool (AI-004). Uses the same
// binder, overlay renderer, text pipeline and fonts as the live view, rendered
// offscreen with WebGLRenderer. Browser only (needs WebGL and Canvas2D).

import * as THREE from 'three';
import type { CompiledScene } from '../../core/scene/compile.ts';
import { evaluateFrame } from '../../core/scene/evaluate.ts';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import type { FontProvider } from '../../core/text/types.ts';
import { LayoutCache } from '../../core/text/cache.ts';
import { applyCamera, SceneBinder } from './binder.ts';

export interface RenderPreviewRequest {
	compiled: CompiledScene;
	time: number;
	width: number;
	height: number;
	contentLocale: string;
}

export interface RenderPreviewResult {
	image: { ref: string; mime: string };
	stats?: Record<string, number>;
}

export interface ScenePreviewRenderer {
	render(request: RenderPreviewRequest): RenderPreviewResult | Promise<RenderPreviewResult>;
	dispose(): void;
}

export interface PreviewRendererOptions {
	fonts: FontProvider;
	registry?: ModuleRegistry;
	dpr?: number;
}

export function createScenePreviewRenderer(options: PreviewRendererOptions): ScenePreviewRenderer {
	const dpr = Math.max(1, Math.min(2, options.dpr ?? 1));
	const glCanvas = document.createElement('canvas');
	glCanvas.width = 1280;
	glCanvas.height = 720;
	const renderer = new THREE.WebGLRenderer({
		canvas: glCanvas,
		antialias: true,
		alpha: false,
		preserveDrawingBuffer: true
	});
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.shadowMap.enabled = false;

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.01, 5000);
	const layoutCache = new LayoutCache();
	const binder = new SceneBinder(scene, {
		fonts: options.fonts,
		layoutCache,
		...(options.registry ? { registry: options.registry } : {})
	});
	const overlayCanvas = document.createElement('canvas');
	const overlayCtx = overlayCanvas.getContext('2d');
	const composeCanvas = document.createElement('canvas');
	const composeCtx = composeCanvas.getContext('2d');
	if (!overlayCtx || !composeCtx) {
		throw new Error('Canvas2D is not available for preview rendering.');
	}

	return {
		render(request: RenderPreviewRequest): RenderPreviewResult {
			const width = Math.max(16, Math.round(request.width));
			const height = Math.max(16, Math.round(request.height));
			const state = evaluateFrame(request.compiled, request.time, {
				contentLocale: request.contentLocale,
				fonts: options.fonts,
				layoutCache,
				...(options.registry ? { registry: options.registry } : {})
			});

			renderer.setPixelRatio(dpr);
			renderer.setSize(width, height, false);
			scene.background = new THREE.Color(state.background);
			binder.setDefinitions(request.compiled.definitions);
			binder.apply(state, { width: width * dpr, height: height * dpr });
			applyCamera(camera, state, width / height);
			renderer.render(scene, camera);

			overlayCanvas.width = Math.round(width * dpr);
			overlayCanvas.height = Math.round(height * dpr);
			overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
			overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
			overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
			const overlayStats = binder.drawOverlay(overlayCtx, state, {
				width,
				height,
				sceneWidth: state.width,
				sceneHeight: state.height
			});

			composeCanvas.width = Math.round(width * dpr);
			composeCanvas.height = Math.round(height * dpr);
			composeCtx.fillStyle = state.background;
			composeCtx.fillRect(0, 0, composeCanvas.width, composeCanvas.height);
			composeCtx.drawImage(glCanvas, 0, 0, composeCanvas.width, composeCanvas.height);
			composeCtx.drawImage(overlayCanvas, 0, 0);
			const ref = composeCanvas.toDataURL('image/png');

			return {
				image: { ref, mime: 'image/png' },
				stats: {
					items: state.stats.items,
					glyphs: state.stats.glyphs,
					instances: state.stats.instances,
					overlayItems: overlayStats.items,
					overlayGlyphs: overlayStats.glyphs,
					missingGlyphs: state.stats.missingGlyphs
				}
			};
		},
		dispose(): void {
			binder.dispose();
			renderer.dispose();
			glCanvas.width = 1;
			glCanvas.height = 1;
		}
	};
}
