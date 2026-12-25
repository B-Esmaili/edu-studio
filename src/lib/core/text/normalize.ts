// Text normalization rules (docs sections 11.5 and 12.4, TEXT-003).
// Never NFKC. Never strip ZWNJ, diacritics or Persian letters.

const ARABIC_YEH = '\u064A';
const PERSIAN_YEH = '\u06CC';
const ARABIC_KAF = '\u0643';
const PERSIAN_KAF = '\u06A9';

export function isPersianLocale(lang: string): boolean {
	return lang.trim().toLowerCase().split('-')[0] === 'fa';
}

/**
 * Normalize text for shaping and layout. For Persian content, Arabic yeh and
 * kaf become Persian yeh and kaf. All other characters stay exactly as-is.
 */
export function normalizeText(text: string, lang: string): string {
	if (text.length === 0) return text;
	if (!isPersianLocale(lang)) return text;
	let out = '';
	let changed = false;
	for (const ch of text) {
		let next = ch;
		if (ch === ARABIC_YEH) next = PERSIAN_YEH;
		else if (ch === ARABIC_KAF) next = PERSIAN_KAF;
		if (next !== ch) changed = true;
		out += next;
	}
	return changed ? out : text;
}

/** Characters that must not be reported as missing glyphs. */
export function isIgnorableChar(codePoint: number): boolean {
	if (codePoint === 0x20 || codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d) return true;
	// ZWNJ, ZWJ, LRM, RLM, BOM, isolates, object replacement, soft hyphen.
	if (
		codePoint === 0x200c ||
		codePoint === 0x200d ||
		codePoint === 0x200e ||
		codePoint === 0x200f ||
		codePoint === 0xfeff ||
		codePoint === 0xfffc ||
		codePoint === 0x00ad
	) {
		return true;
	}
	if (codePoint >= 0x2066 && codePoint <= 0x2069) return true;
	if (codePoint >= 0x202a && codePoint <= 0x202e) return true;
	return false;
}
