// TEXT-005 tests: em-unit layout cache, LRU eviction, prefix layouts and
// compile integration across font sizes.

import { beforeAll, describe, expect, it } from 'vitest';
import {
	createLayoutCache,
	estimateLayoutBytes,
	layoutCacheKey,
	layoutText,
	type FontProvider
} from '../../../src/lib/core/text/index.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import { fixture } from '../scene/helpers.ts';
import { loadTestFonts } from './helpers.ts';

const REGISTRY = createCoreRegistry();
let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

describe('layout cache (TEXT-005)', () => {
	it('returns the cached layout on a hit and tracks stats', () => {
		const cache = createLayoutCache();
		const options = { lang: 'en', align: 'start' as const };
		const first = cache.layout(fonts, 'Sphere and vector a', options);
		const second = cache.layout(fonts, 'Sphere and vector a', options);
		expect(second).toBe(first);
		expect(cache.stats()).toMatchObject({ hits: 1, misses: 1, entries: 1 });
		expect(cache.stats().bytes).toBe(estimateLayoutBytes(first));
	});

	it('invalidates on align, language, direction or wrap width changes', () => {
		const cache = createLayoutCache();
		cache.layout(fonts, 'سلام دنیا', { lang: 'fa', align: 'start' });
		cache.layout(fonts, 'سلام دنیا', { lang: 'fa', align: 'center' });
		cache.layout(fonts, 'سلام دنیا', { lang: 'fa', align: 'start', maxWidth: 2 });
		cache.layout(fonts, 'سلام دنیا', { lang: 'en', align: 'start' });
		expect(cache.stats()).toMatchObject({ hits: 0, misses: 4, entries: 4 });
		const keyA = layoutCacheKey(fonts, 'سلام دنیا', { lang: 'fa', align: 'start' });
		const keyB = layoutCacheKey(fonts, 'سلام دنیا', { lang: 'fa', align: 'center' });
		expect(keyA).not.toBe(keyB);
	});

	it('reuses layouts across font sizes (em units)', () => {
		const cache = createLayoutCache();
		const doc = fixture();
		const first = compileScene(doc, { fonts, registry: REGISTRY, layoutCache: cache });
		expect(first.ok).toBe(true);
		const missesAfterFirst = cache.stats().misses;
		expect(missesAfterFirst).toBeGreaterThan(0);

		const bigger = fixture();
		const titleNode = bigger.nodes[0]!.children!.find((node) => node.id === 'title-en')!;
		const textProps = titleNode.props as { typography: { size: number } };
		textProps.typography.size = 84;
		const second = compileScene(bigger, { fonts, registry: REGISTRY, layoutCache: cache });
		expect(second.ok).toBe(true);
		expect(cache.stats().misses).toBe(missesAfterFirst);
		expect(cache.stats().hits).toBeGreaterThan(0);
	});

	it('evicts the least recently used layout when the byte limit is reached', () => {
		const textA = 'alpha beta gamma';
		const textB = 'delta epsilon zeta';
		const textC = 'eta theta iota';
		const sizeA = estimateLayoutBytes(layoutText(fonts, textA));
		const sizeB = estimateLayoutBytes(layoutText(fonts, textB));
		const cache = createLayoutCache({ maxBytes: sizeA + sizeB });
		cache.layout(fonts, textA);
		cache.layout(fonts, textB);
		expect(cache.stats().entries).toBe(2);

		// Touch A so B becomes the least recently used entry.
		cache.layout(fonts, textA);
		cache.layout(fonts, textC);
		expect(cache.stats().evictions).toBeGreaterThan(0);
		expect(cache.stats().bytes).toBeLessThanOrEqual(cache.maxBytes);

		const hitsBefore = cache.stats().hits;
		cache.layout(fonts, textA);
		expect(cache.stats().hits).toBe(hitsBefore + 1);
		const missesBefore = cache.stats().misses;
		cache.layout(fonts, textB);
		expect(cache.stats().misses).toBe(missesBefore + 1);
	});

	it('does not store an entry larger than the byte limit', () => {
		const cache = createLayoutCache({ maxBytes: 1 });
		const first = cache.layout(fonts, 'too big');
		const second = cache.layout(fonts, 'too big');
		expect(second).toEqual(first);
		expect(cache.stats()).toMatchObject({ hits: 0, misses: 2, entries: 0, bytes: 0 });
	});

	it('caches logical prefix layouts by unit count', () => {
		const cache = createLayoutCache();
		const text = 'سلام دنیا';
		const full = cache.layout(fonts, text, { lang: 'fa' });
		const prefix = cache.prefix(fonts, text, 1, { lang: 'fa' });
		expect(prefix.width).toBeGreaterThan(0);
		expect(prefix.width).toBeLessThan(full.width);
		const again = cache.prefix(fonts, text, 1, { lang: 'fa' });
		expect(again).toBe(prefix);
		expect(cache.stats().prefixMisses).toBe(1);
		expect(cache.stats().prefixHits).toBe(1);

		const all = cache.prefix(fonts, text, 99, { lang: 'fa' });
		expect(all.width).toBeCloseTo(full.width, 9);

		const grapheme = cache.prefix(fonts, 'abc', 1, { lang: 'en', unit: 'grapheme' });
		expect(grapheme.width).toBeGreaterThan(0);
		expect(grapheme.width).toBeLessThan(full.width);
	});

	it('clear empties the cache and keeps the same layout result', () => {
		const cache = createLayoutCache();
		const before = cache.layout(fonts, 'abcd');
		cache.clear();
		expect(cache.stats().entries).toBe(0);
		expect(cache.stats().bytes).toBe(0);
		const after = cache.layout(fonts, 'abcd');
		expect(after).toEqual(before);
	});
});
