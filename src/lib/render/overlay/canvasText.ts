// Canvas2D glyph renderer from TextLayoutData (TEXT-006, docs section 11.8).
// Glyph outlines come from HarfBuzz (glyphToPath -> Path2D), cached per font
// and glyph id. The same code draws screen text and export frames.

import type { GlyphRun, LoadedFont, TextLayoutData } from '../../core/text/index.ts';

export type GlyphPathBuilder = (pathData: string) => Path2D;

function defaultPathBuilder(pathData: string): Path2D {
	if (typeof Path2D === 'undefined') {
		throw new Error('Path2D is not available in this environment');
	}
	return new Path2D(pathData);
}

export interface GlyphPathCache {
	get(font: LoadedFont, gid: number): Path2D;
	clear(): void;
}

export function createGlyphPathCache(build: GlyphPathBuilder = defaultPathBuilder): GlyphPathCache {
	const fonts = new WeakMap<LoadedFont, Map<number, Path2D>>();
	return {
		get(font, gid) {
			let cache = fonts.get(font);
			if (!cache) {
				cache = new Map();
				fonts.set(font, cache);
			}
			let path = cache.get(gid);
			if (!path) {
				path = build(font.font.glyphToPath(gid));
				cache.set(gid, path);
			}
			return path;
		},
		clear() {
			// WeakMap entries are released with their fonts.
		}
	};
}

export interface TextPlacement {
	/** Anchor x in CSS pixels. */
	x: number;
	/** Block top y in CSS pixels. */
	y: number;
	/** Font size in CSS pixels (one em). */
	size: number;
	color: string;
	opacity?: number;
	align?: 'start' | 'center' | 'end';
}

export interface TextDrawBounds {
	x: number;
	y: number;
	width: number;
	height: number;
}

function alignOffset(lineDir: 'ltr' | 'rtl', align: 'start' | 'center' | 'end', width: number): number {
	if (align === 'center') return -width / 2;
	if (align === 'start') return lineDir === 'rtl' ? -width : 0;
	return lineDir === 'rtl' ? 0 : -width;
}

function drawRun(
	ctx: CanvasRenderingContext2D,
	font: LoadedFont,
	run: GlyphRun,
	originX: number,
	baselineY: number,
	size: number,
	paths: GlyphPathCache
): void {
	const scale = size / font.upem;
	for (const glyph of run.glyphs) {
		const path = paths.get(font, glyph.gid);
		ctx.save();
		ctx.translate(originX + glyph.x * size, baselineY - glyph.y * size);
		ctx.scale(scale, -scale);
		ctx.fill(path);
		ctx.restore();
	}
}

/**
 * Draw a laid-out text block on a 2D canvas. `placement.y` is the top of the
 * first line box; `placement.x` is the anchor for the alignment.
 */
export function drawTextLayout(
	ctx: CanvasRenderingContext2D,
	font: LoadedFont,
	layout: TextLayoutData,
	placement: TextPlacement,
	paths: GlyphPathCache
): TextDrawBounds {
	const align = placement.align ?? 'start';
	const size = placement.size;

	ctx.save();
	ctx.fillStyle = placement.color;
	ctx.globalAlpha = placement.opacity ?? 1;

	let minX = Number.POSITIVE_INFINITY;
	let maxX = 0;
	// Alignment is stored per line in `line.x` against the block width. The
	// anchor `placement.x` sits on the alignment side of the block (start edge
	// for "start", centre for "center", end edge for "end"), using the
	// paragraph base direction.
	const blockWidth = layout.width * size;
	const baseDir = layout.lines[0]?.dir ?? 'ltr';
	const anchorOffset = alignOffset(baseDir, align, blockWidth);
	for (const line of layout.lines) {
		const lineWidth = line.width * size;
		const lineX = placement.x + anchorOffset + line.x * size;
		const baselineY = placement.y + line.y * size;
		for (const run of line.runs) {
			drawRun(ctx, font, run, lineX, baselineY, size, paths);
		}
		minX = Math.min(minX, lineX);
		maxX = Math.max(maxX, lineX + lineWidth);
	}
	ctx.restore();

	const width = layout.width * size;
	const height = layout.height * size;
	if (!Number.isFinite(minX)) minX = placement.x;
	return { x: minX, y: placement.y, width, height };
}
