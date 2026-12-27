// Binder test: world math items with part selectors build one child mesh per
// part and update its opacity (reveal) and color (highlight) each frame.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SceneBinder } from '../../../src/lib/render/threlte/binder.ts';
import { loadNodeFonts } from '../../helpers/fonts.ts';
import type { FrameState, RenderItem } from '../../../src/lib/core/scene/frame.ts';

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function frame(partEffects?: NonNullable<RenderItem['math']>['partEffects']): FrameState {
	const item: RenderItem = {
		key: 'eq',
		nodeId: 'eq',
		type: 'core.math',
		space: 'world',
		world: IDENTITY,
		material: {
			color: '#60a5fa',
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
		math: {
			source: { tex: '\\frac{a}{b} + x' },
			size: 0.6,
			align: 'center',
			fontFamily: 'Vazirmatn',
			weight: 400,
			lang: 'en',
			...(partEffects ? { partEffects } : {})
		}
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

function mathGroup(binder: SceneBinder): THREE.Group {
	const group = binder.scene.children.find((child) => child instanceof THREE.Group && child.name !== 'edu-lights');
	expect(group).toBeInstanceOf(THREE.Group);
	return group as THREE.Group;
}

describe('binder math part selectors (MATH-002/13.6)', () => {
	it('splits a math mesh by part selector and updates reveal and highlight per frame', async () => {
		const fonts = await loadNodeFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, { fonts });

		binder.apply(
			frame({
				'frac:numerator': { reveal: 0.5, highlight: 0 },
				'frac:bar': { reveal: 1, highlight: 0.5 }
			})
		);
		const group = mathGroup(binder);
		// Base mesh plus one child mesh per selector.
		expect(group.children).toHaveLength(3);
		const meshes = group.children as THREE.Mesh[];
		const base = meshes.find((mesh) => !(mesh.material as THREE.MeshBasicMaterial).transparent) ?? meshes[0]!;
		const materials = meshes.map((mesh) => mesh.material as THREE.MeshBasicMaterial);

		// Base mesh stays fully opaque with the base color.
		expect(base.visible).toBe(true);
		expect((base.material as THREE.MeshBasicMaterial).opacity).toBeCloseTo(1, 5);
		expect((base.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('60a5fa');

		// One child is half revealed (transparent, opacity 0.5), one is highlighted.
		const transparent = materials.filter((material) => material.transparent);
		expect(transparent).toHaveLength(1);
		expect(transparent[0]!.opacity).toBeCloseTo(0.5, 5);
		const highlighted = materials.find(
			(material) => material.color.getHexString() !== '60a5fa' && !material.transparent
		);
		expect(highlighted).toBeDefined();

		// Next frame: reveal goes to 0 (child hidden), highlight goes to 0 (color restored).
		binder.apply(
			frame({
				'frac:numerator': { reveal: 0, highlight: 0 },
				'frac:bar': { reveal: 1, highlight: 0 }
			})
		);
		const nextGroup = mathGroup(binder);
		expect(nextGroup.children).toHaveLength(3);
		const hidden = (nextGroup.children as THREE.Mesh[]).filter((mesh) => !mesh.visible);
		expect(hidden).toHaveLength(1);
		for (const mesh of nextGroup.children as THREE.Mesh[]) {
			const material = mesh.material as THREE.MeshBasicMaterial;
			expect(material.color.getHexString()).toBe('60a5fa');
		}

		// Removing the part effects rebuilds one single mesh and releases the split entries.
		binder.apply(frame());
		expect(binder.scene.children.some((child) => child instanceof THREE.Mesh)).toBe(true);
		expect(
			binder.scene.children.some((child) => child instanceof THREE.Group && child.name !== 'edu-lights')
		).toBe(false);
		binder.dispose();
	});

	it('releases split geometry cache entries on dispose', async () => {
		const fonts = await loadNodeFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, { fonts });
		binder.apply(frame({ 'frac:numerator': { reveal: 0.5 } }));
		expect(binder.geometryCacheSize).toBe(2);
		binder.apply({ ...frame(), items: [] });
		expect(binder.geometryCacheSize).toBe(2); // cached with zero refs
		binder.dispose();
		expect(binder.geometryCacheSize).toBe(0);
	});
});
