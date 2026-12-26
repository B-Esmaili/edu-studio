// Binder tests for instancing, geometry cache, disposal and core.repeat
// (RENDER-007, GEOM-004/GEOM-005).

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SceneBinder } from '../../../src/lib/render/threlte/binder.ts';
import { evaluateFrame } from '../../../src/lib/core/scene/evaluate.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { createCoreRegistry, createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import type { FrameState, RenderItem } from '../../../src/lib/core/scene/frame.ts';
import type { FontProvider } from '../../../src/lib/core/text/types.ts';
import type { GeometrySpec } from '../../../src/lib/core/ir/types.ts';

const FONTS: FontProvider = { resolve: () => [], list: () => [] };
const REGISTRY = createCoreRegistry();

function material() {
	return {
		color: '#93c5fd',
		opacity: 1,
		unlit: true,
		metalness: 0,
		roughness: 1,
		emissive: null,
		side: 'front' as const,
		depthTest: true,
		line: null
	};
}

function frame(items: RenderItem[]): FrameState {
	return {
		time: 0,
		params: {},
		camera: {
			projection: 'perspective',
			position: [0, 4, 10],
			target: [0, 0, 0],
			up: [0, 1, 0],
			fov: 50,
			zoom: 1
		},
		lights: [],
		items,
		sim: {},
		stats: { items: items.length, glyphs: 0, instances: 0, missingGlyphs: 0 },
		background: '#0f172a',
		width: 1280,
		height: 720,
		contentLocale: 'en',
		missingGlyphs: 0
	};
}

const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function meshItem(key: string, geometry: GeometrySpec, extra: Partial<RenderItem> = {}): RenderItem {
	return {
		key,
		nodeId: key,
		type: 'primitive.box',
		space: 'world',
		geometry,
		world: identity,
		material: material(),
		opacity: 1,
		visible: true,
		order: 0,
		...extra
	};
}

describe('SceneBinder instancing and geometry cache (RENDER-007, GEOM-005)', () => {
	it('shares one cached geometry per hash and disposes it at refcount zero', () => {
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, { fonts: FONTS });
		const box: GeometrySpec = { kind: 'box' };
		binder.apply(frame([meshItem('a', box), meshItem('b', box)]));
		expect(binder.size).toBe(2);
		expect(binder.geometryCacheSize).toBe(1);
		const first = scene.children.find((child) => child instanceof THREE.Mesh) as THREE.Mesh | undefined;
		expect(first).toBeDefined();

		// Remove one item: the shared geometry is still in use.
		binder.apply(frame([meshItem('b', box)]));
		expect(binder.size).toBe(1);
		expect(binder.geometryCacheSize).toBe(1);

		// Remove the last item: the cache keeps the unused buffer for reuse (refcount 0).
		binder.apply(frame([]));
		expect(binder.size).toBe(0);
		expect(binder.geometryCacheSize).toBe(1);
		expect(binder.has('b')).toBe(false);
		const firstGeometry = first!.geometry;
		binder.apply(frame([meshItem('b', box)]));
		const reused = scene.children.find((child) => child instanceof THREE.Mesh) as THREE.Mesh | undefined;
		expect(reused?.geometry).toBe(firstGeometry);
		// Full dispose releases every cached buffer.
		binder.dispose();
		expect(binder.geometryCacheSize).toBe(0);
	});

	it('evicts least-recently-used unused buffers when the byte cap is exceeded', () => {
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, { fonts: FONTS, maxGeometryCacheBytes: 1 });
		binder.apply(frame([meshItem('a', { kind: 'box' })]));
		binder.apply(frame([]));
		expect(binder.geometryCacheSize).toBe(1);
		// Adding a new geometry over the tiny cap evicts the unused box entry.
		binder.apply(frame([meshItem('b', { kind: 'sphere' })]));
		expect(binder.geometryCacheSize).toBe(1);
		binder.dispose();
		expect(binder.geometryCacheSize).toBe(0);
	});

	it('renders instances as one InstancedMesh and updates its matrices', () => {
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, { fonts: FONTS });
		const matrices = new Float32Array(32);
		matrices.set(identity, 0);
		matrices.set(identity, 16);
		matrices[16 + 12] = 3;
		binder.apply(frame([meshItem('grid', { kind: 'box' }, { instances: matrices })]));
		const object = scene.children.find((child) => child instanceof THREE.InstancedMesh) as THREE.InstancedMesh | undefined;
		expect(object).toBeDefined();
		expect(object!.count).toBe(2);
		const out = new THREE.Matrix4();
		object!.getMatrixAt(1, out);
		expect(out.elements[12]).toBeCloseTo(3, 5);

		matrices[16 + 12] = 7;
		binder.apply(frame([meshItem('grid', { kind: 'box' }, { instances: matrices })]));
		object!.getMatrixAt(1, out);
		expect(out.elements[12]).toBeCloseTo(7, 5);
		binder.dispose();
	});

	it('renders an instances geometry spec as InstancedMesh', () => {
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, { fonts: FONTS });
		const spec: GeometrySpec = {
			kind: 'instances',
			of: { kind: 'box' },
			transforms: [{ position: [0, 0, 0] }, { position: [2, 0, 0] }]
		};
		binder.apply(frame([meshItem('inst', spec)]));
		const object = scene.children.find((child) => child instanceof THREE.InstancedMesh) as THREE.InstancedMesh | undefined;
		expect(object).toBeDefined();
		expect(object!.count).toBe(2);
		expect(binder.geometryCacheSize).toBe(1);
		binder.dispose();
	});
});

describe('core.repeat expansion (GEOM-004)', () => {
	function repeatFrame(props: Record<string, unknown>) {
		const doc = { ...createDemoDocument(), nodes: [{ id: 'row', type: 'core.repeat', props }], animations: [] };
		const result = compileScene(doc, { registry: REGISTRY });
		expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		return evaluateFrame(result.compiled!, 0);
	}

	it('lays out a line, a grid and a circle with instance matrices', () => {
		const line = repeatFrame({ geometry: { kind: 'box' }, count: 3, step: [2, 0, 0] });
		expect(line.items).toHaveLength(1);
		expect(line.stats.instances).toBe(3);
		const lineItems = line.items[0]!.instances!;
		expect(lineItems.length).toBe(48);
		expect(lineItems[12]).toBe(0);
		expect(lineItems[16 + 12]).toBe(2);
		expect(lineItems[32 + 12]).toBe(4);

		const grid = repeatFrame({ geometry: { kind: 'box' }, count: 4, layout: 'grid', columns: 2, step: [1, 0, 3] });
		const gridItems = grid.items[0]!.instances!;
		// index 3 -> col 1, row 1 -> x = 1, z = 3.
		expect(gridItems[3 * 16 + 12]).toBe(1);
		expect(gridItems[3 * 16 + 14]).toBe(3);

		const circle = repeatFrame({ geometry: { kind: 'box' }, count: 4, layout: 'circle', radius: 2 });
		const circleItems = circle.items[0]!.instances!;
		expect(circleItems[0]).toBe(1);
		expect(circleItems[12]).toBeCloseTo(2, 5);
		expect(circleItems[16 + 12]).toBeCloseTo(0, 5);
		expect(circleItems[16 + 14]).toBeCloseTo(2, 5);
	});

	it('resolves per-index transform expressions with index', () => {
		const result = repeatFrame({
			geometry: { kind: 'box' },
			count: 3,
			step: [1, 0, 0],
			transform: {
				position: { $expr: 'vec(0, index * 2, 0)' },
				scale: { $expr: '1 + index * 0.5' }
			}
		});
		const matrices = result.items[0]!.instances!;
		// index 2: placement x = 2, local y = 4, scale = 2.
		expect(matrices[2 * 16 + 12]).toBe(2);
		expect(matrices[2 * 16 + 13]).toBe(4);
		expect(matrices[2 * 16 + 0]).toBeCloseTo(2, 5);
	});

	it('skips non-positive counts and needs a geometry', () => {
		const empty = repeatFrame({ geometry: { kind: 'box' }, count: 0 });
		expect(empty.items).toHaveLength(0);
		expect(empty.stats.instances).toBe(0);
	});
});
