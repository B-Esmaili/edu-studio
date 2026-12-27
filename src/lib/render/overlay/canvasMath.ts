// Canvas2D math renderer (MATH-002). Draws a MathLayout from HarfBuzz glyph
// outlines, filled rules and paths. The same code draws overlay equations,
// inline math boxes in text and measurement callouts.
//
// Part selectors (section 13.6): `effects` maps a MathLayout part selector to
// reveal (alpha) and highlight (color toward white). Part paths come from
// group `part` fields and leaf `part` fields.

import type { FontFaceData, FontProvider } from '../../core/text/types.ts';
import {
	layoutMath,
	resolvePartEffect,
	pathMatchesPart,
	type MathItem,
	type MathLayout,
	type MathLayoutOptions,
	type PartEffects
} from '../../core/math/index.ts';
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

function parseColor(color: string): [number, number, number] | null {
	const value = color.trim();
	let hex = '';
	if (/^#[0-9a-fA-F]{3}$/.test(value)) {
		hex = value
			.slice(1)
			.split('')
			.map((ch) => ch + ch)
			.join('');
	} else if (/^#[0-9a-fA-F]{6}$/.test(value)) {
		hex = value.slice(1);
	} else {
		return null;
	}
	return [
		parseInt(hex.slice(0, 2), 16),
		parseInt(hex.slice(2, 4), 16),
		parseInt(hex.slice(4, 6), 16)
	];
}

/** Blend a color toward white by factor 0..1 (same look as the 3D highlight). */
export function highlightColor(color: string, highlight: number): string {
	const factor = Math.max(0, Math.min(1, highlight)) * 0.4;
	if (factor <= 0) return color;
	const rgb = parseColor(color);
	if (!rgb) return color;
	const mix = (channel: number): number => Math.round(channel + (255 - channel) * factor);
	return `rgb(${mix(rgb[0])}, ${mix(rgb[1])}, ${mix(rgb[2])})`;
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
	/** Part-level reveal and highlight effects keyed by selector. */
	effects?: PartEffects;
	/** Whole-item highlight 0..1 (RenderItem.highlight). */
	highlight?: number;
}

export interface DrawnMathBlock {
	left: number;
	top: number;
	width: number;
	height: number;
	glyphsDrawn: number;
}

interface DrawState {
	provider: FontProvider;
	baseColor: string;
	baseAlpha: number;
	effects?: PartEffects;
	highlight: number;
	partFilter?: string;
	count: { glyphs: number };
}

function drawItems(
	ctx: CanvasRenderingContext2D,
	items: readonly MathItem[],
	originX: number,
	baselineY: number,
	fontSize: number,
	path: readonly string[],
	state: DrawState
): void {
	for (const item of items) {
		const itemPart = 'part' in item && typeof item.part === 'string' ? item.part : undefined;
		const itemPath = itemPart !== undefined ? [...path, itemPart] : path;
		if (item.kind === 'group') {
			drawItems(
				ctx,
				item.items,
				originX + item.x * fontSize,
				baselineY - item.y * fontSize,
				fontSize,
				itemPath,
				state
			);
			continue;
		}
		if (state.partFilter !== undefined && !pathMatchesPart(state.partFilter, itemPath)) continue;
		const effect = resolvePartEffect(state.effects, itemPath);
		const alpha = state.baseAlpha * effect.reveal;
		if (alpha <= 0) continue;
		const highlight = Math.max(state.highlight, effect.highlight);
		const color = highlight > 0 ? highlightColor(state.baseColor, highlight) : state.baseColor;
		ctx.save();
		ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
		ctx.fillStyle = color;
		ctx.strokeStyle = color;
		if (item.kind === 'glyphs') {
			const face = faceFor(state.provider, item.fontId);
			if (face) {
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
					state.count.glyphs++;
				}
			}
		} else if (item.kind === 'rule') {
			const rx = originX + item.x * fontSize;
			const ry = baselineY - (item.y + item.height) * fontSize;
			ctx.fillRect(rx, ry, item.width * fontSize, item.height * fontSize);
		} else {
			ctx.translate(originX + item.x * fontSize, baselineY - item.y * fontSize);
			ctx.scale(fontSize, -fontSize);
			const drawPath = new Path2D(item.d);
			if (item.fill !== false) ctx.fill(drawPath);
			if (item.stroke === true) ctx.stroke(drawPath);
		}
		ctx.restore();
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
	const state: DrawState = {
		provider: options.provider,
		baseColor: options.color,
		baseAlpha: Math.max(0, Math.min(1, options.opacity ?? 1)),
		effects: options.effects,
		highlight: Math.max(0, Math.min(1, options.highlight ?? 0)),
		partFilter: options.part,
		count: { glyphs: 0 }
	};
	ctx.save();
	drawItems(ctx, layout.items, left, baselineY, fontSize, [], state);
	ctx.restore();
	return { left, top, width, height, glyphsDrawn: state.count.glyphs };
}
