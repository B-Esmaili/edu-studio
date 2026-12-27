// Shared geometry build cache. The binder and geometry diagnostics use one
// cache per session so each spec is built once for the same content,
// referenced definitions and evaluator scope.

import type { GeometrySpec } from '../ir/types.ts';
import {
	buildGeometrySpec,
	stableGeometryJson,
	type BuildGeometryOptions,
	type BuiltGeometry,
	type GeometryResolver
} from './primitives.ts';

/** Bounded LRU cache of neutral geometry builds (null caches a failed build). */
export interface GeometryBuildCache {
	readonly entries: Map<string, BuiltGeometry | null>;
	readonly maxEntries: number;
	readonly scopes: WeakMap<object, number>;
	nextScope: number;
	/** Number of cache hits since creation (profiling). */
	hits: number;
	/** Number of cache misses since creation (profiling). */
	misses: number;
}

export function createGeometryBuildCache(maxEntries = 64): GeometryBuildCache {
	return {
		entries: new Map(),
		maxEntries: Math.max(1, Math.floor(maxEntries)),
		scopes: new WeakMap(),
		nextScope: 1,
		hits: 0,
		misses: 0
	};
}

/** Collect referenced definitions the spec uses, so their changes invalidate the cache key. */
export function referencedDefinitions(
	value: unknown,
	resolveRef: GeometryResolver | undefined,
	seen: Set<string>,
	out: string[],
	depth = 0
): void {
	if (depth > 32) return;
	if (Array.isArray(value)) {
		for (const item of value) referencedDefinitions(item, resolveRef, seen, out, depth + 1);
		return;
	}
	if (value === null || typeof value !== 'object') return;
	const record = value as Record<string, unknown>;
	if (record.kind === 'ref' && typeof record.ref === 'string') {
		const id = record.ref;
		if (seen.has(id)) return;
		seen.add(id);
		const target = resolveRef?.(id);
		if (target) {
			out.push(`${id}:${stableGeometryJson(target)}`);
			referencedDefinitions(target, resolveRef, seen, out, depth + 1);
		} else {
			out.push(`${id}:<missing>`);
		}
		return;
	}
	for (const child of Object.values(record)) {
		referencedDefinitions(child, resolveRef, seen, out, depth + 1);
	}
}

/** Cache key: evaluator scope, evaluator presence, referenced definitions and spec content. */
export function geometryBuildKey(
	spec: GeometrySpec,
	resolveRef: GeometryResolver | undefined,
	options: BuildGeometryOptions,
	cache: GeometryBuildCache
): string {
	const refs: string[] = [];
	referencedDefinitions(spec, resolveRef, new Set(), refs);
	refs.sort();
	let scope = 0;
	if (options.cacheScope) {
		const known = cache.scopes.get(options.cacheScope);
		if (known !== undefined) scope = known;
		else {
			scope = cache.nextScope++;
			cache.scopes.set(options.cacheScope, scope);
		}
	}
	const evaluators = `${options.evalFunction ? 'f' : '-'}${options.evalParametric ? 'p' : '-'}`;
	return `${scope}|${evaluators}|${refs.join('|')}|${stableGeometryJson(spec)}`;
}

/** Return a cached build, or undefined on a miss. A null result is a cached failure. */
export function getCachedGeometryBuild(
	cache: GeometryBuildCache,
	key: string
): BuiltGeometry | null | undefined {
	if (!cache.entries.has(key)) {
		cache.misses++;
		return undefined;
	}
	cache.hits++;
	const value = cache.entries.get(key) ?? null;
	// Refresh LRU order on a hit.
	cache.entries.delete(key);
	cache.entries.set(key, value);
	return value;
}

/** Store a build result and evict the oldest entries above the cap. */
export function setCachedGeometryBuild(
	cache: GeometryBuildCache,
	key: string,
	built: BuiltGeometry | null
): void {
	if (cache.entries.has(key)) cache.entries.delete(key);
	cache.entries.set(key, built);
	while (cache.entries.size > cache.maxEntries) {
		const oldest = cache.entries.keys().next().value;
		if (oldest === undefined) break;
		cache.entries.delete(oldest);
	}
}

/** Build a spec through the shared cache. Returns null for unsupported or invalid specs. */
export function buildGeometrySpecCached(
	spec: GeometrySpec,
	resolveRef: GeometryResolver | undefined,
	options: BuildGeometryOptions,
	cache: GeometryBuildCache
): BuiltGeometry | null {
	const key = geometryBuildKey(spec, resolveRef, options, cache);
	const hit = getCachedGeometryBuild(cache, key);
	if (hit !== undefined) return hit;
	const built = buildGeometrySpec(spec, resolveRef, 0, options);
	setCachedGeometryBuild(cache, key, built);
	return built;
}
