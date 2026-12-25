// Shaping stage (docs sections 11.2 and 11.5, TEXT-001). HarfBuzz shapes each
// bidi run with the resolved font face. Glyph positions are returned in em units.

import { analyzeBidi } from './bidi.ts';
import { charScript, type Script } from './itemize.ts';
import type { FontFaceData, GlyphPosition, GlyphRun, TextDirection } from './types.ts';

export interface ShapedGlyph {
	gid: number;
	x: number;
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
	dir: TextDirection;
	fontId: string;
	font: FontFaceData;
	glyphs: ShapedGlyph[];
	width: number;
}

export interface ShapedLine {
	text: string;
	dir: TextDirection;
	glyphs: ShapedGlyph[];
	runs: ShapedRun[];
	width: number;
}

export interface FontCandidates {
	faces: readonly FontFaceData[];
}

function normalizeGlyph(glyph: ShapedGlyph, upem: number): ShapedGlyph {
	return {
		...glyph,
		x: glyph.x / upem,
		y: glyph.y / upem,
		advance: glyph.advance / upem
	};
}

/** Shape one run of text with one face. */
export function shapeRun(
	face: FontFaceData,
	runText: string,
	level: number,
	lang: string,
	sourceStart: number
): ShapedRun {
	const dir: TextDirection = level % 2 === 0 ? 'ltr' : 'rtl';
	const script: Script = charScript(runText.codePointAt(0) ?? 0) ?? (detectRunScript(runText) ?? 'latn');
	const buffer = new face.hb.Buffer();
	buffer.addText(runText);
	buffer.setDirection(dir === 'rtl' ? face.hb.Direction.RTL : face.hb.Direction.LTR);
	buffer.setScript(script);
	buffer.setLanguage(lang);
	face.hb.shape(face.font, buffer);

	const infos = buffer.getGlyphInfos();
	const positions = buffer.getGlyphPositions();
	const glyphs: ShapedGlyph[] = [];
	let pen = 0;
	for (let k = 0; k < infos.length; k++) {
		const pos = positions[k] ?? { xAdvance: 0, yAdvance: 0, xOffset: 0, yOffset: 0 };
		glyphs.push(
			normalizeGlyph(
				{
					gid: infos[k]?.codepoint ?? 0,
					x: pen + pos.xOffset,
					y: pos.yOffset,
					advance: pos.xAdvance,
					cluster: (infos[k]?.cluster ?? 0) + sourceStart,
					level
				},
				face.upem
			)
		);
		pen += pos.xAdvance;
	}
	return {
		text: runText,
		start: sourceStart,
		end: sourceStart + runText.length,
		level,
		dir,
		fontId: face.id,
		font: face,
		glyphs,
		width: pen / face.upem
	};
}

function detectRunScript(text: string): Script | null {
	for (const ch of text) {
		const script = charScript(ch.codePointAt(0) ?? 0);
		if (script !== null) return script;
	}
	return null;
}

/** True when the face has a glyph for every non-ignorable character of the run. */
function faceCoversRun(face: FontFaceData, runText: string): boolean {
	for (const ch of runText) {
		const cp = ch.codePointAt(0) ?? 0;
		if (cp === 0x20 || cp === 0x200c || cp === 0x200d || cp === 0xfffc) continue;
		if (cp >= 0x2066 && cp <= 0x2069) continue;
		if (!face.hasGlyph(cp)) return false;
	}
	return true;
}

function pickFace(faces: readonly FontFaceData[], runText: string): FontFaceData | undefined {
	if (faces.length === 0) return undefined;
	for (const face of faces) {
		if (faceCoversRun(face, runText)) return face;
	}
	return faces[0];
}

/**
 * Shape one line of text: UAX #9 bidi for run order and mirroring, HarfBuzz
 * shaping for each level run. Glyphs are in visual order, left to right, in em units.
 */
export function shapeLine(
	faces: readonly FontFaceData[],
	text: string,
	dir: TextDirection,
	lang: string
): ShapedLine {
	if (!text) return { text, dir, glyphs: [], runs: [], width: 0 };
	const analysis = analyzeBidi(text, dir);
	const logical: ShapedRun[] = [];

	for (const run of analysis.logicalRuns) {
		const runText = analysis.mirroredText.slice(run.start, run.end);
		const face = pickFace(faces, text.slice(run.start, run.end));
		if (!face) continue;
		logical.push(shapeRun(face, runText, run.level, lang, run.start));
		if (runText.length === 0) logical.pop();
	}

	const ordered: ShapedRun[] = analysis.visualOrder
		.map((index) => logical.find((run) => run.level === analysis.logicalRuns[index]?.level && run.start === analysis.logicalRuns[index]?.start))
		.filter((run): run is ShapedRun => run !== undefined);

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

/** Convert shaped runs to layout runs (drop empty runs, keep font ids). */
export function toGlyphRuns(runs: readonly ShapedRun[]): GlyphRun[] {
	const out: GlyphRun[] = [];
	for (const run of runs) {
		if (run.glyphs.length === 0) continue;
		const glyphs: GlyphPosition[] = run.glyphs.map((glyph) => ({
			gid: glyph.gid,
			x: glyph.x,
			y: glyph.y,
			advance: glyph.advance,
			cluster: glyph.cluster
		}));
		out.push({
			fontId: run.fontId,
			direction: run.dir,
			level: run.level,
			fontSize: 1,
			glyphs,
			width: run.width
		});
	}
	return out;
}

