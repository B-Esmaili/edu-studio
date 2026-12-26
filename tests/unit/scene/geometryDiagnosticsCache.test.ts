// Geometry diagnostics cache: repeated studio updates and calls reuse check results.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const buildCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock('../../../src/lib/core/geometry/primitives.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../../src/lib/core/geometry/primitives.ts')>();
	return {
		...actual,
		buildGeometrySpec: (...args: Parameters<typeof actual.buildGeometrySpec>) => {
			buildCalls.count++;
			return actual.buildGeometrySpec(...args);
		}
	};
});

import { createSceneRuntime, createGeometryDiagnosticsCache } from '../../../src/lib/core/scene/runtime.ts';
import { createCoreRegistry, createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import { checkGeometrySpec, createGeometryDiagnosticsCache as createCheckCache } from '../../../src/lib/core/geometry/checks.ts';
import { createGeometryBuildOptions } from '../../../src/lib/core/scene/geometryEval.ts';
import type { GeometrySpec } from '../../../src/lib/core/ir/types.ts';

const REGISTRY = createCoreRegistry();

function sceneWithGeometry(geometry: GeometrySpec) {
	return {
		...createDemoDocument(),
		nodes: [{ id: 'shape', type: 'core.mesh', props: { geometry } }],
		animations: []
	} as never;
}

describe('geometry diagnostics cache', () => {
	beforeEach(() => {
		buildCalls.count = 0;
	});

	it('does not rebuild a spec on a second check with the same cache', () => {
		const spec: GeometrySpec = {
			kind: 'extrude',
			of: {
				kind: 'polygon',
				params: { points: [[0, 0], [2, 0], [2, 2], [0, 2]] }
			},
			depth: 1,
			bevel: 0.1
		};
		const cache = createCheckCache();
		const options = createGeometryBuildOptions();
		const first = checkGeometrySpec(spec, undefined, options, 'nodes/0/props/geometry', 0, cache);
		const buildsAfterFirst = buildCalls.count;
		expect(buildsAfterFirst).toBeGreaterThan(0);
		const second = checkGeometrySpec(spec, undefined, options, 'nodes/0/props/geometry', 0, cache);
		expect(buildCalls.count).toBe(buildsAfterFirst);
		expect(second).toEqual(first);
		expect(second).not.toBe(first);
	});

	it('reuses cached diagnostics across studio runtimes when geometry is unchanged', () => {
		const cache = createGeometryDiagnosticsCache();
		const geometry: GeometrySpec = { kind: 'sphere' };
		const first = createSceneRuntime(sceneWithGeometry(geometry), {
			registry: REGISTRY,
			geometryDiagnosticsCache: cache
		});
		const issues = first.geometryDiagnostics(0);
		const buildsAfterFirst = buildCalls.count;
		expect(buildsAfterFirst).toBeGreaterThan(0);
		// Same runtime, different time and locale: no rebuild.
		expect(first.geometryDiagnostics(2, { extra: 1 })).toEqual(issues);
		expect(buildCalls.count).toBe(buildsAfterFirst);

		// New runtime after an unrelated studio update (new node object with the same spec content).
		const second = createSceneRuntime(sceneWithGeometry({ kind: 'sphere' }), {
			registry: REGISTRY,
			geometryDiagnosticsCache: cache
		});
		expect(second.geometryDiagnostics(0)).toEqual(issues);
		expect(buildCalls.count).toBe(buildsAfterFirst);

		// Changing the spec content rebuilds.
		const changed = createSceneRuntime(sceneWithGeometry({ kind: 'sphere', params: { radius: 2 } }), {
			registry: REGISTRY,
			geometryDiagnosticsCache: cache
		});
		changed.geometryDiagnostics(0);
		expect(buildCalls.count).toBeGreaterThan(buildsAfterFirst);
	});

	it('invalidates the cache when a referenced definition changes', () => {
		const cache = createGeometryDiagnosticsCache();
		const doc = (radius: number) =>
			({
				...createDemoDocument(),
				animations: [],
				definitions: {
					geometries: {
						base: { kind: 'sphere', params: { radius } }
					}
				},
				nodes: [{ id: 'shape', type: 'core.mesh', props: { geometry: { kind: 'ref', ref: 'base' } } }]
			}) as never;
		const first = createSceneRuntime(doc(1), { registry: REGISTRY, geometryDiagnosticsCache: cache });
		expect(first.geometryDiagnostics(0)).toEqual([]);
		const buildsAfterFirst = buildCalls.count;
		const same = createSceneRuntime(doc(1), { registry: REGISTRY, geometryDiagnosticsCache: cache });
		expect(same.geometryDiagnostics(0)).toEqual([]);
		expect(buildCalls.count).toBe(buildsAfterFirst);
		const changed = createSceneRuntime(doc(2), { registry: REGISTRY, geometryDiagnosticsCache: cache });
		expect(changed.geometryDiagnostics(0)).toEqual([]);
		expect(buildCalls.count).toBeGreaterThan(buildsAfterFirst);
	});
});
