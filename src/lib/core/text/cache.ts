// Layout cache (docs section 11.7, TEXT-005). LRU by estimated bytes, keyed by
// content. Layouts are in em units, so the font size is not part of the key.

import type { FontProvider, TextLayoutData, TextLayoutInput } from './types.ts';
import { layoutText } from './layout.ts';
import { isPersianLocale } from './normalize.ts';

export const DEFAULT_CACHE_BYTES = 8 * 1024 * 1024;

export interface LayoutCacheKey {
	family: string;
	weight: number;
	text: string;
	lang: string;
	dir?: string;
	align?: string;
	lineHeight: number;
	maxWidthEm?: number;
	wrap: boolean;
	segments?: unknown;
	version: string;
}

/**
 * Cache key for a layout. Normalizes defaults exactly as layoutText does
 * (lineHeight default by language, wrap enabled when maxWidth is set), so two
 * inputs with the same key always produce the same layout.
 */
export function layoutKey(input: TextLayoutInput, version: string): string {
	const typo = (input.typography ?? {}) as Record<string, unknown>;
	const size = typeof typo.size === 'number' && typo.size > 0 ? typo.size : 1;
	const lang = typeof typo.lang === 'string' && typo.lang.length > 0 ? typo.lang : input.lang;
	const rawMaxWidth =
		typeof typo.maxWidth === 'number' && typo.maxWidth > 0 ? typo.maxWidth / size : undefined;
	const wrap = typo.wrap === undefined ? rawMaxWidth !== undefined : typo.wrap === true;
	const lineHeight =
		typeof typo.lineHeight === 'number' && typo.lineHeight > 0
			? typo.lineHeight
			: isPersianLocale(lang)
				? 1.6
				: 1.5;
	const key: LayoutCacheKey = {
		family: typeof typo.fontFamily === 'string' && typo.fontFamily.length > 0 ? typo.fontFamily : 'Vazirmatn',
		weight: typeof typo.weight === 'number' ? typo.weight : 400,
		text: input.text,
		lang,
		dir: input.dir ?? (typeof typo.dir === 'string' ? typo.dir : 'auto'),
		align: typeof typo.align === 'string' ? typo.align : 'start',
		lineHeight,
		...(wrap && rawMaxWidth !== undefined ? { maxWidthEm: rawMaxWidth } : {}),
		wrap,
		...(input.segments !== undefined ? { segments: input.segments } : {}),
		version
	};
	return JSON.stringify(key);
}

function estimateBytes(layout: TextLayoutData): number {
	let bytes = 96 + layout.units.length * 16 + layout.missing.length * 24;
	for (const line of layout.lines) {
		bytes += 96 + line.boxes.length * 48;
		for (const run of line.runs) bytes += 64 + run.glyphs.length * 48;
	}
	return bytes;
}

export class LayoutCache {
	private readonly entries = new Map<string, { layout: TextLayoutData; bytes: number }>();
	private totalBytes = 0;
	private readonly maxBytes: number;
	private hits = 0;
	private misses = 0;

	constructor(maxBytes: number = DEFAULT_CACHE_BYTES) {
		this.maxBytes = maxBytes;
	}

	get size(): number {
		return this.entries.size;
	}

	get bytes(): number {
		return this.totalBytes;
	}

	get stats(): { hits: number; misses: number } {
		return { hits: this.hits, misses: this.misses };
	}

	get(key: string): TextLayoutData | undefined {
		const entry = this.entries.get(key);
		if (!entry) {
			this.misses++;
			return undefined;
		}
		this.hits++;
		// Refresh recency.
		this.entries.delete(key);
		this.entries.set(key, entry);
		return entry.layout;
	}

	set(key: string, layout: TextLayoutData): void {
		const bytes = estimateBytes(layout);
		const existing = this.entries.get(key);
		if (existing) {
			this.totalBytes -= existing.bytes;
			this.entries.delete(key);
		}
		this.entries.set(key, { layout, bytes });
		this.totalBytes += bytes;
		while (this.totalBytes > this.maxBytes && this.entries.size > 0) {
			const oldest = this.entries.keys().next().value;
			if (oldest === undefined) break;
			const entry = this.entries.get(oldest)!;
			this.entries.delete(oldest);
			this.totalBytes -= entry.bytes;
		}
	}

	clear(): void {
		this.entries.clear();
		this.totalBytes = 0;
	}
}

/** Layout with an LRU cache. Same provider + input always gives the same layout. */
export function layoutTextCached(
	cache: LayoutCache,
	provider: FontProvider,
	input: TextLayoutInput,
	version: string
): TextLayoutData {
	const key = layoutKey(input, version);
	const hit = cache.get(key);
	if (hit) return hit;
	const layout = layoutText(provider, input);
	cache.set(key, layout);
	return layout;
}
