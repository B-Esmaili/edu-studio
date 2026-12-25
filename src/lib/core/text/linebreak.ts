// Line break opportunities (TEXT-004, docs section 11.6).
// A tested subset of UAX #14 for English and Persian:
// - breaks come after a run of spaces (U+0020, U+0009) or after a clause
//   punctuation mark (، ؛ ؟ ! ? …)
// - no break before a space, before closing punctuation, inside a word,
//   after an opening punctuation, at a ZWNJ / ZWJ, or inside non-breaking
//   spaces (NBSP, NNBSP, U+2007, word joiner)
// - no break at a period/comma/colon followed by a digit (3.14, 1,000, 1:2)
// - a newline (LF or CRLF) is a hard break: a line must end there
// The algorithm stays behind this one module so it can be replaced by the
// `linebreak` package if the fixture list needs full UAX #14.

export const LINEBREAK_VERSION = '1';

export interface BreakOpportunity {
	/** Logical index where the next line starts. */
	index: number;
	/** True after a newline: the line must end before it. */
	hard: boolean;
}

/** Closing punctuation never starts a line. */
const CLOSING_PUNCTUATION = new Set([
	'.',
	',',
	';',
	':',
	'!',
	'?',
	')',
	']',
	'}',
	'»',
	'”',
	'’',
	'،',
	'؛',
	'؟',
	'…'
]);

/** Opening punctuation never ends a line. */
const OPENING_PUNCTUATION = new Set(['(', '[', '{', '«', '“', '‘']);

/** Clause punctuation allows a break after it when no space follows. */
const CLAUSE_PUNCTUATION = new Set(['،', '؛', '؟', '!', '?', '…']);

function isBreakableSpace(code: number): boolean {
	return code === 0x20 || code === 0x09;
}

function isDigit(code: number): boolean {
	return (
		(code >= 0x30 && code <= 0x39) || // 0-9
		(code >= 0x06f0 && code <= 0x06f9) || // Persian digits
		(code >= 0x0660 && code <= 0x0669) // Arabic-Indic digits
	);
}

/**
 * Break opportunities in logical text, sorted by index. Each entry marks the
 * start of a possible (or required) next line. Index 0 and the end of the
 * text are never listed.
 */
export function findBreakOpportunities(text: string): BreakOpportunity[] {
	const breaks: BreakOpportunity[] = [];
	let i = 0;
	while (i < text.length) {
		const code = text.charCodeAt(i);

		if (code === 0x0a) {
			// LF (or the LF of a CRLF pair): hard break after it.
			const index = i + 1;
			if (index < text.length) breaks.push({ index, hard: true });
			i += 1;
			continue;
		}
		if (code === 0x0d) {
			// A lone CR is also a hard break; CRLF is handled at the LF.
			if (text.charCodeAt(i + 1) === 0x0a) {
				i += 1;
				continue;
			}
			const index = i + 1;
			if (index < text.length) breaks.push({ index, hard: true });
			i += 1;
			continue;
		}

		if (isBreakableSpace(code)) {
			let j = i;
			while (j < text.length && isBreakableSpace(text.charCodeAt(j))) j += 1;
			const previous = i > 0 ? text[i - 1]! : '';
			const next = j < text.length ? text[j]! : '';
			const nextCode = j < text.length ? text.charCodeAt(j) : -1;
			const blocked =
				next === '' ||
				nextCode === 0x0a ||
				nextCode === 0x0d ||
				CLOSING_PUNCTUATION.has(next) ||
				OPENING_PUNCTUATION.has(previous);
			if (!blocked) breaks.push({ index: j, hard: false });
			i = j;
			continue;
		}

		const ch = text[i]!;
		if (CLAUSE_PUNCTUATION.has(ch)) {
			const nextCode = i + 1 < text.length ? text.charCodeAt(i + 1) : -1;
			const next = i + 1 < text.length ? text[i + 1]! : '';
			if (
				next !== '' &&
				!isBreakableSpace(nextCode) &&
				!isDigit(nextCode) &&
				!CLOSING_PUNCTUATION.has(next)
			) {
				breaks.push({ index: i + 1, hard: false });
			}
		}
		i += 1;
	}

	// Defensive dedupe (rules above should not produce duplicates).
	const out: BreakOpportunity[] = [];
	for (const entry of breaks) {
		const last = out[out.length - 1];
		if (last && last.index === entry.index) {
			if (entry.hard) last.hard = true;
			continue;
		}
		out.push(entry);
	}
	return out;
}
