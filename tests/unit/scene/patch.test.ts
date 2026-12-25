// IR-004 patch engine tests: op-by-op coverage, atomicity, revision handling,
// cascade removal, limits, auto ID generation and the validation gate.

import { describe, expect, it } from 'vitest';
import { serializeDocument } from '../../../src/lib/core/ir/serialize.ts';
import type { AnimationSpec, SceneDocument, SceneNode } from '../../../src/lib/core/ir/types.ts';
import {
	applyPatch,
	MAX_PATCH_OPS,
	type PatchResult,
	type ScenePatch,
	type ScenePatchOp
} from '../../../src/lib/core/scene/patch.ts';
import { MAX_SCENE_ANIMATIONS, MAX_SCENE_NODES } from '../../../src/lib/core/scene/validate.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import { makeDoc } from './helpers.ts';

const REGISTRY = createCoreRegistry();
const CORE_MODULES = [{ id: 'core', range: '^1.0.0' }];

function node(id: string, type = 'primitive.sphere', extra: Partial<SceneNode> = {}): SceneNode {
	return { id, type, ...extra };
}

function base(
	nodes: SceneNode[] = [node('a'), node('b')],
	overrides: Partial<SceneDocument> = {}
): SceneDocument {
	return makeDoc(nodes, overrides);
}

function run(doc: SceneDocument, ops: ScenePatchOp[], baseRevision = doc.revision): PatchResult {
	return applyPatch(doc, { baseRevision, ops } as ScenePatch);
}

function codes(result: PatchResult): string[] {
	return result.issues.map((issue) => issue.code);
}

describe('patch engine - addNode', () => {
	it('adds a root node and later ops in the same patch see it', () => {
		const doc = base();
		const result = run(doc, [
			{ op: 'addNode', node: node('c') },
			{ op: 'setProperty', id: 'c', path: 'props.radius', value: 2 }
		]);
		expect(result.ok).toBe(true);
		expect(result.revision).toBe(2);
		expect(result.issues).toEqual([]);
		const added = result.document!.nodes[2]!;
		expect(added.id).toBe('c');
		expect(added.props).toEqual({ radius: 2 });
		// The input document is untouched.
		expect(doc.nodes).toHaveLength(2);
		expect(doc.revision).toBe(1);
	});

	it('inserts under a parent at an index', () => {
		const doc = base([node('g', 'core.group', { children: [node('x')] })]);
		const result = run(doc, [
			{ op: 'addNode', parent: 'g', index: 0, node: node('y') },
			{ op: 'addNode', parent: 'g', node: node('z') }
		]);
		expect(result.ok).toBe(true);
		const children = result.document!.nodes[0]!.children!;
		expect(children.map((child) => child.id)).toEqual(['y', 'x', 'z']);
	});

	it('rejects a used id with IR_ID_DUPLICATE', () => {
		const doc = base();
		const result = run(doc, [{ op: 'addNode', node: node('a') }]);
		expect(result.ok).toBe(false);
		expect(codes(result)).toContain('IR_ID_DUPLICATE');
		expect(result.revision).toBe(1);
		expect(result.document).toBeUndefined();
	});

	it('rejects a duplicate id across document sections', () => {
		const doc = base(undefined, {
			parameters: [{ id: 'p1', label: 'P', type: 'number', default: 1 }]
		});
		const result = run(doc, [{ op: 'addNode', node: node('p1') }]);
		expect(result.ok).toBe(false);
		expect(codes(result)).toContain('IR_ID_DUPLICATE');
	});

	it('rejects a node without id and without auto', () => {
		const doc = base();
		const result = run(doc, [
			{ op: 'addNode', node: { type: 'primitive.sphere' } } as unknown as ScenePatchOp
		]);
		expect(result.ok).toBe(false);
		expect(codes(result)).toContain('PATCH_OP_INVALID');
	});

	it('generates ids for auto nodes and records createdIds', () => {
		const doc = base();
		const result = run(doc, [
			{ op: 'addNode', node: { type: 'primitive.sphere', auto: true } },
			{ op: 'addNode', parent: 'a', node: { type: 'core.mesh', auto: true } }
		]);
		expect(result.ok).toBe(true);
		expect(result.createdIds).toEqual({ 'nodes.2': 'n_sphere', 'nodes.0.children.0': 'n_mesh' });
		expect(result.document!.nodes[2]!.id).toBe('n_sphere');
		expect(result.document!.nodes[0]!.children![0]!.id).toBe('n_mesh');
		// The directive is not stored in the document.
		expect(result.document!.nodes[2]).not.toHaveProperty('auto');
	});

	it('adds a numeric suffix when a generated id collides', () => {
		const doc = base([node('n_sphere')]);
		const result = run(doc, [
			{ op: 'addNode', node: { type: 'primitive.sphere', auto: true } },
			{ op: 'addNode', node: { type: 'primitive.sphere', auto: true } }
		]);
		expect(result.ok).toBe(true);
		expect(result.document!.nodes.map((item) => item.id)).toEqual(['n_sphere', 'n_sphere_2', 'n_sphere_3']);
	});

	it('fails on a missing parent and on an out-of-range index', () => {
		const doc = base();
		expect(codes(run(doc, [{ op: 'addNode', parent: 'nope', node: node('c') }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
		expect(codes(run(doc, [{ op: 'addNode', index: 5, node: node('c') }]))).toContain(
			'PATCH_OP_INVALID'
		);
		expect(codes(run(doc, [{ op: 'addNode', index: -1, node: node('c') }]))).toContain(
			'PATCH_OP_INVALID'
		);
	});
});

describe('patch engine - node tree operations', () => {
	it('removeNode cascades to descendants, animations and interactions', () => {
		const doc = base(
			[
				node('g', 'core.group', { children: [node('c')] }),
				node('keep')
			],
			{
				animations: [
					{
						id: 'move_g',
						target: 'g',
						kind: 'keys',
						property: 'transform.position',
						start: 0,
						duration: 1,
						keys: [{ at: 1, to: [0, 0, 0] }]
					},
					{
						id: 'hide_c',
						target: 'c',
						kind: 'set',
						property: 'opacity',
						to: 0,
						start: 0,
						duration: 0
					},
					{
						id: 'hide_keep',
						target: 'keep',
						kind: 'set',
						property: 'opacity',
						to: 0.5,
						start: 0,
						duration: 0
					}
				],
				interactions: [
					{ id: 'i_child', control: 'click', target: 'c' },
					{
						id: 'i_toggle',
						control: 'button',
						actions: [{ action: 'toggleVisibility', node: 'g' }]
					},
					{ id: 'i_keep', control: 'click', target: 'keep' }
				]
			}
		);

		const result = run(doc, [{ op: 'removeNode', id: 'g' }]);
		expect(result.ok).toBe(true);
		expect(result.document!.nodes.map((item) => item.id)).toEqual(['keep']);
		expect(result.document!.animations.map((item) => item.id)).toEqual(['hide_keep']);
		expect(result.document!.interactions.map((item) => item.id)).toEqual(['i_keep']);

		const info = result.issues.find((issue) => issue.code === 'PATCH_CASCADE_REMOVED');
		expect(info).toBeDefined();
		expect(info!.severity).toBe('info');
		expect(info!.params?.id).toBe('g');
		expect(info!.params?.items).toBe(
			'node c, animation move_g, animation hide_c, interaction i_child, interaction i_toggle'
		);
	});

	it('removeNode prunes timeline groups that list cascade-removed animations', () => {
		const doc = base([node('a'), node('keep')], {
			animations: [
				{
					id: 'move_a',
					target: 'a',
					kind: 'set',
					property: 'opacity',
					to: 0,
					start: 0,
					duration: 0,
					group: 'intro'
				},
				{
					id: 'hide_keep',
					target: 'keep',
					kind: 'set',
					property: 'opacity',
					to: 0.5,
					start: 0,
					duration: 0,
					group: 'intro'
				}
			],
			timelineGroups: [{ id: 'intro', mode: 'sequence', start: 0, children: ['move_a', 'hide_keep'] }]
		});

		const pruned = run(doc, [{ op: 'removeNode', id: 'a' }]);
		expect(pruned.ok).toBe(true);
		expect(pruned.document!.timelineGroups).toEqual([
			{ id: 'intro', mode: 'sequence', start: 0, children: ['hide_keep'] }
		]);
		expect(pruned.document!.animations.map((item) => item.id)).toEqual(['hide_keep']);

		const onlyGroup = base([node('a')], {
			animations: [
				{
					id: 'move_a',
					target: 'a',
					kind: 'set',
					property: 'opacity',
					to: 0,
					start: 0,
					duration: 0,
					group: 'intro'
				}
			],
			timelineGroups: [{ id: 'intro', mode: 'sequence', start: 0, children: ['move_a'] }]
		});
		const dropped = run(onlyGroup, [{ op: 'removeNode', id: 'a' }]);
		expect(dropped.ok).toBe(true);
		expect(dropped.document!.timelineGroups).toEqual([]);
		const info = dropped.issues.find((issue) => issue.code === 'PATCH_CASCADE_REMOVED');
		expect(info!.params?.items).toBe('animation move_a, timeline group intro');
	});

	it('removeNode without dependents adds no cascade info', () => {
		const doc = base();
		const result = run(doc, [{ op: 'removeNode', id: 'a' }]);
		expect(result.ok).toBe(true);
		expect(result.issues).toEqual([]);
		expect(result.document!.nodes.map((item) => item.id)).toEqual(['b']);
	});

	it('removeNode fails on a missing node', () => {
		const result = run(base(), [{ op: 'removeNode', id: 'missing' }]);
		expect(result.ok).toBe(false);
		expect(codes(result)).toContain('PATCH_TARGET_MISSING');
	});

	it('replaceNode keeps the id and replaces the content in place', () => {
		const doc = base([node('a'), node('b')]);
		const replacement: SceneNode = {
			id: 'a',
			type: 'primitive.box',
			props: { size: [1, 2, 3] }
		};
		const result = run(doc, [{ op: 'replaceNode', id: 'a', node: replacement }]);
		expect(result.ok).toBe(true);
		expect(result.document!.nodes[0]).toEqual(replacement);
		expect(result.document!.nodes).toHaveLength(2);
	});

	it('replaceNode cannot change the id', () => {
		const result = run(base(), [{ op: 'replaceNode', id: 'a', node: node('b') }]);
		expect(result.ok).toBe(false);
		expect(codes(result)).toContain('PATCH_OP_INVALID');
	});

	it('reparent moves a node to another parent and to the root', () => {
		const doc = base([
			node('g', 'core.group', { children: [node('x')] }),
			node('b')
		]);
		const moved = run(doc, [{ op: 'reparent', id: 'x', parent: 'b' }]);
		expect(moved.ok).toBe(true);
		expect(moved.document!.nodes[0]!.children).toEqual([]);
		expect(moved.document!.nodes[1]!.children!.map((item) => item.id)).toEqual(['x']);

		const rooted = applyPatch(moved.document!, {
			baseRevision: 2,
			ops: [{ op: 'reparent', id: 'x', index: 0 }]
		});
		expect(rooted.ok).toBe(true);
		expect(rooted.document!.nodes.map((item) => item.id)).toEqual(['x', 'g', 'b']);
		expect(rooted.document!.nodes[1]!.children).toEqual([]);
	});

	it('reparent rejects a node into itself or its descendant', () => {
		const doc = base([node('g', 'core.group', { children: [node('c')] })]);
		expect(codes(run(doc, [{ op: 'reparent', id: 'g', parent: 'g' }]))).toContain(
			'PATCH_OP_INVALID'
		);
		expect(codes(run(doc, [{ op: 'reparent', id: 'g', parent: 'c' }]))).toContain(
			'PATCH_OP_INVALID'
		);
	});

	it('reparent fails on a missing node or parent', () => {
		const doc = base();
		expect(codes(run(doc, [{ op: 'reparent', id: 'nope', parent: 'a' }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
		expect(codes(run(doc, [{ op: 'reparent', id: 'a', parent: 'nope' }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
	});
});

describe('patch engine - setProperty and unsetProperty', () => {
	it('writes nested values and creates missing intermediate objects', () => {
		const doc = base();
		const result = run(doc, [
			{ op: 'setProperty', id: 'a', path: 'transform.position', value: [1, 2, 3] },
			{ op: 'setProperty', id: 'a', path: 'props.radius', value: 0.5 },
			{ op: 'setProperty', id: 'a', path: 'material.color', value: '#ff0000' }
		]);
		expect(result.ok).toBe(true);
		const changed = result.document!.nodes[0]!;
		expect(changed.transform).toEqual({ position: [1, 2, 3] });
		expect(changed.props).toEqual({ radius: 0.5 });
		expect(changed.material).toEqual({ color: '#ff0000' });
	});

	it('writes inside an existing array by index', () => {
		const doc = base([node('a', 'primitive.sphere', { transform: { position: [0, 0, 0] } })]);
		const result = run(doc, [{ op: 'setProperty', id: 'a', path: 'transform.position.1', value: 4 }]);
		expect(result.ok).toBe(true);
		expect(result.document!.nodes[0]!.transform!.position).toEqual([0, 4, 0]);
	});

	it('does not share references with the patch input', () => {
		const value: [number, number, number] = [1, 2, 3];
		const result = run(base(), [
			{ op: 'setProperty', id: 'a', path: 'transform.position', value }
		]);
		expect(result.ok).toBe(true);
		value[0] = 99;
		expect(result.document!.nodes[0]!.transform!.position).toEqual([1, 2, 3]);
	});

	it('cannot change a node id', () => {
		expect(codes(run(base(), [{ op: 'setProperty', id: 'a', path: 'id', value: 'z' }]))).toContain(
			'PATCH_OP_INVALID'
		);
	});

	it('rejects invalid and unsafe paths', () => {
		const doc = base();
		expect(codes(run(doc, [{ op: 'setProperty', id: 'a', path: '', value: 1 }]))).toContain(
			'PATCH_OP_INVALID'
		);
		expect(
			codes(run(doc, [{ op: 'setProperty', id: 'a', path: 'props.__proto__.polluted', value: 1 }]))
		).toContain('PATCH_OP_INVALID');
		expect(
			codes(run(doc, [{ op: 'setProperty', id: 'a', path: 'props.has space', value: 1 }]))
		).toContain('PATCH_OP_INVALID');
		expect(({} as Record<string, unknown>).polluted).toBeUndefined();
		expect(
			codes(run(doc, [{ op: 'setProperty', id: 'a', path: 'props.x', value: undefined }]))
		).toContain('PATCH_OP_INVALID');
	});

	it('setProperty fails on a missing node', () => {
		expect(codes(run(base(), [{ op: 'setProperty', id: 'nope', path: 'opacity', value: 1 }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
	});

	it('unsetProperty removes a value and reports missing paths', () => {
		const doc = base([node('a', 'primitive.sphere', { props: { radius: 1, widthSegments: 16 } })]);
		const removed = run(doc, [{ op: 'unsetProperty', id: 'a', path: 'props.radius' }]);
		expect(removed.ok).toBe(true);
		expect(removed.document!.nodes[0]!.props).toEqual({ widthSegments: 16 });

		const missing = run(doc, [{ op: 'unsetProperty', id: 'a', path: 'props.missing' }]);
		expect(missing.ok).toBe(false);
		expect(missing.revision).toBe(1);
		expect(missing.document).toBeUndefined();
		const issue = missing.issues.find((item) => item.code === 'PATCH_TARGET_MISSING');
		expect(issue).toBeDefined();
		expect(issue!.params?.id).toBe('a.props.missing');
	});
});

describe('patch engine - animations', () => {
	const animation: AnimationSpec = {
		id: 'anim1',
		target: 'a',
		kind: 'keys',
		property: 'transform.position',
		start: 0,
		duration: 1,
		keys: [{ at: 1, to: [1, 0, 0] }]
	};

	it('adds, updates and removes animations', () => {
		const doc = base();
		const added = run(doc, [{ op: 'addAnimation', animation }]);
		expect(added.ok).toBe(true);
		expect(added.document!.animations).toHaveLength(1);
		expect(added.createdIds).toEqual({});

		const updated = applyPatch(added.document!, {
			baseRevision: 2,
			ops: [{ op: 'updateAnimation', id: 'anim1', patch: { duration: 3, ease: { name: 'linear' } } }]
		});
		expect(updated.ok).toBe(true);
		expect(updated.document!.animations[0]).toMatchObject({ id: 'anim1', duration: 3 });

		const removed = applyPatch(updated.document!, {
			baseRevision: 3,
			ops: [{ op: 'removeAnimation', id: 'anim1' }]
		});
		expect(removed.ok).toBe(true);
		expect(removed.document!.animations).toEqual([]);
	});

	it('generates an id for an auto animation and records it', () => {
		const doc = base();
		const result = run(doc, [
			{
				op: 'addAnimation',
				animation: { target: 'a', kind: 'reveal', start: 0, duration: 1, auto: true }
			}
		]);
		expect(result.ok).toBe(true);
		expect(result.createdIds).toEqual({ 'animations.0': 'anim_reveal' });
		expect(result.document!.animations[0]!.id).toBe('anim_reveal');
		expect(result.document!.animations[0]).not.toHaveProperty('auto');
	});

	it('rejects a duplicate animation id', () => {
		const result = run(base(undefined, { animations: [animation] }), [
			{ op: 'addAnimation', animation }
		]);
		expect(result.ok).toBe(false);
		expect(codes(result)).toContain('IR_ID_DUPLICATE');
	});

	it('rejects update with a changed id and missing targets', () => {
		const doc = base(undefined, { animations: [animation] });
		expect(
			codes(
				run(doc, [
					{ op: 'updateAnimation', id: 'anim1', patch: { id: 'other' } } as unknown as ScenePatchOp
				])
			)
		).toContain('PATCH_OP_INVALID');
		expect(codes(run(doc, [{ op: 'updateAnimation', id: 'nope', patch: { duration: 2 } }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
		expect(codes(run(doc, [{ op: 'removeAnimation', id: 'nope' }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
	});
});

describe('patch engine - simulations, parameters, interactions, definitions', () => {
	it('adds, updates and removes simulations', () => {
		const doc = base();
		const added = run(doc, [{ op: 'addSimulation', simulation: { id: 'sim1', type: 'core.osc' } }]);
		expect(added.ok).toBe(true);
		const updated = applyPatch(added.document!, {
			baseRevision: 2,
			ops: [{ op: 'updateSimulation', id: 'sim1', patch: { dt: 0.02, seed: 3 } }]
		});
		expect(updated.ok).toBe(true);
		expect(updated.document!.simulations[0]).toMatchObject({ dt: 0.02, seed: 3 });
		const removed = applyPatch(updated.document!, {
			baseRevision: 3,
			ops: [{ op: 'removeSimulation', id: 'sim1' }]
		});
		expect(removed.ok).toBe(true);
		expect(removed.document!.simulations).toEqual([]);
		expect(codes(run(doc, [{ op: 'removeSimulation', id: 'nope' }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
	});

	it('adds, sets and removes parameters', () => {
		const doc = base();
		const added = run(doc, [
			{ op: 'addParameter', parameter: { id: 'p1', label: 'Speed', type: 'number', default: 1 } }
		]);
		expect(added.ok).toBe(true);
		const changed = applyPatch(added.document!, {
			baseRevision: 2,
			ops: [{ op: 'setParameter', id: 'p1', patch: { default: 2, max: 5 } }]
		});
		expect(changed.ok).toBe(true);
		expect(changed.document!.parameters[0]).toMatchObject({ id: 'p1', default: 2, max: 5 });
		const removed = applyPatch(changed.document!, {
			baseRevision: 3,
			ops: [{ op: 'removeParameter', id: 'p1' }]
		});
		expect(removed.ok).toBe(true);
		expect(removed.document!.parameters).toEqual([]);
		expect(codes(run(doc, [{ op: 'setParameter', id: 'nope', patch: {} }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
	});

	it('adds, updates and removes interactions', () => {
		const doc = base();
		const added = run(doc, [{ op: 'addInteraction', interaction: { id: 'i1', control: 'button' } }]);
		expect(added.ok).toBe(true);
		const updated = applyPatch(added.document!, {
			baseRevision: 2,
			ops: [{ op: 'updateInteraction', id: 'i1', patch: { label: 'Go' } }]
		});
		expect(updated.ok).toBe(true);
		expect(updated.document!.interactions[0]).toMatchObject({ id: 'i1', label: 'Go' });
		const removed = applyPatch(updated.document!, {
			baseRevision: 3,
			ops: [{ op: 'removeInteraction', id: 'i1' }]
		});
		expect(removed.ok).toBe(true);
		expect(removed.document!.interactions).toEqual([]);
		expect(codes(run(doc, [{ op: 'removeInteraction', id: 'nope' }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
	});

	it('sets and removes geometry and texture definitions', () => {
		const doc = base(undefined, {
			assets: [{ id: 'tex1', kind: 'texture', url: '/textures/a.png' }]
		});
		const set = run(doc, [
			{ op: 'setDefinition', id: 'g1', geometry: { kind: 'sphere', params: { radius: 1 } } },
			{ op: 'setDefinition', id: 't1', texture: { asset: 'tex1' } }
		]);
		expect(set.ok).toBe(true);
		expect(set.document!.definitions.geometries?.['g1']).toEqual({
			kind: 'sphere',
			params: { radius: 1 }
		});
		expect(set.document!.definitions.textures?.['t1']).toEqual({ asset: 'tex1' });

		const removed = applyPatch(set.document!, {
			baseRevision: 2,
			ops: [
				{ op: 'removeDefinition', id: 'g1' },
				{ op: 'removeDefinition', id: 't1' }
			]
		});
		expect(removed.ok).toBe(true);
		expect(removed.document!.definitions.geometries).toEqual({});
		expect(removed.document!.definitions.textures).toEqual({});

		expect(codes(run(doc, [{ op: 'removeDefinition', id: 'nope' }]))).toContain(
			'PATCH_TARGET_MISSING'
		);
		expect(
			codes(run(doc, [{ op: 'setDefinition', id: 'g2', geometry: { kind: 'box' }, texture: { asset: 'tex1' } }]))
		).toContain('PATCH_OP_INVALID');
		expect(codes(run(doc, [{ op: 'setDefinition', id: 'g2' }]))).toContain('PATCH_OP_INVALID');
	});
});

describe('patch engine - document fields', () => {
	it('sets the default locale, meta, settings and modules', () => {
		const result = run(base(), [
			{ op: 'setDefaultLocale', locale: 'fa' },
			{ op: 'setMeta', patch: { title: 'New title', tags: ['vector'] } },
			{ op: 'setSettings', patch: { fps: 24 } },
			{ op: 'setModules', modules: CORE_MODULES }
		]);
		expect(result.ok).toBe(true);
		const changed = result.document!;
		expect(changed.defaultLocale).toBe('fa');
		expect(changed.meta).toEqual({ title: 'New title', tags: ['vector'] });
		expect(changed.settings.fps).toBe(24);
		expect(changed.modules).toEqual(CORE_MODULES);
	});

	it('rejects invalid document field values through validation', () => {
		const result = run(base(), [{ op: 'setSettings', patch: { background: 'blue' } }]);
		expect(result.ok).toBe(false);
		expect(codes(result)).toContain('IR_SCHEMA');
		expect(result.revision).toBe(1);
	});
});

describe('patch engine - atomicity, revisions and limits', () => {
	it('rolls back the whole patch when one op fails', () => {
		const doc = base();
		const before = serializeDocument(doc);
		const result = run(doc, [
			{ op: 'setProperty', id: 'a', path: 'props.radius', value: 2 },
			{ op: 'removeNode', id: 'missing' },
			{ op: 'setProperty', id: 'a', path: 'opacity', value: 0.5 }
		]);
		expect(result.ok).toBe(false);
		expect(result.revision).toBe(1);
		expect(result.document).toBeUndefined();
		expect(codes(result)).toContain('PATCH_TARGET_MISSING');
		// The original document is byte-identical.
		expect(serializeDocument(doc)).toBe(before);
	});

	it('rolls back when the validation gate finds an error', () => {
		const doc = base([node('a', 'primitive.sphere', { props: { radius: 0.5 } })], {
			modules: CORE_MODULES
		});
		const result = applyPatch(
			doc,
			{
				baseRevision: doc.revision,
				ops: [{ op: 'setProperty', id: 'a', path: 'props.radius', value: -1 }]
			},
			{ registry: REGISTRY }
		);
		expect(result.ok).toBe(false);
		expect(result.document).toBeUndefined();
		expect(result.revision).toBe(1);
		expect(codes(result)).toContain('IR_SCHEMA');
	});

	it('accepts a valid change through the validation gate', () => {
		const doc = base([node('a', 'primitive.sphere', { props: { radius: 0.5 } })], {
			modules: CORE_MODULES
		});
		const result = applyPatch(
			doc,
			{
				baseRevision: doc.revision,
				ops: [{ op: 'setProperty', id: 'a', path: 'props.radius', value: 2 }]
			},
			{ registry: REGISTRY }
		);
		expect(result.ok).toBe(true);
		expect(result.document!.nodes[0]!.props).toEqual({ radius: 2 });
	});

	it('fails stale revisions with PATCH_BASE_REVISION_STALE', () => {
		const doc = base();
		const result = run(doc, [{ op: 'setMeta', patch: { title: 'x' } }], 0);
		expect(result.ok).toBe(false);
		expect(result.revision).toBe(1);
		expect(result.document).toBeUndefined();
		const stale = result.issues.find((issue) => issue.code === 'PATCH_BASE_REVISION_STALE');
		expect(stale).toBeDefined();
		expect(stale!.params).toEqual({ expected: 0, actual: 1 });
	});

	it('increments the revision once per successful patch', () => {
		const doc = base();
		const first = run(doc, [{ op: 'setMeta', patch: { title: 'One' } }]);
		expect(first.revision).toBe(2);
		expect(first.document!.revision).toBe(2);
		const second = applyPatch(first.document!, {
			baseRevision: 2,
			ops: [{ op: 'setMeta', patch: { title: 'Two' } }]
		});
		expect(second.revision).toBe(3);
		const third = applyPatch(second.document!, {
			baseRevision: 3,
			ops: [
				{ op: 'setMeta', patch: { title: 'Three' } },
				{ op: 'setProperty', id: 'a', path: 'opacity', value: 0.25 }
			]
		});
		expect(third.revision).toBe(4);
		expect(third.document!.revision).toBe(4);
		expect(doc.revision).toBe(1);
	});

	it('rejects patches with more than 64 operations', () => {
		const ops: ScenePatchOp[] = Array.from({ length: MAX_PATCH_OPS + 1 }, (_, i) => ({
			op: 'setMeta',
			patch: { description: `step ${i}` }
		}));
		const result = run(base(), ops);
		expect(result.ok).toBe(false);
		expect(result.document).toBeUndefined();
		const limit = result.issues.find((issue) => issue.code === 'PATCH_LIMIT_EXCEEDED');
		expect(limit).toBeDefined();
		expect(limit!.params).toEqual({ count: 65, limit: MAX_PATCH_OPS });
	});

	it('accepts a patch with exactly 64 operations', () => {
		const ops: ScenePatchOp[] = Array.from({ length: MAX_PATCH_OPS }, (_, i) => ({
			op: 'setMeta',
			patch: { description: `step ${i}` }
		}));
		expect(run(base(), ops).ok).toBe(true);
	});

	it('rejects patches that exceed the node limit', () => {
		const nodes = Array.from({ length: MAX_SCENE_NODES }, (_, i) => node(`n${i}`));
		const doc = base(nodes);
		const result = run(doc, [{ op: 'addNode', node: node('extra') }]);
		expect(result.ok).toBe(false);
		const limit = result.issues.find((issue) => issue.code === 'PATCH_LIMIT_EXCEEDED');
		expect(limit).toBeDefined();
		expect(limit!.params).toEqual({ count: MAX_SCENE_NODES + 1, limit: MAX_SCENE_NODES });
	});

	it('rejects patches that exceed the animation limit', () => {
		const animations: AnimationSpec[] = Array.from({ length: MAX_SCENE_ANIMATIONS }, (_, i) => ({
			id: `anim${i}`,
			target: 'a',
			kind: 'set',
			property: 'opacity',
			to: 1,
			start: 0,
			duration: 0
		}));
		const doc = base(undefined, { animations });
		const result = run(doc, [
			{
				op: 'addAnimation',
				animation: {
					id: 'anim_extra',
					target: 'a',
					kind: 'set',
					property: 'opacity',
					to: 1,
					start: 0,
					duration: 0
				}
			}
		]);
		expect(result.ok).toBe(false);
		const limit = result.issues.find((issue) => issue.code === 'PATCH_LIMIT_EXCEEDED');
		expect(limit).toBeDefined();
		expect(limit!.params).toEqual({ count: MAX_SCENE_ANIMATIONS + 1, limit: MAX_SCENE_ANIMATIONS });
	});

	it('reports unknown ops and malformed patches as PATCH_OP_INVALID', () => {
		const doc = base();
		expect(codes(run(doc, [{ op: 'fly' } as unknown as ScenePatchOp]))).toContain(
			'PATCH_OP_INVALID'
		);
		expect(codes(run(doc, [{ op: 'removeNode' } as unknown as ScenePatchOp]))).toContain(
			'PATCH_OP_INVALID'
		);
		expect(codes(run(doc, [null as unknown as ScenePatchOp]))).toContain('PATCH_OP_INVALID');
		expect(codes(applyPatch(doc, null as unknown as ScenePatch))).toContain('PATCH_OP_INVALID');
		expect(
			codes(applyPatch(doc, { baseRevision: 1, ops: 'nope' } as unknown as ScenePatch))
		).toContain('PATCH_OP_INVALID');
		expect(
			codes(
				applyPatch(doc, {
					baseRevision: 'one',
					ops: []
				} as unknown as ScenePatch)
			)
		).toContain('PATCH_OP_INVALID');
	});
});
