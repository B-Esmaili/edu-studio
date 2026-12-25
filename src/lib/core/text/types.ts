// Text layout types (docs section 11.3). All lengths are in em units
// (1 em = the font size), so one layout result serves every render size.

export type TextDirection = 'ltr' | 'rtl';
export type TextScript = 'arab' | 'latn';
export type TextAlign = 'start' | 'center' | 'end';
export type TextUnitKind = 'word' | 'grapheme';

export interface TextSegmentText {
	kind: 'text';
	text: string;
}

export interface TextSegmentMath {
	kind: 'math';
	source: { tex: string; display?: boolean; fallback?: string };
}

export type LayoutSegment = TextSegmentText | TextSegmentMath;

export interface GlyphPosition {
	gid: number;
	/** Pen position plus HarfBuzz offset, in em units. */
	x: number;
	y: number;
	advance: number;
	/** UTF-16 index into the normalized logical text. */
	cluster: number;
}

export interface GlyphRun {
	fontId: string;
	direction: TextDirection;
	level: number;
	fontSize: number;
	glyphs: GlyphPosition[];
	width: number;
	/** Logical text of this run (not mirrored). */
	text: string;
	/** UTF-16 range in the normalized logical text. */
	start: number;
	end: number;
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
	/** Runs in visual order (left to right). */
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

export interface MissingGlyph {
	char: string;
	codePoint: number;
	index: number;
	fontId: string;
}

export interface TextUnit {
	kind: TextUnitKind;
	start: number;
	end: number;
}

/** A line whose first token is wider than the wrap width (TEXT-004). */
export interface TextOverflow {
	/** Index of the overflowing line in `lines`. */
	line: number;
	/** UTF-16 range of the overflowing content in the logical text. */
	start: number;
	end: number;
	text: string;
	/** Measured width in em units. */
	width: number;
	/** Wrap width in em units. */
	maxWidth: number;
}

export interface TextLayoutData {
	lines: LaidOutLine[];
	width: number;
	height: number;
	missing: MissingGlyph[];
	/** Unbreakable content wider than the wrap width. Empty when nothing overflows. */
	overflows: TextOverflow[];
	units: TextUnit[];
	version: string;
}

export interface LayoutTextOptions {
	/** Content language, e.g. "fa" or "fa-IR". Default "en". */
	lang?: string;
	/** Explicit base direction. "auto" or absent uses the language. */
	dir?: 'auto' | TextDirection;
	/** Font registry id. Default "vazirmatn". */
	fontId?: string;
	weight?: number;
	/** Logical alignment, applied per line against the base direction. Default "start". */
	align?: TextAlign;
	/** Wrap width in em units (typography.maxWidth / typography.size). */
	maxWidth?: number;
	/** Wrap lines to maxWidth. Default true when maxWidth is set. */
	wrap?: boolean;
	/** Line step multiplier in em units. Default 1.5. */
	lineHeight?: number;
	/** Mixed content segments. When absent, the whole text is one text segment. */
	segments?: readonly LayoutSegment[];
}
