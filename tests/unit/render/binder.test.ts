// RENDER-001 and TEXT-007 tests: binder object graph, geometry/material
// caches, refcounts, error isolation, overlay handoff and 3D glyph meshes.

import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { describe, expect, it } from 'vitest';
import type { Diagnostic } from '../../../src/lib/core/ir/diagnostics.ts';
import type { GeometrySpec } from '../../../src/lib/core/ir/types.ts';
import { DEFAULT_CAMERA, type FrameState, type RenderItem } from '../../../src/lib/core/scene/frame.ts';
import { layoutText } from '../../../src/lib/core/text/index.ts';
import { SceneBinder } from '../../../src/lib/render/threlte/binder.ts';
import { buildTextMeshGeometry } from '../../../src/lib/render/threlte/textMesh.ts';
import { loadTestFonts } from '../text/helpers.ts';

function matrixFrom(position: [number, number, number]): number[] {
	const matrix = new THREE.Matrix4().makeTranslation(position[0], position[1], position[2]);
	return matrix.toArray();
}

function segmentCount(line: Line2): number {
	const geometry = line.geometry as unknown as {
		attributes: { instanceStart: { count: number } };
	};
	return geometry.attributes.instanceStart.count;
}

function item(overrides: Partial<RenderItem>): RenderItem {
	return {
		key: 'item',
		nodeId: 'item',
		space: 'world',
		opacity: 1,
		visible: true,
		...overrides
	};
}

function frame(items: RenderItem[]): FrameState {
	return {
		time: 0,
		width: 1280,
		height: 720,
		background: '#0f172a',
		params: {},
		camera: {
			...DEFAULT_CAMERA,
			position: [...DEFAULT_CAMERA.position],
			target: [...DEFAULT_CAMERA.target],
			up: [...DEFAULT_CAMERA.up]
		},
		lights: [],
		items,
		sim: {},
		stats: { items: items.length, glyphs: 0, instances: 0 }
	};
}

describe('3D text mesh (TEXT-007)', () => {
	it('builds an extruded glyph mesh from the shaped layout', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn', 400)!;
		const layout = layoutText(fonts, 'سلام', { lang: 'fa' });
		const mesh = buildTextMeshGeometry(font, layout, { size: 0.4, depth: 0.02 });
		const positions = mesh.geometry.getAttribute('position');
		expect(positions.count).toBeGreaterThan(0);
		expect(mesh.geometry.getAttribute('normal').count).toBe(positions.count);
		mesh.geometry.computeBoundingBox();
		const box = mesh.geometry.boundingBox!;
		expect(Number.isFinite(box.min.x)).toBe(true);
		expect(Number.isFinite(box.max.y)).toBe(true);
		expect(box.max.x - box.min.x).toBeGreaterThan(0);
		expect(box.max.y - box.min.y).toBeGreaterThan(0);
		expect(mesh.width).toBeCloseTo(layout.width * 0.4, 8);
		expect(mesh.height).toBeCloseTo(0.4 * 1.5, 8);
		mesh.geometry.dispose();
	});

	it('is deterministic for the same layout and options', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn', 400)!;
		const layout = layoutText(fonts, 'معادله E = mc² است', { lang: 'fa' });
		const first = buildTextMeshGeometry(font, layout, { size: 0.5 });
		const second = buildTextMeshGeometry(font, layout, { size: 0.5 });
		const a = first.geometry.getAttribute('position');
		const b = second.geometry.getAttribute('position');
		expect(b.count).toBe(a.count);
		for (let i = 0; i < a.count; i++) {
			expect(b.getX(i)).toBe(a.getX(i));
			expect(b.getY(i)).toBe(a.getY(i));
			expect(b.getZ(i)).toBe(a.getZ(i));
		}
		first.geometry.dispose();
		second.geometry.dispose();
	});

	it('returns an empty geometry for empty text', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn', 400)!;
		const layout = layoutText(fonts, '', { lang: 'en' });
		const mesh = buildTextMeshGeometry(font, layout);
		expect(mesh.geometry.getAttribute('position')).toBeUndefined();
		mesh.geometry.dispose();
	});
});

describe('scene binder v0 (RENDER-001)', () => {
	it('creates objects for sphere, arrow and world text with matrices', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const overlayCalls: unknown[] = [];
		const textLayout = layoutText(fonts, 'سلام', { lang: 'fa' });
		const sphere: GeometrySpec = { kind: 'sphere', params: { radius: 2 } };
		const arrow: GeometrySpec = { kind: 'arrow', params: { from: [0, 0, 0], to: [1, 0, 0] } };

		binder.apply(
			frame([
				item({
					key: 'sphere-a',
					nodeId: 'sphere-a',
					geometry: sphere,
					world: matrixFrom([1, 2, 3])
				}),
				item({
					key: 'arrow-a',
					nodeId: 'arrow-a',
					geometry: arrow,
					world: matrixFrom([-1, 0, 0])
				}),
				item({
					key: 'text-a',
					nodeId: 'text-a',
					world: matrixFrom([0, 0, 0]),
					text: {
						layout: textLayout,
						fontId: 'vazirmatn',
						weight: 400,
						size: 0.4,
						color: '#fff',
						opacity: 1
					}
				}),
				item({
					key: 'label',
					nodeId: 'label',
					space: 'screen',
					order: 2,
					text: {
						layout: textLayout,
						fontId: 'vazirmatn',
						weight: 400,
						size: 32,
						color: '#fff',
						opacity: 0.5,
						anchor: [0.9, 0.1]
					}
				}),
				item({
					key: 'title',
					nodeId: 'title',
					space: 'screen',
					order: 1,
					text: {
						layout: textLayout,
						fontId: 'vazirmatn',
						weight: 400,
						size: 48,
						color: '#fde68a',
						opacity: 1,
						anchor: [0.1, 0.1]
					}
				})
			])
		);

		expect(scene.children).toHaveLength(3);
		expect(binder.objectCount).toBe(3);
		const sphereMesh = scene.children[0] as THREE.Mesh;
		expect(sphereMesh.isMesh).toBe(true);
		expect(sphereMesh.userData.nodeId).toBe('sphere-a');
		const element = sphereMesh.matrix.elements;
		expect(element[12]).toBeCloseTo(1, 6);
		expect(element[13]).toBeCloseTo(2, 6);
		expect(element[14]).toBeCloseTo(3, 6);
		expect(sphereMesh.matrixAutoUpdate).toBe(false);

		// Overlay items are sorted by order (stable) and opacity multiplied.
		const overlay = binder.overlayFrame;
		expect(overlay.width).toBe(1280);
		expect(overlay.height).toBe(720);
		expect(overlay.items.map((entry) => entry.key)).toEqual(['title', 'label']);
		expect(overlay.items[1]!.text.opacity).toBeCloseTo(0.5, 10);
		expect(overlayCalls).toHaveLength(0);
		binder.dispose();
		expect(scene.children).toHaveLength(0);
	});

	it('shares geometry and materials for identical content and releases them on removal', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const sphere: GeometrySpec = { kind: 'sphere', params: { radius: 1 } };

		binder.apply(
			frame([
				item({ key: 'a', nodeId: 'a', geometry: sphere }),
				item({ key: 'b', nodeId: 'b', geometry: { ...sphere } }),
				item({
					key: 'c',
					nodeId: 'c',
					geometry: { kind: 'box', params: {} },
					material: { color: '#ff0000', opacity: 1, unlit: true, side: 'front', depthTest: true }
				})
			])
		);
		expect(binder.objectCount).toBe(3);
		expect(binder.geometryCount).toBe(2);
		const a = scene.children[0] as THREE.Mesh;
		const b = scene.children[1] as THREE.Mesh;
		expect(a.geometry).toBe(b.geometry);
		expect(a.material).toBe(b.material);
		// Different color uses a different material.
		const c = scene.children[2] as THREE.Mesh;
		expect(c.material).not.toBe(a.material);
		expect(binder.materialCount).toBe(2);

		// Remove b: shared geometry stays for a.
		binder.apply(
			frame([
				item({ key: 'a', nodeId: 'a', geometry: sphere }),
				item({ key: 'c', nodeId: 'c', geometry: { kind: 'box', params: {} } })
			])
		);
		expect(binder.objectCount).toBe(2);
		expect(binder.geometryCount).toBe(2);
		expect(scene.children.some((child) => child.userData.nodeId === 'b')).toBe(false);

		// Idempotent update keeps the same object instance.
		const before = scene.children[0];
		binder.apply(frame([item({ key: 'a', nodeId: 'a', geometry: { ...sphere } })]));
		expect(scene.children).toHaveLength(1);
		expect(scene.children[0]).toBe(before);
		expect(binder.geometryCount).toBe(1);
		expect(binder.materialCount).toBe(1);

		binder.apply(frame([]));
		expect(scene.children).toHaveLength(0);
		expect(binder.geometryCount).toBe(0);
		expect(binder.materialCount).toBe(0);
		binder.dispose();
	});

	it('updates visibility, order and material opacity on existing objects', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const geometry: GeometrySpec = { kind: 'box', params: {} };
		binder.apply(frame([item({ key: 'a', nodeId: 'a', geometry, order: 1 })]));
		const mesh = scene.children[0] as THREE.Mesh;
		expect(mesh.visible).toBe(true);
		expect(mesh.renderOrder).toBe(1);
		expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);

		binder.apply(
			frame([
				item({
					key: 'a',
					nodeId: 'a',
					geometry,
					order: 5,
					visible: false,
					opacity: 0.5,
					material: {
						color: '#00ff00',
						opacity: 1,
						unlit: false,
						side: 'double',
						depthTest: false
					}
				})
			])
		);
		expect(scene.children[0]).toBe(mesh);
		expect(mesh.visible).toBe(false);
		expect(mesh.renderOrder).toBe(5);
		const material = mesh.material as THREE.MeshStandardMaterial;
		expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
		expect(material.opacity).toBeCloseTo(0.5, 10);
		expect(material.transparent).toBe(true);
		expect(material.side).toBe(THREE.DoubleSide);
		expect(material.depthTest).toBe(false);
	});

	it('reports a failed item and keeps applying the other items', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const errors: Diagnostic[] = [];
		const binder = new SceneBinder(scene, fonts, {
			onError: (diagnostic) => errors.push(diagnostic)
		});
		const badArrow: GeometrySpec = {
			kind: 'arrow',
			params: { from: [0, 0, 0], to: [0, 0, 0] }
		};
		const unsupported = { kind: 'points', params: { points: [[0, 0, 0]] } } as GeometrySpec;

		binder.apply(
			frame([
				item({ key: 'bad', nodeId: 'bad', geometry: badArrow }),
				item({ key: 'unsupported', nodeId: 'unsupported', geometry: unsupported }),
				item({ key: 'good', nodeId: 'good', geometry: { kind: 'sphere' } }),
				item({ key: 'no-geometry', nodeId: 'no-geometry' })
			])
		);

		expect(errors.map((error) => error.code)).toEqual([
			'RENDER_ITEM_FAILED',
			'RENDER_ITEM_FAILED',
			'RENDER_ITEM_FAILED'
		]);
		expect(errors[0]!.params?.id).toBe('bad');
		expect(errors[0]!.severity).toBe('warning');
		expect(scene.children).toHaveLength(1);
		expect(scene.children[0]!.userData.nodeId).toBe('good');
		binder.dispose();
	});

	it('builds line objects for line and polyline primitives', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		binder.apply(
			frame([
				item({
					key: 'line',
					nodeId: 'line',
					geometry: { kind: 'line', params: { from: [0, 0, 0], to: [2, 0, 0] } }
				}),
				item({
					key: 'polyline',
					nodeId: 'polyline',
					geometry: {
						kind: 'polyline',
						params: {
							points: [
								[0, 0, 0],
								[1, 1, 0],
								[2, 0, 0]
							],
							closed: true
						}
					}
				})
			])
		);
		expect(scene.children).toHaveLength(2);
		const line = scene.children[0] as unknown as Line2;
		expect(line.isLine2).toBe(true);
		expect(line.material).toBeInstanceOf(LineMaterial);
		expect(segmentCount(line)).toBe(1);
		const closedLine = scene.children[1] as unknown as Line2;
		expect(closedLine.isLine2).toBe(true);
		expect(segmentCount(closedLine)).toBe(3);
		binder.dispose();
	});

	it('uses LineMaterial width, dashes and resolution for lines (RENDER-006)', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const geometry: GeometrySpec = {
			kind: 'line',
			params: { from: [0, 0, 0], to: [3, 0, 0] }
		};
		const dashed = item({
			key: 'dash',
			nodeId: 'dash',
			geometry,
			material: {
				color: '#ffffff',
				opacity: 1,
				unlit: true,
				side: 'front',
				depthTest: true,
				line: { width: 4, dashed: true, dashSize: 0.5, gapSize: 0.25 }
			}
		});
		binder.apply(frame([dashed]));
		const line = scene.children[0] as unknown as Line2;
		const material = line.material as LineMaterial;
		expect(material.linewidth).toBe(4);
		expect(material.dashed).toBe(true);
		expect(material.dashSize).toBe(0.5);
		expect(material.gapSize).toBe(0.25);
		expect(material.resolution.x).toBe(1280);
		expect(material.resolution.y).toBe(720);

		// A frame size change updates the shared LineMaterial resolution in place.
		const resized: FrameState = { ...frame([dashed]), width: 800, height: 600 };
		binder.apply(resized);
		expect(binder.getObject('dash')).toBe(line);
		expect((binder.getObject('dash') as Line2).material).toBe(material);
		expect(material.resolution.x).toBe(800);
		expect(material.resolution.y).toBe(600);
		binder.dispose();
	});
});

describe('scene binder full diff (RENDER-002)', () => {
	it('diffs add, update, keep and remove in one frame transition', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const line: GeometrySpec = { kind: 'line', params: { from: [0, 0, 0], to: [1, 0, 0] } };

		binder.apply(
			frame([
				item({ key: 'a', nodeId: 'a', geometry: { kind: 'box', params: {} }, world: matrixFrom([0, 0, 0]) }),
				item({ key: 'b', nodeId: 'b', geometry: { kind: 'sphere', params: { radius: 3 } } }),
				item({ key: 'c', nodeId: 'c', geometry: line })
			])
		);
		const a = binder.getObject('a') as THREE.Mesh;
		const b = binder.getObject('b') as THREE.Mesh;
		expect(scene.children).toHaveLength(3);
		expect(binder.geometryCount).toBe(3);
		expect(binder.materialCount).toBe(2);

		binder.apply(
			frame([
				item({ key: 'a', nodeId: 'a', geometry: { kind: 'box', params: {} }, world: matrixFrom([5, 0, 0]), order: 3 }),
				item({ key: 'd', nodeId: 'd', geometry: { kind: 'box', params: {} } }),
				item({ key: 'e', nodeId: 'e', geometry: line })
			])
		);

		// a stays the same object, with the new matrix and order.
		expect(binder.getObject('a')).toBe(a);
		expect(a.matrix.elements[12]).toBeCloseTo(5, 6);
		expect(a.renderOrder).toBe(3);
		// b and c are gone from the scene.
		expect(scene.children).not.toContain(b);
		expect(binder.getObject('b')).toBeUndefined();
		expect(binder.getObject('c')).toBeUndefined();
		// d reuses the shared box geometry, e is a new line.
		const d = binder.getObject('d') as THREE.Mesh;
		const e = binder.getObject('e') as unknown as Line2;
		expect(d.geometry).toBe(a.geometry);
		expect(e.isLine2).toBe(true);
		expect(scene.children).toHaveLength(3);
		expect(binder.objectCount).toBe(3);
		// The sphere geometry and its material were disposed; box (a, d) and line (e) stay.
		expect(binder.geometryCount).toBe(2);
		expect(binder.materialCount).toBe(2);
		binder.dispose();
	});

	it('removes the previous object when an item fails in a later frame', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const errors: Diagnostic[] = [];
		const binder = new SceneBinder(scene, fonts, {
			onError: (diagnostic) => errors.push(diagnostic)
		});
		binder.apply(frame([item({ key: 'a', nodeId: 'a', geometry: { kind: 'box', params: {} } })]));
		expect(scene.children).toHaveLength(1);

		binder.apply(
			frame([
				item({
					key: 'a',
					nodeId: 'a',
					geometry: { kind: 'arrow', params: { from: [0, 0, 0], to: [0, 0, 0] } }
				})
			])
		);
		expect(errors.map((error) => error.code)).toEqual(['RENDER_ITEM_FAILED']);
		expect(scene.children).toHaveLength(0);
		expect(binder.objectCount).toBe(0);
		expect(binder.geometryCount).toBe(0);
		expect(binder.materialCount).toBe(0);
		binder.dispose();
	});

	it('hides items with zero opacity without dropping their objects', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const box: GeometrySpec = { kind: 'box', params: {} };
		binder.apply(frame([item({ key: 'a', nodeId: 'a', geometry: box, opacity: 1 })]));
		const mesh = binder.getObject('a') as THREE.Mesh;
		expect(mesh.visible).toBe(true);

		binder.apply(frame([item({ key: 'a', nodeId: 'a', geometry: box, opacity: 0 })]));
		expect(binder.getObject('a')).toBe(mesh);
		expect(mesh.visible).toBe(false);
		expect((mesh.material as THREE.MeshBasicMaterial).opacity).toBe(0);
		expect(binder.objectCount).toBe(1);
		expect(binder.geometryCount).toBe(1);
		expect(binder.materialCount).toBe(1);

		binder.apply(frame([item({ key: 'a', nodeId: 'a', geometry: box, opacity: 1 })]));
		expect(binder.getObject('a')).toBe(mesh);
		expect(mesh.visible).toBe(true);
		expect((mesh.material as THREE.MeshBasicMaterial).opacity).toBe(1);
		expect(binder.materialCount).toBe(1);
		binder.dispose();
	});

	it('replaces the object when the geometry kind changes and keeps shared geometry alive', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const box: GeometrySpec = { kind: 'box', params: {} };
		const line: GeometrySpec = { kind: 'line', params: { from: [0, 0, 0], to: [1, 0, 0] } };

		binder.apply(
			frame([
				item({ key: 'a', nodeId: 'a', geometry: box }),
				item({ key: 'b', nodeId: 'b', geometry: box })
			])
		);
		const meshA = binder.getObject('a') as THREE.Mesh;
		const meshB = binder.getObject('b') as THREE.Mesh;
		const sharedGeometry = meshA.geometry;
		expect(meshB.geometry).toBe(sharedGeometry);
		expect(binder.geometryCount).toBe(1);

		binder.apply(
			frame([
				item({ key: 'a', nodeId: 'a', geometry: line }),
				item({ key: 'b', nodeId: 'b', geometry: box })
			])
		);

		const lineA = binder.getObject('a') as unknown as Line2;
		expect(lineA).not.toBe(meshA);
		expect(lineA.isLine2).toBe(true);
		expect(scene.children).not.toContain(meshA);
		// b keeps the shared box geometry: it was not disposed when a changed kind.
		expect(binder.getObject('b')).toBe(meshB);
		expect(meshB.geometry).toBe(sharedGeometry);
		expect(binder.objectCount).toBe(2);
		expect(scene.children).toHaveLength(2);
		expect(binder.geometryCount).toBe(2);
		expect(binder.materialCount).toBe(2);
		binder.dispose();
	});

	it('updates only the material when only the color changes', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const box: GeometrySpec = { kind: 'box', params: {} };
		const material = (color: string) => ({
			color,
			opacity: 1,
			unlit: true,
			side: 'front' as const,
			depthTest: true
		});

		binder.apply(
			frame([item({ key: 'a', nodeId: 'a', geometry: box, material: material('#ff0000') })])
		);
		const mesh = binder.getObject('a') as THREE.Mesh;
		const geometry = mesh.geometry;
		const firstMaterial = mesh.material as THREE.MeshBasicMaterial;
		expect(firstMaterial.color.getHex()).toBe(0xff0000);

		binder.apply(
			frame([item({ key: 'a', nodeId: 'a', geometry: box, material: material('#00ff00') })])
		);
		expect(binder.getObject('a')).toBe(mesh);
		expect(mesh.geometry).toBe(geometry);
		const secondMaterial = mesh.material as THREE.MeshBasicMaterial;
		expect(secondMaterial).not.toBe(firstMaterial);
		expect(secondMaterial.color.getHex()).toBe(0x00ff00);
		expect(binder.geometryCount).toBe(1);
		expect(binder.materialCount).toBe(1);
		binder.dispose();
	});

	it('reuses the caches after all objects were removed', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const box: GeometrySpec = { kind: 'box', params: {} };

		binder.apply(frame([item({ key: 'a', nodeId: 'a', geometry: box })]));
		const first = binder.getObject('a');
		binder.apply(frame([]));
		expect(scene.children).toHaveLength(0);
		expect(binder.objectCount).toBe(0);
		expect(binder.geometryCount).toBe(0);
		expect(binder.materialCount).toBe(0);

		binder.apply(frame([item({ key: 'a', nodeId: 'a', geometry: box })]));
		expect(binder.objectCount).toBe(1);
		expect(binder.geometryCount).toBe(1);
		expect(binder.materialCount).toBe(1);
		expect(binder.getObject('a')).not.toBe(first);
		expect(scene.children).toHaveLength(1);
		binder.dispose();
	});

	it('drops hidden screen items and multiplies screen opacity', async () => {
		const fonts = await loadTestFonts();
		const scene = new THREE.Scene();
		const binder = new SceneBinder(scene, fonts);
		const layout = layoutText(fonts, 'سلام', { lang: 'fa' });
		const screenText = {
			layout,
			fontId: 'vazirmatn',
			weight: 400,
			size: 32,
			color: '#fff',
			opacity: 0.4
		};

		binder.apply(
			frame([
				item({ key: 'hidden', nodeId: 'hidden', space: 'screen', visible: false, text: screenText }),
				item({ key: 'shown', nodeId: 'shown', space: 'screen', opacity: 0.5, text: screenText })
			])
		);
		const overlay = binder.overlayFrame;
		expect(overlay.items.map((entry) => entry.key)).toEqual(['shown']);
		expect(overlay.items[0]!.text.opacity).toBeCloseTo(0.2, 10);
		expect(scene.children).toHaveLength(0);
		binder.dispose();
	});
});
