// ANIM-003 tests: conflict detection and deterministic resolution.
// Tracks apply in (start, priority, order) order; a later write wins; warnings
// cover overlapping activity windows; seek order does not change results.

import { describe, expect, it } from 'vitest';
import {
	compileTimeline,
	type TimelineAnimation,
	type TimelineSource
} from '../../../src/lib/core/animation/compile.ts';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { createCoreRegistry, createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

const REGISTRY = createCoreRegistry();

function makeAnimation(id: string, overrides: Partial<TimelineAnimation> = {}): TimelineAnimation {
	return {
		id,
		target: 'box',
		kind: 'keys',
		property: 'transform.position',
		start: 0,
		duration: 1,
		keys: [
			{ at: 0, to: [1, 0, 0] },
			{ at: 1, to: [1, 0, 0] }
		],
		...overrides
	};
}

function source(animations: TimelineAnimation[]): TimelineSource {
	return {
		animations,
		nodes: [{ id: 'box', type: 'core.mesh' }]
	};
}

function conflictCount(animations: TimelineAnimation[]): number {
	return compileTimeline(source(animations)).issues.filter(
		(issue) => issue.code === 'ANIM_PROPERTY_WRITE_CONFLICT'
	).length;
}

describe('animation conflicts (ANIM-003)', () => {
	it('warns when two key tracks write the same property with overlapping windows', () => {
		const result = compileTimeline(source([makeAnimation('a', { start: 0 }), makeAnimation('b', { start: 0.5 })]));
		const conflicts = result.issues.filter((issue) => issue.code === 'ANIM_PROPERTY_WRITE_CONFLICT');
		expect(conflicts).toHaveLength(1);
		expect(conflicts[0]!.params).toEqual({
			a: 'a',
			b: 'b',
			property: 'transform.position',
			target: 'box'
		});
	});

	it('does not warn for sequential windows that touch at one boundary', () => {
		expect(conflictCount([makeAnimation('a', { start: 0, duration: 1 }), makeAnimation('b', { start: 1, duration: 1 })])).toBe(0);
	});

	it('warns for a set animation inside another track window and for equal starts', () => {
		const setInside = makeAnimation('s', {
			kind: 'set',
			start: 0.5,
			duration: 0,
			keys: undefined,
			to: [3, 0, 0]
		});
		expect(conflictCount([makeAnimation('k', { start: 0, duration: 1 }), setInside])).toBe(1);
		const twoSets = makeAnimation('t', { ...setInside, id: 't' });
		expect(conflictCount([setInside, twoSets])).toBe(1);
	});

	it('counts infinite loops as an open-ended activity window', () => {
		const looped = makeAnimation('a', {
			start: 0,
			duration: 1,
			loop: { count: 'infinite', mode: 'restart' }
		});
		const later = makeAnimation('b', { start: 5, duration: 1 });
		expect(conflictCount([looped, later])).toBe(1);
		// A finite loop only covers its loop window.
		const finite = makeAnimation('a', {
			start: 0,
			duration: 1,
			loop: { count: 2, mode: 'restart' }
		});
		expect(conflictCount([finite, makeAnimation('b', { start: 2, duration: 1 })])).toBe(0);
		expect(conflictCount([finite, makeAnimation('b', { start: 1.5, duration: 1 })])).toBe(1);
	});

	it('does not warn for different targets or different properties', () => {
		expect(
			conflictCount([
				makeAnimation('a', { start: 0 }),
				makeAnimation('b', { start: 0, property: 'opacity', keys: [{ at: 1, to: 0.5 }] })
			])
		).toBe(0);
	});

	it('sorts by (start, priority, order) so the later write wins', () => {
		const result = compileTimeline(
			source([
				makeAnimation('low', { start: 0, priority: 0 }),
				makeAnimation('high', { start: 0, priority: 2 }),
				makeAnimation('mid', { start: 0, priority: 1 })
			])
		);
		expect(result.tracks.map((track) => track.animationId)).toEqual(['low', 'mid', 'high']);
	});
});

function sceneWith(animations: unknown[], nodes: unknown[]): SceneDocument {
	const base = createDemoDocument() as unknown as Record<string, unknown>;
	return {
		...base,
		nodes,
		animations,
		timelineGroups: [],
		definitions: {}
	} as unknown as SceneDocument;
}

const boxNode = { id: 'box', type: 'primitive.box', props: { size: [1, 1, 1] } };

describe('deterministic conflict resolution in evaluateFrame', () => {
	it('applies tracks in order: higher priority wins on equal start, then document order', () => {
		const constant = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
			id,
			target: 'box',
			kind: 'keys',
			property: 'transform.position',
			start: 0,
			duration: 2,
			keys: [
				{ at: 0, to: [x, 0, 0] },
				{ at: 1, to: [x, 0, 0] }
			],
			...extra
		});
		const priority = createSceneRuntime(
			sceneWith([constant('a', 10), constant('b', 20, { priority: 1 })], [boxNode]),
			{ registry: REGISTRY }
		);
		expect(priority.evaluate(1).items.find((item) => item.key === 'box')!.world[12]).toBe(20);

		const order = createSceneRuntime(sceneWith([constant('a', 10), constant('b', 20)], [boxNode]), {
			registry: REGISTRY
		});
		expect(order.evaluate(1).items.find((item) => item.key === 'box')!.world[12]).toBe(20);
	});

	it('a track with a later start replaces the earlier track from its start', () => {
		const first = {
			id: 'a',
			target: 'box',
			kind: 'keys',
			property: 'transform.position',
			start: 0,
			duration: 2,
			keys: [
				{ at: 0, to: [10, 0, 0] },
				{ at: 1, to: [10, 0, 0] }
			]
		};
		const second = {
			id: 'b',
			target: 'box',
			kind: 'keys',
			property: 'transform.position',
			start: 0.5,
			duration: 1,
			keys: [
				{ at: 0, to: [20, 0, 0] },
				{ at: 1, to: [20, 0, 0] }
			]
		};
		const rt = createSceneRuntime(sceneWith([first, second], [boxNode]), { registry: REGISTRY });
		expect(rt.evaluate(0.25).items.find((item) => item.key === 'box')!.world[12]).toBeCloseTo(10, 5);
		expect(rt.evaluate(1).items.find((item) => item.key === 'box')!.world[12]).toBeCloseTo(20, 5);
	});

	it('adds relative key offsets to the base value', () => {
		const node = { id: 'box', type: 'primitive.box', transform: { position: [1, 2, 3] } };
		const track = {
			id: 'rel',
			target: 'box',
			kind: 'keys',
			property: 'transform.position',
			start: 0,
			duration: 1,
			relative: true,
			keys: [
				{ at: 0, to: [1, 0, 0] },
				{ at: 1, to: [3, 0, 0] }
			]
		};
		const rt = createSceneRuntime(sceneWith([track], [node]), { registry: REGISTRY });
		expect(rt.evaluate(0).items.find((item) => item.key === 'box')!.world[12]).toBeCloseTo(2, 5);
		expect(rt.evaluate(0.5).items.find((item) => item.key === 'box')!.world[12]).toBeCloseTo(3, 5);
		expect(rt.evaluate(1).items.find((item) => item.key === 'box')!.world[12]).toBeCloseTo(4, 5);
	});

	it('gives the same frame for any seek order', () => {
		const animations = [
			{
				id: 'a',
				target: 'box',
				kind: 'keys',
				property: 'transform.position',
				start: 0,
				duration: 2,
				keys: [
					{ at: 0, to: [0, 0, 0] },
					{ at: 1, to: [2, 0, 0] }
				]
			},
			{
				id: 'b',
				target: 'box',
				kind: 'keys',
				property: 'transform.position',
				start: 1,
				duration: 1,
				priority: 1,
				keys: [
					{ at: 0, to: [5, 0, 0] },
					{ at: 1, to: [7, 0, 0] }
				]
			}
		];
		const rt = createSceneRuntime(sceneWith(animations, [boxNode]), { registry: REGISTRY });
		const times = [0, 0.5, 1, 1.5, 2];
		const forward = times.map((t) => Array.from(rt.evaluate(t).items.find((item) => item.key === 'box')!.world));
		const backward = [...times]
			.reverse()
			.map((t) => Array.from(rt.evaluate(t).items.find((item) => item.key === 'box')!.world))
			.reverse();
		expect(backward).toEqual(forward);
	});
});
