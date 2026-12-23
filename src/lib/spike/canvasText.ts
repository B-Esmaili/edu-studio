import type { HarfBuzzFont } from './font';
import type { ShapedLine } from './shaping';

const pathCache = new WeakMap<HarfBuzzFont, Map<number, Path2D>>();

function glyphPath(font: HarfBuzzFont, glyphId: number): Path2D {
	let cache = pathCache.get(font);
	if (!cache) {
		cache = new Map();
		pathCache.set(font, cache);
	}
	let path = cache.get(glyphId);
	if (!path) {
		path = new Path2D(font.font.glyphToPath(glyphId));
		cache.set(glyphId, path);
	}
	return path;
}

/** Draw a shaped line on a 2D canvas with glyph outlines (same shapes as the 3D mesh). */
export function drawShapedLine(
	ctx: CanvasRenderingContext2D,
	font: HarfBuzzFont,
	line: ShapedLine,
	x: number,
	y: number,
	size: number,
	color: string,
	align: 'left' | 'right' | 'center' = 'left'
): number {
	const scale = size / font.upem;
	const width = line.width * scale;
	let originX = x;
	if (align === 'right') originX = x - width;
	else if (align === 'center') originX = x - width / 2;

	ctx.save();
	ctx.fillStyle = color;
	for (const glyph of line.glyphs) {
		ctx.save();
		ctx.translate(originX + glyph.x * scale, y - glyph.y * scale);
		ctx.scale(scale, -scale);
		ctx.fill(glyphPath(font, glyph.id));
		ctx.restore();
	}
	ctx.restore();

	return width;
}
