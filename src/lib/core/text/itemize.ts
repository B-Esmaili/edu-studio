// Text itemization and input normalization (docs sections 11.2, 11.5, 12.4).
// Itemization splits a text into script runs; bidi runs come from bidi.ts.

import type { TextDirection, TextScript } from './types.ts';

export const DEFAULT_LOCALE = 'en';

const RTL_LANGUAGES = new Set(['fa', 'ar', 'he', 'ur', 'ps', 'yi', 'sd', 'ug', 'dv', 'ku', 'ckb']);

const ARABIC_RANGES: readonly [number, number][] = [
	[0x0600, 0x06ff],
	[0x0750, 0x077f],
	[0x08a0, 0x08ff],
	[0xfb50, 0xfdff],
	[0xfe70, 0xfeff]
];

function baseLanguage(lang: string): string {
	return (lang.trim().toLowerCase().split(/[-_]/)[0] ?? '').trim();
}

/** Base direction of a language tag. Unknown languages default to "ltr" (section 6.3). */
export function baseDirection(lang: string): TextDirection {
	return RTL_LANGUAGES.has(baseLanguage(lang)) ? 'rtl' : 'ltr';
}

/**
 * Persian normalization for `lang: "fa"` (section 12.4): Arabic yeh (U+064A)
 * and kaf (U+0643) become Persian yeh (U+06CC) and kaf (U+06A9). ZWNJ,
 * diacritics and all other characters stay unchanged. Never NFKC.
 */
export function normalizeText(text: string, lang: string): string {
	if (baseLanguage(lang) !== 'fa') return text;
	return text.replace(/\u064A/g, '\u06CC').replace(/\u0643/g, '\u06A9');
}

function inArabicRanges(cp: number): boolean {
	return ARABIC_RANGES.some(([start, end]) => cp >= start && cp <= end);
}

/** Strong script of a code point, or null for common/neutral characters. */
export function strongScript(cp: number): TextScript | null {
	if (inArabicRanges(cp)) return 'arab';
	if ((cp >= 0x0041 && cp <= 0x005a) || (cp >= 0x0061 && cp <= 0x007a)) return 'latn';
	if ((cp >= 0x00c0 && cp <= 0x024f) || (cp >= 0x1e00 && cp <= 0x1eff)) return 'latn';
	return null;
}

/**
 * Resolve one script per UTF-16 unit. Strong characters set the script; common
 * characters (spaces, digits, punctuation, ZWNJ) inherit the previous strong
 * script. Before the first strong character the default follows the direction.
 */
export function resolveScripts(text: string, dir: TextDirection): TextScript[] {
	const scripts: TextScript[] = new Array(text.length);
	const fallback: TextScript = dir === 'rtl' ? 'arab' : 'latn';
	let previous: TextScript | null = null;
	let i = 0;
	while (i < text.length) {
		const cp = text.codePointAt(i)!;
		const size = cp > 0xffff ? 2 : 1;
		const strong = strongScript(cp);
		if (strong) previous = strong;
		const script = previous ?? fallback;
		for (let k = 0; k < size && i + k < text.length; k++) scripts[i + k] = script;
		i += size;
	}
	return scripts;
}

export interface ScriptPiece {
	start: number;
	end: number;
	script: TextScript;
}

/**
 * Split a run of text into pieces with the same script. Offsets are relative
 * to the start of `text`.
 */
export function splitByScript(text: string, dir: TextDirection): ScriptPiece[] {
	if (!text) return [];
	const scripts = resolveScripts(text, dir);
	const pieces: ScriptPiece[] = [];
	let start = 0;
	while (start < text.length) {
		const script = scripts[start]!;
		let end = start + 1;
		while (end < text.length && scripts[end] === script) end++;
		pieces.push({ start, end, script });
		start = end;
	}
	return pieces;
}
