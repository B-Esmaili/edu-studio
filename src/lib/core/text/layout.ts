// Multi-line text layout in em units (TEXT-001, TEXT-004, docs sections
// 11.3 and 11.6).
// Pipeline: normalize -> line breaks & wrap -> bidi runs (explicit base
// direction) -> itemize by script -> HarfBuzz shaping -> visual placement +
// cluster map -> per-line y and alignment offsets.
// All lengths are em units (1 em = the font size).

import type {
	GlyphRun,
	LaidOutLine,
	LayoutTextOptions,
	LayoutSegment,
	PlacedMathBox,
	TextAlign,
	TextDirection,
	TextLayoutData,
	TextOverflow,
	TextSegmentMath
} from './types.ts';
import type { FontProvider, LoadedFont } from './fonts/provider.ts';
import { DEFAULT_FONT_ID } from './fonts/registry.ts';
import { baseDirection, normalizeText, splitByScript } from './itemize.ts';
import { resolveBidi } from './bidi.ts';
import { shapeRun } from './shape.ts';
import { checkGlyphCoverage, computeUnits } from './coverage.ts';
import { findBreakOpportunities } from './linebreak.ts';

/** Layout algorithm version: part of the layout cache key (TEXT-005). */
export const TEXT_LAYOUT_VERSION = '2';

interface PreparedInput {
	normalized: string;
	math: { index: number; key: string }[];
}

interface LineRange {
	/** UTF-16 range in the normalized logical text. Includes trailing spaces. */
	start: number;
	end: number;
}

interface LineShape {
	runs: GlyphRun[];
	boxes: PlacedMathBox[];
	width: number;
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
		overflows: [],
		units: [],
		version: TEXT_LAYOUT_VERSION
	};
}

/** Trailing spaces stay in the logical range but are not shaped or measured. */
function isTrailingSpace(code: number): boolean {
	return code === 0x20 || code === 0x09 || code === 0x0d;
}

function trimLineEnd(text: string, start: number, end: number): number {
	let endIndex = end;
	while (endIndex > start && isTrailingSpace(text.charCodeAt(endIndex - 1))) endIndex -= 1;
	return endIndex;
}

/** Shape one logical line range: bidi, script pieces, HarfBuzz, placement. */
function shapeLine(
	font: LoadedFont,
	normalized: string,
	range: LineRange,
	dir: TextDirection,
	lang: string,
	math: readonly { index: number; key: string }[]
): LineShape {
	const shapedEnd = trimLineEnd(normalized, range.start, range.end);
	if (shapedEnd <= range.start) return { runs: [], boxes: [], width: 0 };
	const lineText = normalized.slice(range.start, shapedEnd);
	const bidi = resolveBidi(lineText, dir);
	const glyphRuns: GlyphRun[] = [];

	for (const bidiRun of bidi.visualRuns) {
		const runText = lineText.slice(bidiRun.start, bidiRun.end);
		const pieces = splitByScript(runText, bidiRun.dir);
		const shaped: GlyphRun[] = pieces.map((piece) =>
			shapeRun(font, {
				start: range.start + bidiRun.start + piece.start,
				end: range.start + bidiRun.start + piece.end,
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
	const boxes: PlacedMathBox[] = math
		.filter((entry) => entry.index >= range.start && entry.index < shapedEnd)
		.map((entry) => {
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

	return { runs: placedRuns, boxes, width: penX };
}

function alignmentOffset(align: TextAlign, dir: TextDirection, slack: number): number {
	if (slack <= 0) return 0;
	if (align === 'center') return slack / 2;
	if (align === 'start') return dir === 'rtl' ? slack : 0;
	return dir === 'rtl' ? 0 : slack;
}

/**
 * Greedy wrap of one paragraph. `softBreaks` are sorted line start indices
 * inside (start, end). Widths come from shaped advances, never from code
 * points. A first token wider than the wrap width becomes one line on its own
 * and is reported as an overflow later.
 */
function wrapParagraph(
	start: number,
	end: number,
	softBreaks: readonly number[],
	wrapWidth: number,
	measure: (range: LineRange) => number
): LineRange[] {
	const ranges: LineRange[] = [];
	let lineStart = start;
	while (lineStart < end) {
		let lastFit = -1;
		for (const candidate of softBreaks) {
			if (candidate <= lineStart) continue;
			if (candidate >= end) break;
			if (measure({ start: lineStart, end: candidate }) <= wrapWidth + 1e-9) {
				lastFit = candidate;
				continue;
			}
			break;
		}
		if (lastFit > lineStart) {
			ranges.push({ start: lineStart, end: lastFit });
			lineStart = lastFit;
			continue;
		}
		if (measure({ start: lineStart, end }) <= wrapWidth + 1e-9) {
			ranges.push({ start: lineStart, end });
			lineStart = end;
			continue;
		}
		// The first token does not fit: keep it as one unbreakable unit.
		let nextBreak = end;
		for (const candidate of softBreaks) {
			if (candidate > lineStart) {
				nextBreak = Math.min(candidate, end);
				break;
			}
		}
		ranges.push({ start: lineStart, end: nextBreak });
		lineStart = nextBreak;
	}
	if (ranges.length === 0) ranges.push({ start, end });
	return ranges;
}

/**
 * Lay out a text block. The layout is pure and deterministic: the same text,
 * options and fonts always produce the same glyph positions.
 *
 * Without `maxWidth` (or with `wrap: false`) only newlines break lines.
 * With `maxWidth` (em units, default `wrap: true`) lines wrap at break
 * opportunities using shaped widths. `align` is applied per line against the
 * base direction: "start" is right for RTL and left for LTR.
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
	const align: TextAlign = options.align ?? 'start';
	const lineHeight =
		options.lineHeight !== undefined && options.lineHeight > 0 ? options.lineHeight : 1.5;
	const wrapWidth =
		options.wrap !== false && options.maxWidth !== undefined && options.maxWidth > 0
			? options.maxWidth
			: undefined;
	const { normalized, math } = prepareInput(text, lang, options.segments);

	const font = provider.getFont(fontId, weight);
	if (!font) {
		throw new Error(`Font "${fontId}" (weight ${weight}) is not loaded.`);
	}

	const missing = checkGlyphCoverage(font, normalized);
	if (!normalized) return layoutEmpty(missing);

	// Shape results are reused between wrapping measurement and final placement.
	const shapeCache = new Map<string, LineShape>();
	const shapeRange = (range: LineRange): LineShape => {
		const key = `${range.start}:${range.end}`;
		let shape = shapeCache.get(key);
		if (!shape) {
			shape = shapeLine(font, normalized, range, dir, lang, math);
			shapeCache.set(key, shape);
		}
		return shape;
	};
	const measure = (range: LineRange): number => shapeRange(range).width;

	// Split into paragraphs at hard breaks, then wrap each paragraph.
	const breaks = findBreakOpportunities(normalized);
	const ranges: LineRange[] = [];
	let paragraphStart = 0;
	const closeParagraph = (end: number): void => {
		if (wrapWidth === undefined) {
			ranges.push({ start: paragraphStart, end });
			return;
		}
		const softBreaks = breaks
			.filter((entry) => !entry.hard && entry.index > paragraphStart && entry.index < end)
			.map((entry) => entry.index);
		ranges.push(...wrapParagraph(paragraphStart, end, softBreaks, wrapWidth, measure));
	};
	for (const hard of breaks) {
		if (!hard.hard) continue;
		// `hard.index` points right after the newline character(s).
		let end = hard.index - 1;
		if (end > paragraphStart && normalized.charCodeAt(end - 1) === 0x0d) end -= 1;
		closeParagraph(end);
		paragraphStart = hard.index;
	}
	closeParagraph(normalized.length);

	const shapes = ranges.map((range) => shapeRange(range));
	const blockWidth = shapes.reduce((max, shape) => Math.max(max, shape.width), 0);

	const extents = font.font.hExtents();
	const ascent = extents.ascender > 0 ? extents.ascender / font.upem : 1;
	const descent = extents.descender < 0 ? -extents.descender / font.upem : 0.25;

	const lines: LaidOutLine[] = ranges.map((range, index) => {
		const shape = shapes[index]!;
		const slack = blockWidth - shape.width;
		return {
			dir,
			runs: shape.runs,
			boxes: shape.boxes,
			width: shape.width,
			ascent,
			descent,
			logicalStart: range.start,
			logicalEnd: range.end,
			x: alignmentOffset(align, dir, slack),
			y: ascent + index * lineHeight
		};
	});

	const overflows: TextOverflow[] = [];
	if (wrapWidth !== undefined) {
		ranges.forEach((range, index) => {
			const line = lines[index]!;
			if (line.width <= wrapWidth + 1e-9) return;
			const shapedEnd = trimLineEnd(normalized, range.start, range.end);
			overflows.push({
				line: index,
				start: range.start,
				end: shapedEnd,
				text: normalized.slice(range.start, shapedEnd),
				width: line.width,
				maxWidth: wrapWidth
			});
		});
	}

	const lineSteps = lines.length > 1 ? (lines.length - 1) * lineHeight : 0;
	return {
		lines,
		width: blockWidth,
		height: ascent + descent + lineSteps,
		missing,
		overflows,
		units: computeUnits(normalized, 'word'),
		version: TEXT_LAYOUT_VERSION
	};
}
