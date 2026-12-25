// Layout stage (docs section 11.3-11.6, TEXT-001/TEXT-004/TEXT-009).
// Produces TextLayoutData in em units: lines, runs, glyph positions, clusters,
// overflow, reveal units and missing glyphs. All output is deterministic.

import {
	MATH_PLACEHOLDER,
	buildSegments,
	prepareParagraph,
	type PreparedParagraph,
	type TextSegment
} from './itemize.ts';
import { isIgnorableChar, isPersianLocale, normalizeText } from './normalize.ts';
import { resolveDirection } from './bidi.ts';
import { shapeLine, toGlyphRuns, type ShapedLine, type ShapedRun } from './shape.ts';
import { wrapParagraph } from './linebreak.ts';
import type {
	FontFaceData,
	FontProvider,
	GlyphRun,
	LaidOutLine,
	MissingGlyph,
	PlacedMathBox,
	TextAlign,
	TextDirection,
	TextLayoutData,
	TextLayoutInput,
	TextUnit
} from './types.ts';

export const LAYOUT_VERSION = 'text-v1';
export const DEFAULT_FONT_FAMILY = 'Vazirmatn';

interface ResolvedTypography {
	family: string;
	weight: number;
	size: number;
	lineHeight: number;
	align: TextAlign;
	maxWidthEm: number | undefined;
	wrap: boolean;
	lang: string;
	dir: TextDirection;
}

function asNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function resolveTypography(input: TextLayoutInput): ResolvedTypography {
	const typo = (input.typography ?? {}) as Record<string, unknown>;
	const family =
		typeof typo.fontFamily === 'string' && typo.fontFamily.length > 0
			? typo.fontFamily
			: DEFAULT_FONT_FAMILY;
	const weight = asNumber(typo.weight, 400);
	const size = Math.max(0.0001, asNumber(typo.size, 1));
	const lang = typeof typo.lang === 'string' && typo.lang.length > 0 ? typo.lang : input.lang;
	const requestedDir = (input.dir ?? typo.dir ?? 'auto') as 'auto' | TextDirection;
	const lineHeight = asNumber(typo.lineHeight, isPersianLocale(lang) ? 1.6 : 1.5);
	const align = (['start', 'center', 'end'] as const).includes(typo.align as TextAlign)
		? (typo.align as TextAlign)
		: 'start';
	const maxWidthLocal =
		typeof typo.maxWidth === 'number' && typo.maxWidth > 0 ? typo.maxWidth : undefined;
	const maxWidthEm = maxWidthLocal !== undefined ? maxWidthLocal / size : undefined;
	const wrap = typo.wrap === undefined ? maxWidthEm !== undefined : typo.wrap === true;
	return {
		family,
		weight,
		size,
		lineHeight,
		align,
		maxWidthEm: wrap ? maxWidthEm : undefined,
		wrap,
		lang,
		dir: resolveDirection(requestedDir, lang)
	};
}

function familyFontId(provider: FontProvider, family: string, weight: number): string {
	const faces = provider.resolve(family, weight);
	return faces[0]?.id ?? `${family.toLowerCase()}-${weight}`;
}

function faceById(provider: FontProvider, family: string, weight: number): readonly FontFaceData[] {
	return provider.resolve(family, weight);
}

/** Split segments into paragraphs (newlines inside text segments). */
function splitParagraphs(segments: readonly TextSegment[]): TextSegment[][] {
	const paragraphs: TextSegment[][] = [[]];
	for (const segment of segments) {
		if (segment.kind !== 'text') {
			paragraphs[paragraphs.length - 1]!.push(segment);
			continue;
		}
		const parts = segment.text.split('\n');
		parts.forEach((part, index) => {
			if (index > 0) paragraphs.push([]);
			if (part.length > 0) paragraphs[paragraphs.length - 1]!.push({ kind: 'text', text: part });
		});
	}
	return paragraphs;
}

function measure(slice: string, faces: readonly FontFaceData[], dir: TextDirection, lang: string): number {
	return shapeLine(faces, slice, dir, lang).width;
}

function mathBoxesForLine(
	shaped: ShapedLine,
	prepared: PreparedParagraph,
	toSource: (index: number) => number
): PlacedMathBox[] {
	const boxes: PlacedMathBox[] = [];
	if (prepared.mathAt.size === 0) return boxes;
	// Visual offset of each run (runs are in visual order).
	let runX = 0;
	for (const run of shaped.runs as ShapedRun[]) {
		let pen = 0;
		for (const glyph of run.glyphs) {
			const placeholder = prepared.mathAt.get(glyph.cluster);
			if (placeholder) {
				const sourceIndex = toSource(glyph.cluster);
				void sourceIndex;
				if (!boxes.some((box) => box.mathKey === placeholder.key)) {
					boxes.push({
						kind: 'math',
						mathKey: placeholder.key,
						x: runX + pen,
						y: 0,
						width: placeholder.width,
						height: 1,
						depth: 0.2
					});
				}
			}
			pen += glyph.advance;
		}
		runX += run.width;
	}
	return boxes;
}

function collectUnits(sourceText: string, lang: string): { words: TextUnit[]; graphemes: TextUnit[] } {
	const words: TextUnit[] = [];
	const re = /\S+/g;
	for (const match of sourceText.matchAll(re)) {
		const start = match.index ?? 0;
		words.push({ kind: 'word', start, end: start + match[0].length });
	}
	const graphemes: TextUnit[] = [];
	const SegmenterCtor = (Intl as unknown as { Segmenter?: new (locale: string, options: { granularity: string }) => { segment(input: string): Iterable<{ index: number; segment: string }> } }).Segmenter;
	if (SegmenterCtor) {
		const segmenter = new SegmenterCtor(lang, { granularity: 'grapheme' });
		for (const part of segmenter.segment(sourceText)) {
			graphemes.push({ kind: 'grapheme', start: part.index, end: part.index + part.segment.length });
		}
	} else {
		let index = 0;
		for (const ch of sourceText) {
			const cp = ch.codePointAt(0) ?? 0;
			if (codePointWidth(ch) === 0) continue;
			void cp;
			graphemes.push({ kind: 'grapheme', start: index, end: index + ch.length });
			index += ch.length;
		}
	}
	return { words, graphemes };
}

function codePointWidth(ch: string): number {
	const cp = ch.codePointAt(0) ?? 0;
	if (isIgnorableChar(cp)) return 0;
	return 1;
}

/**
 * Layout text into em-unit boxes. `provider` supplies HarfBuzz font faces.
 */
export function layoutText(provider: FontProvider, input: TextLayoutInput): TextLayoutData {
	const typo = resolveTypography(input);
	const faces = faceById(provider, typo.family, typo.weight);
	const fontId = familyFontId(provider, typo.family, typo.weight);
	const rawSegments = buildSegments({ text: input.text, segments: input.segments });
	const normalizedSegments: TextSegment[] = rawSegments.map((segment) =>
		segment.kind === 'text'
			? { kind: 'text', text: normalizeText(segment.text, typo.lang) }
			: segment
	);
	const paragraphs = splitParagraphs(normalizedSegments);

	const lines: LaidOutLine[] = [];
	const missing: MissingGlyph[] = [];
	let maxLineWidth = 0;
	let overflow = false;
	let sourceBase = 0;
	let lineIndex = 0;
	let emptyParagraph = false;

	for (const segments of paragraphs) {
		const prepared = prepareParagraph(segments);
		const paragraphSource = prepared.sourceText;
		const toSource = (bidiIndex: number): number =>
			prepared.toSource[Math.min(Math.max(bidiIndex, 0), Math.max(prepared.toSource.length - 1, 0))] ?? 0;

		// Missing glyph check for this paragraph.
		for (let i = 0; i < paragraphSource.length; ) {
			const cp = paragraphSource.codePointAt(i) ?? 0;
			const ch = paragraphSource.slice(i, i + codePointLength(cp));
			if (!isIgnorableChar(cp) && cp !== 0xfffc && !ch.includes(MATH_PLACEHOLDER)) {
				const covered = faces.some((face) => face.hasGlyph(cp));
				if (!covered) {
					missing.push({
						char: ch,
						codePoint: cp,
						index: sourceBase + i,
						fontId
					});
				}
			}
			i += codePointLength(cp);
		}

		const wrapped = wrapParagraph(prepared.bidiText, typo.maxWidthEm ?? Infinity, (slice) =>
			measure(slice, faces, typo.dir, typo.lang)
		);
		if (wrapped.overflow) {
			overflow = true;
			void wrapped.overflowWidth;
		}

		// Shape all lines first to get the block width.
		const shapedLines: Array<{ start: number; end: number; shaped: ShapedLine }> = [];
		for (const line of wrapped.lines) {
			const slice = prepared.bidiText.slice(line.start, line.end);
			const shaped = shapeLine(faces, slice, typo.dir, typo.lang);
			shapedLines.push({ start: line.start, end: line.end, shaped });
		}
		const blockWidth = typo.maxWidthEm ?? Math.max(0, ...shapedLines.map((entry) => entry.shaped.width));
		maxLineWidth = Math.max(maxLineWidth, ...shapedLines.map((entry) => entry.shaped.width), 0);

		for (const entry of shapedLines) {
			const { shaped, start: sliceStart, end: sliceEnd } = entry;
			const width = shaped.width;
			const x = alignmentX(typo, blockWidth, width);
			const runs: GlyphRun[] = [];
			let runOffset = 0;
			const shapedRuns: ShapedRun[] = shaped.runs as ShapedRun[];
			for (const run of shapedRuns) {
				const glyphs = run.glyphs
					.filter((glyph) => {
						const sliceIndex = glyph.cluster - sliceStart;
						const ch = prepared.bidiText[sliceIndex] ?? '';
						if (ch === MATH_PLACEHOLDER || ch === '\u2066' || ch === '\u2069') return false;
						return true;
					})
					.map((glyph) => {
						const sliceIndex = glyph.cluster - sliceStart;
						const sourceCluster = sourceBase + toSource(Math.max(0, Math.min(sliceIndex, prepared.bidiText.length - 1)));
						return {
							gid: glyph.gid,
							x: glyph.x + runOffset,
							y: glyph.y,
							advance: glyph.advance,
							cluster: sourceCluster
						};
					});
				if (glyphs.length > 0) {
					runs.push({
						fontId: run.fontId,
						direction: run.dir,
						level: run.level,
						fontSize: 1,
						glyphs,
						width: run.width
					});
				}
				runOffset += run.width;
			}

			// Math boxes: map slice-local clusters to prepared positions.
			const preparedForSlice = new Map<number, { tex: string; display: boolean; key: string; width: number }>();
			for (const [index, math] of prepared.mathAt) {
				if (index >= sliceStart && index < sliceEnd) preparedForSlice.set(index - sliceStart, math);
			}
			const shapedForBoxes: ShapedLine = {
				...shaped,
				runs: shapedRuns.map((run) => ({
					...run,
					glyphs: run.glyphs.map((glyph) => ({ ...glyph, cluster: glyph.cluster - sliceStart }))
				}))
			};
			const boxes = mathBoxesForLine(
				shapedForBoxes,
				{ ...prepared, mathAt: preparedForSlice },
				(bidiIndex) => sourceBase + toSource(bidiIndex + sliceStart)
			);

			const face = faces[0];
			const ascent = face?.ascent ?? 0.95;
			const descent = face?.descent ?? 0.35;
			lines.push({
				dir: typo.dir,
				runs,
				boxes,
				width,
				ascent,
				descent,
				logicalStart: sourceBase + toSource(sliceStart),
				logicalEnd: sourceBase + toSource(Math.max(sliceStart, sliceEnd - 1)) + 1,
				x,
				y: lineIndex * typo.lineHeight
			});
			lineIndex++;
		}
		if (paragraphSource.length === 0) emptyParagraph = true;
		sourceBase += paragraphSource.length;
	}

	const height = lines.length * typo.lineHeight;
	const fullSource = normalizedSegments
		.map((segment) => (segment.kind === 'text' ? segment.text : ''))
		.join('');
	void emptyParagraph;
	const { words, graphemes } = collectUnits(fullSource, typo.lang);
	const width = typo.maxWidthEm ?? maxLineWidth;

	return {
		lines,
		width,
		height,
		missing,
		units: words,
		graphemeUnits: graphemes,
		overflow,
		maxLineWidth,
		version: LAYOUT_VERSION
	};
}

function codePointLength(cp: number): number {
	return cp > 0xffff ? 2 : 1;
}

function alignmentX(typo: ResolvedTypography, blockWidth: number, lineWidth: number): number {
	if (typo.align === 'center') return (blockWidth - lineWidth) / 2;
	const startIsRight = typo.dir === 'rtl';
	if (typo.align === 'start') return startIsRight ? blockWidth - lineWidth : 0;
	return startIsRight ? 0 : blockWidth - lineWidth;
}

export { MATH_PLACEHOLDER };
