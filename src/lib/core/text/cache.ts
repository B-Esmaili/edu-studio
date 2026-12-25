// Layout cache in em units with LRU eviction and prefix layouts (TEXT-005,
// docs section 11.7). Because layouts are in em units, changing the font size
// does not invalidate entries. Cache keys include the font face, weight, text,
// language, direction, wrap width, alignment, wrap flag, segments, line break
// version and layout version.

import type { FontProvider } from './fonts/provider.ts';
import { DEFAULT_FONT_ID } from './fonts/registry.ts';
import { computeUnits } from './coverage.ts';
import { normalizeText } from './itemize.ts';
import { LINEBREAK_VERSION } from './linebreak.ts';
import { layoutText, TEXT_LAYOUT_VERSION } from './layout.ts';
import type { LayoutTextOptions, TextLayoutData, TextUnitKind } from './types.ts';

/** Default byte cap for cached text layout data (section 11.7: 8 MB). */
export const DEFAULT_LAYOUT_CACHE_BYTES = 8 * 1024 * 1024;

export interface LayoutCacheOptions {
	/** Byte limit for cached layouts (LRU eviction). Default 8 MB. */
	maxBytes?: number;
}

export interface LayoutCacheStats {
	hits: number;
	misses: number;
	prefixHits: number;
	prefixMisses: number;
	evictions: number;
	entries: number;
	bytes: number;
}

export interface PrefixLayoutOptions extends LayoutTextOptions {
	/** Unit kind for the logical prefix. Default "word" (section 11.9). */
	unit?: TextUnitKind;
}

interface CacheEntry {
	key: string;
	layout: TextLayoutData;
	bytes: number;
}

function fnv1a(input: string): string {
	let a = 0x811c9dc5;
	let b = 0x9e3779b9;
	for (let i = 0; i < input.length; i++) {
		const code = input.charCodeAt(i);
		a ^= code;
		a = Math.imul(a, 0x01000193);
		b ^= code + i;
		b = Math.imul(b, 0x85ebca6b);
	}
	return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}

/** Estimated size of one cached layout in bytes (UTF-16 code units, 2 bytes each). */
export function estimateLayoutBytes(layout: TextLayoutData): number {
	return JSON.stringify(layout).length * 2;
}

/** Stable cache key for one layout call. Size is absent by design (em units). */
export function layoutCacheKey(
	provider: FontProvider,
	text: string,
	options: LayoutTextOptions = {}
): string {
	const fontId = options.fontId ?? DEFAULT_FONT_ID;
	const weight = options.weight ?? 400;
	const loaded = provider.getFont(fontId, weight);
	const face = loaded ? `${loaded.id}:${loaded.weight}:${loaded.upem}` : 'missing';
	const parts = [
		`layout=${TEXT_LAYOUT_VERSION}`,
		`breaks=${LINEBREAK_VERSION}`,
		`face=${face}`,
		`weight=${weight}`,
		`lang=${options.lang ?? 'en'}`,
		`dir=${options.dir ?? 'auto'}`,
		`align=${options.align ?? 'start'}`,
		`wrap=${options.wrap === false ? 'false' : 'true'}`,
		`maxWidth=${options.maxWidth ?? ''}`,
		`lineHeight=${options.lineHeight ?? 1.5}`,
		`segments=${options.segments ? JSON.stringify(options.segments) : ''}`,
		`text=${text}`
	];
	return `${String(options.maxWidth ?? '')}:${String(options.align ?? 'start')}:${fnv1a(parts.join('\u0001'))}`;
}

export interface LayoutCache {
	readonly maxBytes: number;
	/** Lay out text or return the cached layout (LRU touch on hit). */
	layout(provider: FontProvider, text: string, options?: LayoutTextOptions): TextLayoutData;
	/**
	 * Lay out the logical prefix that covers the first `unitCount` units
	 * (logical reading order; line breaks inside the prefix stay). Cached by
	 * `(text, unitCount, unit, options)`. The hidden remainder keeps its space
	 * later in reveal animation (TEXT-008).
	 */
	prefix(
		provider: FontProvider,
		text: string,
		unitCount: number,
		options?: PrefixLayoutOptions
	): TextLayoutData;
	clear(): void;
	stats(): LayoutCacheStats;
}

/**
 * Create a layout cache. `maxBytes` defaults to 8 MB; LRU eviction removes the
 * least recently used layouts. An entry larger than the limit is not stored.
 */
export function createLayoutCache(options: LayoutCacheOptions = {}): LayoutCache {
	const maxBytes =
		options.maxBytes !== undefined && options.maxBytes > 0
			? options.maxBytes
			: DEFAULT_LAYOUT_CACHE_BYTES;
	const entries = new Map<string, CacheEntry>();
	let bytes = 0;
	let hits = 0;
	let misses = 0;
	let prefixHits = 0;
	let prefixMisses = 0;
	let evictions = 0;

	const touch = (key: string, entry: CacheEntry): void => {
		entries.delete(key);
		entries.set(key, entry);
	};

	const evictFor = (incoming: number): void => {
		while (bytes + incoming > maxBytes && entries.size > 0) {
			const oldestKey = entries.keys().next().value as string;
			const oldest = entries.get(oldestKey)!;
			entries.delete(oldestKey);
			bytes -= oldest.bytes;
			evictions += 1;
		}
	};

	const store = (key: string, layout: TextLayoutData): void => {
		const size = estimateLayoutBytes(layout);
		if (size > maxBytes) return;
		const existing = entries.get(key);
		if (existing) {
			entries.delete(key);
			bytes -= existing.bytes;
		}
		evictFor(size);
		entries.set(key, { key, layout, bytes: size });
		bytes += size;
	};

	const cache: LayoutCache = {
		maxBytes,
		layout(provider, text, layoutOptions = {}) {
			const key = layoutCacheKey(provider, text, layoutOptions);
			const hit = entries.get(key);
			if (hit) {
				hits += 1;
				touch(key, hit);
				return hit.layout;
			}
			misses += 1;
			const layout = layoutText(provider, text, layoutOptions);
			store(key, layout);
			return layout;
		},
		prefix(provider, text, unitCount, prefixOptions = {}) {
			const { unit = 'word', ...layoutOptions } = prefixOptions;
			const count = Number.isInteger(unitCount) ? Math.max(0, unitCount) : 0;
			const baseKey = layoutCacheKey(provider, text, layoutOptions);
			const key = `prefix:${unit}:${count}:${baseKey}`;
			const hit = entries.get(key);
			if (hit) {
				prefixHits += 1;
				touch(key, hit);
				return hit.layout;
			}
			prefixMisses += 1;
			const lang = layoutOptions.lang?.trim() ? layoutOptions.lang : 'en';
			const normalized = normalizeText(text, lang);
			const units = computeUnits(normalized, unit);
			const visible = Math.min(count, units.length);
			const end = visible === 0 ? 0 : (units[visible - 1]?.end ?? 0);
			const layout = cache.layout(provider, normalized.slice(0, end), layoutOptions);
			store(key, layout);
			return layout;
		},
		clear() {
			entries.clear();
			bytes = 0;
		},
		stats() {
			return {
				hits,
				misses,
				prefixHits,
				prefixMisses,
				evictions,
				entries: entries.size,
				bytes
			};
		}
	};
	return cache;
}
