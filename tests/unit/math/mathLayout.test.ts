// MATH-001 tests: MathLayout IR, own typesetter subset, parts metadata,
// fallback diagnostics and the bidi isolate verification item.

import { describe, expect, it } from 'vitest';
import { loadNodeFonts } from '../../helpers/fonts.ts';
import { layoutMath } from '../../../src/lib/core/math/index.ts';
import { analyzeBidi } from '../../../src/lib/core/text/bidi.ts';
import type { MathItem } from '../../../src/lib/core/math/types.ts';

const fontPromise = loadNodeFonts();

function flatten(items: readonly MathItem[]): MathItem[] {
	return items.flatMap((item) => (item.kind === 'group' ? [item, ...flatten(item.items)] : [item]));
}

describe('own math typesetter (MATH-001)', () => {
	it('lays out scripts and fractions with parts metadata', async () => {
		const provider = await fontPromise;
		const result = layoutMath({ tex: 'x^2 + \\frac{a}{b}', display: true }, provider);
		expect(result.fallback).toBe(false);
		expect(result.issues).toEqual([]);
		const layout = result.layout;
		expect(layout.backend).toBe('own');
		expect(layout.width).toBeGreaterThan(1);
		expect(layout.height).toBeGreaterThan(0.4);
		expect(layout.depth).toBeGreaterThan(0);
		expect(Object.keys(layout.parts)).toEqual(
			expect.arrayContaining(['frac:numerator', 'frac:denominator', 'frac:bar', 'sup:base'])
		);
		const items = flatten(layout.items);
		expect(items.some((item) => item.kind === 'glyphs')).toBe(true);
		expect(items.some((item) => item.kind === 'rule')).toBe(true);
		const bar = layout.parts['frac:bar']!;
		expect(bar.width).toBeGreaterThan(0.3);
		expect(bar.height).toBeGreaterThan(0);
		// Fraction bar sits above the baseline around the math axis.
		expect(bar.y).toBeGreaterThan(0.1);
	});

	it('lays out radicals, subscripts and text', async () => {
		const provider = await fontPromise;
		const sqrt = layoutMath({ tex: '\\sqrt{x_1 + 1}' }, provider);
		expect(sqrt.fallback).toBe(false);
		expect(sqrt.layout.parts['sqrt:radicand']).toBeDefined();
		expect(sqrt.layout.parts['sqrt:bar']).toBeDefined();
		expect(Object.keys(sqrt.layout.parts)).toEqual(expect.arrayContaining(['sub:base']));
		expect(flatten(sqrt.layout.items).some((item) => item.kind === 'rule')).toBe(true);

		const text = layoutMath({ tex: '\\text{سرعت} = \\frac{d}{t}' }, provider, { lang: 'fa' });
		expect(text.fallback).toBe(false);
		expect(text.layout.parts.text).toBeDefined();
		expect(text.layout.width).toBeGreaterThan(1.5);
	});

	it('is deterministic for the same source and provider', async () => {
		const provider = await fontPromise;
		const a = layoutMath({ tex: 'E = mc^2' }, provider);
		const b = layoutMath({ tex: 'E = mc^2' }, provider);
		expect(b.layout).toEqual(a.layout);
	});

	it('reports unsupported constructs and lays out the linear fallback', async () => {
		const provider = await fontPromise;
		const result = layoutMath({ tex: '\\unknowncmd{x}', fallback: 'fallback text' }, provider);
		expect(result.fallback).toBe(true);
		expect(result.issues.map((issue) => issue.code)).toContain('MATH_UNSUPPORTED_CONSTRUCT');
		expect(result.issues[0]!.params?.construct).toBe('\\unknowncmd');
		expect(result.layout.width).toBeGreaterThan(0);
		expect(flatten(result.layout.items).some((item) => item.kind === 'glyphs')).toBe(true);
	});

	it('reports parse errors and falls back to the linear form', async () => {
		const provider = await fontPromise;
		const result = layoutMath({ tex: '{a + b' }, provider);
		expect(result.fallback).toBe(true);
		expect(result.issues.map((issue) => issue.code)).toContain('MATH_PARSE');
		expect(result.layout.parts.text).toBeDefined();
	});

	it('linearizes fractions when there is no fallback text', async () => {
		const provider = await fontPromise;
		const result = layoutMath({ tex: '\\begin{matrix}a & b\\end{matrix}' }, provider);
		expect(result.fallback).toBe(true);
		expect(result.issues.some((issue) => issue.code === 'MATH_UNSUPPORTED_CONSTRUCT')).toBe(true);
		expect(result.layout.width).toBeGreaterThan(0);
	});
});

describe('math bidi isolate check (MATH-001)', () => {
	it('treats the inline math placeholder as an LTR isolate inside Persian', () => {
		const text = `معادله \u2066\uFFFC\u2069 است`;
		const placeholder = text.indexOf('\uFFFC');
		const analysis = analyzeBidi(text, 'rtl');
		// Surrounding Persian letters stay at odd (RTL) levels.
		expect(analysis.levels[0]! % 2).toBe(1);
		expect(analysis.levels[text.length - 1]! % 2).toBe(1);
		// The isolate content has an even (LTR) level and does not disturb order.
		expect(analysis.levels[placeholder]! % 2).toBe(0);
		expect(analysis.visualOrder.length).toBe(analysis.logicalRuns.length);
		expect(analysis.logicalRuns.length).toBeGreaterThanOrEqual(3);
	});
});
