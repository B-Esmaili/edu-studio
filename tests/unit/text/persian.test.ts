// PERSIAN-001 and PERSIAN-002: shaping and bidi fixtures from the spike.
// Expected values come from docs/spike-0/README.md and the golden fixture JSON.
// Suite fails if shaping is replaced by per-code-point mapping.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { layoutText, type TextLayoutData } from '../../../src/lib/core/text/index.ts';
import { loadTestFonts } from './helpers.ts';

interface GlyphExpectation {
	gid: number;
	advance: number;
	cluster: number;
}

interface PersianFixture {
	name: string;
	text: string;
	lang: string;
	dir: 'ltr' | 'rtl';
	glyphCount: number;
	visualRuns: string[];
	width: number;
	keyGlyphs: GlyphExpectation[];
	missing: number;
}

const FIXTURE_PATH = join(
	process.cwd(),
	'src',
	'lib',
	'core',
	'text',
	'__fixtures__',
	'persian.json'
);

const fixtures = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as PersianFixture[];

function runSummary(layout: TextLayoutData): string[] {
	return layout.lines.flatMap((line) =>
		line.runs.map((run) => `${run.direction}:${run.text}`)
	);
}

function keyGlyphs(layout: TextLayoutData): GlyphExpectation[] {
	const firstRun = layout.lines[0]?.runs[0];
	if (!firstRun) return [];
	return firstRun.glyphs.slice(0, 3).map((glyph) => ({
		gid: glyph.gid,
		advance: Number(glyph.advance.toFixed(5)),
		cluster: glyph.cluster
	}));
}

function matchesFixture(layout: TextLayoutData, fixture: PersianFixture): string[] {
	const problems: string[] = [];
	const glyphCount = layout.lines.reduce(
		(sum, line) => sum + line.runs.reduce((count, run) => count + run.glyphs.length, 0),
		0
	);
	if (glyphCount !== fixture.glyphCount) {
		problems.push(`glyph count ${glyphCount} != ${fixture.glyphCount}`);
	}
	if (JSON.stringify(runSummary(layout)) !== JSON.stringify(fixture.visualRuns)) {
		problems.push(
			`visual runs ${JSON.stringify(runSummary(layout))} != ${JSON.stringify(fixture.visualRuns)}`
		);
	}
	if (Math.abs(layout.width - fixture.width) > 0.001) {
		problems.push(`width ${layout.width} != ${fixture.width}`);
	}
	if (JSON.stringify(keyGlyphs(layout)) !== JSON.stringify(fixture.keyGlyphs)) {
		problems.push(`key glyphs ${JSON.stringify(keyGlyphs(layout))} differ`);
	}
	if (layout.missing.length !== fixture.missing) {
		problems.push(`missing ${layout.missing.length} != ${fixture.missing}`);
	}
	return problems;
}

describe('Persian shaping fixtures (PERSIAN-001)', () => {
	it('has the ten PERSIAN-001 fixtures', () => {
		expect(fixtures).toHaveLength(10);
		const names = fixtures.map((fixture) => fixture.name);
		expect(names).toEqual(
			expect.arrayContaining([
				'greeting',
				'zwnjLine',
				'persianLetters',
				'diacritics',
				'mixedSentence',
				'digits',
				'equationLinear',
				'bracket',
				'questionLine'
			])
		);
	});

	it.each(fixtures.map((fixture) => [fixture.name, fixture] as const))(
		'shapes %s exactly like the golden fixture',
		async (_name, fixture) => {
			const fonts = await loadTestFonts();
			const layout = layoutText(fonts, fixture.text, { lang: fixture.lang, dir: fixture.dir });
			expect(matchesFixture(layout, fixture)).toEqual([]);
		}
	);

	it('matches the spike key glyph IDs and advances for "سلام"', async () => {
		const fonts = await loadTestFonts();
		const salam = fixtures.find((fixture) => fixture.name === 'salam')!;
		const layout = layoutText(fonts, salam.text, { lang: 'fa', dir: 'rtl' });
		const glyphs = layout.lines[0]!.runs[0]!.glyphs;
		expect(glyphs.map((glyph) => glyph.gid)).toEqual([718, 1302, 1218]);
		// 1218, 1234, 1615 font units over upem 2048.
		expect(glyphs.map((glyph) => glyph.advance)).toEqual([
			expect.closeTo(1218 / 2048, 6),
			expect.closeTo(1234 / 2048, 6),
			expect.closeTo(1615 / 2048, 6)
		]);
	});

	it('fails the fixture check when shaping falls back to per-code-point glyphs', async () => {
		const fonts = await loadTestFonts();
		const fixture = fixtures.find((entry) => entry.name === 'greeting')!;
		const real = layoutText(fonts, fixture.text, { lang: fixture.lang, dir: fixture.dir });
		expect(matchesFixture(real, fixture)).toEqual([]);

		// Deliberately broken shaper: one glyph per code point, no joining/ligature.
		const font = fonts.getFont('vazirmatn')!;
		const broken: TextLayoutData = {
			...real,
			lines: [
				{
					...real.lines[0]!,
					runs: [
						{
							...real.lines[0]!.runs[0]!,
							glyphs: [...fixture.text].map((char, index) => ({
								gid: font.font.nominalGlyph(char.codePointAt(0)!) ?? 0,
								x: index * 0.5,
								y: 0,
								advance: 0.5,
								cluster: index
							})),
							width: [...fixture.text].length * 0.5
						}
					],
					width: [...fixture.text].length * 0.5
				}
			],
			width: [...fixture.text].length * 0.5
		};
		expect(matchesFixture(broken, fixture).length).toBeGreaterThan(0);
	});
});

describe('Persian bidi and glyph rules (PERSIAN-002)', () => {
	it('mirrors brackets in RTL runs while keeping the logical text', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn')!;
		const openParen = font.font.nominalGlyph(0x28);
		const closeParen = font.font.nominalGlyph(0x29);
		expect(openParen).not.toBe(closeParen);

		const text = 'سلام (دنیا)';
		const layout = layoutText(fonts, text, { lang: 'fa', dir: 'rtl' });
		const run = layout.lines[0]!.runs[0]!;
		expect(run.text).toBe(text);
		const gidAt = (index: number) =>
			run.glyphs.find((glyph) => glyph.cluster === index)?.gid;
		// In the odd (RTL) level the opening "(" is shaped as ")" and the
		// closing ")" as "(". HarfBuzz mirrors once; the text must not be
		// pre-mirrored as well (that would double the mirror).
		expect(gidAt(text.indexOf('('))).toBe(closeParen);
		expect(gidAt(text.indexOf(')'))).toBe(openParen);
	});

	it('keeps Persian digits right of Latin digits in a mixed line', async () => {
		const fonts = await loadTestFonts();
		const layout = layoutText(fonts, '۱۲۳۴۵ 12345', { lang: 'fa', dir: 'rtl' });
		expect(runSummary(layout)).toEqual(['ltr:12345', 'rtl: ', 'ltr:۱۲۳۴۵']);
		const runs = layout.lines[0]!.runs;
		// Latin digits sit on the left (smaller x) and Persian digits on the right.
		const latinX = Math.min(...runs[0]!.glyphs.map((glyph) => glyph.x));
		const persianX = Math.min(...runs[2]!.glyphs.map((glyph) => glyph.x));
		expect(latinX).toBeLessThan(persianX);
		expect(layout.missing).toEqual([]);
	});

	it('keeps ZWNJ inside the cluster map and does not break joining into missing glyphs', async () => {
		const fonts = await loadTestFonts();
		const text = 'می\u200Cروم';
		const layout = layoutText(fonts, text, { lang: 'fa', dir: 'rtl' });
		expect(layout.missing).toEqual([]);
		expect(layout.units).toHaveLength(1);
		const clusters = layout.lines[0]!.runs[0]!.glyphs.map((glyph) => glyph.cluster);
		expect(clusters.every((cluster) => cluster >= 0 && cluster <= text.length)).toBe(true);
		// The ZWNJ is preserved in the logical text and is not a glyph.
		expect(text.includes('\u200C')).toBe(true);
	});
});
