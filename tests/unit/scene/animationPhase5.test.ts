// Phase 5 operation tests: ANIM-004 (create, destroy, draw, highlight, reveal
// units), ANIM-005 (camera.focus bounds + padding) and ANIM-006 (morph).

import { describe, expect, it } from 'vitest';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { createCoreRegistry, createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

const REGISTRY = createCoreRegistry();

function scene(overrides: Record<string, unknown>): SceneDocument {
	const base = createDemoDocument() as unknown as Record<string, unknown>;
	return {
		...base,
		nodes: [],
		animations: [],
		timelineGroups: [],
		definitions: {},
		...overrides
	} as unknown as SceneDocument;
}

function runtimeFor(overrides: Record<string, unknown>) {
	return createSceneRuntime(scene(overrides), { registry: REGISTRY });
}

describe('operation animations (ANIM-004)', () => {
	const box = { id: 'box', type: 'primitive.box', props: { size: [1, 1, 1] } };
	const curve = {
		id: 'path',
		type: 'core.mesh',
		props: {
			geometry: {
				kind: 'curve',
				params: { curve: { kind: 'polyline', points: [[0, 0, 0], [1, 0, 0]] } }
			}
		}
	};
	const label = { id: 'label', type: 'core.text', props: { text: 'hello world' } };

	it('create hides before start, fades in during the window and holds at 1', () => {
		const rt = runtimeFor({
			nodes: [box],
			animations: [{ id: 'in', target: 'box', kind: 'create', start: 1, duration: 1 }]
		});
		expect(rt.evaluate(0.5).items.find((item) => item.key === 'box')!.visible).toBe(false);
		const mid = rt.evaluate(1.5).items.find((item) => item.key === 'box')!;
		expect(mid.visible).toBe(true);
		expect(mid.opacity).toBeCloseTo(0.5, 5);
		expect(rt.evaluate(3).items.find((item) => item.key === 'box')!.opacity).toBeCloseTo(1, 5);
	});

	it('destroy fades out and hides the node at the end', () => {
		const rt = runtimeFor({
			nodes: [box],
			animations: [{ id: 'out', target: 'box', kind: 'destroy', start: 1, duration: 1 }]
		});
		expect(rt.evaluate(0.5).items.find((item) => item.key === 'box')!.opacity).toBeCloseTo(1, 5);
		const mid = rt.evaluate(1.5).items.find((item) => item.key === 'box')!;
		expect(mid.opacity).toBeCloseTo(0.5, 5);
		expect(mid.visible).toBe(true);
		const end = rt.evaluate(2).items.find((item) => item.key === 'box')!;
		expect(end.visible).toBe(false);
		expect(rt.evaluate(2.5).items.find((item) => item.key === 'box')!.opacity).toBe(0);
	});

	it('draw sets eased progress 0..1 on the item', () => {
		const rt = runtimeFor({
			nodes: [curve],
			animations: [{ id: 'draw', target: 'path', kind: 'draw', start: 0, duration: 2 }]
		});
		expect(rt.evaluate(1).items.find((item) => item.key === 'path')!.drawProgress).toBeCloseTo(0.5, 5);
		expect(rt.evaluate(2).items.find((item) => item.key === 'path')!.drawProgress).toBeCloseTo(1, 5);
	});

	it('highlight sets the emphasis factor only during its window', () => {
		const rt = runtimeFor({
			nodes: [box],
			animations: [{ id: 'hi', target: 'box', kind: 'highlight', start: 1, duration: 1 }]
		});
		expect(rt.evaluate(0.5).items.find((item) => item.key === 'box')!.highlight).toBeUndefined();
		expect(rt.evaluate(1.5).items.find((item) => item.key === 'box')!.highlight).toBeCloseTo(0.5, 5);
		expect(rt.evaluate(2).items.find((item) => item.key === 'box')!.highlight).toBeCloseTo(1, 5);
	});

	it('reveal carries the configured unit (word default, grapheme optional)', () => {
		const grapheme = runtimeFor({
			nodes: [label],
			animations: [{ id: 'rev', target: 'label', kind: 'reveal', unit: 'grapheme', start: 0, duration: 1 }]
		});
		const mid = grapheme.evaluate(0.5).items.find((item) => item.key === 'label')!;
		expect(mid.reveal).toBeCloseTo(0.5, 5);
		expect(mid.revealUnit).toBe('grapheme');

		const words = runtimeFor({
			nodes: [label],
			animations: [{ id: 'rev', target: 'label', kind: 'reveal', start: 0, duration: 1 }]
		});
		expect(words.evaluate(0.5).items.find((item) => item.key === 'label')!.revealUnit).toBe('word');
	});
});

describe('camera.focus (ANIM-005)', () => {
	const world = {
		id: 'grp',
		type: 'core.group',
		children: [
			{
				id: 'ball',
				type: 'primitive.box',
				transform: { position: [2, 0, 0] },
				props: { size: [2, 2, 2] }
			}
		]
	};
	const DEFAULT_POS = [0, 4, 10];
	const DEFAULT_TARGET = [0, 0, 0];

	it('frames the subtree bounds centre with padding-based distance', () => {
		const focus = (padding: number) =>
			runtimeFor({
				nodes: [world],
				animations: [
					{ id: 'focus', target: 'grp', kind: 'camera.focus', start: 0, duration: 2, padding }
				]
			}).evaluate(2).camera;

		const cam = focus(1);
		// Box centre is (2, 0, 0); half diagonal is sqrt(3); fov 50 deg.
		expect(cam.target[0]).toBeCloseTo(2, 5);
		expect(cam.target[1]).toBeCloseTo(0, 5);
		expect(cam.target[2]).toBeCloseTo(0, 5);
		const expectedDistance = Math.sqrt(3) / Math.sin((50 * Math.PI) / 360);
		const dir = [DEFAULT_POS[0]! - 0, DEFAULT_POS[1]! - 0, DEFAULT_POS[2]! - 0];
		const dirLength = Math.hypot(dir[0]!, dir[1]!, dir[2]!);
		for (let i = 0; i < 3; i++) {
			expect(cam.position[i]! - cam.target[i]!).toBeCloseTo(
				(dir[i]! / dirLength) * expectedDistance,
				4
			);
		}

		// Doubling the padding doubles the distance from the framed centre.
		const wide = focus(2);
		const distance = (c: typeof cam) => Math.hypot(c.position[0] - c.target[0], c.position[1] - c.target[1], c.position[2] - c.target[2]);
		expect(distance(wide)).toBeCloseTo(distance(cam) * 2, 4);
	});

	it('interpolates during the window and is immediate with instant', () => {
		const rt = runtimeFor({
			nodes: [world],
			animations: [{ id: 'focus', target: 'grp', kind: 'camera.focus', start: 0, duration: 2, ease: { name: 'linear' } }]
		});
		const mid = rt.evaluate(1).camera;
		// Target moves from (0, 0, 0) to (2, 0, 0): half way is (1, 0, 0).
		expect(mid.target[0]).toBeCloseTo(1, 5);
		expect(mid.target[1]).toBeCloseTo(0, 5);
		expect(mid.target[2]).toBeCloseTo(0, 5);
		// Position is between the default camera and the finished framing.
		const end = rt.evaluate(2).camera;
		expect(mid.position[0]).toBeCloseTo((DEFAULT_POS[0]! + end.position[0]) / 2, 5);
		expect(mid.position[1]).toBeCloseTo((DEFAULT_POS[1]! + end.position[1]) / 2, 5);
		expect(mid.position[2]).toBeCloseTo((DEFAULT_POS[2]! + end.position[2]) / 2, 5);

		const instant = runtimeFor({
			nodes: [world],
			animations: [
				{ id: 'focus', target: 'grp', kind: 'camera.focus', start: 0, duration: 2, instant: true }
			]
		});
		const atStart = instant.evaluate(0).camera;
		expect(atStart.target[0]).toBeCloseTo(2, 5);
		expect(atStart.position[2]).toBeCloseTo(end.position[2], 4);
		expect(DEFAULT_TARGET).toEqual([0, 0, 0]);
	});
});

describe('morph (ANIM-006)', () => {
	const boxNode = { id: 'box', type: 'primitive.box', props: { size: [1, 1, 1] } };
	const bigger = { kind: 'box', params: { size: [3, 1, 1] } };

	it('interpolates a compatible target spec by eased progress', () => {
		const rt = runtimeFor({
			nodes: [boxNode],
			animations: [
				{ id: 'morph', target: 'box', kind: 'morph', to: bigger, start: 0, duration: 2, ease: { name: 'linear' } }
			]
		});
		const mid = rt.evaluate(1).items.find((item) => item.key === 'box')!;
		expect(mid.morph).toBeDefined();
		expect(mid.morph!.progress).toBeCloseTo(0.5, 5);
		expect(mid.morph!.from.kind).toBe('box');
		expect(mid.morph!.to).toEqual(bigger);
		const end = rt.evaluate(2).items.find((item) => item.key === 'box')!;
		expect(end.morph!.progress).toBeCloseTo(1, 5);
	});

	it('resolves a morph target from another node or a geometry definition', () => {
		const other = {
			id: 'target',
			type: 'primitive.box',
			transform: { position: [5, 0, 0] },
			props: { size: [3, 1, 1] }
		};
		const byNode = runtimeFor({
			nodes: [boxNode, other],
			animations: [{ id: 'morph', target: 'box', kind: 'morph', to: 'target', start: 0, duration: 1 }]
		});
		const nodeMorph = byNode.evaluate(1).items.find((item) => item.key === 'box')!;
		expect(nodeMorph.morph!.to).toEqual({ kind: 'box', params: { size: [3, 1, 1] } });

		const byDefinition = runtimeFor({
			nodes: [boxNode],
			definitions: { geometries: { wide: bigger } },
			animations: [{ id: 'morph', target: 'box', kind: 'morph', to: 'wide', start: 0, duration: 1 }]
		});
		expect(byDefinition.evaluate(1).items.find((item) => item.key === 'box')!.morph!.to).toEqual(bigger);
	});

	it('reports ANIM_MORPH_INCOMPATIBLE for mismatched topology or kind', () => {
		const result = compileScene(
			scene({
				nodes: [boxNode],
				animations: [
					{
						id: 'morph',
						target: 'box',
						kind: 'morph',
						to: { kind: 'sphere', params: { radius: 1 } },
						start: 0,
						duration: 1
					}
				]
			}),
			{ registry: REGISTRY }
		);
		expect(result.ok).toBe(false);
		const issue = result.issues.find((candidate) => candidate.code === 'ANIM_MORPH_INCOMPATIBLE');
		expect(issue).toBeDefined();
		expect(issue!.path).toBe('animations/0/to');
		expect(issue!.severity).toBe('error');

		const missing = compileScene(
			scene({
				nodes: [boxNode],
				animations: [{ id: 'morph', target: 'box', kind: 'morph', to: 'nope', start: 0, duration: 1 }]
			}),
			{ registry: REGISTRY }
		);
		expect(missing.issues.some((candidate) => candidate.code === 'ANIM_MORPH_INCOMPATIBLE')).toBe(true);
	});

	it('accepts parametric surfaces with equal segments and rejects different segments', () => {
		const surface = (segments: [number, number]) => ({
			kind: 'parametricSurface',
			params: {
				position: { $expr: 'vec(u, v, 0)' },
				segments
			}
		});
		const meshNode = { id: 'sheet', type: 'core.mesh', props: { geometry: surface([4, 4]) } };
		const compatible = compileScene(
			scene({
				nodes: [meshNode],
				animations: [
					{ id: 'morph', target: 'sheet', kind: 'morph', to: surface([4, 4]), start: 0, duration: 1 }
				]
			}),
			{ registry: REGISTRY }
		);
		expect(compatible.issues.some((candidate) => candidate.code === 'ANIM_MORPH_INCOMPATIBLE')).toBe(false);
		const different = compileScene(
			scene({
				nodes: [meshNode],
				animations: [
					{ id: 'morph', target: 'sheet', kind: 'morph', to: surface([8, 8]), start: 0, duration: 1 }
				]
			}),
			{ registry: REGISTRY }
		);
		expect(different.issues.some((candidate) => candidate.code === 'ANIM_MORPH_INCOMPATIBLE')).toBe(true);
	});
});
