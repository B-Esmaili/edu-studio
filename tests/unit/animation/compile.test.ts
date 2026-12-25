// ANIM-001 timeline compile tests: flattening of sequence/parallel groups,
// absolute track times, sorting, duration and target/property diagnostics.

import { describe, expect, it } from 'vitest';
import { compileTimeline, type TimelineRegistry } from '../../../src/lib/core/animation/compile.ts';
import type { AnimationSpec, SceneDocument, TimelineGroup } from '../../../src/lib/core/ir/types.ts';
import { makeDoc } from '../scene/helpers.ts';

function animation(overrides: Partial<AnimationSpec> & { id: string; target: string }): AnimationSpec {
	return {
		kind: 'keys',
		property: 'opacity',
		keys: [{ at: 0, to: 0 }, { at: 1, to: 1 }],
		start: 0,
		duration: 1,
		...overrides
	} as AnimationSpec;
}

function group(overrides: Partial<TimelineGroup> & { id: string; children: string[] }): TimelineGroup {
	return { mode: 'parallel', start: 0, ...overrides } as TimelineGroup;
}

function scene(
	animations: AnimationSpec[],
	timelineGroups: TimelineGroup[] = [],
	overrides: Partial<SceneDocument> = {}
): SceneDocument {
	return makeDoc([{ id: 'a', type: 'core.mesh', props: {} }], {
		animations,
		timelineGroups,
		...overrides
	} as Partial<SceneDocument>);
}

describe('timeline compile (ANIM-001)', () => {
	it('computes track times without groups (start + delay)', () => {
		const doc = scene([
			animation({ id: 'fade', target: 'a', start: 0.5, delay: 0.25, duration: 2 }),
			animation({ id: 'pop', target: 'a', start: 1, duration: 0.5, kind: 'set', property: 'visible', to: true })
		]);
		const result = compileTimeline(doc);
		expect(result.issues).toEqual([]);
		expect(result.tracks.map((track) => track.animationId)).toEqual(['fade', 'pop']);
		expect(result.tracks[0]).toMatchObject({
			animationId: 'fade',
			order: 0,
			start: 0.75,
			end: 2.75,
			property: 'opacity',
			relative: false,
			fill: 'hold',
			priority: 0
		});
		expect(result.tracks[1]).toMatchObject({ start: 1, end: 1.5, order: 1 });
		expect(result.duration).toBe(2.75);
	});

	it('flattens a sequence group one child after another', () => {
		const doc = scene(
			[
				animation({ id: 'one', target: 'a', start: 0.5, delay: 0.25, duration: 1 }),
				animation({ id: 'two', target: 'a', start: 0.25, duration: 2 })
			],
			[group({ id: 'seq', mode: 'sequence', start: 1, children: ['one', 'two'] })]
		);
		const result = compileTimeline(doc);
		expect(result.issues).toEqual([]);
		const byId = new Map(result.tracks.map((track) => [track.animationId, track]));
		// one: 1 + 0.5 + 0.25 = 1.75 .. 2.75
		expect(byId.get('one')).toMatchObject({ start: 1.75, end: 2.75 });
		// two starts at the end of one: 2.75 + 0.25 = 3 .. 5
		expect(byId.get('two')).toMatchObject({ start: 3, end: 5 });
		expect(result.tracks.map((track) => track.animationId)).toEqual(['one', 'two']);
		expect(result.duration).toBe(5);
	});

	it('flattens a parallel group from the group base', () => {
		const doc = scene(
			[
				animation({ id: 'one', target: 'a', start: 0.5, delay: 0.25, duration: 1 }),
				animation({ id: 'two', target: 'a', start: 0.25, duration: 2 })
			],
			[group({ id: 'par', mode: 'parallel', start: 2, children: ['one', 'two'] })]
		);
		const result = compileTimeline(doc);
		const byId = new Map(result.tracks.map((track) => [track.animationId, track]));
		expect(byId.get('one')).toMatchObject({ start: 2.75, end: 3.75 });
		expect(byId.get('two')).toMatchObject({ start: 2.25, end: 4.25 });
		// Sorted by start: two starts before one.
		expect(result.tracks.map((track) => track.animationId)).toEqual(['two', 'one']);
		expect(result.duration).toBe(4.25);
	});

	it('flattens nested groups with the same rules', () => {
		const doc = scene(
			[
				animation({ id: 'a', target: 'a', start: 0, duration: 1 }),
				animation({ id: 'b', target: 'a', start: 0.5, duration: 1 }),
				animation({ id: 'c', target: 'a', start: 0.25, duration: 1 })
			],
			[
				group({ id: 'inner', mode: 'parallel', start: 1, children: ['a', 'b'] }),
				group({ id: 'outer', mode: 'sequence', start: 0, children: ['inner', 'c'] })
			]
		);
		const result = compileTimeline(doc);
		expect(result.issues).toEqual([]);
		const byId = new Map(result.tracks.map((track) => [track.animationId, track]));
		// inner base = 1: a = 1..2, b = 1.5..2.5, inner ends at 2.5.
		expect(byId.get('a')).toMatchObject({ start: 1, end: 2 });
		expect(byId.get('b')).toMatchObject({ start: 1.5, end: 2.5 });
		// c follows inner: 2.5 + 0.25 = 2.75 .. 3.75.
		expect(byId.get('c')).toMatchObject({ start: 2.75, end: 3.75 });
		expect(result.duration).toBe(3.75);
	});

	it('includes loop counts in the track end and duration', () => {
		const doc = scene([
			animation({
				id: 'spin',
				target: 'a',
				property: 'transform.rotation',
				keys: [{ at: 0, to: [0, 0, 0] }, { at: 1, to: [0, 6.28, 0] }],
				start: 0.5,
				duration: 2,
				loop: { count: 3, mode: 'restart' }
			}),
			animation({
				id: 'pulse',
				target: 'a',
				start: 1,
				duration: 1,
				loop: { count: 'infinite', mode: 'reverse' }
			})
		]);
		const result = compileTimeline(doc);
		const byId = new Map(result.tracks.map((track) => [track.animationId, track]));
		expect(byId.get('spin')).toMatchObject({
			start: 0.5,
			end: 6.5,
			loop: { count: 3, mode: 'restart' }
		});
		// Infinite loops keep one window in end and stay active through loop.
		expect(byId.get('pulse')).toMatchObject({
			start: 1,
			end: 2,
			loop: { count: 'infinite', mode: 'reverse' }
		});
		expect(result.duration).toBe(6.5);
	});

	it('uses the explicit settings duration when present', () => {
		const doc = scene(
			[animation({ id: 'fade', target: 'a', start: 0, duration: 1 })],
			[],
			{ settings: { width: 1280, height: 720, fps: 30, background: '#0f172a', timeline: { duration: 10 } } }
		);
		expect(compileTimeline(doc).duration).toBe(10);
	});

	it('sorts by start, then priority, then document order', () => {
		const doc = scene([
			animation({ id: 'late', target: 'a', start: 2, duration: 1 }),
			animation({ id: 'low', target: 'a', start: 1, duration: 1, priority: 0 }),
			animation({ id: 'high', target: 'a', start: 1, duration: 1, priority: 5 }),
			animation({ id: 'mid', target: 'a', start: 1, duration: 1, priority: 0 })
		]);
		const result = compileTimeline(doc);
		expect(result.tracks.map((track) => track.animationId)).toEqual(['low', 'mid', 'high', 'late']);
		expect(result.tracks.map((track) => track.order)).toEqual([1, 3, 2, 0]);
	});

	it('fills defaults for ease, keys, fill, relative and priority', () => {
		const doc = scene([
			animation({
				id: 'fade',
				target: 'a',
				keys: [
					{ at: 0, to: 0 },
					{ at: 1, to: 1, ease: { name: 'easeOutQuad' } }
				],
				ease: { name: 'easeInQuad' },
				start: 0,
				duration: 1,
				priority: 2
			}),
			animation({
				id: 'snap',
				target: 'a',
				kind: 'set',
				property: 'visible',
				to: true,
				start: 0,
				duration: 0,
				relative: true,
				fill: 'none'
			})
		]);
		const result = compileTimeline(doc);
		const fade = result.tracks.find((track) => track.animationId === 'fade')!;
		expect(fade.ease).toEqual({ name: 'easeInQuad' });
		expect(fade.keys).toEqual([
			{ at: 0, to: 0, ease: { name: 'easeInQuad' } },
			{ at: 1, to: 1, ease: { name: 'easeOutQuad' } }
		]);
		expect(fade.fill).toBe('hold');
		expect(fade.relative).toBe(false);
		const snap = result.tracks.find((track) => track.animationId === 'snap')!;
		// A set track keeps its value as one keyframe at at = 0.
		expect(snap.keys).toEqual([{ at: 0, to: true, ease: { name: 'linear' } }]);
		expect(snap.ease).toEqual({ name: 'linear' });
		expect(snap.relative).toBe(true);
		expect(snap.fill).toBe('none');
	});

	it('rejects simulation and parameter targets (ANIM_TARGET_INVALID)', () => {
		const doc = makeDoc([{ id: 'a', type: 'core.mesh', props: {} }], {
			parameters: [{ id: 'speed', type: 'number', label: 'Speed', default: 1 }],
			simulations: [
				{ id: 'sim-1', type: 'core.oscillator', props: {}, start: 0 } as never
			],
			animations: [
				animation({ id: 'to-sim', target: 'sim-1' }),
				animation({ id: 'to-param', target: 'speed' })
			]
		});
		const result = compileTimeline(doc);
		expect(result.tracks).toEqual([]);
		const invalid = result.issues.filter((issue) => issue.code === 'ANIM_TARGET_INVALID');
		expect(invalid).toHaveLength(2);
		expect(invalid[0]).toMatchObject({ params: { id: 'to-sim', target: 'sim-1', type: 'simulation' } });
		expect(invalid[1]).toMatchObject({ params: { id: 'to-param', target: 'speed', type: 'parameter' } });
	});

	it('reports unknown targets (ANIM_TARGET_MISSING)', () => {
		const doc = scene([animation({ id: 'ghost', target: 'missing' })]);
		const result = compileTimeline(doc);
		expect(result.tracks).toEqual([]);
		expect(result.issues).toHaveLength(1);
		expect(result.issues[0]).toMatchObject({
			code: 'ANIM_TARGET_MISSING',
			animationId: 'ghost',
			params: { id: 'ghost', target: 'missing' }
		});
	});

	it('reports unknown properties with a suggestion (ANIM_PROPERTY_UNKNOWN)', () => {
		const doc = scene([
			animation({ id: 'typo', target: 'a', property: 'transform.positio' }),
			animation({ id: 'no-prop', target: 'a', property: undefined })
		]);
		const result = compileTimeline(doc);
		expect(result.tracks).toEqual([]);
		const invalid = result.issues.filter((issue) => issue.code === 'ANIM_PROPERTY_UNKNOWN');
		expect(invalid).toHaveLength(2);
		expect(invalid[0]).toMatchObject({
			animationId: 'typo',
			params: { target: 'a', property: 'transform.positio' }
		});
		expect(invalid[0]!.hint).toContain('transform.position');
		expect(invalid[1]).toMatchObject({ params: { property: '(missing)' } });
	});

	it('checks module animatable paths through the registry', () => {
		const registry: TimelineRegistry = {
			getNodeType: (id) =>
				id === 'widget.glow'
					? { animatable: ['props.glow'] }
					: undefined
		};
		const doc = makeDoc(
			[
				{ id: 'w', type: 'widget.glow', props: {} },
				{ id: 'a', type: 'core.mesh', props: {} }
			],
			{
				animations: [
					animation({ id: 'ok', target: 'w', property: 'props.glow' }),
					animation({ id: 'bad', target: 'w', property: 'props.other' }),
					animation({ id: 'free', target: 'a', property: 'props.anything' })
				]
			}
		);
		const result = compileTimeline(doc, { registry });
		expect(result.tracks.map((track) => track.animationId).sort()).toEqual(['free', 'ok']);
		const invalid = result.issues.filter((issue) => issue.code === 'ANIM_PROPERTY_UNKNOWN');
		expect(invalid).toHaveLength(1);
		expect(invalid[0]).toMatchObject({ animationId: 'bad', params: { property: 'props.other' } });
	});
});
