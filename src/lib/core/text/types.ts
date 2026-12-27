// Text pipeline types (docs section 11.3). All layout lengths are in em units.

import type { MathSource, Typography } from '../ir/types.ts';
import type * as hb from 'harfbuzzjs';

export type TextDirection = 'ltr' | 'rtl';
export type TextAlign = 'start' | 'center' | 'end';

export type TextSegment =
	| { kind: 'text'; text: string }
	| { kind: 'math'; source: MathSource };

export type { Typography };

export interface TextBox {
	/** Screen space: normalized 0..1 position inside the node space. Default [0.5, 0.5]. */
	anchor?: [number, number];
	anchorX?: 'start' | 'center' | 'end';
	anchorY?: 'top' | 'middle' | 'bottom' | 'baseline';
	billboard?: boolean;
}

export interface GlyphPosition {
	gid: number;
	/** Pen position + glyph offset, em units. */
	x: number;
	y: number;
	advance: number;
	/** UTF-16 index into the logical text (paragraph offset included). */
	cluster: number;
}

export interface GlyphRun {
	fontId: string;
	direction: TextDirection;
	level: number;
	fontSize: number;
	glyphs: GlyphPosition[];
	width: number;
}

export interface PlacedMathBox {
	kind: 'math';
	mathKey: string;
	x: number;
	y: number;
	width: number;
	height: number;
	depth: number;
}

export interface LaidOutLine {
	dir: TextDirection;
	runs: GlyphRun[];
	boxes: PlacedMathBox[];
	width: number;
	ascent: number;
	descent: number;
	logicalStart: number;
	logicalEnd: number;
	x: number;
	y: number;
}

export interface TextUnit {
	kind: 'word' | 'grapheme';
	start: number;
	end: number;
}

export interface MissingGlyph {
	char: string;
	codePoint: number;
	index: number;
	fontId: string;
}

export interface TextLayoutData {
	lines: LaidOutLine[];
	width: number;
	height: number;
	missing: MissingGlyph[];
	/** Reveal units in logical order (words). */
	units: TextUnit[];
	/** Grapheme clusters in logical order (for grapheme reveal). */
	graphemeUnits: TextUnit[];
	overflow: boolean;
	maxLineWidth: number;
	version: string;
	/** Full logical source text (paragraphs joined, math placeholders kept). */
	sourceText?: string;
}

/** One loaded font face with shaping and outline access. */
export interface FontFaceData {
	id: string;
	family: string;
	weight: number;
	url: string;
	upem: number;
	/** Ascent and descent in em units (descent is positive). */
	ascent: number;
	descent: number;
	hb: typeof hb;
	font: hb.Font;
	hasGlyph(codePoint: number): boolean;
	glyphPath(glyphId: number): string;
	glyphJson(glyphId: number): hb.SvgPathCommand[];
}

export interface FontProvider {
	/** Faces for a family and weight, in fallback order. */
	resolve(family: string, weight: number): readonly FontFaceData[];
	list(): readonly FontFaceData[];
}

export interface TextLayoutInput {
	text: string;
	lang: string;
	dir?: 'auto' | TextDirection;
	/** Typography in local units (size in world units or px). Only layout-relevant parts are used. */
	typography?: Partial<Typography> | Record<string, unknown>;
	segments?: TextSegment[];
}
