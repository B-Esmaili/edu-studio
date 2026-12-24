// Overlay layer (RENDER-004, docs section 17.5): screen items in document
// order on a 2D canvas, resized with device pixel ratio.

import type { OverlayFrame } from '../../core/scene/frame.ts';
import type { FontProvider } from '../../core/text/index.ts';
import { drawTextLayout, type GlyphPathCache } from './canvasText.ts';

export interface OverlaySize {
	/** CSS size in pixels. */
	width: number;
	height: number;
	/** Pixel size of the backing canvas buffer. */
	pixelWidth: number;
	pixelHeight: number;
	dpr: number;
}

/** Compute canvas buffer size. Preview dpr is capped at 2 (section 17.6). */
export function computeOverlaySize(width: number, height: number, dpr = 1): OverlaySize {
	const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.min(dpr, 2) : 1;
	return {
		width,
		height,
		pixelWidth: Math.max(1, Math.round(width * safeDpr)),
		pixelHeight: Math.max(1, Math.round(height * safeDpr)),
		dpr: safeDpr
	};
}

/** Resize a canvas element for its container and device pixel ratio. */
export function resizeOverlayCanvas(
	canvas: HTMLCanvasElement,
	width: number,
	height: number,
	dpr = 1
): OverlaySize {
	const size = computeOverlaySize(width, height, dpr);
	canvas.width = size.pixelWidth;
	canvas.height = size.pixelHeight;
	canvas.style.width = `${size.width}px`;
	canvas.style.height = `${size.height}px`;
	return size;
}

export interface OverlayDrawOptions {
	paths: GlyphPathCache;
	/** Device pixel ratio used to scale the context. Default 1. */
	dpr?: number;
	/** CSS size of the target. Frame coordinates are scaled to it. */
	targetWidth?: number;
	targetHeight?: number;
}

/**
 * Draw an overlay frame on a 2D context. The context is cleared first and then
 * scaled by dpr. Items are drawn in document order; screen items are already
 * sorted by the binder. Returns the number of items drawn.
 */
export function drawOverlayFrame(
	ctx: CanvasRenderingContext2D,
	frame: OverlayFrame,
	fonts: FontProvider,
	options: OverlayDrawOptions
): number {
	const rawDpr = options.dpr ?? 1;
	const dpr = Number.isFinite(rawDpr) && rawDpr > 0 ? Math.min(rawDpr, 2) : 1;
	const frameWidth = frame.width > 0 ? frame.width : 1;
	const frameHeight = frame.height > 0 ? frame.height : 1;
	const targetWidth = options.targetWidth ?? frame.width;
	const targetHeight = options.targetHeight ?? frame.height;
	const scaleX = (dpr * targetWidth) / frameWidth;
	const scaleY = (dpr * targetHeight) / frameHeight;
	ctx.save();
	ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
	ctx.clearRect(0, 0, frame.width, frame.height);

	const ordered = frame.items
		.map((item, index) => ({ item, index }))
		.sort((a, b) => a.item.order - b.item.order || a.index - b.index);

	let drawn = 0;
	for (const { item } of ordered) {
		const font = fonts.getFont(item.text.fontId, item.text.weight);
		if (!font) continue;
		const anchor = item.text.anchor ?? [0.5, 0.5];
		drawTextLayout(
			ctx,
			font,
			item.text.layout,
			{
				x: anchor[0] * frame.width,
				y: anchor[1] * frame.height,
				size: item.text.size,
				color: item.text.color,
				opacity: item.text.opacity,
				...(item.text.align !== undefined ? { align: item.text.align } : {})
			},
			options.paths
		);
		drawn++;
	}
	ctx.restore();
	return drawn;
}
