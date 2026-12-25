// Canvas2D glyph renderer (TEXT-006, docs section 11.8). Draws a TextLayoutData
// with glyph outlines from HarfBuzz (Path2D cache). The same code draws the
// preview overlay and export frames.

import type { FontFaceData, FontProvider, TextLayoutData } from '../../core/text/types.ts';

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
}

export interface DrawnTextBlock {
	left: number;
	top: number;
	width: number;
	height: number;
	glyphsDrawn: number;
}

/** Reveal cutoff in logical source index: glyphs at or after it are hidden. */
function revealCutoff(layout: TextLayoutData, reveal: number, unitKind: 'word' | 'grapheme'): number {
	const units = unitKind === 'grapheme' ? layout.graphemeUnits : layout.units;
	if (units.length === 0) return 0;
	const count = Math.floor(reveal * units.length + 1e-9);
	if (count <= 0) return units[0]!.start;
	const last = units[Math.min(count, units.length) - 1]!;
	return last.end;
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

	const cutoff =
		options.reveal !== undefined && options.reveal < 1
			? revealCutoff(layout, Math.max(0, options.reveal), options.unitKind ?? 'word')
			: Infinity;
	const alpha = options.opacity ?? 1;
	let glyphsDrawn = 0;

	ctx.save();
	ctx.fillStyle = options.color;
	ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
	for (const line of layout.lines) {
		const baselineY = top + (line.y + line.ascent) * fontSize;
		for (const run of line.runs) {
			const face = faceFor(options.provider, run.fontId);
			if (!face) continue;
			const scale = fontSize / face.upem;
			for (const glyph of run.glyphs) {
				if (glyph.cluster >= cutoff) continue;
				const gx = left + (line.x + glyph.x) * fontSize;
				const gy = baselineY - glyph.y * fontSize;
				ctx.save();
				ctx.translate(gx, gy);
				ctx.scale(scale, -scale);
				ctx.fill(glyphPath(face, glyph.gid));
				ctx.restore();
				glyphsDrawn++;
			}
		}
	}
	ctx.restore();

	return { left, top, width, height, glyphsDrawn };
}
