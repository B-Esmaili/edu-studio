// IR-006 compile tests: validation gate, normalization, node expansion, text
// preflight (fonts, glyphs, locale fallback), budgets, cameras and
// determinism of the compile pipeline.

import { beforeAll, describe, expect, it } from 'vitest';
import { compileScene, type CompileResult } from '../../../src/lib/core/scene/compile.ts';
import { evaluateFrame } from '../../../src/lib/core/scene/evaluate.ts';
import { createRegistry } from '../../../src/lib/core/module/registry.ts';
import { createCoreRegistry, ENGINE_VERSION } from '../../../src/lib/modules/core/registry.ts';
import { createFontProvider, type FontProvider } from '../../../src/lib/core/text/index.ts';
import { loadTestFonts } from '../text/helpers.ts';
import { fixture } from './helpers.ts';

const REGISTRY = createCoreRegistry();

let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

function compile(input: unknown, overrides: Partial<Parameters<typeof compileScene>[1]> = {}): CompileResult {
	return compileScene(input, { fonts, registry: REGISTRY, ...overrides });
}

function codes(result: CompileResult): string[] {
	return result.issues.map((issue) => issue.code);
}

describe('compile pipeline (IR-006)', () => {
	it('compiles the Phase 1 fixture into normalized nodes and resources', () => {
		const result = compile(fixture());
		expect(result.issues).toEqual([]);
		expect(result.ok).toBe(true);
		const compiled = result.compiled!;
		expect(compiled).toBeDefined();
		expect(compiled.revision).toBe(1);
		expect(compiled.settings).toEqual({
			width: 1280,
			height: 720,
			fps: 30,
			background: '#0f172a',
			contentLocale: 'en',
			digits: 'latin',
			pixelRatio: 2
		});
		expect(compiled.roots).toEqual(['scene']);
		expect(compiled.nodes.map((node) => node.id)).toEqual([
			'scene',
			'sphere-a',
			'arrow-a',
			'title-en',
			'title-fa',
			'label-en',
			'label-fa'
		]);
		expect(result.stats.nodes).toBe(7);
		expect(result.stats.derivedNodes).toBe(2);
		expect(result.stats.glyphs).toBeGreaterThan(0);
		expect(result.stats.animations).toBe(0);
		expect(compiled.resources.fonts).toEqual(['vazirmatn:400', 'vazirmatn:500']);
		expect(compiled.resources.textKeys).toHaveLength(4);
		expect(compiled.duration).toBe(0);

		const titleFa = compiled.nodeById.get('title-fa')!;
		expect(titleFa.text?.lang).toBe('fa');
		expect(titleFa.text?.dir).toBe('auto');
		expect(titleFa.text?.align).toBe('start');
		expect(titleFa.text?.anchor).toEqual([0.96, 0.16]);
		expect(titleFa.text?.layout?.lines[0]?.dir).toBe('rtl');

		const sphere = compiled.nodeById.get('sphere-a')!;
		expect(sphere.derived).toHaveLength(1);
		expect(sphere.derived[0]!.id).toBe('sphere-a/shape');
		expect(sphere.derived[0]!.type).toBe('core.mesh');
		expect(sphere.derived[0]!.material).toBeUndefined();
	});

	it('fills document setting defaults', () => {
		const doc = fixture();
		doc.settings = {};
		const result = compile(doc);
		expect(result.ok).toBe(true);
		expect(result.compiled!.settings).toMatchObject({
			width: 1280,
			height: 720,
			fps: 30,
			background: '#0f172a',
			contentLocale: 'en',
			digits: 'latin',
			pixelRatio: 2
		});
	});

	it('rejects unknown node props through the validation gate', () => {
		const doc = fixture();
		(doc.nodes[0]!.children![2]!.props as Record<string, unknown>).extra = 1;
		const result = compile(doc);
		expect(result.ok).toBe(false);
		expect(result.compiled).toBeUndefined();
		expect(codes(result)).toContain('NODE_TYPE_UNKNOWN_PROP');
	});

	it('rejects a document whose module is not registered', () => {
		const emptyRegistry = createRegistry([], {
			engineVersion: ENGINE_VERSION,
			irVersion: 1
		});
		const result = compile(fixture(), { registry: emptyRegistry });
		expect(result.ok).toBe(false);
		expect(codes(result)).toContain('MODULE_MISSING');
	});

	it('reports TEXT_FONT_NOT_LOADED when the font is not loaded', () => {
		const emptyFonts = createFontProvider([]);
		const result = compile(fixture(), { fonts: emptyFonts });
		expect(result.ok).toBe(false);
		expect(result.compiled).toBeUndefined();
		const fontIssues = result.issues.filter((issue) => issue.code === 'TEXT_FONT_NOT_LOADED');
		expect(fontIssues).toHaveLength(4);
		expect(fontIssues[0]).toMatchObject({
			severity: 'error',
			params: { font: 'vazirmatn' },
			nodeId: 'title-en',
			path: 'nodes/0/children/2/props/typography/fontFamily'
		});
	});

	it('turns missing glyphs into errors, or warnings with strictGlyphs false', () => {
		const doc = fixture();
		const title = doc.nodes[0]!.children![2]!;
		(title.props as Record<string, unknown>).text = { text: 'A\ud83d\ude00B', lang: 'en' };
		const strict = compile(doc);
		expect(strict.ok).toBe(false);
		expect(strict.issues.find((issue) => issue.code === 'TEXT_GLYPH_MISSING')).toMatchObject({
			severity: 'error',
			nodeId: 'title-en',
			params: { font: 'vazirmatn', char: '\ud83d\ude00', index: 1 }
		});

		const looseDoc = fixture();
		const looseTitle = looseDoc.nodes[0]!.children![2]!;
		(looseTitle.props as Record<string, unknown>).text = { text: 'A\ud83d\ude00B', lang: 'en' };
		(looseTitle.props as Record<string, unknown>).strictGlyphs = false;
		const loose = compile(looseDoc);
		expect(loose.ok).toBe(true);
		expect(loose.compiled).toBeDefined();
		expect(loose.issues).toEqual([
			expect.objectContaining({ code: 'TEXT_GLYPH_MISSING', severity: 'warning' })
		]);
	});

	it('warns on locale fallback and still compiles', () => {
		const doc = fixture();
		const title = doc.nodes[0]!.children![2]!;
		(title.props as Record<string, unknown>).text = { localized: { en: { text: 'Hello' } } };
		doc.settings.contentLocale = 'fa';
		const result = compile(doc);
		expect(result.ok).toBe(true);
		expect(result.compiled).toBeDefined();
		const fallback = result.issues.filter((issue) => issue.code === 'TEXT_LOCALE_FALLBACK');
		expect(fallback).toHaveLength(1);
		expect(fallback[0]).toMatchObject({
			severity: 'warning',
			nodeId: 'title-en',
			params: { locale: 'fa', fallback: 'en' }
		});
	});

	it('reports a missing text for the content locale as IR_SCHEMA', () => {
		const doc = fixture();
		const title = doc.nodes[0]!.children![2]!;
		(title.props as Record<string, unknown>).text = { localized: { de: { text: 'Hallo' } } };
		const result = compile(doc);
		expect(result.ok).toBe(false);
		expect(result.issues.find((issue) => issue.code === 'IR_SCHEMA')).toMatchObject({
			nodeId: 'title-en',
			path: 'nodes/0/children/2/props/text'
		});
	});

	it('rejects a second active camera node', () => {
		const doc = fixture();
		doc.nodes.push({ id: 'cam-a', type: 'core.camera', props: {} });
		doc.nodes.push({ id: 'cam-b', type: 'core.camera', props: {} });
		const result = compile(doc);
		expect(result.ok).toBe(false);
		const camera = result.issues.filter((issue) => issue.code === 'CAM_MULTIPLE_ACTIVE');
		expect(camera).toHaveLength(1);
		expect(camera[0]).toMatchObject({ params: { id: 'cam-b' }, nodeId: 'cam-b' });
	});

	it('enforces the glyph budget with LIMIT_GLYPHS', () => {
		const result = compile(fixture(), { limits: { glyphs: 1 } });
		expect(result.ok).toBe(false);
		const limit = result.issues.find((issue) => issue.code === 'LIMIT_GLYPHS');
		expect(limit).toMatchObject({ severity: 'error', params: { limit: 1 } });
		expect(Number(limit?.params?.count)).toBeGreaterThan(1);
	});

	it('is deterministic for the same document and fonts', () => {
		const first = compile(fixture());
		const second = compile(fixture());
		expect(first.ok && second.ok).toBe(true);
		expect(first.stats).toEqual(second.stats);
		expect(first.compiled!.resources).toEqual(second.compiled!.resources);
		expect(evaluateFrame(second.compiled!, 0)).toEqual(evaluateFrame(first.compiled!, 0));
	});
});
