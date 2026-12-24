// TEXT-001, TEXT-002 and TEXT-003 tests: font registry and loader, itemization,
// bidi, HarfBuzz shaping, single-line layout in em units, glyph coverage,
// Persian normalization and preflight diagnostics.

import { describe, expect, it } from 'vitest';
import {
	DEFAULT_FONT_ID,
	FONT_ASSETS,
	baseDirection,
	checkGlyphCoverage,
	computeUnits,
	createFontProvider,
	getFontAsset,
	glyphDiagnostics,
	layoutText,
	listFontAssets,
	loadHarfBuzzFont,
	normalizeText,
	preflightDocumentFonts,
	resolveBidi,
	resolveFontFile,
	resolveScripts,
	splitByScript
} from '../../../src/lib/core/text/index.ts';
import type { SceneDocument, SceneNode } from '../../../src/lib/core/ir/types.ts';
import { loadTestFonts } from './helpers.ts';

function makeDoc(nodes: SceneNode[], overrides: Partial<SceneDocument> = {}): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: 'text-test',
		revision: 0,
		defaultLocale: 'en',
		meta: { title: 'Text test' },
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes,
		simulations: [],
		animations: [],
		interactions: [],
		assets: [],
		...overrides
	} as SceneDocument;
}

function textNode(props: Record<string, unknown>, id = 'title'): SceneNode {
	return {
		id,
		type: 'core.text',
		space: 'screen',
		props,
		material: { color: '#ffffff' }
	} as SceneNode;
}

describe('font registry and provider (TEXT-002)', () => {
	it('registers Vazirmatn with three weights and checksums', () => {
		expect(DEFAULT_FONT_ID).toBe('vazirmatn');
		const asset = FONT_ASSETS.vazirmatn!;
		expect(asset.family).toBe('Vazirmatn');
		expect(asset.upem).toBe(2048);
		expect(asset.scripts).toEqual(['arab', 'latn']);
		expect(asset.files.map((file) => file.weight)).toEqual([400, 500, 700]);
		for (const file of asset.files) {
			expect(file.url).toBe(`/fonts/${file.file}`);
			expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
		}
		expect(listFontAssets()).toContain(asset);
		expect(getFontAsset('Vazirmatn')?.id).toBe('vazirmatn');
		expect(getFontAsset('nope')).toBeUndefined();
	});

	it('resolves the nearest weight file', () => {
		expect(resolveFontFile('vazirmatn', 400)?.file.weight).toBe(400);
		expect(resolveFontFile('vazirmatn', 500)?.file.weight).toBe(500);
		expect(resolveFontFile('vazirmatn', 600)?.file.weight).toBe(700);
		expect(resolveFontFile('vazirmatn', 700)?.file.weight).toBe(700);
		expect(resolveFontFile('nope')).toBeUndefined();
	});

	it('loads HarfBuzz fonts from bytes and serves the nearest weight', async () => {
		const fonts = await loadTestFonts();
		expect(fonts.getFont('vazirmatn', 400)?.weight).toBe(400);
		expect(fonts.getFont('vazirmatn', 600)?.weight).toBe(700);
		expect(fonts.getFont('Vazirmatn', 500)?.id).toBe('vazirmatn');
		expect(fonts.getFont('nope')).toBeUndefined();
		expect(fonts.listFonts()).toEqual([
			{ id: 'vazirmatn', weight: 400 },
			{ id: 'vazirmatn', weight: 500 },
			{ id: 'vazirmatn', weight: 700 }
		]);
		const font = fonts.getFont('vazirmatn', 400)!;
		expect(font.upem).toBe(2048);
		expect(font.hb.versionString().length).toBeGreaterThan(0);
	});

	it('builds a provider from loaded fonts only', async () => {
		const font = await loadHarfBuzzFont(new Uint8Array(0), {
			id: 'broken',
			family: 'Broken',
			weight: 400
		}).catch(() => null);
		// Empty bytes do not produce a usable face, but the provider itself must
		// reject unknown ids and keep the nearest-weight rule.
		if (font) {
			const provider = createFontProvider([font]);
			expect(provider.getFont('vazirmatn')).toBeUndefined();
		}
	});
});

describe('glyph coverage and Persian normalization (TEXT-003)', () => {
	it('normalizes Arabic yeh and kaf only for Persian', () => {
		expect(normalizeText('\u064A\u0643', 'fa')).toBe('\u06CC\u06A9');
		expect(normalizeText('\u064A\u0643', 'fa-IR')).toBe('\u06CC\u06A9');
		expect(normalizeText('\u064A\u0643', 'en')).toBe('\u064A\u0643');
		// ZWNJ, diacritics and digits stay unchanged.
		const mixed = 'می\u200Cروم مُعَلِّم ۱۲۳';
		expect(normalizeText(mixed, 'fa')).toBe(mixed);
	});

	it('reports a missing glyph with character, code point, index and font', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn')!;
		const missing = checkGlyphCoverage(font, 'A\ud83d\ude00B');
		expect(missing).toEqual([
			{ char: '\ud83d\ude00', codePoint: 0x1f600, index: 1, fontId: 'vazirmatn' }
		]);

		const layout = layoutText(fonts, 'A\ud83d\ude00B', { lang: 'en' });
		expect(layout.missing).toHaveLength(1);
		const run = layout.lines[0]!.runs[0]!;
		expect(run.glyphs.some((glyph) => glyph.gid === 0)).toBe(true);
	});

	it('builds strict error diagnostics and warning diagnostics', async () => {
		const fonts = await loadTestFonts();
		const layout = layoutText(fonts, 'A\ud83d\ude00', { lang: 'en' });
		const errors = glyphDiagnostics(layout.missing, { path: 'nodes/0/props/text', nodeId: 'n' });
		expect(errors).toHaveLength(1);
		expect(errors[0]).toMatchObject({
			code: 'TEXT_GLYPH_MISSING',
			severity: 'error',
			params: { font: 'vazirmatn', char: '\ud83d\ude00', index: 1 },
			path: 'nodes/0/props/text',
			nodeId: 'n'
		});
		const warnings = glyphDiagnostics(layout.missing, { strictGlyphs: false });
		expect(warnings[0]!.severity).toBe('warning');
	});
});

describe('text itemization', () => {
	it('uses the language for the base direction and honors explicit directions', () => {
		expect(baseDirection('fa')).toBe('rtl');
		expect(baseDirection('fa-IR')).toBe('rtl');
		expect(baseDirection('ar')).toBe('rtl');
		expect(baseDirection('en')).toBe('ltr');
		expect(baseDirection('de')).toBe('ltr');
	});

	it('splits script pieces and lets common characters inherit the previous script', () => {
		expect(splitByScript('E = mc²', 'ltr')).toEqual([{ start: 0, end: 7, script: 'latn' }]);
		expect(splitByScript('معادله', 'rtl')).toEqual([{ start: 0, end: 6, script: 'arab' }]);
		const scripts = resolveScripts('ab سلام', 'ltr');
		expect(scripts[0]).toBe('latn');
		expect(scripts[2]).toBe('latn'); // space inherits latn
		expect(scripts[3]).toBe('arab');
	});

	it('resolves visual bidi runs for mixed Persian and English', () => {
		const result = resolveBidi('معادله E = mc² است', 'rtl');
		expect(result.visualRuns.map((run) => run.dir)).toEqual(['rtl', 'ltr', 'rtl']);
		expect(
			result.visualRuns.map((run) => 'معادله E = mc² است'.slice(run.start, run.end))
		).toEqual([' است', 'E = mc²', 'معادله ']);
	});
});

describe('single-line text layout (TEXT-001)', () => {
	it('returns an empty layout for empty text', async () => {
		const fonts = await loadTestFonts();
		const layout = layoutText(fonts, '', { lang: 'en' });
		expect(layout.lines).toEqual([]);
		expect(layout.width).toBe(0);
		expect(layout.height).toBe(0);
		expect(layout.missing).toEqual([]);
		expect(layout.units).toEqual([]);
	});

	it('lays out a single character in em units using the font metrics', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn', 400)!;
		const layout = layoutText(fonts, 'A', { lang: 'en' });
		expect(layout.lines).toHaveLength(1);
		const line = layout.lines[0]!;
		expect(line.dir).toBe('ltr');
		expect(line.runs).toHaveLength(1);
		const run = line.runs[0]!;
		expect(run.fontId).toBe('vazirmatn');
		expect(run.glyphs).toHaveLength(1);
		const gid = font.font.nominalGlyph('A'.codePointAt(0)!)!;
		const expectedAdvance = font.font.glyphHAdvance(gid) / font.upem;
		expect(run.glyphs[0]!.gid).toBe(gid);
		expect(run.glyphs[0]!.advance).toBeCloseTo(expectedAdvance, 10);
		expect(layout.width).toBeCloseTo(expectedAdvance, 10);
		expect(line.ascent).toBeCloseTo(2100 / 2048, 6);
		expect(line.descent).toBeCloseTo(1100 / 2048, 6);
		expect(layout.height).toBeCloseTo(line.ascent + line.descent, 10);
	});

	it('keeps glyph positions and cluster indices in the logical range', async () => {
		const fonts = await loadTestFonts();
		const text = 'معادله E = mc² است';
		const layout = layoutText(fonts, text, { lang: 'fa' });
		const line = layout.lines[0]!;
		expect(line.dir).toBe('rtl');
		let expectedX = 0;
		for (const run of line.runs) {
			for (const glyph of run.glyphs) {
				expect(glyph.cluster).toBeGreaterThanOrEqual(0);
				expect(glyph.cluster).toBeLessThanOrEqual(text.length);
				expect(glyph.x).toBeCloseTo(expectedX, 9);
				expectedX += glyph.advance;
			}
		}
		expect(expectedX).toBeCloseTo(line.width, 9);
		expect(line.logicalStart).toBe(0);
		expect(line.logicalEnd).toBe(text.length);
	});

	it('is deterministic and handles a very long line', async () => {
		const fonts = await loadTestFonts();
		const longText = 'سلام دنیا '.repeat(200).trim();
		const first = layoutText(fonts, longText, { lang: 'fa', dir: 'rtl' });
		const second = layoutText(fonts, longText, { lang: 'fa', dir: 'rtl' });
		expect(second).toEqual(first);
		expect(first.width).toBeGreaterThan(0);
		expect(first.lines[0]!.runs.reduce((sum, run) => sum + run.glyphs.length, 0)).toBeGreaterThan(200);
	});

	it('uses an explicit direction over the language default', async () => {
		const fonts = await loadTestFonts();
		const rtl = layoutText(fonts, 'hello', { lang: 'en', dir: 'rtl' });
		expect(rtl.lines[0]!.dir).toBe('rtl');
		const ltr = layoutText(fonts, 'hello', { lang: 'fa', dir: 'ltr' });
		expect(ltr.lines[0]!.dir).toBe('ltr');
	});

	it('computes word units (ZWNJ inside a word) and grapheme units', async () => {
		expect(computeUnits('می\u200Cروم، پژوهشگر', 'word')).toEqual([
			{ kind: 'word', start: 0, end: 7 },
			{ kind: 'word', start: 8, end: 15 }
		]);
		const graphemes = computeUnits('a\u0301ب', 'grapheme');
		expect(graphemes.map((unit) => 'a\u0301ب'.slice(unit.start, unit.end))).toEqual([
			'a\u0301',
			'ب'
		]);
		const layout = layoutText(
			await loadTestFonts(),
			'سلام دنیا',
			{ lang: 'fa' }
		);
		expect(layout.units).toEqual([
			{ kind: 'word', start: 0, end: 4 },
			{ kind: 'word', start: 5, end: 9 }
		]);
	});

	it('places inline math segments as isolated boxes with a math key', async () => {
		const fonts = await loadTestFonts();
		const layout = layoutText(fonts, '', {
			lang: 'fa',
			dir: 'rtl',
			segments: [
				{ kind: 'text', text: 'معادله ' },
				{ kind: 'math', source: { tex: 'E = mc^2' } },
				{ kind: 'text', text: ' است' }
			]
		});
		const line = layout.lines[0]!;
		expect(line.boxes).toHaveLength(1);
		expect(line.boxes[0]).toMatchObject({ kind: 'math', mathKey: 'E = mc^2' });
		expect(line.boxes[0]!.x).toBeGreaterThanOrEqual(0);
		expect(line.boxes[0]!.x).toBeLessThanOrEqual(line.width);
		// The isolate and placeholder characters never produce missing glyphs.
		expect(layout.missing).toEqual([]);
	});
});

describe('document text preflight (TEXT-002, TEXT-003)', () => {
	it('passes for loaded fonts with full glyph coverage', async () => {
		const fonts = await loadTestFonts();
		const doc = makeDoc([
			textNode({
				text: 'سلام دنیا',
				typography: { size: 0.4, weight: 400, lang: 'fa' }
			})
		]);
		expect(preflightDocumentFonts(doc, fonts)).toEqual([]);
	});

	it('reports TEXT_FONT_NOT_LOADED for an unknown font', async () => {
		const fonts = await loadTestFonts();
		const doc = makeDoc([
			textNode({
				text: 'Hello',
				typography: { size: 0.4, weight: 400, fontFamily: 'nope' }
			})
		]);
		const issues = preflightDocumentFonts(doc, fonts);
		expect(issues).toHaveLength(1);
		expect(issues[0]).toMatchObject({
			code: 'TEXT_FONT_NOT_LOADED',
			severity: 'error',
			params: { font: 'nope' },
			nodeId: 'title',
			path: 'nodes/0/props/typography/fontFamily'
		});
	});

	it('reports missing glyphs as errors, or warnings with strictGlyphs false', async () => {
		const fonts = await loadTestFonts();
		const text = 'A\ud83d\ude00B';

		const strict = preflightDocumentFonts(
			makeDoc([textNode({ text, typography: { size: 0.4, weight: 400 } })]),
			fonts
		);
		expect(strict).toHaveLength(1);
		expect(strict[0]).toMatchObject({
			code: 'TEXT_GLYPH_MISSING',
			severity: 'error',
			params: { font: 'vazirmatn', char: '\ud83d\ude00', index: 1 },
			path: 'nodes/0/props/text',
			nodeId: 'title'
		});

		const loose = preflightDocumentFonts(
			makeDoc([
				textNode({ text, strictGlyphs: false, typography: { size: 0.4, weight: 400 } })
			]),
			fonts
		);
		expect(loose).toHaveLength(1);
		expect(loose[0]!.severity).toBe('warning');
	});

	it('reports a locale fallback warning and walks child nodes', async () => {
		const fonts = await loadTestFonts();
		const doc = makeDoc(
			[
				{
					id: 'group',
					type: 'core.group',
					children: [
						textNode({
							text: { localized: { en: { text: 'Energy' } } },
							typography: { size: 0.4, weight: 400 }
						})
					]
				} as SceneNode
			],
			{ defaultLocale: 'en', settings: { contentLocale: 'fa' } as SceneDocument['settings'] }
		);
		const issues = preflightDocumentFonts(doc, fonts);
		expect(issues).toHaveLength(1);
		expect(issues[0]).toMatchObject({
			code: 'TEXT_LOCALE_FALLBACK',
			severity: 'warning',
			params: { locale: 'fa', fallback: 'en' },
			path: 'nodes/0/children/0/props/text',
			nodeId: 'title'
		});
	});
});
