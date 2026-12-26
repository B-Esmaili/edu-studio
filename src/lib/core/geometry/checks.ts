// Geometry diagnostics for scene specs (GEOM-005). Pure checks over
// GeometrySpec with injected expression evaluators and optional definitions.
// Geometry layer only: imports core/geometry and core/ir.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import type { GeometrySpec } from '../ir/types.ts';
import { evaluateCurve } from './curves.ts';
import { extrudeProfiles } from './compose/extrude.ts';
import {
	buildGeometrySpec,
	profileFromSpec,
	stableGeometryJson,
	type BuildGeometryOptions,
	type GeometryResolver
} from './primitives.ts';

/** Default vertex limit for one geometry spec (docs section 8.6). */
export const MAX_VERTICES_PER_SPEC = 50000;

/** Small bounded cache of geometry check results keyed by spec content + referenced definitions + path. */
export interface GeometryDiagnosticsCache {
	readonly entries: Map<string, readonly Diagnostic[]>;
	readonly maxEntries: number;
}

/** Create a diagnostics cache. Share it across runtimes that use the same registry and definitions. */
export function createGeometryDiagnosticsCache(maxEntries = 128): GeometryDiagnosticsCache {
	return { entries: new Map(), maxEntries: Math.max(1, Math.floor(maxEntries)) };
}

function cloneIssues(issues: readonly Diagnostic[]): Diagnostic[] {
	return issues.map((issue) => ({
		...issue,
		...(issue.params ? { params: { ...issue.params } } : {})
	}));
}

function readCache(cache: GeometryDiagnosticsCache, key: string): Diagnostic[] | null {
	const hit = cache.entries.get(key);
	if (!hit) return null;
	// Refresh LRU order on a hit.
	cache.entries.delete(key);
	cache.entries.set(key, hit);
	return cloneIssues(hit);
}

function writeCache(cache: GeometryDiagnosticsCache, key: string, issues: readonly Diagnostic[]): void {
	if (cache.entries.has(key)) cache.entries.delete(key);
	cache.entries.set(key, cloneIssues(issues));
	while (cache.entries.size > cache.maxEntries) {
		const oldest = cache.entries.keys().next().value;
		if (oldest === undefined) break;
		cache.entries.delete(oldest);
	}
}

/** Collect referenced definitions the spec uses, so their changes invalidate the cache key. */
function referencedDefinitions(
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

function diagnosticCacheKey(
	spec: GeometrySpec,
	resolveRef: GeometryResolver | undefined,
	options: BuildGeometryOptions,
	path: string
): string {
	const refs: string[] = [];
	referencedDefinitions(spec, resolveRef, new Set(), refs);
	refs.sort();
	const evaluators = `${options.evalFunction ? 'f' : '-'}${options.evalParametric ? 'p' : '-'}`;
	return `${path}|${evaluators}|${refs.join('|')}|${stableGeometryJson(spec)}`;
}

function degenerate(path: string, hint: string): Diagnostic {
	return createDiagnostic('GEOM_DEGENERATE', { path, hint });
}

function prefixPaths(issues: readonly Diagnostic[], base: string): Diagnostic[] {
	return issues.map((issue) => ({
		...issue,
		path: issue.path ? `${base}/${issue.path}` : base
	}));
}

function isFiniteMatrix(matrix: readonly number[]): boolean {
	return matrix.length === 16 && matrix.every((value) => Number.isFinite(value));
}

/** Collect geometry diagnostics for one spec. Deterministic; never throws. */
export function checkGeometrySpec(
	spec: GeometrySpec,
	resolveRef?: GeometryResolver,
	options: BuildGeometryOptions = {},
	path = 'geometry',
	depth = 0,
	cache?: GeometryDiagnosticsCache
): Diagnostic[] {
	if (depth > 16) return [degenerate(path, 'Geometry nesting is too deep.')];
	const cacheKey = depth === 0 && cache ? diagnosticCacheKey(spec, resolveRef, options, path) : null;
	if (cache && cacheKey) {
		const hit = readCache(cache, cacheKey);
		if (hit) return hit;
	}
	const issues: Diagnostic[] = [];
	switch (spec.kind) {
		case 'ref': {
			const target = resolveRef?.(spec.ref);
			if (!target) {
				issues.push(createDiagnostic('GEOM_REF_MISSING', { path: `${path}/ref`, params: { id: spec.ref } }));
			} else {
				issues.push(...checkGeometrySpec(target, resolveRef, options, path, depth + 1));
			}
			break;
		}
		case 'curve': {
			const result = evaluateCurve(spec.params.curve, options);
			issues.push(...prefixPaths(result.issues, path));
			if (!result.ok && result.issues.length === 0) issues.push(degenerate(path, 'The curve is degenerate.'));
			break;
		}
		case 'tube': {
			const result = evaluateCurve(spec.params.curve, options);
			issues.push(...prefixPaths(result.issues, path));
			if (!result.ok && result.issues.length === 0) issues.push(degenerate(path, 'The tube curve is degenerate.'));
			break;
		}
		case 'extrude': {
			issues.push(...checkGeometrySpec(spec.of, resolveRef, options, `${path}/of`, depth + 1));
			const profiles = profileFromSpec(spec.of, resolveRef, depth + 1);
			if (!profiles) {
				issues.push(degenerate(path, 'Extrusion needs a filled 2D profile (polygon, circle, ring or merge).'));
				break;
			}
			const result = extrudeProfiles(profiles, spec.depth, spec.bevel ?? 0);
			issues.push(...prefixPaths(result.issues, path));
			if (!result.ok && result.issues.length === 0) issues.push(degenerate(path, 'The profile produced no triangles.'));
			break;
		}
		case 'revolve': {
			issues.push(...checkGeometrySpec(spec.of, resolveRef, options, `${path}/of`, depth + 1));
			if (!profileFromSpec(spec.of, resolveRef, depth + 1)) {
				issues.push(degenerate(path, 'Revolve needs a filled 2D profile (polygon, circle, ring or merge).'));
			}
			break;
		}
		case 'sweep': {
			issues.push(...checkGeometrySpec(spec.profile, resolveRef, options, `${path}/profile`, depth + 1));
			if (!profileFromSpec(spec.profile, resolveRef, depth + 1)) {
				issues.push(degenerate(`${path}/profile`, 'Sweep needs a filled 2D profile.'));
			}
			const curve = evaluateCurve(spec.path, options);
			issues.push(...prefixPaths(curve.issues, `${path}/path`));
			if (!curve.ok && curve.issues.length === 0) issues.push(degenerate(`${path}/path`, 'The sweep path is degenerate.'));
			break;
		}
		case 'loft':
			spec.sections.forEach((section, index) =>
				issues.push(...checkGeometrySpec(section, resolveRef, options, `${path}/sections/${index}`, depth + 1))
			);
			break;
		case 'merge':
			spec.of.forEach((child, index) =>
				issues.push(...checkGeometrySpec(child, resolveRef, options, `${path}/of/${index}`, depth + 1))
			);
			break;
		case 'transform':
			issues.push(...checkGeometrySpec(spec.of, resolveRef, options, `${path}/of`, depth + 1));
			if (!isFiniteMatrix(spec.matrix)) issues.push(degenerate(`${path}/matrix`, 'A transform matrix needs 16 finite numbers.'));
			break;
		case 'instances':
			issues.push(...checkGeometrySpec(spec.of, resolveRef, options, `${path}/of`, depth + 1));
			break;
		case 'parametricSurface':
		case 'parametric':
			if (!options.evalParametric) {
				issues.push(degenerate(`${path}/position`, 'Parametric geometry needs an expression evaluator.'));
			} else if (!buildGeometrySpec(spec, resolveRef, depth, options)) {
				issues.push(
					degenerate(
						`${path}/position`,
						spec.kind === 'parametricSurface'
							? 'The position expression must return a finite vec3 for all u and v.'
							: 'The position expression must return a finite vec3 for all u and v.'
					)
				);
			}
			break;
		default:
			if (!buildGeometrySpec(spec, resolveRef, depth, options)) {
				issues.push(degenerate(path, 'The geometry spec is not valid or cannot be built.'));
			}
			break;
	}
	if (depth === 0) {
		const built = buildGeometrySpec(spec, resolveRef, 0, options);
		if (built && (built.kind === 'mesh' || built.kind === 'instanced')) {
			const vertices = built.data.positions.length / 3;
			if (vertices > MAX_VERTICES_PER_SPEC) {
				issues.push(
					createDiagnostic('LIMIT_VERTICES', {
						path,
						params: { count: vertices, limit: MAX_VERTICES_PER_SPEC },
						hint: 'Lower the segment counts or split the geometry into smaller specs.'
					})
				);
			}
		}
	}
	if (cache && cacheKey) writeCache(cache, cacheKey, issues);
	return issues;
}
