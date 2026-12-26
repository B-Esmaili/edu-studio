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

import * as THREE from 'three';
import { createSceneRuntime, createGeometryDiagnosticsCache, createGeometryBuildCache } from '../../../src/lib/core/scene/runtime.ts';
import { SceneBinder } from '../../../src/lib/render/threlte/binder.ts';
import type { FrameState, RenderItem } from '../../../src/lib/core/scene/frame.ts';
import type { FontProvider } from '../../../src/lib/core/text/types.ts';
import { createCoreRegistry, createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import { checkGeometrySpec, createGeometryDiagnosticsCache as createCheckCache } from '../../../src/lib/core/geometry/checks.ts';
import { createGeometryBuildOptions } from '../../../src/lib/core/scene/geometryEval.ts';
import type { GeometrySpec } from '../../../src/lib/core/ir/types.ts';

const REGISTRY = createCoreRegistry();
const FONTS: FontProvider = { resolve: () => [], list: () => [] };
const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function frameWith(item: RenderItem): FrameState {
	return {
		time: 0,
		params: {},
		camera: { projection: 'perspective', position: [0, 4, 10], target: [0, 0, 0], up: [0, 1, 0], fov: 50, zoom: 1 },
		lights: [],
		items: [item],
		sim: {},
		stats: { items: 1, glyphs: 0, instances: 0, missingGlyphs: 0 },
		background: '#0f172a',
		width: 1280,
		height: 720,
		contentLocale: 'en',
		missingGlyphs: 0
	};
}

function renderItem(geometry: GeometrySpec): RenderItem {
	return {
		key: 'shape',
		nodeId: 'shape',
		type: 'core.mesh',
		space: 'world',
		geometry,
		world: identity,
		material: {
			color: '#93c5fd',
			opacity: 1,
			unlit: true,
			metalness: 0,
			roughness: 1,
			emissive: null,
			side: 'front',
			depthTest: true,
			line: null
		},
		opacity: 1,
		visible: true,
		order: 0
	};
}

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

	it('shares one build cache between diagnostics and the binder', () => {
		const buildCache = createGeometryBuildCache();
		const geometry: GeometrySpec = { kind: 'sphere', params: { radius: 1.5 } };
		const rt = createSceneRuntime(sceneWithGeometry(geometry), {
			registry: REGISTRY,
			geometryBuildCache: buildCache
		});
		expect(rt.geometryDiagnostics(0)).toEqual([]);
		const buildsAfterDiagnostics = buildCalls.count;
		expect(buildsAfterDiagnostics).toBe(1);

		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, {
			fonts: FONTS,
			registry: REGISTRY,
			geometryBuildCache: buildCache
		});
		binder.apply(frameWith(renderItem({ kind: 'sphere', params: { radius: 1.5 } })));
		expect(binder.geometryCacheSize).toBe(1);
		expect(buildCalls.count).toBe(buildsAfterDiagnostics);
		binder.dispose();

		// Extrude diagnostics also fill the build cache for the binder.
		buildCalls.count = 0;
		const extrude: GeometrySpec = {
			kind: 'extrude',
			of: { kind: 'polygon', params: { points: [[0, 0], [2, 0], [2, 2], [0, 2]] } },
			depth: 1,
			bevel: 0.1
		};
		const extrudeRuntime = createSceneRuntime(sceneWithGeometry(extrude), {
			registry: REGISTRY,
			geometryBuildCache: buildCache
		});
		expect(extrudeRuntime.geometryDiagnostics(0)).toEqual([]);
		const buildsAfterExtrudeDiagnostics = buildCalls.count;
		const extrudeBinder = new SceneBinder(new THREE.Scene(), {
			fonts: FONTS,
			registry: REGISTRY,
			geometryBuildCache: buildCache
		});
		extrudeBinder.apply(frameWith(renderItem(extrude)));
		expect(extrudeBinder.geometryCacheSize).toBe(1);
		expect(buildCalls.count).toBe(buildsAfterExtrudeDiagnostics);
		extrudeBinder.dispose();
	});
});
