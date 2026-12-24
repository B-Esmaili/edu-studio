// ANIM-001 tests: timeline compile (groups, nesting, timing, sorting,
// canonical property paths, target checks, loops, conflicts).

import { describe, expect, it } from 'vitest';
import {
	canonicalPropertyPath,
	compileTimeline,
	type TimelineAnimation,
	type TimelineRegistry,
	type TimelineSource
} from '../../../src/lib/core/animation/compile.ts';

function makeAnimation(
	id: string,
	overrides: Partial<TimelineAnimation> = {}
): TimelineAnimation {
	return {
		id,
		target: 'box',
		kind: 'create',
		start: 0,
		duration: 1,
		...overrides
	};
}

function baseSource(overrides: Partial<TimelineSource> = {}): TimelineSource {
	return {
		animations: [],
		nodes: [{ id: 'box', type: 'core.mesh' }, { id: 'title', type: 'core.text' }],
		...overrides
	};
}

const registry: TimelineRegistry = {
	getNodeType: (id) =>
		id === 'math.vector' ? { animatable: ['props.start', 'props.end'] } : undefined
};

describe('compileTimeline - groups and timing', () => {
	it('flattens parallel, sequence and nested groups with delay', () => {
		const source = baseSource({
			animations: [
				makeAnimation('a1', { start: 0, duration: 1 }),
				makeAnimation('a2', { start: 0.5, duration: 0.5, delay: 0.25 }),
				makeAnimation('a3', { start: 1, duration: 1 }),
				makeAnimation('a4', { start: 0, duration: 2 }),
				makeAnimation('a5', { start: 0, duration: 0.5, group: 'seq' })
			],
			timelineGroups: [
				{ id: 'par', mode: 'parallel', start: 0, children: ['a1', 'a2'] },
				{ id: 'seq', mode: 'sequence', start: 2, children: ['a3', 'inner'] },
				{ id: 'inner', mode: 'parallel', start: 0.5, children: ['a4'] }
			]
		});
		const result = compileTimeline(source);
		expect(result.issues).toEqual([]);
		expect(
			result.tracks.map((track) => ({
				id: track.animationId,
				start: track.start,
				end: track.end
			}))
		).toEqual([
			{ id: 'a1', start: 0, end: 1 },
			{ id: 'a2', start: 0.75, end: 1.25 },
			{ id: 'a3', start: 3, end: 4 },
			{ id: 'a4', start: 4.5, end: 6.5 },
			{ id: 'a5', start: 6.5, end: 7 }
		]);
		expect(result.duration).toBe(7);
	});

	it('keeps an explicit duration and includes finite loop counts', () => {
		const explicit = compileTimeline(
			baseSource({
				animations: [makeAnimation('a1', { start: 0, duration: 1 })],
				settings: { timeline: { duration: 10 } }
			})
		);
		expect(explicit.duration).toBe(10);

		const looped = compileTimeline(
			baseSource({
				animations: [
					makeAnimation('a1', { start: 1, duration: 2, loop: { count: 3, mode: 'restart' } })
				]
			})
		);
		expect(looped.issues).toEqual([]);
		const track = looped.tracks[0]!;
		expect(track.start).toBe(1);
		expect(track.end).toBe(3);
		expect(track.loopEnd).toBe(7);
		expect(track.loop).toEqual({ count: 3, mode: 'restart' });
		expect(looped.duration).toBe(7);

		const infinite = compileTimeline(
			baseSource({
				animations: [
					makeAnimation('a1', { start: 0, duration: 2, loop: { count: 'infinite', mode: 'reverse' } })
				]
			})
		);
		expect(infinite.tracks[0]!.loopEnd).toBeUndefined();
		expect(infinite.duration).toBe(2);
	});

	it('sorts tracks by start, priority, then document order', () => {
		const result = compileTimeline(
			baseSource({
				animations: [
					makeAnimation('a1', { start: 0, duration: 1, priority: 2 }),
					makeAnimation('a2', { start: 0, duration: 1, priority: 0 }),
					makeAnimation('a3', { start: 0, duration: 1 })
				]
			})
		);
		expect(result.tracks.map((track) => track.animationId)).toEqual(['a2', 'a3', 'a1']);
		expect(result.tracks.map((track) => track.order)).toEqual([1, 2, 0]);
	});

	it('fills animation defaults and keyframe eases', () => {
		const result = compileTimeline(
			baseSource({
				animations: [
					makeAnimation('k1', {
						kind: 'keys',
						property: 'transform.position',
						keys: [
							{ at: 0, to: [0, 0, 0] },
							{ at: 1, to: [1, 0, 0], ease: { name: 'easeOutQuad' } }
						]
					})
				]
			})
		);
		expect(result.issues).toEqual([]);
		const track = result.tracks[0]!;
		expect(track.ease).toEqual({ name: 'linear' });
		expect(track.fill).toBe('hold');
		expect(track.priority).toBe(0);
		expect(track.relative).toBe(false);
		expect(track.keys).toEqual([
			{ at: 0, to: [0, 0, 0], ease: { name: 'linear' } },
			{ at: 1, to: [1, 0, 0], ease: { name: 'easeOutQuad' } }
		]);
	});

	it('warns on overlapping writes to the same target property', () => {
		const keyed = (id: string, start: number) =>
			makeAnimation(id, {
				kind: 'keys',
				property: 'props.end',
				start,
				duration: 1,
				keys: [{ at: 1, to: [2, 0, 0] }]
			});
		const overlap = compileTimeline(
			baseSource({
				animations: [keyed('m1', 0), keyed('m2', 0.5)],
				nodes: [{ id: 'box', type: 'math.vector' }]
			}),
			{ registry }
		);
		expect(overlap.issues).toHaveLength(1);
		const warning = overlap.issues[0]!;
		expect(warning.code).toBe('ANIM_PROPERTY_WRITE_CONFLICT');
		expect(warning.severity).toBe('warning');
		expect(warning.path).toBe('animations/1/property');
		expect(warning.params).toEqual({
			a: 'm1',
			b: 'm2',
			property: 'props.end',
			target: 'box'
		});

		const sequential = compileTimeline(
			baseSource({
				animations: [keyed('m1', 0), keyed('m2', 1)],
				nodes: [{ id: 'box', type: 'math.vector' }]
			}),
			{ registry }
		);
		expect(sequential.issues).toEqual([]);
	});
});

describe('compileTimeline - properties and targets', () => {
	it('canonicalizes property paths', () => {
		expect(canonicalPropertyPath(' transform.position ')).toBe('transform.position');
		expect(canonicalPropertyPath('props.end')).toBe('props.end');
		expect(canonicalPropertyPath('transform..position')).toBeNull();
		expect(canonicalPropertyPath('props.items[0]')).toBeNull();
		expect(canonicalPropertyPath('')).toBeNull();

		const result = compileTimeline(
			baseSource({
				animations: [
					makeAnimation('k1', {
						kind: 'keys',
						property: ' transform.position ',
						keys: [{ at: 1, to: [1, 0, 0] }]
					})
				]
			})
		);
		expect(result.issues).toEqual([]);
		expect(result.tracks[0]!.property).toBe('transform.position');
	});

	it('reports unknown properties with a suggestion', () => {
		const result = compileTimeline(
			baseSource({
				animations: [
					makeAnimation('k1', {
						kind: 'keys',
						property: 'transform.positio',
						keys: [{ at: 1, to: [1, 0, 0] }]
					})
				]
			})
		);
		expect(result.tracks).toHaveLength(1);
		const issue = result.issues.find((item) => item.code === 'ANIM_PROPERTY_UNKNOWN');
		expect(issue).toBeDefined();
		expect(issue!.severity).toBe('error');
		expect(issue!.path).toBe('animations/0/property');
		expect(issue!.animationId).toBe('k1');
		expect(issue!.params).toEqual({
			target: 'box',
			property: 'transform.positio',
			suggestion: 'transform.position'
		});
		expect(issue!.hint).toContain('transform.position');

		const moduleSuggestion = compileTimeline(
			baseSource({
				animations: [
					makeAnimation('k2', {
						kind: 'keys',
						property: 'props.endd',
						keys: [{ at: 1, to: [1, 0, 0] }]
					})
				],
				nodes: [{ id: 'box', type: 'math.vector' }]
			}),
			{ registry }
		);
		expect(moduleSuggestion.issues[0]?.params).toEqual({
			target: 'box',
			property: 'props.endd',
			suggestion: 'props.end'
		});
	});

	it('reports missing and non-node targets', () => {
		const source = baseSource({
			animations: [
				makeAnimation('a1', { target: 'ghost' }),
				makeAnimation('a2', { target: 'sim1' }),
				makeAnimation('a3', { target: 'k' })
			],
			simulations: [{ id: 'sim1' }],
			parameters: [{ id: 'k' }]
		});
		const result = compileTimeline(source);
		const missing = result.issues.find(
			(item) => item.code === 'ANIM_TARGET_MISSING' && item.animationId === 'a1'
		);
		expect(missing?.params).toEqual({ id: 'a1', target: 'ghost' });
		expect(missing?.path).toBe('animations/0/target');

		const sim = result.issues.find(
			(item) => item.code === 'ANIM_TARGET_INVALID' && item.animationId === 'a2'
		);
		expect(sim?.severity).toBe('error');
		expect(sim?.params).toEqual({ id: 'a2', target: 'sim1', type: 'simulation' });

		const parameter = result.issues.find(
			(item) => item.code === 'ANIM_TARGET_INVALID' && item.animationId === 'a3'
		);
		expect(parameter?.params).toEqual({ id: 'a3', target: 'k', type: 'parameter' });
	});
});
