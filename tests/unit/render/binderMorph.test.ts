// Binder test for geometry morph (ANIM-006): vertex interpolation between two
// compatible neutral meshes, updated per frame on one morph entry.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SceneBinder } from '../../../src/lib/render/threlte/binder.ts';
import type { FrameState, RenderItem } from '../../../src/lib/core/scene/frame.ts';
import type { FontProvider } from '../../../src/lib/core/text/types.ts';
import type { GeometrySpec } from '../../../src/lib/core/ir/types.ts';

const FONTS: FontProvider = { resolve: () => [], list: () => [] };
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const FROM: GeometrySpec = { kind: 'box', params: { size: [1, 1, 1] } };
const TO: GeometrySpec = { kind: 'box', params: { size: [3, 1, 1] } };

function frame(morph: RenderItem['morph'], extra: Partial<RenderItem> = {}): FrameState {
	const item: RenderItem = {
		key: 'box',
		nodeId: 'box',
		type: 'primitive.box',
		space: 'world',
		geometry: FROM,
		world: IDENTITY,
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
		order: 0,
		...(morph ? { morph } : {}),
		...extra
	};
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

function maxX(scene: THREE.Scene): number {
	const mesh = scene.children.find((child) => (child as THREE.Mesh).isMesh) as THREE.Mesh;
	const positions = mesh.geometry.getAttribute('position');
	let max = -Infinity;
	for (let i = 0; i < positions.count; i++) max = Math.max(max, positions.getX(i));
	return max;
}

describe('SceneBinder morph (ANIM-006)', () => {
	it('interpolates vertex positions between the source and target geometry', () => {
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, { fonts: FONTS });
		binder.apply(frame({ from: FROM, to: TO, progress: 0 }));
		expect(binder.size).toBe(1);
		expect(maxX(scene)).toBeCloseTo(0.5, 5);

		binder.apply(frame({ from: FROM, to: TO, progress: 0.5 }));
		expect(binder.size).toBe(1);
		expect(maxX(scene)).toBeCloseTo(1, 5);

		binder.apply(frame({ from: FROM, to: TO, progress: 1 }));
		expect(maxX(scene)).toBeCloseTo(1.5, 5);

		// Seeking back recomputes from the source buffers (no drift).
		binder.apply(frame({ from: FROM, to: TO, progress: 0 }));
		expect(maxX(scene)).toBeCloseTo(0.5, 5);
		binder.dispose();
	});

	it('replaces the morph entry when the target changes and disposes the old geometry', () => {
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, { fonts: FONTS });
		binder.apply(frame({ from: FROM, to: TO, progress: 1 }));
		expect(binder.size).toBe(1);
		const other: GeometrySpec = { kind: 'box', params: { size: [1, 5, 1] } };
		binder.apply(frame({ from: FROM, to: other, progress: 1 }));
		expect(binder.size).toBe(1);
		const mesh = scene.children.find((child) => (child as THREE.Mesh).isMesh) as THREE.Mesh;
		const positions = mesh.geometry.getAttribute('position');
		let maxY = -Infinity;
		for (let i = 0; i < positions.count; i++) maxY = Math.max(maxY, positions.getY(i));
		expect(maxY).toBeCloseTo(2.5, 5);
		binder.dispose();
		expect(binder.size).toBe(0);
	});
});
