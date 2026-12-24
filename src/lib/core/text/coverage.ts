// Glyph coverage and missing-glyph diagnostics (TEXT-003, section 11.5).
// Scene text is strict by default; `strictGlyphs: false` downgrades to a warning.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import type { MissingGlyph, TextUnit, TextUnitKind } from './types.ts';
import type { LoadedFont } from './fonts/provider.ts';

function isVariationSelector(cp: number): boolean {
	return (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef);
}

/** Whitespace and invisible formatting characters never need a glyph. */
function isIgnorable(cp: number): boolean {
	if (cp <= 0x20) return true;
	if (cp >= 0x7f && cp <= 0x9f) return true;
	if (cp === 0x00ad || cp === 0x034f || cp === 0x061c || cp === 0xfeff) return true;
	if (cp >= 0x200b && cp <= 0x200f) return true;
	if (cp >= 0x202a && cp <= 0x202e) return true;
	if (cp >= 0x2060 && cp <= 0x2069) return true;
	return false;
}

/** Check that the font has a glyph for every visible character of `text`. */
export function checkGlyphCoverage(font: LoadedFont, text: string): MissingGlyph[] {
	const missing: MissingGlyph[] = [];
	let i = 0;
	while (i < text.length) {
		const cp = text.codePointAt(i)!;
		const size = cp > 0xffff ? 2 : 1;
		if (!isIgnorable(cp) && !isVariationSelector(cp)) {
			const gid = font.font.nominalGlyph(cp);
			if (gid === undefined || gid === 0) {
				missing.push({
					char: String.fromCodePoint(cp),
					codePoint: cp,
					index: i,
					fontId: font.id
				});
			}
		}
		i += size;
	}
	return missing;
}

export interface GlyphDiagnosticOptions {
	path?: string;
	nodeId?: string;
	/** Default true: a missing glyph is an error. False downgrades to a warning. */
	strictGlyphs?: boolean;
}

export function glyphDiagnostics(
	missing: readonly MissingGlyph[],
	options: GlyphDiagnosticOptions = {}
): Diagnostic[] {
	const severity = options.strictGlyphs === false ? 'warning' : undefined;
	return missing.map((entry) =>
		createDiagnostic('TEXT_GLYPH_MISSING', {
			...(severity !== undefined ? { severity } : {}),
			params: { font: entry.fontId, char: entry.char, index: entry.index },
			...(options.path !== undefined ? { path: options.path } : {}),
			...(options.nodeId !== undefined ? { nodeId: options.nodeId } : {})
		})
	);
}

interface SegmenterLike {
	segment(input: string): Iterable<{ segment: string; index: number }>;
}

type SegmenterCtor = new (
	locale?: string,
	options?: { granularity: 'grapheme' | 'word' }
) => SegmenterLike;

/**
 * Reveal units in logical order (section 11.9). Words are tokens separated by
 * whitespace; ZWNJ stays inside a word. Graphemes use Intl.Segmenter with a
 * code-point fallback.
 */
export function computeUnits(text: string, kind: TextUnitKind = 'word'): TextUnit[] {
	const units: TextUnit[] = [];
	if (!text) return units;

	if (kind === 'word') {
		for (const match of text.matchAll(/\S+/gu)) {
			const start = match.index ?? 0;
			units.push({ kind: 'word', start, end: start + match[0].length });
		}
		return units;
	}

	const Ctor = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
	if (Ctor) {
		const segmenter = new Ctor(undefined, { granularity: 'grapheme' });
		for (const part of segmenter.segment(text)) {
			units.push({ kind: 'grapheme', start: part.index, end: part.index + part.segment.length });
		}
		return units;
	}

	let i = 0;
	while (i < text.length) {
		const cp = text.codePointAt(i)!;
		const size = cp > 0xffff ? 2 : 1;
		units.push({ kind: 'grapheme', start: i, end: i + size });
		i += size;
	}
	return units;
}
