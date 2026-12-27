// Overlay layer (RENDER-004, docs section 17.5). Draws screen-space items on a
// 2D canvas above the WebGL canvas. No DOM and no browser text APIs.

import type { FrameState, MathPlacement, RenderItem, TextPlacement } from '../../core/scene/frame.ts';
import { textLayoutInput } from '../../core/scene/evaluate.ts';
import type { FontProvider, TextLayoutData } from '../../core/text/types.ts';
import { LayoutCache, layoutTextCached } from '../../core/text/cache.ts';
import { LAYOUT_VERSION } from '../../core/text/layout.ts';
import type { MathLayout, MathLayoutOptions } from '../../core/math/index.ts';
import { drawTextLayout } from './canvasText.ts';
import { drawMathLayout, mathLayoutFor as cachedMathLayoutFor } from './canvasMath.ts';

export interface OverlaySize {
	width: number;
	height: number;
	/** Scene logical size used for screen-space unit scaling (default from FrameState). */
	sceneWidth?: number;
	sceneHeight?: number;
}

export interface OverlayStats {
	items: number;
	layouts: number;
	glyphs: number;
	missing: number;
}

export { textLayoutInput };

export class OverlayRenderer {
	readonly fonts: FontProvider;
	readonly cache: LayoutCache;
	private layoutCalls = 0;

	constructor(fonts: FontProvider, cache: LayoutCache = new LayoutCache()) {
		this.fonts = fonts;
		this.cache = cache;
	}

	layoutFor(placement: TextPlacement): TextLayoutData {
		this.layoutCalls++;
		return layoutTextCached(this.cache, this.fonts, textLayoutInput(placement), LAYOUT_VERSION);
	}

	/** Cached MathLayout for a placement (shared by overlay and 3D mesh build). */
	mathFor(placement: MathPlacement): MathLayout {
		const options: MathLayoutOptions = {
			fontFamily: placement.fontFamily,
			weight: placement.weight,
			lang: placement.lang
		};
		return cachedMathLayoutFor(placement.source, this.fonts, options);
	}

	/** Screen-space items that have visible text or math in document order. */
	screenTextItems(state: FrameState): RenderItem[] {
		return state.items.filter(
			(item) =>
				item.space === 'screen' &&
				(item.text !== undefined || item.math !== undefined) &&
				item.visible &&
				item.opacity > 0
		);
	}

	/** Screen-space leader lines in document order. */
	leaderItems(state: FrameState): RenderItem[] {
		return state.items.filter(
			(item) => item.leader !== undefined && item.visible && item.opacity > 0
		);
	}

	/**
	 * Draw all screen-space items. The context is expected to be scaled so
	 * that drawing coordinates are output pixels.
	 */
	draw(ctx: CanvasRenderingContext2D, state: FrameState, size: OverlaySize): OverlayStats {
		const sceneWidth = size.sceneWidth ?? state.width;
		const sceneHeight = size.sceneHeight ?? state.height;
		const scaleY = size.height / sceneHeight;
		const scaleX = size.width / sceneWidth;
		const unit = Math.min(scaleX, scaleY) > 0 ? Math.min(scaleX, scaleY) : 1;
		const stats: OverlayStats = { items: 0, layouts: 0, glyphs: 0, missing: 0 };
		const before = this.layoutCalls;

		// Leaders are drawn under labels and callout panels.
		for (const item of this.leaderItems(state)) {
			const leader = item.leader!;
			ctx.save();
			ctx.strokeStyle = leader.color;
			ctx.lineWidth = Math.max(1, leader.width);
			ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity));
			ctx.beginPath();
			ctx.moveTo(leader.x1 * size.width, leader.y1 * size.height);
			ctx.lineTo(leader.x2 * size.width, leader.y2 * size.height);
			ctx.stroke();
			ctx.restore();
		}

		for (const item of this.screenTextItems(state)) {
			if (item.math !== undefined) {
				const math = this.mathFor(item.math);
				const anchor = item.math.anchor ?? [0.5, 0.5];
				const x = anchor[0] * size.width;
				const y = anchor[1] * size.height;
				const fontSize = item.math.size * unit;
				const drawn = drawMathLayout(ctx, math, {
					x,
					y,
					fontSize,
					color: item.material.color,
					opacity: item.opacity * (item.reveal !== undefined ? Math.max(0, Math.min(1, item.reveal)) : 1),
					provider: this.fonts,
					align: item.math.align,
					...(item.math.partEffects !== undefined ? { effects: item.math.partEffects } : {}),
					...(item.highlight !== undefined ? { highlight: item.highlight } : {})
				});
				stats.items++;
				stats.glyphs += drawn.glyphsDrawn;
				continue;
			}
			const placement = item.text!;
			const layout = this.layoutFor(placement);
			stats.missing += layout.missing.length;
			const fontSize = placement.typography.size * (item.space === 'screen' ? unit : 1);
			const anchor = placement.box.anchor ?? [0.5, 0.5];
			const x = anchor[0] * size.width;
			const y = anchor[1] * size.height;
			const anchorX =
				placement.box.anchorX ??
				(placement.typography.align === 'center'
					? 'center'
					: placement.typography.align === 'end'
						? 'end'
						: 'start');
			const anchorY = placement.box.anchorY ?? 'middle';
			const blockWidth = layout.width * fontSize;
			const blockHeight = layout.height * fontSize;
			const dir = layout.lines[0]?.dir ?? 'ltr';
			let left = x;
			if (anchorX === 'center') left = x - blockWidth / 2;
			else if (anchorX === 'end') left = dir === 'rtl' ? x : x - blockWidth;
			let top = y;
			if (anchorY === 'middle') top = y - blockHeight / 2;
			else if (anchorY === 'bottom') top = y - blockHeight;
			else if (anchorY === 'baseline') top = y - (layout.lines[0]?.ascent ?? 0.95) * fontSize;

			if (item.panel !== undefined) {
				const pad = item.panel.padding;
				ctx.save();
				ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity));
				ctx.fillStyle = item.panel.fill;
				ctx.strokeStyle = item.panel.color;
				ctx.lineWidth = Math.max(1, 1.5 * unit);
				const radius = Math.min(8 * unit, (blockHeight + pad * 2) / 2);
				const px = left - pad;
				const py = top - pad;
				const pw = blockWidth + pad * 2;
				const ph = blockHeight + pad * 2;
				ctx.beginPath();
				ctx.roundRect(px, py, pw, ph, radius);
				ctx.fill();
				ctx.stroke();
				ctx.restore();
			}

			if (item.swatch !== undefined) {
				const sw = fontSize * 0.8;
				const sy = top + (blockHeight - sw) / 2;
				const sx = dir === 'rtl' ? left + blockWidth + fontSize * 0.4 : left - sw - fontSize * 0.4;
				ctx.save();
				ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity));
				ctx.fillStyle = item.swatch;
				ctx.fillRect(sx, sy, sw, sw);
				ctx.restore();
			}

			const drawn = drawTextLayout(ctx, layout, {
				x,
				y,
				fontSize,
				color: item.material.color,
				opacity: item.opacity,
				anchorX,
				anchorY,
				...(item.reveal !== undefined
					? { reveal: item.reveal, unitKind: item.revealUnit ?? 'word' }
					: {}),
				layoutInput: textLayoutInput(placement),
				provider: this.fonts
			});
			stats.items++;
			stats.glyphs += drawn.glyphsDrawn;
		}
		stats.layouts = this.layoutCalls - before;
		return stats;
	}
}
