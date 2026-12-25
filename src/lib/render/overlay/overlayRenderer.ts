// Overlay layer (RENDER-004, docs section 17.5). Draws screen-space items on a
// 2D canvas above the WebGL canvas. No DOM and no browser text APIs.

import type { FrameState, RenderItem, TextPlacement } from '../../core/scene/frame.ts';
import type { FontProvider, TextLayoutData, TextLayoutInput } from '../../core/text/types.ts';
import { LayoutCache, layoutTextCached } from '../../core/text/cache.ts';
import { LAYOUT_VERSION } from '../../core/text/layout.ts';
import { drawTextLayout } from './canvasText.ts';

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

export function textLayoutInput(placement: TextPlacement): TextLayoutInput {
	return {
		text: placement.text,
		lang: placement.lang,
		dir: placement.dir,
		typography: {
			size: placement.typography.size,
			weight: placement.typography.weight,
			fontFamily: placement.typography.fontFamily,
			lineHeight: placement.typography.lineHeight,
			align: placement.typography.align,
			wrap: placement.typography.wrap,
			...(placement.typography.maxWidth !== undefined ? { maxWidth: placement.typography.maxWidth } : {}),
			lang: placement.lang,
			dir: placement.dir
		}
	};
}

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

	/** Screen-space text items in document order. */
	screenTextItems(state: FrameState): RenderItem[] {
		return state.items.filter(
			(item) => item.space === 'screen' && item.text !== undefined && item.visible && item.opacity > 0
		);
	}

	/**
	 * Draw all screen-space text items. The context is expected to be scaled so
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

		for (const item of this.screenTextItems(state)) {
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
			const drawn = drawTextLayout(ctx, layout, {
				x,
				y,
				fontSize,
				color: item.material.color,
				opacity: item.opacity,
				anchorX,
				anchorY: placement.box.anchorY ?? 'middle',
				...(item.reveal !== undefined ? { reveal: item.reveal, unitKind: 'word' } : {}),
				provider: this.fonts
			});
			stats.items++;
			stats.glyphs += drawn.glyphsDrawn;
		}
		stats.layouts = this.layoutCalls - before;
		return stats;
	}
}
