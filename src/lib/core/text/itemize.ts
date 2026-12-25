// Itemization (docs section 11.2, TEXT-001): split text into script runs and
// inline math boxes. Math segments become atomic LTR isolate placeholders in
// the bidi input string.

import type { TextSegment } from './types.ts';
export type { TextSegment };

export type Script = 'arab' | 'latn';

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_RE = /[A-Za-z\u00C0-\u024F]/;

export function detectScript(text: string): Script {
	if (ARABIC_RE.test(text)) return 'arab';
	if (LATIN_RE.test(text)) return 'latn';
	return 'latn';
}

/** Script of one code point; null means common (inherits neighbor). */
export function charScript(codePoint: number): Script | null {
	const ch = String.fromCodePoint(codePoint);
	if (ARABIC_RE.test(ch)) return 'arab';
	if (LATIN_RE.test(ch)) return 'latn';
	return null;
}

export interface ScriptRun {
	text: string;
	start: number;
	end: number;
	script: Script;
}

/** Split a logical text run into script runs. Common characters inherit the previous strong script. */
export function itemizeScripts(text: string, fallback: Script = 'latn'): ScriptRun[] {
	const runs: ScriptRun[] = [];
	let current: Script = fallback;
	let start = 0;
	let currentScript: Script | null = null;

	const push = (end: number, script: Script): void => {
		if (end > start) runs.push({ text: text.slice(start, end), start, end, script });
	};

	let index = 0;
	for (const ch of text) {
		const cp = ch.codePointAt(0) ?? 0;
		const strong = charScript(cp);
		const script = strong ?? current;
		if (strong !== null) current = strong;
		if (currentScript === null) {
			currentScript = script;
		} else if (script !== currentScript) {
			push(index, currentScript);
			start = index;
			currentScript = script;
		}
		index += ch.length;
	}
	if (currentScript !== null) push(index, currentScript);
	if (runs.length === 0) runs.push({ text, start: 0, end: text.length, script: fallback });
	return runs;
}

export const MATH_OPEN = '\u2066';
export const MATH_PLACEHOLDER = '\uFFFC';
export const MATH_CLOSE = '\u2069';

export interface PreparedParagraph {
	/** Bidi input text with math segments replaced by LTR isolates. */
	bidiText: string;
	/** Map from bidi input index to logical source index (for clusters). */
	toSource: number[];
	/** Math boxes keyed by placeholder index in bidiText. */
	mathAt: Map<number, { tex: string; display: boolean; key: string; width: number }>;
	/** Logical source text of this paragraph (without math placeholders). */
	sourceText: string;
}

/** Split natural text with `\(...\)` inline math into segments. */
export function parseInlineMath(text: string): TextSegment[] {
	const out: TextSegment[] = [];
	const re = /\\\(([\s\S]*?)\\\)/g;
	let last = 0;
	for (const match of text.matchAll(re)) {
		const at = match.index ?? 0;
		if (at > last) out.push({ kind: 'text', text: text.slice(last, at) });
		out.push({ kind: 'math', source: { tex: match[1] ?? '' } });
		last = at + match[0].length;
	}
	if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
	return out;
}

export function buildSegments(input: { text: string; segments?: TextSegment[] }): TextSegment[] {
	if (input.segments !== undefined && input.segments.length > 0) {
		const hasText = input.segments.some((segment) => segment.kind === 'text');
		if (hasText) return input.segments;
	}
	return parseInlineMath(input.text);
}

/** Rough width estimate for an inline math box in em units (the math engine replaces it in Phase 4). */
export function estimateMathWidth(tex: string): number {
	const clean = tex.replace(/\\[a-zA-Z]+/g, 'x').replace(/\s+/g, '');
	return Math.max(0.8, clean.length * 0.55);
}

/** Prepare one paragraph (no newlines) for bidi and shaping. */
export function prepareParagraph(segments: readonly TextSegment[]): PreparedParagraph {
	let bidiText = '';
	let sourceText = '';
	const toSource: number[] = [];
	const mathAt = new Map<number, { tex: string; display: boolean; key: string; width: number }>();

	for (const segment of segments) {
		if (segment.kind === 'text') {
			for (const ch of segment.text) {
				const srcIndex = sourceText.length;
				for (let k = 0; k < ch.length; k++) toSource.push(srcIndex + k);
				bidiText += ch;
				sourceText += ch;
			}
		} else {
			const tex = segment.source.tex;
			const display = segment.source.display === true;
			const key = `math:${tex}`;
			const width = estimateMathWidth(tex);
			const placeholder = sourceText.length;
			for (let k = 0; k < 3; k++) toSource.push(placeholder);
			mathAt.set(bidiText.length + 1, { tex, display, key, width });
			bidiText += MATH_OPEN + MATH_PLACEHOLDER + MATH_CLOSE;
			sourceText += MATH_PLACEHOLDER;
		}
	}
	return { bidiText, toSource, mathAt, sourceText };
}
