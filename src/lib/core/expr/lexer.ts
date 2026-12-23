// Tokenizer for the scene expression language (docs section 6.4, EXPR-001).
// No eval or Function constructor is used anywhere in core/expr.

export type TokenKind = 'number' | 'string' | 'identifier' | 'punct' | 'eof';

export interface Token {
	kind: TokenKind;
	/** Decoded value for strings; source text for every other kind. */
	value: string;
	start: number;
	end: number;
}

export interface LexError {
	/** 1-based column in the expression source. */
	position: number;
	detail: string;
}

export type LexResult = { tokens: Token[]; error: null } | { tokens: null; error: LexError };

const NUMBER_RE = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*/;
const TWO_CHAR_OPERATORS = ['<=', '>=', '==', '!=', '&&', '||'];
const ONE_CHAR_PUNCT = '+-*/%^<>!?:,()[]';

const SIMPLE_ESCAPES: Record<string, string> = {
	n: '\n',
	r: '\r',
	t: '\t',
	'\\': '\\',
	'"': '"',
	"'": "'"
};

export function tokenize(source: string): LexResult {
	const tokens: Token[] = [];
	let i = 0;

	const fail = (offset: number, detail: string): LexResult => ({
		tokens: null,
		error: { position: offset + 1, detail }
	});

	while (i < source.length) {
		const ch = source[i]!;

		// Whitespace
		if (/\s/.test(ch)) {
			i++;
			continue;
		}

		// String literal
		if (ch === '"' || ch === "'") {
			const start = i;
			const quote = ch;
			let value = '';
			i++;
			let closed = false;
			while (i < source.length) {
				const c = source[i]!;
				if (c === quote) {
					i++;
					closed = true;
					break;
				}
				if (c === '\\') {
					const escaped = source[i + 1];
					if (escaped === undefined) return fail(start, 'Unterminated string literal.');
					const decoded = SIMPLE_ESCAPES[escaped];
					if (decoded === undefined) return fail(i, `Unknown escape sequence "\\${escaped}".`);
					value += decoded;
					i += 2;
					continue;
				}
				value += c;
				i++;
			}
			if (!closed) return fail(start, 'Unterminated string literal.');
			tokens.push({ kind: 'string', value, start, end: i });
			continue;
		}

		// Number literal
		const numberMatch = NUMBER_RE.exec(source.slice(i));
		if (numberMatch) {
			const text = numberMatch[0];
			const start = i;
			i += text.length;
			if (!Number.isFinite(Number(text))) return fail(start, 'Number literal is not finite.');
			tokens.push({ kind: 'number', value: text, start, end: i });
			continue;
		}

		// Identifier or keyword
		const identifierMatch = IDENTIFIER_RE.exec(source.slice(i));
		if (identifierMatch) {
			const text = identifierMatch[0];
			const start = i;
			i += text.length;
			tokens.push({ kind: 'identifier', value: text, start, end: i });
			continue;
		}

		// Two-character operators
		const two = source.slice(i, i + 2);
		if (TWO_CHAR_OPERATORS.includes(two)) {
			tokens.push({ kind: 'punct', value: two, start: i, end: i + 2 });
			i += 2;
			continue;
		}

		// Single-character operators and punctuation
		if (ONE_CHAR_PUNCT.includes(ch) || ch === '.') {
			tokens.push({ kind: 'punct', value: ch, start: i, end: i + 1 });
			i++;
			continue;
		}

		return fail(i, `Unexpected character "${ch}".`);
	}

	tokens.push({ kind: 'eof', value: '', start: source.length, end: source.length });
	return { tokens, error: null };
}
