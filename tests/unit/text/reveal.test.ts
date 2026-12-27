// TEXT-008 tests: reveal units, prefix re-shaping with correct Persian
// joining, RTL anchor, wrapping, and the prefix layout cache.

import { describe, expect, it } from 'vitest';
import { loadNodeFonts } from '../../helpers/fonts.ts';
import { layoutText } from '../../../src/lib/core/text/layout.ts';
import { LayoutCache } from '../../../src/lib/core/text/cache.ts';
import {
	clearRevealCache,
	revealCutoff,
	revealLineLayouts
} from '../../../src/lib/core/text/reveal.ts';
import type { TextLayoutData, TextLayoutInput } from '../../../src/lib/core/text/types.ts';

const fontPromise = loadNodeFonts();

function input(text: string, lang: string, extra: Record<string, unknown> = {}): TextLayoutInput {
	return {
		text,
		lang,
		dir: lang === 'fa' ? 'rtl' : 'ltr',
		typography: { size: 20, weight: 400, lang, dir: lang === 'fa' ? 'rtl' : 'ltr', ...extra }
	};
}

function firstLineGids(layout: TextLayoutData): number[] {
	const line = layout.lines[0];
	return line ? line.runs.flatMap((run) => run.glyphs.map((glyph) => glyph.gid)) : [];
}

describe('reveal units and prefix re-shaping (TEXT-008)', () => {
	it('cuts by word units in logical order and keeps ZWNJ', async () => {
		const provider = await fontPromise;
		clearRevealCache();
		const src = input('می\u200Cرود پژوهشگر چابک', 'fa');
		const layout = layoutText(provider, src);
		expect(layout.sourceText).toContain('\u200C');
		const cutoff = revealCutoff(layout, 1 / 3, 'word');
		const firstWord = layout.units[0]!;
		expect(cutoff).toBe(firstWord.end);
		expect(layout.sourceText!.slice(0, cutoff)).toBe('می\u200Cرود');
	});

	it('re-shapes a grapheme-cut Persian word so the last letter takes its final form', async () => {
		const provider = await fontPromise;
		clearRevealCache();
		const src = input('سلام', 'fa');
		const layout = layoutText(provider, src);
		const cutoff = revealCutoff(layout, 0.5, 'grapheme');
		expect(cutoff).toBe(2); // 'سل'
		const lines = revealLineLayouts(provider, src, layout, cutoff, new LayoutCache());
		expect(lines).toHaveLength(1);
		const entry = lines[0]!;
		expect(entry.prefix).not.toBeNull();
		const prefix = entry.prefix!;
		// Re-shaped as its own run: clusters restart at 0 and the lam form differs
		// from the medial form used inside the full word.
		const prefixGlyphs = prefix.lines[0]!.runs.flatMap((run) => run.glyphs);
		expect(prefixGlyphs.every((glyph) => glyph.cluster < 2)).toBe(true);
		expect(prefix.lines[0]!.logicalEnd).toBe(2);
		const fullGids = firstLineGids(layout);
		const clippedGids = layout.lines[0]!.runs
			.flatMap((run) => run.glyphs.filter((glyph) => glyph.cluster < cutoff).map((glyph) => glyph.gid));
		const prefixGids = firstLineGids(prefix);
		expect(prefixGids.length).toBeGreaterThan(0);
		expect(clippedGids.length).toBeGreaterThan(0);
		// The old clipping kept medial forms; prefix shaping gives a different gid.
		expect(prefixGids).not.toEqual(clippedGids.slice(0, prefixGids.length));
		expect(prefixGids.length).toBe(clippedGids.length);
		expect(fullGids.length).toBeGreaterThanOrEqual(prefixGids.length);
	});

	it('hides lines after the cutoff and keeps full lines unchanged', async () => {
		const provider = await fontPromise;
		clearRevealCache();
		const src = input(
			'این یک بند سه خطی است که برای آزمون شکستن خط و نمایش تدریجی نوشته شده است.',
			'fa',
			{ maxWidth: 6 * 20, wrap: true }
		);
		const layout = layoutText(provider, src);
		expect(layout.lines.length).toBeGreaterThan(1);
		const cutoff = revealCutoff(layout, 0.6, 'word');
		const lines = revealLineLayouts(provider, src, layout, cutoff, new LayoutCache());
		expect(lines.length).toBeGreaterThan(0);
		expect(lines.length).toBeLessThan(layout.lines.length);
		for (const entry of lines) {
			expect(entry.line.logicalStart).toBeLessThan(cutoff);
			if (entry.line.logicalEnd <= cutoff) expect(entry.prefix).toBeNull();
			else expect(entry.prefix).not.toBeNull();
		}
		// RTL aligned lines start at the right block edge.
		if (layout.lines[0]!.x > 0) {
			expect(lines[0]!.line.x).toBeCloseTo(layout.lines[0]!.x, 5);
		}
	});

	it('reveals LTR text by words and keeps the prefix on the left', async () => {
		const provider = await fontPromise;
		clearRevealCache();
		const src = input('hello brave new world', 'en');
		const layout = layoutText(provider, src);
		const cutoff = revealCutoff(layout, 0.5, 'word');
		const lines = revealLineLayouts(provider, src, layout, cutoff, new LayoutCache());
		const entry = lines[0]!;
		expect(entry.prefix).not.toBeNull();
		expect(entry.prefix!.width).toBeLessThan(entry.line.width);
		expect(entry.prefix!.lines[0]!.logicalEnd).toBe(cutoff);
	});

	it('uses the prefix layout cache for repeated reveals', async () => {
		const provider = await fontPromise;
		clearRevealCache();
		const cache = new LayoutCache();
		const src = input('می\u200Cرود پژوهشگر', 'fa');
		const layout = layoutText(provider, src);
		const cutoff = revealCutoff(layout, 0.5, 'grapheme');
		const first = revealLineLayouts(provider, src, layout, cutoff, cache);
		const misses = cache.stats.misses;
		const hitsBefore = cache.stats.hits;
		const second = revealLineLayouts(provider, src, layout, cutoff, cache);
		expect(second[0]!.prefix).toBe(first[0]!.prefix);
		expect(cache.stats.misses).toBe(misses);
		expect(cache.stats.hits).toBeGreaterThan(hitsBefore);
	});

	it('returns every line for full reveal (cutoff infinity)', async () => {
		const provider = await fontPromise;
		const src = input('سلام دنیا', 'fa');
		const layout = layoutText(provider, src);
		const lines = revealLineLayouts(provider, src, layout, Infinity, new LayoutCache());
		expect(lines).toHaveLength(layout.lines.length);
		expect(lines.every((entry) => entry.prefix === null)).toBe(true);
	});
});
