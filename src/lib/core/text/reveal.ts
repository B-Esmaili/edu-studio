// Text reveal with prefix re-shaping (docs section 11.9, TEXT-008).
//
// Reveal works on logical units (words or grapheme clusters), never UTF-16
// code units. The visible text is a logical prefix. When a line is cut inside
// a word, its visible prefix is shaped again with HarfBuzz so joining forms
// stay correct (for example the last Persian letter takes its final form).
// Hidden text keeps its space because lines and positions come from the full
// layout. Prefix layouts are cached in a bounded LRU keyed by content.

import type {
	FontProvider,
	LaidOutLine,
	TextDirection,
	TextLayoutData,
	TextLayoutInput,
	TextUnit
} from './types.ts';
import { LAYOUT_VERSION, layoutText } from './layout.ts';
import { LayoutCache, layoutTextCached } from './cache.ts';

/** Default prefix layout cache size (1 MB of estimated layout bytes). */
export const REVEAL_CACHE_BYTES = 1024 * 1024;

const defaultRevealCache = new LayoutCache(REVEAL_CACHE_BYTES);

export interface RevealLine {
	/** Index of the line in the full layout. */
	lineIndex: number;
	/** Full laid-out line (used when the line is fully visible). */
	line: LaidOutLine;
	/** Re-shaped prefix layout for a line cut by the reveal boundary, else null. */
	prefix: TextLayoutData | null;
}

/**
 * Reveal cutoff in logical source index: glyphs with `cluster >= cutoff` are
 * hidden. Uses word units by default, grapheme clusters when requested.
 */
export function revealCutoff(
	layout: TextLayoutData,
	reveal: number,
	unitKind: 'word' | 'grapheme' = 'word'
): number {
	const units: readonly TextUnit[] = unitKind === 'grapheme' ? layout.graphemeUnits : layout.units;
	if (units.length === 0) return 0;
	const clamped = Math.max(0, Math.min(1, reveal));
	const count = Math.floor(clamped * units.length + 1e-9);
	if (count <= 0) return units[0]!.start;
	const last = units[Math.min(count, units.length) - 1]!;
	return last.end;
}

/**
 * Prepare reveal lines for a layout: fully hidden lines are omitted, fully
 * visible lines keep their glyphs, and a line cut inside a word gets a
 * re-shaped prefix layout anchored at the line's logical start edge.
 *
 * `input` is the layout input used for the full layout. Prefix input keeps the
 * same typography (family, weight, lang, dir) but turns wrapping off, so the
 * prefix is one line shaped with the correct joining forms.
 */
export function revealLineLayouts(
	provider: FontProvider,
	input: TextLayoutInput,
	layout: TextLayoutData,
	cutoff: number,
	cache: LayoutCache = defaultRevealCache
): RevealLine[] {
	const out: RevealLine[] = [];
	if (!Number.isFinite(cutoff)) {
		layout.lines.forEach((line, lineIndex) => out.push({ lineIndex, line: line, prefix: null }));
		return out;
	}
	const source = layout.sourceText ?? input.text;
	for (let lineIndex = 0; lineIndex < layout.lines.length; lineIndex++) {
		const line = layout.lines[lineIndex]!;
		if (line.logicalStart >= cutoff) continue;
		if (line.logicalEnd <= cutoff) {
			out.push({ lineIndex, line, prefix: null });
			continue;
		}
		const text = source.slice(line.logicalStart, Math.min(cutoff, source.length));
		if (text.length === 0) continue;
		const prefixInput: TextLayoutInput = {
			text,
			lang: input.lang,
			dir: line.dir as TextDirection,
			typography: {
				...(input.typography ?? {}),
				align: 'start',
				wrap: false,
				maxWidth: undefined
			}
		};
		const prefix = layoutTextCached(cache, provider, prefixInput, LAYOUT_VERSION);
		out.push({ lineIndex, line, prefix });
	}
	return out;
}

/** Non-cached prefix layout (useful for tests and one-off calls). */
export function layoutRevealPrefix(
	provider: FontProvider,
	input: TextLayoutInput,
	layout: TextLayoutData,
	cutoff: number
): TextLayoutData[] {
	const source = layout.sourceText ?? input.text;
	const result: TextLayoutData[] = [];
	for (const line of layout.lines) {
		if (line.logicalStart >= cutoff) continue;
		if (line.logicalEnd <= cutoff) continue;
		const text = source.slice(line.logicalStart, Math.min(cutoff, source.length));
		if (text.length === 0) continue;
		result.push(
			layoutText(provider, {
				text,
				lang: input.lang,
				dir: line.dir,
				typography: { ...(input.typography ?? {}), align: 'start', wrap: false, maxWidth: undefined }
			})
		);
	}
	return result;
}

/** Drop cached prefix layouts (used by tests after font or layout changes). */
export function clearRevealCache(): void {
	defaultRevealCache.clear();
}

export { defaultRevealCache };
