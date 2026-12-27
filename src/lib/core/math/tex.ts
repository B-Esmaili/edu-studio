// Own math typesetter (MATH-001 option C, ADR-016). Parses a TeX subset and
// emits MathLayout: glyph runs shaped through the text engine, rules for
// fraction and radical bars, named parts for animation and a linear fallback
// for sources the subset does not cover.

import type { MathSource } from '../ir/types.ts';
import type { Diagnostic } from '../ir/diagnostics.ts';
import { createDiagnostic } from '../ir/diagnostics.ts';
import type { FontProvider } from '../text/types.ts';
import { layoutText } from '../text/layout.ts';
import type { MathItem, MathLayout, MathLayoutResult, MathPartBox } from './types.ts';

export const MATH_LAYOUT_VERSION = 'math-own-1';

export interface MathLayoutOptions {
	fontFamily?: string;
	weight?: number;
	/** Content language for `\text{...}` and fallback text. */
	lang?: string;
}

type AtomKind = 'ord' | 'bin' | 'rel' | 'punct' | 'open' | 'close';

interface MBox {
	width: number;
	height: number;
	depth: number;
	items: MathItem[];
	parts: Record<string, MathPartBox>;
	kind: AtomKind;
}

function emptyBox(kind: AtomKind = 'ord'): MBox {
	return { width: 0, height: 0, depth: 0, items: [], parts: {}, kind };
}

const SYMBOLS: Record<string, string> = {
	alpha: 'α',
	beta: 'β',
	gamma: 'γ',
	delta: 'δ',
	epsilon: 'ε',
	zeta: 'ζ',
	eta: 'η',
	theta: 'θ',
	iota: 'ι',
	kappa: 'κ',
	lambda: 'λ',
	mu: 'μ',
	nu: 'ν',
	xi: 'ξ',
	pi: 'π',
	rho: 'ρ',
	sigma: 'σ',
	tau: 'τ',
	phi: 'φ',
	chi: 'χ',
	psi: 'ψ',
	omega: 'ω',
	Gamma: 'Γ',
	Delta: 'Δ',
	Theta: 'Θ',
	Lambda: 'Λ',
	Pi: 'Π',
	Sigma: 'Σ',
	Phi: 'Φ',
	Psi: 'Ψ',
	Omega: 'Ω',
	pm: '±',
	mp: '∓',
	times: '×',
	cdot: '·',
	div: '÷',
	le: '≤',
	leq: '≤',
	ge: '≥',
	geq: '≥',
	ne: '≠',
	neq: '≠',
	approx: '≈',
	equiv: '≡',
	infty: '∞',
	to: '→',
	rightarrow: '→',
	Rightarrow: '⇒',
	sum: '∑',
	prod: '∏',
	int: '∫',
	in: '∈',
	notin: '∉',
	subset: '⊂',
	subseteq: '⊆',
	cup: '∪',
	cap: '∩',
	partial: '∂',
	nabla: '∇',
	angle: '∠',
	degree: '°',
	ldots: '…',
	dots: '…',
	prime: '′',
};

const ARABIC_RE = /[\u0600-\u06FF]/;

const BINARY_CHARS = new Set(['+', '-', '=', '<', '>', '±', '×', '·', '÷', '≤', '≥', '≠', '≈', '∈', '→']);
const RELATION_CHARS = new Set(['=', '<', '>', '≤', '≥', '≠', '≈', '≡', '∈', '∉', '⊂', '⊆', '→', '⇒']);

function shiftItems(items: readonly MathItem[], dx: number, dy: number, scale: number): MathItem[] {
	const out: MathItem[] = [];
	for (const item of items) {
		if (item.kind === 'glyphs') {
			out.push({
				...item,
				fontSize: item.fontSize * scale,
				x: item.x * scale + dx,
				y: item.y * scale + dy,
				glyphs: item.glyphs.map((glyph) => ({
					...glyph,
					x: glyph.x * scale,
					y: glyph.y * scale,
					advance: glyph.advance * scale
				}))
			});
		} else if (item.kind === 'rule') {
			out.push({
				...item,
				x: item.x * scale + dx,
				y: item.y * scale + dy,
				width: item.width * scale,
				height: item.height * scale
			});
		} else if (item.kind === 'path') {
			out.push({ ...item, x: item.x * scale + dx, y: item.y * scale + dy });
		} else {
			out.push({ ...item, x: item.x * scale + dx, y: item.y * scale + dy, items: shiftItems(item.items, 0, 0, scale) });
		}
	}
	return out;
}

function transformBox(box: MBox, dx: number, dy: number, scale: number): void {
	box.items = shiftItems(box.items, dx, dy, scale);
	box.width *= scale;
	box.height *= scale;
	box.depth *= scale;
	for (const part of Object.values(box.parts)) {
		part.x = part.x * scale + dx;
		part.y = part.y * scale + dy;
		part.width *= scale;
		part.height *= scale;
	}
}

function shapeText(provider: FontProvider | null, text: string, opts: MathLayoutOptions, dir?: 'ltr' | 'rtl'): MBox {
	const box = emptyBox();
	if (text.length === 0) return box;
	if (!provider) {
		box.width = Math.max(0.4, text.length * 0.55);
		box.height = 0.7;
		box.depth = 0.2;
		return box;
	}
	const lang = ARABIC_RE.test(text) ? 'fa' : (opts.lang ?? 'en');
	const layout = layoutText(provider, {
		text,
		lang,
		dir: dir ?? (ARABIC_RE.test(text) ? 'auto' : 'ltr'),
		typography: {
			size: 1,
			weight: opts.weight ?? 400,
			fontFamily: opts.fontFamily ?? 'Vazirmatn',
			lang,
			dir: dir ?? (ARABIC_RE.test(text) ? 'auto' : 'ltr')
		}
	});
	const line = layout.lines[0];
	if (!line) return box;
	for (const run of line.runs) {
		if (run.glyphs.length === 0) continue;
		box.items.push({
			kind: 'glyphs',
			fontId: run.fontId,
			fontSize: 1,
			glyphs: run.glyphs.map((glyph) => ({ ...glyph })),
			x: 0,
			y: 0
		});
	}
	box.width = line.width;
	box.height = line.ascent > 0 ? line.ascent : 0.7;
	box.depth = line.descent > 0 ? line.descent : 0.2;
	return box;
}

function linearFromTex(tex: string): string {
	let out = '';
	let i = 0;
	const readGroup = (): string => {
		while (i < tex.length && tex[i] === ' ') i++;
		if (tex[i] !== '{') return '';
		let depth = 0;
		const start = i + 1;
		while (i < tex.length) {
			if (tex[i] === '{') depth++;
			else if (tex[i] === '}') {
				depth--;
				if (depth === 0) {
					const inner = tex.slice(start, i);
					i++;
					return linearFromTex(inner);
				}
			}
			i++;
		}
		return linearFromTex(tex.slice(start));
	};
	while (i < tex.length) {
		const ch = tex[i]!;
		if (ch === '\\') {
			const match = /^\\([a-zA-Z]+|.)/.exec(tex.slice(i));
			const name = match?.[1] ?? '';
			i += match?.[0].length ?? 1;
			if (name === 'frac') {
				const num = readGroup();
				const den = readGroup();
				out += `(${num})/(${den})`;
			} else if (name === 'sqrt') {
				out += `√(${readGroup()})`;
			} else if (name === 'text') {
				out += readGroup();
			} else if (SYMBOLS[name]) {
				out += SYMBOLS[name];
			} else if (name === 'left' || name === 'right') {
				// delimiter follows
			} else if (name === ',' || name === ';' || name === ' ' || name === 'quad') {
				out += ' ';
			}
			continue;
		}
		if (ch === '{' || ch === '}') {
			i++;
			continue;
		}
		out += ch;
		i++;
	}
	return out.trim();
}

class Parser {
	private index = 0;
	readonly issues: Diagnostic[] = [];

	constructor(
		private readonly tex: string,
		private readonly provider: FontProvider | null,
		private readonly opts: MathLayoutOptions
	) {}

	private eof(): boolean {
		return this.index >= this.tex.length;
	}

	private peek(): string {
		return this.tex[this.index] ?? '';
	}

	private skipSpaces(): void {
		while (!this.eof() && /\s/.test(this.peek())) this.index++;
	}

	private unsupported(construct: string): void {
		this.issues.push(
			createDiagnostic('MATH_UNSUPPORTED_CONSTRUCT', {
				params: { construct },
				hint: `The own math typesetter does not support ${construct}.`
			})
		);
	}

	private parseError(detail: string): void {
		this.issues.push(createDiagnostic('MATH_PARSE', { params: { detail } }));
	}

	parse(): MBox | null {
		const box = this.parseSequence(false);
		if (box === null) return null;
		this.skipSpaces();
		if (!this.eof()) {
			this.parseError(`unexpected "${this.peek()}" at ${this.index}`);
			return null;
		}
		return box;
	}

	private parseArg(): MBox {
		this.skipSpaces();
		if (this.peek() === '{') {
			this.index++;
			const inner = this.parseSequence(true);
			if (this.peek() === '}') this.index++;
			else this.parseError('missing "}"');
			return inner ?? emptyBox();
		}
		const atom = this.parseAtomBase();
		return atom ?? emptyBox();
	}

	private attachScript(base: MBox, sup: MBox | null, sub: MBox | null): MBox {
		const scale = 0.7;
		const supBox = sup ? { ...sup } : null;
		const subBox = sub ? { ...sub } : null;
		let box = base;
		if (supBox) transformBox(supBox, 0, 0, scale);
		if (subBox) transformBox(subBox, 0, 0, scale);
		const baseWidth = base.width;
		const out: MBox = {
			width: baseWidth,
			height: base.height,
			depth: base.depth,
			items: [...base.items],
			parts: { ...base.parts },
			kind: 'ord'
		};
		const scriptWidth = Math.max(supBox?.width ?? 0, subBox?.width ?? 0) + 0.04;
		out.width = baseWidth + scriptWidth;
		const supShift = Math.max(0.42, base.height - 0.32);
		const subShift = Math.max(0.2, base.depth + 0.16);
		if (supBox) {
			transformBox(supBox, baseWidth + 0.02, supShift, 1);
			out.items.push({ kind: 'group', x: 0, y: 0, part: 'sup:base', items: supBox.items });
			Object.assign(out.parts, prefixParts(supBox.parts, 'sup:'));
			out.height = Math.max(out.height, supShift + supBox.height);
			out.width = Math.max(out.width, baseWidth + 0.02 + supBox.width);
		}
		if (subBox) {
			transformBox(subBox, baseWidth + 0.02, -subShift, 1);
			out.items.push({ kind: 'group', x: 0, y: 0, part: 'sub:base', items: subBox.items });
			Object.assign(out.parts, prefixParts(subBox.parts, 'sub:'));
			out.depth = Math.max(out.depth, subShift + subBox.depth);
			out.width = Math.max(out.width, baseWidth + 0.02 + subBox.width);
		}
		if (supBox) out.parts['sup:base'] = { x: 0, y: supShift, width: baseWidth + 0.02 + supBox.width, height: supBox.height };
		if (subBox) out.parts['sub:base'] = { x: 0, y: -subShift - subBox.depth, width: baseWidth + 0.02 + subBox.width, height: subBox.height + subBox.depth };
		return out;
	}

	private parseSequence(stopAtBrace: boolean): MBox | null {
		const atoms: MBox[] = [];
		while (true) {
			this.skipSpaces();
			if (this.eof()) {
				if (stopAtBrace) this.parseError('missing "}"');
				break;
			}
			const ch = this.peek();
			if (ch === '}') {
				if (stopAtBrace) break;
				this.parseError('unexpected "}"');
				this.index++;
				return null;
			}
			if (ch === '^' || ch === '_') {
				let base = atoms.pop() ?? emptyBox();
				let sup: MBox | null = null;
				let sub: MBox | null = null;
				while (true) {
					this.skipSpaces();
					const op = this.peek();
					if (op !== '^' && op !== '_') break;
					this.index++;
					const arg = this.parseArg();
					if (op === '^') sup = sup ? combineBoxes([sup, arg], this) : arg;
					else sub = sub ? combineBoxes([sub, arg], this) : arg;
				}
				base = this.attachScript(base, sup, sub);
				atoms.push(base);
				continue;
			}
			const atom = this.parseAtomBase();
			if (atom === null) return null;
			if (atom.width > 0 || atom.items.length > 0 || atom.kind !== 'ord') atoms.push(atom);
		}
		return combineBoxes(atoms, this);
	}

	private parseAtomBase(): MBox | null {
		this.skipSpaces();
		if (this.eof()) return emptyBox();
		const ch = this.peek();
		if (ch === '{') {
			this.index++;
			const inner = this.parseSequence(true);
			if (this.peek() === '}') this.index++;
			else this.parseError('missing "}"');
			if (inner === null) return null;
			return inner;
		}
		if (ch === '\\') return this.parseCommand();
		if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(this.tex[this.index + 1] ?? ''))) {
			let text = '';
			while (!this.eof() && /[0-9.]/.test(this.peek())) {
				text += this.peek();
				this.index++;
			}
			const box = shapeText(this.provider, text, this.opts);
			box.kind = 'ord';
			return box;
		}
		if (/[A-Za-z]/.test(ch)) {
			this.index++;
			const box = shapeText(this.provider, ch, this.opts);
			box.kind = 'ord';
			return box;
		}
		this.index++;
		if (ch === '(' || ch === '[') return this.symbolBox(ch, 'open');
		if (ch === ')' || ch === ']') return this.symbolBox(ch, 'close');
		if (ch === ',' || ch === ';' || ch === ':') return this.symbolBox(ch, 'punct');
		if (RELATION_CHARS.has(ch)) return this.symbolBox(ch, 'rel');
		if (BINARY_CHARS.has(ch)) return this.symbolBox(ch, 'bin');
		if (ch === '/') return this.symbolBox('⁄', 'bin');
		if (ch === "'") return this.symbolBox('′', 'ord');
		return this.symbolBox(ch, 'ord');
	}

	private symbolBox(symbol: string, kind: AtomKind): MBox {
		const box = shapeText(this.provider, symbol, this.opts);
		box.kind = kind;
		return box;
	}

	private parseCommand(): MBox | null {
		const start = this.index;
		const match = /^\\([a-zA-Z]+|.)/.exec(this.tex.slice(this.index));
		if (!match) {
			this.index++;
			return emptyBox();
		}
		const name = match[1] ?? '';
		this.index += match[0].length;
		if (name === 'frac') {
			return this.parseFraction();
		}
		if (name === 'sqrt') {
			return this.parseSqrt();
		}
		if (name === 'text') {
			return this.parseTextCommand();
		}
		if (name === 'left' || name === 'right') {
			return emptyBox();
		}
		if (name === 'begin' || name === 'end') {
			const env = this.readRawGroup();
			this.unsupported(`\\${name}{${env}}`);
			return emptyBox();
		}
		if (name === ',' || name === ';' || name === ' ' || name === 'quad' || name === ':') {
			const space = shapeText(this.provider, ' ', this.opts);
			space.width = name === 'quad' ? 1 : name === ',' ? 0.17 : 0.28;
			return space;
		}
		const mapped = SYMBOLS[name];
		if (mapped !== undefined) {
			const kind: AtomKind = RELATION_CHARS.has(mapped)
				? 'rel'
				: BINARY_CHARS.has(mapped)
					? 'bin'
					: 'ord';
			return this.symbolBox(mapped, kind);
		}
		if (name === '\\') {
			return emptyBox();
		}
		this.unsupported(`\\${name}`);
		void start;
		return emptyBox();
	}

	private readRawGroup(): string {
		this.skipSpaces();
		if (this.peek() !== '{') return '';
		let depth = 0;
		let start = this.index + 1;
		while (!this.eof()) {
			const ch = this.tex[this.index]!;
			if (ch === '{') depth++;
			else if (ch === '}') {
				depth--;
				if (depth === 0) {
					const inner = this.tex.slice(start, this.index);
					this.index++;
					return inner;
				}
			}
			this.index++;
		}
		return this.tex.slice(start);
	}

	private parseTextCommand(): MBox {
		const raw = this.readRawGroup();
		const box = shapeText(this.provider, raw, this.opts);
		box.kind = 'ord';
		if (box.width > 0) {
			Object.assign(box.parts, { text: { x: 0, y: -box.depth, width: box.width, height: box.height + box.depth } });
			box.items = [{ kind: 'group', x: 0, y: 0, part: 'text', items: box.items }];
		}
		return box;
	}

	private parseFraction(): MBox {
		const numerator = this.parseArg();
		const denominator = this.parseArg();
		const num = { ...numerator };
		const den = { ...denominator };
		const scale = 0.88;
		transformBox(num, 0, 0, scale);
		transformBox(den, 0, 0, scale);
		const axis = 0.26;
		const gap = 0.14;
		const barThickness = 0.045;
		const width = Math.max(num.width, den.width) + 0.24;
		const barWidth = Math.max(num.width, den.width) + 0.08;
		const barX = (width - barWidth) / 2;
		const numX = (width - num.width) / 2;
		const denX = (width - den.width) / 2;
		const numShift = axis + gap + num.depth;
		const denShift = axis - gap - barThickness - den.height;
		const out = emptyBox('ord');
		out.width = width;
		out.height = axis + gap + num.height;
		out.depth = Math.max(0.1, den.height + gap + barThickness - axis);
		const children: MathItem[] = [];
		const numItems = shiftItems(num.items, numX, numShift, 1);
		const denItems = shiftItems(den.items, denX, denShift, 1);
		children.push({ kind: 'group', x: 0, y: 0, part: 'frac:numerator', items: numItems });
		children.push({ kind: 'group', x: 0, y: 0, part: 'frac:denominator', items: denItems });
		children.push({
			kind: 'rule',
			x: barX,
			y: axis - barThickness / 2,
			width: barWidth,
			height: barThickness,
			part: 'frac:bar'
		});
		out.items.push({ kind: 'group', x: 0, y: 0, part: 'frac', items: children });
		out.parts['frac:numerator'] = {
			x: numX,
			y: numShift - num.depth,
			width: num.width,
			height: num.height + num.depth
		};
		out.parts['frac:denominator'] = {
			x: denX,
			y: denShift - den.depth,
			width: den.width,
			height: den.height + den.depth
		};
		out.parts['frac:bar'] = { x: barX, y: axis - barThickness / 2, width: barWidth, height: barThickness };
		return out;
	}

	private parseSqrt(): MBox {
		const radicand = { ...this.parseArg() };
		const radical = shapeText(this.provider, '√', this.opts);
		const barThickness = 0.045;
		const lift = 0.02;
		const radicalWidth = Math.max(radical.width, 0.55);
		const out = emptyBox('ord');
		const x0 = 0;
		out.width = radicalWidth + radicand.width + 0.12;
		out.height = Math.max(radical.height, radicand.height + lift + barThickness);
		out.depth = Math.max(radical.depth, radicand.depth);
		const children: MathItem[] = [
			{ kind: 'group', x: 0, y: 0, part: 'sqrt:radical', items: shiftItems(radical.items, x0, lift * 0.5, 1) },
			{
				kind: 'group',
				x: 0,
				y: 0,
				part: 'sqrt:radicand',
				items: shiftItems(radicand.items, radicalWidth, 0, 1)
			},
			{
				kind: 'rule',
				x: radicalWidth,
				y: radicand.height + lift,
				width: radicand.width + 0.12,
				height: barThickness,
				part: 'sqrt:bar'
			}
		];
		out.items.push({ kind: 'group', x: 0, y: 0, part: 'sqrt', items: children });
		Object.assign(out.parts, radicand.parts);
		out.parts['sqrt:radicand'] = {
			x: radicalWidth,
			y: -radicand.depth,
			width: radicand.width,
			height: radicand.height + radicand.depth
		};
		out.parts['sqrt:bar'] = {
			x: radicalWidth,
			y: radicand.height + lift,
			width: radicand.width + 0.12,
			height: barThickness
		};
		return out;
	}
}

function prefixParts(parts: Record<string, MathPartBox>, prefix: string): Record<string, MathPartBox> {
	const out: Record<string, MathPartBox> = {};
	for (const [key, value] of Object.entries(parts)) out[prefix + key] = value;
	return out;
}

function combineBoxes(atoms: readonly MBox[], parser: Parser): MBox {
	const out = emptyBox('ord');
	let cursor = 0;
	let previousKind: AtomKind | null = null;
	atoms.forEach((atom, index) => {
		let kind = atom.kind;
		// Unary plus/minus: no binary spacing at the start or after an operator/open.
		if (kind === 'bin' && (previousKind === null || previousKind === 'bin' || previousKind === 'rel' || previousKind === 'open' || previousKind === 'punct')) {
			kind = 'ord';
		}
		const next = atoms[index + 1];
		let gap = 0;
		if (kind === 'rel' || kind === 'bin') gap = 0.24;
		else if (kind === 'punct') gap = 0.14;
		else if (previousKind === 'open' || kind === 'close' || kind === 'open') gap = 0.02;
		else if (previousKind === 'ord' && next && (next.kind === 'rel' || next.kind === 'bin')) gap = 0;
		if (previousKind === 'rel' || previousKind === 'bin') gap = Math.max(gap, 0.24);
		const x = cursor + gap;
		const shifted = shiftItems(atom.items, x, 0, 1);
		out.items.push(...shifted);
		for (const [key, part] of Object.entries(atom.parts)) {
			out.parts[key] = { ...part, x: part.x + x };
		}
		out.width = Math.max(out.width, x + atom.width);
		out.height = Math.max(out.height, atom.height);
		out.depth = Math.max(out.depth, atom.depth);
		cursor = x + atom.width;
		previousKind = kind;
	})
	;
	void parser;
	return out;
}

function wrapLayout(source: MathSource, box: MBox, issues: Diagnostic[], fallback: boolean): MathLayoutResult {
	const width = Math.max(0, box.width);
	const layout: MathLayout = {
		width,
		height: Math.max(0.1, box.height),
		depth: Math.max(0, box.depth),
		items: shiftItems(box.items, 0, 0, 1),
		parts: box.parts,
		backend: 'own',
		version: MATH_LAYOUT_VERSION
	};
	void source;
	return { layout, issues, fallback };
}

function fallbackLayout(
	source: MathSource,
	provider: FontProvider | null,
	opts: MathLayoutOptions,
	issues: Diagnostic[]
): MathLayoutResult {
	const text = source.fallback && source.fallback.length > 0 ? source.fallback : linearFromTex(source.tex);
	const box = shapeText(provider, text, opts);
	box.kind = 'ord';
	if (box.width > 0) {
		box.parts.text = { x: 0, y: -box.depth, width: box.width, height: box.height + box.depth };
	}
	return wrapLayout(source, box, issues, true);
}

/**
 * Lay out a TeX source with the own subset typesetter. Unsupported constructs
 * give MATH_UNSUPPORTED_CONSTRUCT; syntax errors give MATH_PARSE. In both
 * cases the linear fallback form is laid out and `fallback` is true.
 */
export function layoutMath(
	source: MathSource,
	provider: FontProvider | null,
	options: MathLayoutOptions = {}
): MathLayoutResult {
	const tex = source.tex ?? '';
	if (tex.trim().length === 0) {
		return wrapLayout(source, emptyBox(), [], false);
	}
	const parser = new Parser(tex, provider, options);
	const box = parser.parse();
	if (box === null || parser.issues.length > 0) {
		if (parser.issues.every((issue) => issue.code === 'MATH_UNSUPPORTED_CONSTRUCT')) {
			// Still render supported pieces, but mark the visual as fallback if
			// the fallback text exists; unknown commands were skipped above.
		}
		if (box === null) {
			return fallbackLayout(source, provider, options, parser.issues);
		}
		return fallbackLayout(source, provider, options, parser.issues);
	}
	if (box.width === 0 && box.items.length === 0) {
		return wrapLayout(source, box, [], false);
	}
	// Add a little side bearing so edges do not touch the box border.
	const padded: MBox = {
		...box,
		width: box.width + 0.08,
		items: shiftItems(box.items, 0.04, 0, 1),
		parts: Object.fromEntries(
			Object.entries(box.parts).map(([key, part]) => [key, { ...part, x: part.x + 0.04 }])
		)
	};
	return wrapLayout(source, padded, [], false);
}
