// TEXT-004 tests: line break opportunities, wrapping on shaped widths,
// logical line ranges, RTL/LTR alignment, overflow and blank lines, plus the
// compile-level TEXT_OVERFLOW warning.

import { beforeAll, describe, expect, it } from 'vitest';
import {
	findBreakOpportunities,
	layoutText,
	type FontProvider,
	type TextLayoutData
} from '../../../src/lib/core/text/index.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import type { SceneNode } from '../../../src/lib/core/ir/types.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import { loadTestFonts } from './helpers.ts';
import { makeDoc } from '../scene/helpers.ts';

const REGISTRY = createCoreRegistry();
const EPS = 1e-9;

let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

function trimmedLines(layout: TextLayoutData, text: string): string[] {
	return layout.lines.map((line) => text.slice(line.logicalStart, line.logicalEnd).trim());
}

function expectTiledRanges(layout: TextLayoutData, text: string): void {
	expect(layout.lines.length).toBeGreaterThan(0);
	expect(layout.lines[0]!.logicalStart).toBe(0);
	expect(layout.lines[layout.lines.length - 1]!.logicalEnd).toBe(text.length);
	for (let i = 1; i < layout.lines.length; i++) {
		expect(layout.lines[i]!.logicalStart).toBe(layout.lines[i - 1]!.logicalEnd);
	}
}

describe('line break opportunities (TEXT-004)', () => {
	it('breaks after a space and turns newlines into hard breaks', () => {
		expect(findBreakOpportunities('سلام دنیا')).toEqual([{ index: 5, hard: false }]);
		expect(findBreakOpportunities('a\nb')).toEqual([{ index: 2, hard: true }]);
		expect(findBreakOpportunities('a\n\nb')).toEqual([
			{ index: 2, hard: true },
			{ index: 3, hard: true }
		]);
		expect(findBreakOpportunities('a\r\nb')).toEqual([{ index: 3, hard: true }]);
		expect(findBreakOpportunities('a\n')).toEqual([]);
		expect(findBreakOpportunities('')).toEqual([]);
	});

	it('never breaks before closing punctuation or after opening punctuation', () => {
		expect(findBreakOpportunities('hello !')).toEqual([]);
		expect(findBreakOpportunities('hello . world')).toEqual([{ index: 8, hard: false }]);
		expect(findBreakOpportunities('( hello')).toEqual([]);
		expect(findBreakOpportunities('سلام !')).toEqual([]);
		expect(findBreakOpportunities('سلام، دنیا')).toEqual([{ index: 6, hard: false }]);
	});

	it('never breaks at ZWNJ or inside non-breaking spaces', () => {
		expect(findBreakOpportunities('می\u200Cروم')).toEqual([]);
		expect(findBreakOpportunities('a\u00A0b c')).toEqual([{ index: 4, hard: false }]);
		expect(findBreakOpportunities('سلام\u200Cدنیا خوب')).toEqual([{ index: 10, hard: false }]);
	});

	it('breaks after clause punctuation without a space and never inside numbers', () => {
		expect(findBreakOpportunities('سلام،دنیا')).toEqual([{ index: 5, hard: false }]);
		expect(findBreakOpportunities('3.14 and 1,000')).toEqual([
			{ index: 5, hard: false },
			{ index: 9, hard: false }
		]);
		expect(findBreakOpportunities('۱۲۳،۴۵۶')).toEqual([]);
	});
});

describe('line wrapping (TEXT-004)', () => {
	it('wraps an English sentence on shaped widths', () => {
		const text = 'The quick brown fox jumps over the lazy dog';
		const layout = layoutText(fonts, text, { lang: 'en', maxWidth: 6 });
		expect(layout.lines.length).toBeGreaterThan(1);
		expectTiledRanges(layout, text);
		for (const line of layout.lines) {
			expect(line.width).toBeLessThanOrEqual(6 + EPS);
			expect(line.width).toBeGreaterThan(0);
			expect(line.dir).toBe('ltr');
		}
		expect(trimmedLines(layout, text).join(' ')).toBe(text);
		expect(layout.overflows).toEqual([]);
		expect(layout.width).toBeCloseTo(
			Math.max(...layout.lines.map((line) => line.width)),
			9
		);
		for (let i = 1; i < layout.lines.length; i++) {
			expect(layout.lines[i]!.y - layout.lines[i - 1]!.y).toBeCloseTo(1.5, 9);
		}
		expect(layout.height).toBeCloseTo(
			layout.lines[0]!.ascent + layout.lines[0]!.descent + (layout.lines.length - 1) * 1.5,
			9
		);
	});

	it('keeps words intact and does not shape trailing spaces', () => {
		const text = 'alpha beta cat dog';
		const layout = layoutText(fonts, text, { lang: 'en', maxWidth: 3 });
		expect(layout.lines.length).toBeGreaterThan(1);
		expect(layout.overflows).toEqual([]);
		expectTiledRanges(layout, text);
		expect(trimmedLines(layout, text).join(' ')).toBe(text);
		// First line range includes the space after "alpha", glyphs do not.
		expect(layout.lines[0]!.logicalEnd).toBe(6);
		expect(layout.lines[0]!.runs.map((run) => run.text).join('')).toBe('alpha');
		const reference = layoutText(fonts, 'alpha', { lang: 'en' });
		expect(layout.lines[0]!.width).toBeCloseTo(reference.width, 9);
		// No line starts with a space and no word is split.
		for (const word of trimmedLines(layout, text)) {
			expect(text.split(' ')).toContain(word);
		}
	});

	it('wraps a Persian paragraph, keeps ZWNJ words whole and aligns RTL lines right', () => {
		const text = 'سلام دنیا این یک متن آزمایشی برای بسته\u200Cبندی خطوط است';
		const layout = layoutText(fonts, text, { lang: 'fa', maxWidth: 6 });
		expect(layout.lines.length).toBeGreaterThan(2);
		expectTiledRanges(layout, text);
		const blockWidth = layout.width;
		for (const line of layout.lines) {
			expect(line.dir).toBe('rtl');
			expect(line.width).toBeLessThanOrEqual(6 + EPS);
			// start alignment in RTL: lines touch the right edge of the block.
			expect(line.x).toBeGreaterThanOrEqual(-EPS);
			expect(line.x + line.width).toBeCloseTo(blockWidth, 9);
		}
		// ZWNJ is never a break point, so the ZWNJ word stays on one line.
		expect(trimmedLines(layout, text).some((line) => line.includes('بسته\u200Cبندی'))).toBe(true);
		for (const breakEntry of findBreakOpportunities(text)) {
			expect(text[breakEntry.index - 1]).not.toBe('\u200C');
			expect(text[breakEntry.index]).not.toBe('\u200C');
		}
		for (const line of trimmedLines(layout, text)) {
			expect(line.startsWith('\u200C')).toBe(false);
			expect(line.endsWith('\u200C')).toBe(false);
		}
		expect(layout.overflows).toEqual([]);
	});

	it('applies start, center and end alignment against the base direction', () => {
		const ltr = 'one two three four five six seven eight';
		const start = layoutText(fonts, ltr, { lang: 'en', maxWidth: 6, align: 'start' });
		const center = layoutText(fonts, ltr, { lang: 'en', maxWidth: 6, align: 'center' });
		const end = layoutText(fonts, ltr, { lang: 'en', maxWidth: 6, align: 'end' });
		expect(start.lines.length).toBeGreaterThan(1);
		const ltrWidth = start.width;
		for (const line of start.lines) expect(line.x).toBeCloseTo(0, 9);
		for (const line of center.lines) {
			expect(line.x + line.width / 2).toBeCloseTo(ltrWidth / 2, 9);
		}
		for (const line of end.lines) {
			expect(line.x + line.width).toBeCloseTo(ltrWidth, 9);
		}

		const rtl = 'سلام دنیا این یک متن آزمایشی برای بسته\u200Cبندی خطوط است';
		const rtlStart = layoutText(fonts, rtl, { lang: 'fa', maxWidth: 6, align: 'start' });
		const rtlEnd = layoutText(fonts, rtl, { lang: 'fa', maxWidth: 6, align: 'end' });
		for (const line of rtlStart.lines) {
			expect(line.x + line.width).toBeCloseTo(rtlStart.width, 9);
		}
		for (const line of rtlEnd.lines) expect(line.x).toBeCloseTo(0, 9);
	});

	it('handles blank lines from newlines', () => {
		const text = 'first\n\nthird';
		const layout = layoutText(fonts, text, { lang: 'en' });
		expect(layout.lines).toHaveLength(3);
		expect(layout.lines.map((line) => [line.logicalStart, line.logicalEnd])).toEqual([
			[0, 5],
			[6, 6],
			[7, 12]
		]);
		expect(layout.lines[1]!.runs).toEqual([]);
		expect(layout.lines[1]!.width).toBe(0);
		const ascent = layout.lines[0]!.ascent;
		const descent = layout.lines[0]!.descent;
		expect(layout.lines[0]!.y).toBeCloseTo(ascent, 9);
		expect(layout.lines[1]!.y).toBeCloseTo(ascent + 1.5, 9);
		expect(layout.lines[2]!.y).toBeCloseTo(ascent + 3, 9);
		expect(layout.height).toBeCloseTo(ascent + descent + 3, 9);
	});

	it('wraps each paragraph of a multi-line text separately', () => {
		const text = 'hello world\nfoo';
		const layout = layoutText(fonts, text, { lang: 'en', maxWidth: 4 });
		expect(trimmedLines(layout, text)).toEqual(['hello', 'world', 'foo']);
		expect(layout.lines[1]!.logicalEnd).toBe(11);
		expect(layout.lines[2]!.logicalStart).toBe(12);
		expect(layout.overflows).toEqual([]);
	});

	it('reports unbreakable tokens wider than the wrap width', () => {
		const text = 'Supercalifragilisticexpialidocious is long';
		const layout = layoutText(fonts, text, { lang: 'en', maxWidth: 2 });
		expect(layout.overflows.length).toBeGreaterThanOrEqual(1);
		const overflow = layout.overflows[0]!;
		expect(overflow.line).toBe(0);
		expect(overflow.text).toBe('Supercalifragilisticexpialidocious');
		expect(overflow.start).toBe(0);
		expect(overflow.end).toBe(34);
		expect(overflow.maxWidth).toBe(2);
		expect(overflow.width).toBeGreaterThan(2);
		expect(layout.lines[0]!.width).toBeCloseTo(overflow.width, 9);
		expectTiledRanges(layout, text);
		expect(layoutText(fonts, 'hi', { lang: 'en', maxWidth: 10 }).overflows).toEqual([]);
	});

	it('does not wrap when wrap is false', () => {
		const text = 'one two three four five six seven eight nine ten';
		const layout = layoutText(fonts, text, { lang: 'en', maxWidth: 3, wrap: false });
		expect(layout.lines).toHaveLength(1);
		expect(layout.lines[0]!.width).toBeGreaterThan(3);
		expect(layout.overflows).toEqual([]);
	});

	it('uses a custom line height', () => {
		const text = 'one two three four';
		const layout = layoutText(fonts, text, { lang: 'en', maxWidth: 3, lineHeight: 2 });
		expect(layout.lines.length).toBeGreaterThan(1);
		for (let i = 1; i < layout.lines.length; i++) {
			expect(layout.lines[i]!.y - layout.lines[i - 1]!.y).toBeCloseTo(2, 9);
		}
		expect(layout.height).toBeCloseTo(
			layout.lines[0]!.ascent + layout.lines[0]!.descent + (layout.lines.length - 1) * 2,
			9
		);
	});

	it('is deterministic for the same wrapped input', () => {
		const text = 'سلام دنیا این یک متن آزمایشی برای بسته\u200Cبندی خطوط است';
		const options = { lang: 'fa', maxWidth: 6, align: 'center' as const };
		expect(layoutText(fonts, text, options)).toEqual(layoutText(fonts, text, options));
	});
});

describe('compile TEXT_OVERFLOW (TEXT-004)', () => {
	it('emits a warning with the overflowing width', () => {
		const doc = makeDoc([
			{
				id: 'title',
				type: 'core.text',
				space: 'screen',
				props: {
					text: 'Supercalifragilisticexpialidocious',
					typography: { size: 20, weight: 400, maxWidth: 60 }
				}
			} as SceneNode,
			{
				id: 'para',
				type: 'core.text',
				space: 'screen',
				props: {
					text: 'سلام دنیا این یک متن آزمایشی برای بسته\u200Cبندی خطوط است',
					typography: {
						size: 20,
						weight: 400,
						lang: 'fa',
						maxWidth: 160,
						align: 'start'
					}
				}
			} as SceneNode
		]);
		const result = compileScene(doc, { fonts, registry: REGISTRY });
		const overflows = result.issues.filter((issue) => issue.code === 'TEXT_OVERFLOW');
		expect(overflows).toHaveLength(1);
		expect(overflows[0]).toMatchObject({
			code: 'TEXT_OVERFLOW',
			severity: 'warning',
			nodeId: 'title',
			path: 'nodes/0/props/typography/maxWidth'
		});
		expect(Number(overflows[0]!.params?.width)).toBeGreaterThan(60);
		expect(result.ok).toBe(true);
	});
});
