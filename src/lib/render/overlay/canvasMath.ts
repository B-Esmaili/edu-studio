// Canvas2D math renderer (MATH-002). Draws a MathLayout from HarfBuzz glyph
// outlines, filled rules and paths. The same code draws overlay equations,
// inline math boxes in text and measurement callouts.

import type { FontFaceData, FontProvider } from '../../core/text/types.ts';
import { layoutMath, type MathItem, type MathLayout, type MathLayoutOptions } from '../../core/math/index.ts';
import type { MathSource } from '../../core/ir/types.ts';

const pathCache = new WeakMap<FontFaceData, Map<number, Path2D>>();

function glyphPath(face: FontFaceData, gid: number): Path2D {
	let cache = pathCache.get(face);
	if (!cache) {
		cache = new Map();
		pathCache.set(face, cache);
	}
	let path = cache.get(gid);
	if (path === undefined) {
		path = new Path2D(face.glyphPath(gid));
		cache.set(gid, path);
	}
	return path;
}

function faceFor(provider: FontProvider, fontId: string): FontFaceData | undefined {
	return provider.list().find((face) => face.id === fontId) ?? provider.list()[0];
}

const mathCache = new Map<string, MathLayout>();
const MATH_CACHE_LIMIT = 256;

function mathCacheKey(source: MathSource, opts: MathLayoutOptions): string {
	return `${source.tex}\u0000${source.fallback ?? ''}\u0000${opts.fontFamily ?? ''}\u0000${opts.weight ?? ''}\u0000${opts.lang ?? ''}`;
}

/** Cached MathLayout for a source (bounded LRU). */
export function mathLayoutFor(
	source: MathSource,
	provider: FontProvider,
	options: MathLayoutOptions = {}
): MathLayout {
	const key = mathCacheKey(source, options);
	const hit = mathCache.get(key);
	if (hit) {
		mathCache.delete(key);
		mathCache.set(key, hit);
		return hit;
	}
	const result = layoutMath(source, provider, options);
	mathCache.set(key, result.layout);
	while (mathCache.size > MATH_CACHE_LIMIT) {
		const oldest = mathCache.keys().next().value;
		if (oldest === undefined) break;
		mathCache.delete(oldest);
	}
	return result.layout;
}

export function clearMathLayoutCache(): void {
	mathCache.clear();
}

export interface DrawMathOptions {
	/** Left edge of the layout box in output pixels. */
	x: number;
	/** Baseline in output pixels. */
	baselineY?: number;
	/** Middle y of the layout box in output pixels (when baselineY is not given). */
	y?: number;
	/** Font size in output pixels (1 em). */
	fontSize: number;
	color: string;
	opacity?: number;
	provider: FontProvider;
	/** Horizontal alignment around `x` (default start = left edge at x). */
	align?: 'start' | 'center' | 'end';
	/** Only draw items inside this named part (and its children). */
	part?: string;
}

export interface DrawnMathBlock {
	left: number;
	top: number;
	width: number;
	height: number;
	glyphsDrawn: number;
}

function drawItems(
	ctx: CanvasRenderingContext2D,
	provider: FontProvider,
	items: readonly MathItem[],
	originX: number,
	baselineY: number,
	fontSize: number,
	count: { glyphs: number },
	part?: string
): void {
	for (const item of items) {
		if (part !== undefined) {
			if (item.kind === 'group' && item.part !== undefined) {
				if (
					item.part !== part &&
					!item.part.startsWith(`${part}:`) &&
					!part.startsWith(`${item.part}:`)
				) {
					continue;
				}
			}
			if (item.kind === 'path' && item.part !== undefined && item.part !== part) continue;
		}
		if (item.kind === 'glyphs') {
			const face = faceFor(provider, item.fontId);
			if (!face) continue;
			const glyphSize = fontSize * item.fontSize;
			const scale = glyphSize / face.upem;
			for (const glyph of item.glyphs) {
				const gx = originX + (item.x + glyph.x) * fontSize;
				const gy = baselineY - (item.y + glyph.y) * fontSize;
				ctx.save();
				ctx.translate(gx, gy);
				ctx.scale(scale, -scale);
				ctx.fill(glyphPath(face, glyph.gid));
				ctx.restore();
				count.glyphs++;
			}
		} else if (item.kind === 'rule') {
			const rx = originX + item.x * fontSize;
			const ry = baselineY - (item.y + item.height) * fontSize;
			ctx.fillRect(rx, ry, item.width * fontSize, item.height * fontSize);
		} else if (item.kind === 'path') {
			ctx.save();
			ctx.translate(originX + item.x * fontSize, baselineY - item.y * fontSize);
			ctx.scale(fontSize, -fontSize);
			const path = new Path2D(item.d);
			if (item.fill !== false) ctx.fill(path);
			if (item.stroke === true) ctx.stroke(path);
			ctx.restore();
		} else {
			const groupX = originX + item.x * fontSize;
			const groupY = baselineY - item.y * fontSize;
			drawItems(ctx, provider, item.items, groupX, groupY, fontSize, count, part);
		}
	}
}

export function drawMathLayout(
	ctx: CanvasRenderingContext2D,
	layout: MathLayout,
	options: DrawMathOptions
): DrawnMathBlock {
	const fontSize = options.fontSize;
	const width = layout.width * fontSize;
	const height = (layout.height + layout.depth) * fontSize;
	let left = options.x;
	if (options.align === 'center') left = options.x - width / 2;
	else if (options.align === 'end') left = options.x - width;
	const baselineY =
		options.baselineY !== undefined
			? options.baselineY
			: (options.y ?? 0) + ((layout.height - layout.depth) / 2) * fontSize;
	const top = baselineY - layout.height * fontSize;
	const count = { glyphs: 0 };

	ctx.save();
	ctx.fillStyle = options.color;
	ctx.strokeStyle = options.color;
	ctx.globalAlpha = Math.max(0, Math.min(1, options.opacity ?? 1));
	drawItems(ctx, options.provider, layout.items, left, baselineY, fontSize, count, options.part);
	ctx.restore();
	return { left, top, width, height, glyphsDrawn: count.glyphs };
}
