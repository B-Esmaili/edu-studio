// Browser preview renderer for the AI render_preview tool (AI-004).
// Renders through the live <SceneView> (WebGL + overlay), then returns a
// downscaled JPEG of the composed frame.

import type { SceneViewApi } from '../../render/threlte/sceneViewApi.ts';
import type { PreviewRenderer } from '../tools/toolServer.ts';

export const PREVIEW_MAX_WIDTH = 640;

function now(): number {
	return typeof performance !== 'undefined' ? performance.now() : 0;
}

export function createSceneViewPreview(
	api: SceneViewApi,
	options: { maxWidth?: number } = {}
): PreviewRenderer {
	const maxWidth = options.maxWidth ?? PREVIEW_MAX_WIDTH;
	return {
		render(request) {
			const started = now();
			const frame = request.runtime.evaluate(request.time);
			api.renderFrame(frame);
			const canvas = api.capture();
			if (!canvas) throw new Error('The preview canvas is not available.');
			const width = Math.max(1, Math.min(request.width ?? maxWidth, maxWidth));
			const scale = Math.min(1, width / canvas.width);
			const out = document.createElement('canvas');
			out.width = Math.max(1, Math.round(canvas.width * scale));
			out.height = Math.max(1, Math.round(canvas.height * scale));
			const context = out.getContext('2d');
			if (!context) throw new Error('The preview 2D context is not available.');
			context.fillStyle = frame.background;
			context.fillRect(0, 0, out.width, out.height);
			context.drawImage(canvas, 0, 0, out.width, out.height);
			const dataUrl = out.toDataURL('image/jpeg', 0.82);
			return {
				image: {
					ref: `preview/${request.revision}/${request.time}`,
					mime: 'image/jpeg',
					dataUrl
				},
				issues: [],
				stats: { items: frame.stats.items, glyphs: frame.stats.glyphs },
				ms: now() - started
			};
		}
	};
}
