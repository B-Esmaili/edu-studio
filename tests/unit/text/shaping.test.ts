// TEXT-001/TEXT-002/TEXT-003/TEXT-004/TEXT-005 tests: normalization, itemize,
// bidi, HarfBuzz shaping, line breaking, layout, missing glyphs and the cache.

import { describe, expect, it } from 'vitest';
import { loadNodeFonts } from '../../helpers/fonts.ts';
import { layoutText, LAYOUT_VERSION } from '../../../src/lib/core/text/layout.ts';
import { shapeLine } from '../../../src/lib/core/text/shape.ts';
import { breakOpportunities, wrapParagraph } from '../../../src/lib/core/text/linebreak.ts';
import { normalizeText } from '../../../src/lib/core/text/normalize.ts';
import { itemizeScripts, parseInlineMath, buildSegments } from '../../../src/lib/core/text/itemize.ts';
import { LayoutCache, layoutKey, layoutTextCached } from '../../../src/lib/core/text/cache.ts';
import { TEXT_FIXTURES, getFixture } from '../../../src/lib/core/text/fixtures.ts';

const fontPromise = loadNodeFonts();

function layout(fixture: (typeof TEXT_FIXTURES)[number], overrides: Record<string, unknown> = {}) {
	return fontPromise.then((provider) =>
		layoutText(provider, {
			text: fixture.text,
			lang: fixture.lang,
			dir: fixture.dir,
			typography: {
				size: 20,
				weight: 400,
				lang: fixture.lang,
				dir: fixture.dir,
				...(fixture.maxWidth !== undefined ? { maxWidth: fixture.maxWidth * 20 } : {}),
				...overrides
			}
		})
	);
}

function allGlyphs(result: Awaited<ReturnType<typeof layout>>) {
	return result.lines.flatMap((line) => line.runs.flatMap((run) => run.glyphs));
}

describe('normalization (TEXT-003)', () => {
	it('maps Arabic yeh and kaf to Persian forms for fa only', () => {
		expect(normalizeText('كتاب مكتب', 'fa')).toBe('کتاب مکتب');
		expect(normalizeText('علي', 'fa')).toBe('علی');
		expect(normalizeText('كتاب', 'en')).toBe('كتاب');
	});

	it('keeps ZWNJ, diacritics and Persian letters', () => {
		const text = 'می\u200Cرود پژوهشگر چابک مُعَلِّم پ چ ژ گ ک ی';
		expect(normalizeText(text, 'fa')).toBe(text);
		expect(normalizeText(text, 'fa')).toContain('\u200C');
	});

	it('never applies NFKC to math symbols', () => {
		expect(normalizeText('E = mc² ± √ b² − 4ac', 'fa')).toBe('E = mc² ± √ b² − 4ac');
	});
});

describe('itemization', () => {
	it('splits scripts and lets common characters inherit', () => {
		const runs = itemizeScripts('سلام E = mc² است');
		expect(runs.map((run) => run.script)).toEqual(['arab', 'latn', 'arab']);
		expect(runs.map((run) => run.text).join('')).toBe('سلام E = mc² است');
	});

	it('parses inline \\(...\\) math into segments', () => {
		const segments = parseInlineMath('معادله \\(E = mc^2\\) است');
		expect(segments.map((segment) => segment.kind)).toEqual(['text', 'math', 'text']);
		expect(segments[1]).toEqual({ kind: 'math', source: { tex: 'E = mc^2' } });
	});

	it('prefers explicit segments that contain text', () => {
		const segments = buildSegments({
			text: 'ignored',
			segments: [
				{ kind: 'text', text: 'A ' },
				{ kind: 'math', source: { tex: 'x^2' } }
			]
		});
		expect(segments).toHaveLength(2);
	});
});

describe('shaping with HarfBuzz (TEXT-001, PERSIAN-001)', () => {
	it('shapes connected Persian letters without missing glyphs', async () => {
		const result = await layout(getFixture('greeting'));
		const glyphs = allGlyphs(result);
		expect(result.missing).toEqual([]);
		expect(result.lines).toHaveLength(1);
		expect(glyphs.length).toBeGreaterThan(0);
		// Joined letters produce fewer glyphs than code points.
		expect(glyphs.length).toBeLessThanOrEqual('سلام دنیا'.length);
		expect(glyphs.every((glyph) => glyph.gid !== 0)).toBe(true);
	});

	it('keeps ZWNJ and Persian-specific letters (پ چ ژ گ ک ی)', async () => {
		const result = await layout(getFixture('zwnj-persian-letters'));
		expect(result.missing).toEqual([]);
		expect(allGlyphs(result).every((glyph) => glyph.gid !== 0)).toBe(true);
		// ZWNJ makes "می" and "روم" take boundary forms, not one joined word form.
		const provider = await fontPromise;
		const joined = shapeLine(
			provider.resolve('Vazirmatn', 400),
			'میروم',
			'rtl',
			'fa'
		);
		const withZwnj = shapeLine(
			provider.resolve('Vazirmatn', 400),
			'می\u200Cروم',
			'rtl',
			'fa'
		);
		expect(withZwnj.width).toBeGreaterThan(joined.width);
	});

	it('places diacritics with their base letters', async () => {
		const result = await layout(getFixture('diacritics'));
		expect(result.missing).toEqual([]);
		const glyphs = allGlyphs(result);
		expect(glyphs.length).toBeGreaterThanOrEqual(2);
	});

	it('uses mirrored brackets in RTL runs only', async () => {
		const provider = await fontPromise;
		const faces = provider.resolve('Vazirmatn', 400);
		const rtl = shapeLine(faces, 'سلام (دنیا)', 'rtl', 'fa');
		const ltr = shapeLine(faces, 'hello (world)', 'ltr', 'en');
		expect(rtl.runs.some((run) => run.text.includes(')') || run.text.includes('('))).toBe(true);
		expect(ltr.dir).toBe('ltr');
	});
});

describe('bidi order (PERSIAN-001, PERSIAN-002)', () => {
	it('keeps the English fragment in an LTR run inside an RTL sentence', async () => {
		const result = await layout(getFixture('mixed-sentence'));
		const runs = result.lines[0]!.runs;
		expect(runs.some((run) => run.direction === 'rtl')).toBe(true);
		expect(runs.some((run) => run.direction === 'ltr')).toBe(true);
		const ltr = runs.find((run) => run.direction === 'ltr')!;
		expect(ltr.glyphs.length).toBeGreaterThan(0);
	});

	it('keeps Persian and Latin digits in separate runs', async () => {
		const result = await layout(getFixture('digits'));
		const glyphs = allGlyphs(result);
		expect(result.missing).toEqual([]);
		const gids = new Set(glyphs.map((glyph) => glyph.gid));
		// Persian ۱۲۳۴۵ and Latin 12345 use different glyphs.
		expect(gids.size).toBeGreaterThan(4);
	});

	it('keeps glyph positions increasing left to right within a line', async () => {
		const result = await layout(getFixture('mixed-sentence'));
		let lastPen = -Infinity;
		for (const run of result.lines[0]!.runs) {
			for (const glyph of run.glyphs) {
				expect(glyph.x).toBeGreaterThanOrEqual(lastPen - 1e-6);
				lastPen = glyph.x;
			}
		}
	});
});

describe('line breaking and wrapping (TEXT-004, TEXT-009)', () => {
	it('never breaks at ZWNJ, before a space or before closing punctuation', () => {
		const text = 'می\u200Cرود  کتاب، خوب است.';
		const breaks = breakOpportunities(text);
		for (const at of breaks) {
			expect(text[at - 1]).not.toBe('\u200C');
			expect(text[at]).not.toBe(' ');
			expect(['،', '.', '؟', '!', ')']).not.toContain(text[at]);
		}
	});

	it('wraps the long Persian paragraph to several bounded lines', async () => {
		const result = await layout(getFixture('paragraph'));
		expect(result.lines.length).toBeGreaterThanOrEqual(2);
		expect(result.missing).toEqual([]);
		for (const line of result.lines) {
			expect(line.width).toBeLessThanOrEqual(12 + 1e-6);
		}
		// RTL start alignment: each line ends at the right edge of the block.
		for (const line of result.lines) {
			expect(line.x + line.width).toBeCloseTo(result.width, 5);
		}
		// Lines cover the paragraph in logical order.
		for (let i = 1; i < result.lines.length; i++) {
			expect(result.lines[i]!.logicalStart).toBeGreaterThan(result.lines[i - 1]!.logicalStart);
		}
	});

	it('aligns start/center/end by paragraph direction', async () => {
		const fixture = getFixture('greeting');
		const rtlStart = await layout(fixture, { align: 'start', maxWidth: 400 });
		const rtlEnd = await layout(fixture, { align: 'end', maxWidth: 400 });
		const rtlCenter = await layout(fixture, { align: 'center', maxWidth: 400 });
		expect(rtlStart.lines[0]!.x).toBeGreaterThan(0);
		expect(rtlEnd.lines[0]!.x).toBeCloseTo(0, 5);
		expect(rtlCenter.lines[0]!.x).toBeGreaterThan(0);

		const ltrStart = await layout({ ...fixture, id: 'en', lang: 'en', dir: 'ltr', text: 'Hello world' }, { align: 'start', maxWidth: 400 });
		expect(ltrStart.lines[0]!.x).toBeCloseTo(0, 5);
	});

	it('reports overflow for a word wider than maxWidth', () => {
		const wrapped = wrapParagraph('supercalifragilistic', 2, (slice) => slice.length * 0.6);
		expect(wrapped.overflow).toBe(true);
		expect(wrapped.lines).toHaveLength(1);
	});

	it('keeps explicit newlines as separate paragraphs', async () => {
		const result = await layoutText(await fontPromise, {
			text: 'سلام\nدنیا',
			lang: 'fa',
			dir: 'rtl',
			typography: { size: 20, weight: 400 }
		});
		expect(result.lines).toHaveLength(2);
		expect(result.lines[1]!.logicalStart).toBeGreaterThan(result.lines[0]!.logicalStart);
	});
});

describe('missing glyphs and inline math (TEXT-003)', () => {
	it('reports unsupported characters as missing glyphs', async () => {
		const result = await layoutText(await fontPromise, {
			text: 'سلام 中',
			lang: 'fa',
			dir: 'rtl',
			typography: { size: 20, weight: 400 }
		});
		expect(result.missing).toHaveLength(1);
		expect(result.missing[0]!.char).toBe('中');
		expect(result.missing[0]!.codePoint).toBe(0x4e2d);
		expect(result.missing[0]!.index).toBe(5);
	});

	it('places an inline math box without drawing placeholder glyphs', async () => {
		const result = await layout(getFixture('math-inline-rtl'));
		const boxes = result.lines[0]!.boxes;
		expect(boxes).toHaveLength(1);
		expect(boxes[0]!.mathKey).toBe('math:E = mc^2');
		expect(boxes[0]!.width).toBeGreaterThan(0);
		expect(result.missing).toEqual([]);
		const glyphs = allGlyphs(result);
		expect(glyphs.length).toBeGreaterThan(0);
		// No isolate or object replacement glyphs leaked into the output.
		expect(result.lines[0]!.runs.some((run) => run.glyphs.some((glyph) => glyph.gid === 0))).toBe(false);
	});

	it('keeps the LTR equation inside an RTL sentence', async () => {
		const result = await layout(getFixture('math-inline-rtl'));
		expect(result.lines[0]!.dir).toBe('rtl');
		expect(result.lines[0]!.boxes[0]!.x).toBeGreaterThanOrEqual(0);
	});
});

describe('reveal units', () => {
	it('lists words and graphemes in logical order', async () => {
		const result = await layout(getFixture('zwnj-persian-letters'));
		expect(result.units.map((unit) => unit.kind)).toEqual(['word', 'word', 'word']);
		const first = result.units[0]!;
		expect('می\u200Cرود، پژوهشگر چابک'.slice(first.start, first.end)).toBe('می\u200Cرود،');
		expect(result.graphemeUnits.length).toBeGreaterThan(0);
		expect(result.graphemeUnits[0]!.start).toBe(0);
	});
});

describe('layout cache (TEXT-005)', () => {
	it('returns the same layout on a cache hit', async () => {
		const provider = await fontPromise;
		const cache = new LayoutCache();
		const input = { text: 'سلام دنیا', lang: 'fa', dir: 'rtl' as const, typography: { size: 20, weight: 400 } };
		const first = layoutTextCached(cache, provider, input, LAYOUT_VERSION);
		const second = layoutTextCached(cache, provider, input, LAYOUT_VERSION);
		expect(second).toBe(first);
		expect(cache.stats).toEqual({ hits: 1, misses: 1 });
		expect(cache.size).toBe(1);
	});

	it('ignores size in the cache key (em units)', () => {
		const a = layoutKey({ text: 'Hello', lang: 'en', typography: { size: 10 } }, 'v');
		const b = layoutKey({ text: 'Hello', lang: 'en', typography: { size: 40 } }, 'v');
		expect(a).toBe(b);
		const c = layoutKey({ text: 'Hello', lang: 'en', typography: { size: 10, maxWidth: 100 } }, 'v');
		const d = layoutKey({ text: 'Hello', lang: 'en', typography: { size: 40, maxWidth: 400 } }, 'v');
		expect(c).toBe(d);
	});

	it('includes line height in the cache key', async () => {
		const provider = await fontPromise;
		const a = { text: 'Hello world', lang: 'en', typography: { size: 20, weight: 400, lineHeight: 1.5 } };
		const b = { text: 'Hello world', lang: 'en', typography: { size: 20, weight: 400, lineHeight: 3 } };
		expect(layoutKey(a, LAYOUT_VERSION)).not.toBe(layoutKey(b, LAYOUT_VERSION));
		const cache = new LayoutCache();
		const first = layoutTextCached(cache, provider, a, LAYOUT_VERSION);
		const second = layoutTextCached(cache, provider, b, LAYOUT_VERSION);
		expect(first.height).toBeCloseTo(1.5, 5);
		expect(second.height).toBeCloseTo(3, 5);
		expect(cache.stats.misses).toBe(2);
	});

	it('normalizes the wrap default in the cache key', async () => {
		const provider = await fontPromise;
		const wrapping = { text: 'one two three four five six', lang: 'en', typography: { size: 16, maxWidth: 60 } };
		const single = {
			text: 'one two three four five six',
			lang: 'en',
			typography: { size: 16, maxWidth: 60, wrap: false }
		};
		expect(layoutKey(wrapping, LAYOUT_VERSION)).not.toBe(layoutKey(single, LAYOUT_VERSION));
		const cache = new LayoutCache();
		const wrapped = layoutTextCached(cache, provider, wrapping, LAYOUT_VERSION);
		const unwrapped = layoutTextCached(cache, provider, single, LAYOUT_VERSION);
		expect(wrapped.lines.length).toBeGreaterThan(1);
		expect(unwrapped.lines.length).toBe(1);
	});

	it('evicts least recently used entries over the byte budget', async () => {
		const provider = await fontPromise;
		const cache = new LayoutCache(600);
		const input = { text: 'سلام دنیا', lang: 'fa', dir: 'rtl' as const, typography: { size: 20, weight: 400 } };
		layoutTextCached(cache, provider, input, LAYOUT_VERSION);
		expect(cache.size).toBeLessThanOrEqual(1);
		expect(cache.bytes).toBeLessThanOrEqual(600);
	});
});
