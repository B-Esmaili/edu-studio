// Canvas2D glyph renderer (TEXT-006, docs section 11.8). Draws a TextLayoutData
// with glyph outlines from HarfBuzz (Path2D cache). The same code draws the
// preview overlay and export frames.
//
// Reveal (TEXT-008) uses logical prefix re-shaping: a line cut inside a word is
// shaped again from its visible prefix so Persian joining stays correct, while
// the hidden text keeps its reserved space from the full layout.

import type { FontFaceData, FontProvider, TextLayoutData, TextLayoutInput } from '../../core/text/types.ts';
import { revealCutoff, revealLineLayouts } from '../../core/text/reveal.ts';
import { drawMathLayout, mathLayoutFor } from './canvasMath.ts';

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

export interface DrawTextOptions {
	/** Anchor point in output pixels. */
	x: number;
	y: number;
	/** Font size in output pixels (1 em). */
	fontSize: number;
	color: string;
	opacity?: number;
	anchorX?: 'start' | 'center' | 'end';
	anchorY?: 'top' | 'middle' | 'bottom' | 'baseline';
	/** Reveal progress 0..1 (draws the first units in logical order). */
	reveal?: number;
	unitKind?: 'word' | 'grapheme';
	provider: FontProvider;
	/** Layout input for re-shaping reveal prefixes (words, lang, dir, weight). */
	layoutInput?: TextLayoutInput;
}

export interface DrawnTextBlock {
	left: number;
	top: number;
	width: number;
	height: number;
	glyphsDrawn: number;
}

function drawRunGlyphs(
	ctx: CanvasRenderingContext2D,
	provider: FontProvider,
	line: TextLayoutData['lines'][number],
	startX: number,
	baselineY: number,
	fontSize: number,
	cutoff: number,
	count: { glyphs: number }
): void {
	for (const run of line.runs) {
		const face = faceFor(provider, run.fontId);
		if (!face) continue;
		const scale = fontSize / face.upem;
		for (const glyph of run.glyphs) {
			if (glyph.cluster >= cutoff) continue;
			const gx = startX + glyph.x * fontSize;
			const gy = baselineY - glyph.y * fontSize;
			ctx.save();
			ctx.translate(gx, gy);
			ctx.scale(scale, -scale);
			ctx.fill(glyphPath(face, glyph.gid));
			ctx.restore();
			count.glyphs++;
		}
	}
}

function inlineMathSource(mathKey: string): { tex: string } {
	return { tex: mathKey.startsWith('math:') ? mathKey.slice(5) : mathKey };
}

export function drawTextLayout(
	ctx: CanvasRenderingContext2D,
	layout: TextLayoutData,
	options: DrawTextOptions
): DrawnTextBlock {
	const fontSize = options.fontSize;
	const width = layout.width * fontSize;
	const height = layout.height * fontSize;
	const anchorX = options.anchorX ?? 'start';
	const anchorY = options.anchorY ?? 'middle';
	const dir = layout.lines[0]?.dir ?? 'ltr';

	let left = options.x;
	if (anchorX === 'center') left = options.x - width / 2;
	else if (anchorX === 'end') left = dir === 'rtl' ? options.x : options.x - width;

	let top = options.y;
	if (anchorY === 'middle') top = options.y - height / 2;
	else if (anchorY === 'bottom') top = options.y - height;
	else if (anchorY === 'baseline') top = options.y - (layout.lines[0]?.ascent ?? 0.95) * fontSize;

	const alpha = options.opacity ?? 1;
	const unitKind = options.unitKind ?? 'word';
	const revealActive = options.reveal !== undefined && options.reveal < 1;
	const count = { glyphs: 0 };
	const prefixByLine = new Map<number, TextLayoutData>();
	const cutoff = revealActive
		? revealCutoff(layout, Math.max(0, options.reveal ?? 0), unitKind)
		: Infinity;
	if (revealActive && options.layoutInput !== undefined) {
		const lines = revealLineLayouts(options.provider, options.layoutInput, layout, cutoff);
		for (const entry of lines) {
			if (entry.prefix) prefixByLine.set(entry.lineIndex, entry.prefix);
		}
	}

	ctx.save();
	ctx.fillStyle = options.color;
	ctx.strokeStyle = options.color;
	ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

	let lineIndex = 0;
	for (const line of layout.lines) {
		const baselineY = top + (line.y + line.ascent) * fontSize;
		const prefix = prefixByLine.get(lineIndex);
		if (prefix) {
			// Re-shaped visible prefix: anchored at the line's logical start edge.
			const prefixLine = prefix.lines[0];
			if (prefixLine) {
				drawRunGlyphs(
					ctx,
					options.provider,
					prefixLine,
					left + line.x * fontSize,
					baselineY,
					fontSize,
					Infinity,
					count
				);
			}
		} else if (!revealActive || line.logicalStart < cutoff) {
			const lineCutoff =
				revealActive && options.layoutInput === undefined ? cutoff : Infinity;
			// Full line with a shared start offset (line.x already includes align).
			drawRunGlyphs(
				ctx,
				options.provider,
				line,
				left + line.x * fontSize,
				baselineY,
				fontSize,
				lineCutoff,
				count
			);
		}

		// Inline math boxes (atomic LTR boxes inside the line).
		for (const box of line.boxes) {
			const math = mathLayoutFor(inlineMathSource(box.mathKey), options.provider, {
				fontFamily: options.layoutInput?.typography
					? (options.layoutInput.typography as Record<string, unknown>).fontFamily as string | undefined
					: undefined,
				weight: options.layoutInput?.typography
					? ((options.layoutInput.typography as Record<string, unknown>).weight as number | undefined)
					: undefined,
				lang: options.layoutInput?.lang
			});
			const fit = box.width > 0 && math.width > 0 ? box.width / math.width : 1;
			const drawn = drawMathLayout(ctx, math, {
				x: left + (line.x + box.x) * fontSize,
				baselineY,
				fontSize: fontSize * fit,
				color: options.color,
				opacity: 1,
				provider: options.provider,
				align: 'start'
			});
			count.glyphs += drawn.glyphsDrawn;
		}
		lineIndex++;
	}
	ctx.restore();

	return { left, top, width, height, glyphsDrawn: count.glyphs };
}
