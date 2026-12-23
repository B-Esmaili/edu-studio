import bidiFactory from 'bidi-js';
import type { HarfBuzzFont } from './font';

const bidi = bidiFactory();
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export type Direction = 'ltr' | 'rtl';

export interface ShapedGlyph {
	id: number;
	/** Pen position in font units from the start of the line (x grows to the right). */
	x: number;
	/** Baseline offset in font units (y grows up). */
	y: number;
	advance: number;
	cluster: number;
	level: number;
}

export interface ShapedRun {
	text: string;
	start: number;
	end: number;
	level: number;
	dir: Direction;
	glyphs: ShapedGlyph[];
	width: number;
}

export interface ShapedLine {
	text: string;
	dir: Direction;
	glyphs: ShapedGlyph[];
	/** Runs in visual order (left to right). */
	runs: ShapedRun[];
	width: number;
}

function detectScript(text: string): string {
	return ARABIC_RE.test(text) ? 'arab' : 'latn';
}

function shapeRun(
	font: HarfBuzzFont,
	runText: string,
	sourceText: string,
	start: number,
	end: number,
	level: number,
	locale: string
): ShapedRun {
	const dir: Direction = level % 2 === 0 ? 'ltr' : 'rtl';
	const buffer = new font.hb.Buffer();
	buffer.addText(runText);
	buffer.setDirection(dir === 'rtl' ? font.hb.Direction.RTL : font.hb.Direction.LTR);
	buffer.setScript(detectScript(runText));
	buffer.setLanguage(locale);
	font.hb.shape(font.font, buffer);

	const infos = buffer.getGlyphInfos();
	const positions = buffer.getGlyphPositions();
	const glyphs: ShapedGlyph[] = [];
	let pen = 0;

	for (let k = 0; k < infos.length; k++) {
		const pos = positions[k];
		glyphs.push({
			id: infos[k].codepoint,
			x: pen + pos.xOffset,
			y: pos.yOffset,
			advance: pos.xAdvance,
			cluster: infos[k].cluster,
			level
		});
		pen += pos.xAdvance;
	}

	return { text: sourceText, start, end, level, dir, glyphs, width: pen };
}

/**
 * Shape one line of text: Unicode bidi (UAX #9) for run order, HarfBuzz for shaping.
 * The returned glyphs are in visual order, left to right, in font units.
 */
export function shapeLine(
	font: HarfBuzzFont,
	text: string,
	dir: Direction,
	locale: string
): ShapedLine {
	if (!text) return { text, dir, glyphs: [], runs: [], width: 0 };

	const levels = bidi.getEmbeddingLevels(text, dir);
	const { levels: levelArray } = levels;

	// Mirror brackets and similar characters in RTL runs (for example "(" -> ")").
	let logical = '';
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		const level = levelArray[i] ?? 0;
		logical += level % 2 === 1 ? (bidi.getMirroredCharacter(ch) ?? ch) : ch;
	}

	// Logical runs: consecutive characters with the same embedding level.
	const runs: ShapedRun[] = [];
	let i = 0;
	while (i < text.length) {
		const level = levelArray[i] ?? 0;
		let j = i + 1;
		while (j < text.length && (levelArray[j] ?? 0) === level) j++;
		runs.push(shapeRun(font, logical.slice(i, j), text.slice(i, j), i, j, level, locale));
		i = j;
	}

	// Visual run order: apply the bidi reorder flips (L2) to the run list.
	const ordered = runs.slice();
	const flips = bidi.getReorderSegments(text, levels, 0, text.length - 1);
	for (const [flipStart, flipEnd] of flips) {
		const inside = ordered
			.map((run, index) => ({ run, index }))
			.filter(({ run }) => run.start >= flipStart && run.end - 1 <= flipEnd)
			.map(({ index }) => index);
		if (inside.length < 2) continue;
		const reversed = inside.map((index) => ordered[index]).reverse();
		inside.forEach((index, k) => {
			ordered[index] = reversed[k];
		});
	}

	// Place runs left to right.
	const glyphs: ShapedGlyph[] = [];
	let runX = 0;
	for (const run of ordered) {
		for (const glyph of run.glyphs) {
			glyphs.push({ ...glyph, x: glyph.x + runX });
		}
		runX += run.width;
	}

	return { text, dir, glyphs, runs: ordered, width: runX };
}
