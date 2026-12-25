// Line breaking rules (docs section 11.6, TEXT-004). Break after spaces and
// allowed punctuation. Never break at ZWNJ, before a space or before closing
// punctuation. Math isolates are atomic.

const ALLOWED_AFTER = new Set([' ', '\u060C', '\u061B', '\u061F', ',', '.', ';', ':', '!', '?', '\u0660']);
const NO_BREAK_BEFORE = new Set(['\u060C', '\u061B', '\u061F', ',', '.', ';', ':', '!', '?', ')', ']', '}', '\u00BB']);
const ISOLATE_OPEN = '\u2066';
const ISOLATE_CLOSE = '\u2069';
const ZWNJ = '\u200C';
const PERSIAN_QA_MARK = '\u061F';

/** Break opportunities in the bidi input string: positions where a line may end (exclusive). */
export function breakOpportunities(text: string): number[] {
	const out: number[] = [];
	let isolateDepth = 0;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i] ?? '';
		if (ch === ISOLATE_OPEN) {
			isolateDepth++;
			continue;
		}
		if (ch === ISOLATE_CLOSE) {
			isolateDepth = Math.max(0, isolateDepth - 1);
			if (isolateDepth === 0) out.push(i + 1);
			continue;
		}
		if (isolateDepth > 0) continue;
		const next = text[i + 1];
		if (next === undefined) continue;
		if (ch === PERSIAN_QA_MARK) {
			out.push(i + 1);
			continue;
		}
		if (!ALLOWED_AFTER.has(ch)) continue;
		if (next === ' ' || next === ZWNJ) continue;
		if (NO_BREAK_BEFORE.has(next)) continue;
		if (ch === ZWNJ) continue;
		out.push(i + 1);
	}
	return out;
}

export interface WrappedLine {
	/** Slice of the bidi input text. */
	start: number;
	end: number;
}

export interface WrapResult {
	lines: WrappedLine[];
	overflow: boolean;
	overflowWidth: number;
}

/**
 * Greedy wrap of one paragraph (no newlines). `measure` returns the shaped
 * width of a slice in em units.
 */
export function wrapParagraph(
	text: string,
	maxWidthEm: number,
	measure: (slice: string) => number
): WrapResult {
	if (text.length === 0) return { lines: [{ start: 0, end: 0 }], overflow: false, overflowWidth: 0 };
	if (!(maxWidthEm > 0)) return { lines: [{ start: 0, end: text.length }], overflow: false, overflowWidth: 0 };

	const breaks = breakOpportunities(text);
	const lines: WrappedLine[] = [];
	let start = 0;
	let overflow = false;
	let overflowWidth = 0;

	// Candidate end points: each break, plus the paragraph end.
	const ends = [...breaks, text.length];
	let lastFittingEnd: number | null = null;
	let firstCandidate = true;

	while (start < text.length) {
		// Skip leading spaces on a new line (kept inside the slice for shaping clusters).
		lastFittingEnd = null;
		firstCandidate = true;
		for (const rawEnd of ends) {
			if (rawEnd <= start) continue;
			const end = rawEnd > text.length ? text.length : rawEnd;
			const slice = text.slice(start, end);
			const width = measure(slice);
			if (width <= maxWidthEm) {
				lastFittingEnd = end;
				firstCandidate = false;
				if (end >= text.length) break;
			} else {
				if (firstCandidate) {
					overflow = true;
					overflowWidth = Math.max(overflowWidth, width);
					lastFittingEnd = end;
				}
				break;
			}
		}
		if (lastFittingEnd === null) break;
		lines.push({ start, end: lastFittingEnd });
		start = lastFittingEnd;
	}
	if (lines.length === 0) lines.push({ start: 0, end: text.length });
	return { lines, overflow, overflowWidth };
}
