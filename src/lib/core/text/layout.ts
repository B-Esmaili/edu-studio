// Single-line text layout in em units (TEXT-001, docs section 11.3).
// Pipeline: normalize -> bidi runs (explicit base direction) -> itemize by
// script -> HarfBuzz shaping -> visual placement + cluster map.
// Multi-line breaking and alignment offsets come with TEXT-004.

import type {
	GlyphRun,
	LaidOutLine,
	LayoutTextOptions,
	LayoutSegment,
	PlacedMathBox,
	TextDirection,
	TextLayoutData,
	TextSegmentMath
} from './types.ts';
import type { FontProvider } from './fonts/provider.ts';
import { DEFAULT_FONT_ID } from './fonts/registry.ts';
import { baseDirection, normalizeText, splitByScript } from './itemize.ts';
import { resolveBidi } from './bidi.ts';
import { shapeRun } from './shape.ts';
import { checkGlyphCoverage, computeUnits } from './coverage.ts';

export const TEXT_LAYOUT_VERSION = '1';

interface PreparedInput {
	normalized: string;
	math: { index: number; key: string }[];
}

function prepareInput(
	text: string,
	lang: string,
	segments?: readonly LayoutSegment[]
): PreparedInput {
	if (!segments || segments.length === 0) {
		return { normalized: normalizeText(text, lang), math: [] };
	}
	let normalized = '';
	const math: { index: number; key: string }[] = [];
	for (const segment of segments) {
		if (segment.kind === 'text') {
			normalized += normalizeText(segment.text, lang);
		} else {
			const source = (segment as TextSegmentMath).source;
			// Inline math is an LTR isolate around one object replacement character
			// (section 11.4). The math box is placed at the resolved position.
			normalized += '\u2066';
			math.push({ index: normalized.length, key: source.tex });
			normalized += '\uFFFC\u2069';
		}
	}
	return { normalized, math };
}

function resolveDir(lang: string, dir: LayoutTextOptions['dir']): TextDirection {
	if (dir === 'ltr' || dir === 'rtl') return dir;
	return baseDirection(lang);
}

function layoutEmpty(missing: TextLayoutData['missing'] = []): TextLayoutData {
	return {
		lines: [],
		width: 0,
		height: 0,
		missing,
		units: [],
		version: TEXT_LAYOUT_VERSION
	};
}

/**
 * Lay out one line of text. The layout is pure and deterministic: the same
 * text, options and fonts always produce the same glyph positions.
 *
 * The font must be in the provider (preflight reports TEXT_FONT_NOT_LOADED).
 */
export function layoutText(
	provider: FontProvider,
	text: string,
	options: LayoutTextOptions = {}
): TextLayoutData {
	const lang = options.lang?.trim() ? options.lang : 'en';
	const dir = resolveDir(lang, options.dir);
	const fontId = options.fontId ?? DEFAULT_FONT_ID;
	const weight = options.weight ?? 400;
	const { normalized, math } = prepareInput(text, lang, options.segments);

	const font = provider.getFont(fontId, weight);
	if (!font) {
		throw new Error(`Font "${fontId}" (weight ${weight}) is not loaded.`);
	}

	const missing = checkGlyphCoverage(font, normalized);
	if (!normalized) return layoutEmpty(missing);

	const bidi = resolveBidi(normalized, dir);
	const glyphRuns: GlyphRun[] = [];

	for (const bidiRun of bidi.visualRuns) {
		const runText = normalized.slice(bidiRun.start, bidiRun.end);
		const pieces = splitByScript(runText, bidiRun.dir);
		const shaped: GlyphRun[] = pieces.map((piece) =>
			shapeRun(font, {
				start: bidiRun.start + piece.start,
				end: bidiRun.start + piece.end,
				level: bidiRun.level,
				dir: bidiRun.dir,
				script: piece.script,
				lang,
				text: runText.slice(piece.start, piece.end)
			})
		);
		// Inside an RTL level run, logical script pieces appear right to left.
		if (bidiRun.dir === 'rtl') shaped.reverse();
		glyphRuns.push(...shaped);
	}

	// Place runs left to right; glyph x values become visual x offsets in em.
	const placedRuns: GlyphRun[] = [];
	const placedOffsets: { start: number; end: number; x: number }[] = [];
	let penX = 0;
	for (const run of glyphRuns) {
		placedOffsets.push({ start: run.start, end: run.end, x: penX });
		placedRuns.push({
			...run,
			glyphs: run.glyphs.map((glyph) => ({ ...glyph, x: glyph.x + penX }))
		});
		penX += run.width;
	}

	// Math boxes sit at the visual start of the run that contains the placeholder.
	// MathLayout (MATH-001) fills width, height and depth.
	const boxes: PlacedMathBox[] = math.map((entry) => {
		const host = placedOffsets.find((run) => entry.index >= run.start && entry.index < run.end);
		return {
			kind: 'math',
			mathKey: entry.key,
			x: host?.x ?? 0,
			y: 0,
			width: 0,
			height: 0,
			depth: 0
		};
	});

	const extents = font.font.hExtents();
	const ascent = extents.ascender > 0 ? extents.ascender / font.upem : 1;
	const descent = extents.descender < 0 ? -extents.descender / font.upem : 0.25;

	const line: LaidOutLine = {
		dir,
		runs: placedRuns,
		boxes,
		width: penX,
		ascent,
		descent,
		logicalStart: 0,
		logicalEnd: normalized.length,
		x: 0,
		y: ascent
	};

	return {
		lines: [line],
		width: penX,
		height: ascent + descent,
		missing,
		units: computeUnits(normalized, 'word'),
		version: TEXT_LAYOUT_VERSION
	};
}
