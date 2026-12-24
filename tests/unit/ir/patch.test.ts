// IR-004 tests: atomic patch engine (ops, revisions, cascade, limits, rollback).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
	applyPatch,
	MAX_PATCH_ANIMATIONS,
	MAX_PATCH_NODES,
	MAX_PATCH_OPS,
	type PatchEnv
} from '../../../src/lib/core/ir/patch.ts';
import {
	validateDocument,
	type ValidationNodeType,
	type ValidationRegistry
} from '../../../src/lib/core/scene/validate.ts';

type Mutable = Record<string, any>;

const FIXTURE_PATH = join(process.cwd(), 'tests', 'fixtures', 'ir', 'rotation-scene.json');

function loadDoc(): Mutable {
	return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as Mutable;
}

const mathAxesSchema = z
	.object({
		rangeX: z.tuple([z.number(), z.number()]),
		rangeY: z.tuple([z.number(), z.number()]),
		step: z.number(),
		labels: z.boolean().optional()
	})
	.strict();

const mathVectorSchema = z
	.object({
		start: z.unknown().optional(),
		end: z.unknown(),
		color: z.string().optional(),
		label: z.string().optional(),
		flat: z.boolean().optional()
	})
	.strict();

const coreTextSchema = z
	.object({
		text: z.unknown(),
		typography: z.unknown(),
		box: z.unknown().optional()
	})
	.strict();

const coreGroupSchema = z.object({}).strict();

function makeRegistry(): ValidationRegistry {
	const nodeTypes = new Map<string, ValidationNodeType>([
		['math.axes', { container: false, animatable: [], schema: mathAxesSchema }],
		[
			'math.vector',
			{
				container: false,
				animatable: ['props.start', 'props.end', 'material.color', 'opacity'],
				schema: mathVectorSchema
			}
		],
		['core.text', { container: false, animatable: [], schema: coreTextSchema }],
		['core.group', { container: true, animatable: [], schema: coreGroupSchema }]
	]);
	return {
		resolve: () => ({ issues: [] }),
		getNodeType: (id) => nodeTypes.get(id),
		listNodeTypes: () => [...nodeTypes.keys()]
	};
}

const REGISTRY = makeRegistry();

function makeEnv(): PatchEnv {
	return { registry: REGISTRY, validate: (doc) => validateDocument(doc, { registry: REGISTRY }) };
}

function run(doc: Mutable, ops: Mutable[], env: PatchEnv = makeEnv()) {
	return applyPatch(doc as any, { baseRevision: doc.revision, ops } as any, env);
}

function codes(result: { issues: { code: string }[] }): string[] {
	return result.issues.map((issue) => issue.code);
}

const VECTOR = {
	id: 'vec-b',
	type: 'math.vector',
	props: { end: [0, 1, 0], color: '#60a5fa', label: 'b' }
};

describe('applyPatch - nodes', () => {
	it('adds root nodes and child nodes with index, and earlier ops are visible', () => {
		const doc = loadDoc();
		const result = run(doc, [
			{ op: 'addNode', node: { id: 'group', type: 'core.group' } },
			{ op: 'addNode', parent: 'group', node: VECTOR },
			{
				op: 'addNode',
				index: 0,
				node: { id: 'title2', type: 'core.text', props: { text: 'Hi', typography: { size: 16 } } }
			}
		]);
		expect(result.issues).toEqual([]);
		expect(result.ok).toBe(true);
		expect(result.revision).toBe(4);
		expect(result.createdIds).toBeUndefined();
		const nodes = result.document!.nodes;
		expect(nodes.map((node) => node.id)).toEqual(['title2', 'axes', 'vec-a', 'title', 'group']);
		expect(nodes[4]!.children?.map((child) => child.id)).toEqual(['vec-b']);
		// The input document is not changed.
		expect(doc.revision).toBe(3);
		expect(doc.nodes).toHaveLength(3);
	});

	it('generates ids for auto nodes and reports them in createdIds', () => {
		const doc = loadDoc();
		const result = run(doc, [
			{ op: 'addNode', node: { auto: true, type: 'math.vector', props: { end: [1, 0, 0] } } },
			{
				op: 'addNode',
				node: { auto: true, id: 'vec-b', type: 'math.vector', props: { end: [0, 1, 0] } }
			}
		]);
		expect(result.ok).toBe(true);
		expect(result.createdIds).toEqual({ 'nodes.0': 'n_vector', 'nodes.1': 'n_vec_b' });
		expect(result.document!.nodes.slice(3).map((node) => node.id)).toEqual([
			'n_vector',
			'n_vec_b'
		]);
		expect(result.document!.nodes[3]).not.toHaveProperty('auto');

		const again = applyPatch(
			result.document!,
			{
				baseRevision: 4,
				ops: [{ op: 'addNode', node: { auto: true, type: 'math.vector', props: { end: [0, 0, 1] } } }]
			},
			makeEnv()
		);
		expect(again.ok).toBe(true);
		// n_vector already exists, so the id gets a numeric suffix.
		expect(again.createdIds).toEqual({ 'nodes.0': 'n_vector_2' });
	});

	it('rejects duplicate ids, bad parents and bad indexes', () => {
		const doc = loadDoc();
		const duplicate = run(doc, [{ op: 'addNode', node: { id: 'vec-a', type: 'math.vector' } }]);
		expect(duplicate.ok).toBe(false);
		expect(duplicate.issues[0]?.code).toBe('IR_ID_DUPLICATE');
		expect(duplicate.issues[0]?.params).toEqual({ id: 'vec-a' });

		const badParent = run(doc, [
			{ op: 'addNode', parent: 'ghost', node: { id: 'x', type: 'math.vector' } }
		]);
		expect(badParent.issues[0]?.code).toBe('PATCH_TARGET_MISSING');
		expect(badParent.issues[0]?.params).toEqual({ index: 0, id: 'ghost' });

		const badIndex = run(doc, [{ op: 'addNode', index: 99, node: { id: 'x', type: 'math.vector' } }]);
		expect(badIndex.issues[0]?.code).toBe('PATCH_OP_INVALID');
		expect(badIndex.issues[0]?.params?.detail).toContain('index');

		const badId = run(doc, [{ op: 'addNode', node: { id: 'Bad Id', type: 'math.vector' } }]);
		expect(badId.issues[0]?.code).toBe('IR_ID_INVALID');
	});

	it('removes a node and cascades to children, animations, interactions and groups', () => {
		const doc = loadDoc();
		doc.nodes = [
			{
				id: 'group',
				type: 'core.group',
				children: [{ id: 'child', type: 'core.text', props: { text: 'Hi', typography: { size: 16 } } }]
			},
			{ id: 'keep', type: 'math.axes', props: { rangeX: [-1, 1], rangeY: [-1, 1], step: 1 } }
		];
		doc.animations = [
			{ id: 'a-group', target: 'group', kind: 'set', property: 'opacity', to: 0.5, start: 0, duration: 0 },
			{ id: 'a-child', target: 'child', kind: 'set', property: 'opacity', to: 0.5, start: 0, duration: 0 },
			{ id: 'a-keep', target: 'keep', kind: 'set', property: 'opacity', to: 0.5, start: 0, duration: 0 }
		];
		doc.interactions = [
			{ id: 'i-target', control: 'toggle', target: 'child' },
			{ id: 'i-action', control: 'button', actions: [{ action: 'toggleVisibility', node: 'group' }] },
			{ id: 'i-keep', control: 'button', actions: [{ action: 'toggleVisibility', node: 'keep' }] }
		];
		doc.timelineGroups = [
			{ id: 'g1', mode: 'sequence', start: 0, children: ['a-group', 'a-child', 'a-keep'] }
		];

		const result = run(doc, [{ op: 'removeNode', id: 'group' }]);
		expect(result.ok).toBe(true);
		const next = result.document!;
		expect(next.nodes.map((node) => node.id)).toEqual(['keep']);
		expect(next.animations.map((animation) => animation.id)).toEqual(['a-keep']);
		expect(next.interactions.map((interaction) => interaction.id)).toEqual(['i-keep']);
		expect(next.timelineGroups).toEqual([
			{ id: 'g1', mode: 'sequence', start: 0, children: ['a-keep'] }
		]);

		const cascade = result.issues.find((issue) => issue.code === 'PATCH_CASCADE_REMOVED');
		expect(cascade?.severity).toBe('info');
		expect(cascade?.params?.id).toBe('group');
		expect(cascade?.params?.items).toBe(
			'node child, animation a-group, animation a-child, interaction i-target, interaction i-action'
		);
	});

	it('reports PATCH_TARGET_MISSING for unknown nodes', () => {
		const doc = loadDoc();
		const result = run(doc, [{ op: 'removeNode', id: 'ghost' }]);
		expect(result.ok).toBe(false);
		expect(result.revision).toBe(3);
		expect(result.document).toBeUndefined();
		expect(result.issues[0]?.code).toBe('PATCH_TARGET_MISSING');
		expect(result.issues[0]?.params).toEqual({ index: 0, id: 'ghost' });
	});

	it('replaces a node in place and rejects an id change', () => {
		const doc = loadDoc();
		const ok = run(doc, [
			{
				op: 'replaceNode',
				id: 'vec-a',
				node: { id: 'vec-a', type: 'math.vector', props: { end: [1, 1, 1] } }
			}
		]);
		expect(ok.ok).toBe(true);
		expect(ok.document!.nodes.map((node) => node.id)).toEqual(['axes', 'vec-a', 'title']);
		expect(ok.document!.nodes[1]!.props).toEqual({ end: [1, 1, 1] });

		const changed = run(doc, [
			{
				op: 'replaceNode',
				id: 'vec-a',
				node: { id: 'vec-c', type: 'math.vector', props: { end: [1, 1, 1] } }
			}
		]);
		expect(changed.ok).toBe(false);
		expect(changed.issues[0]?.code).toBe('PATCH_OP_INVALID');
		expect(changed.issues[0]?.params?.detail).toContain('id');
	});

	it('sets and unsets node properties', () => {
		const doc = loadDoc();
		const set = run(doc, [
			{ op: 'setProperty', id: 'vec-a', path: 'opacity', value: 0.5 },
			{ op: 'setProperty', id: 'vec-a', path: 'transform.position', value: [1, 2, 3] },
			{ op: 'setProperty', id: 'vec-a', path: 'props.end', value: [4, 5, 6] }
		]);
		expect(set.ok).toBe(true);
		const node = set.document!.nodes[1]!;
		expect(node.opacity).toBe(0.5);
		expect(node.transform).toEqual({ position: [1, 2, 3] });
		expect(node.props).toEqual({ start: [0, 0, 0], end: [4, 5, 6], color: '#f87171', label: 'a' });

		const unset = applyPatch(
			set.document!,
			{
				baseRevision: 4,
				ops: [
					{ op: 'unsetProperty', id: 'vec-a', path: 'opacity' },
					{ op: 'unsetProperty', id: 'vec-a', path: 'props.label' }
				]
			},
			makeEnv()
		);
		expect(unset.ok).toBe(true);
		expect(unset.document!.nodes[1]).not.toHaveProperty('opacity');
		expect(unset.document!.nodes[1]!.props).not.toHaveProperty('label');

		const changeId = run(doc, [{ op: 'setProperty', id: 'vec-a', path: 'id', value: 'x' }]);
		expect(changeId.ok).toBe(false);
		expect(changeId.issues[0]?.code).toBe('PATCH_OP_INVALID');

		const missingPath = run(doc, [{ op: 'unsetProperty', id: 'vec-a', path: 'props.nope' }]);
		expect(missingPath.ok).toBe(false);
		expect(missingPath.issues[0]?.code).toBe('PATCH_OP_INVALID');
	});

	it('reparent nodes and rejects cycles', () => {
		const doc = loadDoc();
		doc.nodes[0] = {
			id: 'group',
			type: 'core.group',
			children: [
				{ id: 'child', type: 'core.text', props: { text: 'Hi', typography: { size: 16 } } }
			]
		};
		doc.nodes = [doc.nodes[0], doc.nodes[1]];
		doc.animations = [];
		doc.interactions = [];

		const under = run(doc, [{ op: 'reparent', id: 'vec-a', parent: 'group', index: 0 }]);
		expect(under.ok).toBe(true);
		expect(under.document!.nodes.map((node) => node.id)).toEqual(['group']);
		expect(under.document!.nodes[0]!.children?.map((node) => node.id)).toEqual(['vec-a', 'child']);

		const root = applyPatch(
			under.document!,
			{ baseRevision: 4, ops: [{ op: 'reparent', id: 'vec-a', index: 0 }] },
			makeEnv()
		);
		expect(root.ok).toBe(true);
		expect(root.document!.nodes.map((node) => node.id)).toEqual(['vec-a', 'group']);
		expect(root.document!.nodes[1]!.children?.map((node) => node.id)).toEqual(['child']);

		const cycle = run(doc, [
			{ op: 'reparent', id: 'group', parent: 'child' },
			{ op: 'reparent', id: 'group', parent: 'group' }
		]);
		expect(cycle.ok).toBe(false);
		expect(codes(cycle)).toEqual(['PATCH_OP_INVALID', 'PATCH_OP_INVALID']);
		expect(cycle.issues[0]?.params?.detail).toContain('subtree');
		expect(cycle.issues[1]?.params?.detail).toContain('itself');

		const missingParent = run(doc, [{ op: 'reparent', id: 'vec-a', parent: 'ghost' }]);
		expect(codes(missingParent)).toEqual(['PATCH_TARGET_MISSING']);
	});
});

describe('applyPatch - animations, simulations, parameters and interactions', () => {
	it('adds, updates and removes animations', () => {
		const doc = loadDoc();
		const added = run(doc, [
			{
				op: 'addAnimation',
				animation: {
					id: 'fade',
					target: 'axes',
					kind: 'set',
					property: 'opacity',
					to: 0.2,
					start: 0,
					duration: 0
				}
			}
		]);
		expect(added.ok).toBe(true);
		expect(added.document!.animations.at(-1)?.id).toBe('fade');

		const updated = applyPatch(
			added.document!,
			{ baseRevision: 4, ops: [{ op: 'updateAnimation', id: 'fade', patch: { to: 0.8 } }] },
			makeEnv()
		);
		expect(updated.ok).toBe(true);
		expect(updated.document!.animations.at(-1)?.to).toBe(0.8);

		const badPatch = run(doc, [
			{ op: 'updateAnimation', id: 'draw-a', patch: { id: 'nope' } }
		]);
		expect(badPatch.ok).toBe(false);
		expect(badPatch.issues[0]?.code).toBe('PATCH_OP_INVALID');

		const removed = run(doc, [{ op: 'removeAnimation', id: 'draw-a' }]);
		expect(removed.ok).toBe(true);
		expect(removed.document!.animations.map((animation) => animation.id)).toEqual(['title-in']);

		const duplicate = run(doc, [
			{
				op: 'addAnimation',
				animation: { id: 'draw-a', target: 'axes', kind: 'set', property: 'opacity', to: 1, start: 0, duration: 0 }
			}
		]);
		expect(codes(duplicate)).toEqual(['IR_ID_DUPLICATE']);

		const missing = run(doc, [{ op: 'removeAnimation', id: 'ghost' }]);
		expect(codes(missing)).toEqual(['PATCH_TARGET_MISSING']);
	});

	it('adds, updates and removes simulations', () => {
		const doc = loadDoc();
		const added = run(doc, [
			{ op: 'addSimulation', simulation: { id: 'sim1', type: 'core.particles' } }
		]);
		expect(added.ok).toBe(true);
		expect(added.document!.simulations).toEqual([{ id: 'sim1', type: 'core.particles' }]);

		const updated = applyPatch(
			added.document!,
			{ baseRevision: 4, ops: [{ op: 'updateSimulation', id: 'sim1', patch: { seed: 7 } }] },
			makeEnv()
		);
		expect(updated.ok).toBe(true);
		expect(updated.document!.simulations[0]!.seed).toBe(7);

		const removed = applyPatch(
			updated.document!,
			{ baseRevision: 5, ops: [{ op: 'removeSimulation', id: 'sim1' }] },
			makeEnv()
		);
		expect(removed.ok).toBe(true);
		expect(removed.document!.simulations).toEqual([]);

		const missing = run(doc, [{ op: 'removeSimulation', id: 'ghost' }]);
		expect(codes(missing)).toEqual(['PATCH_TARGET_MISSING']);
	});

	it('adds, updates and removes parameters and rolls back broken references', () => {
		const doc = loadDoc();
		const added = run(doc, [
			{ op: 'addParameter', parameter: { id: 'k', label: 'K', type: 'number', default: 1 } }
		]);
		expect(added.ok).toBe(true);
		expect(added.document!.parameters).toEqual([
			{ id: 'k', label: 'K', type: 'number', default: 1 }
		]);

		const updated = applyPatch(
			added.document!,
			{ baseRevision: 4, ops: [{ op: 'setParameter', id: 'k', patch: { default: 2, max: 5 } }] },
			makeEnv()
		);
		expect(updated.ok).toBe(true);
		expect(updated.document!.parameters[0]).toMatchObject({ default: 2, max: 5 });

		const wired = applyPatch(
			updated.document!,
			{
				baseRevision: 5,
				ops: [
					{
						op: 'addInteraction',
						interaction: { id: 'slider', control: 'slider', parameter: 'k' }
					}
				]
			},
			makeEnv()
		);
		expect(wired.ok).toBe(true);

		const broken = applyPatch(
			wired.document!,
			{ baseRevision: 6, ops: [{ op: 'removeParameter', id: 'k' }] },
			makeEnv()
		);
		expect(broken.ok).toBe(false);
		expect(broken.revision).toBe(6);
		expect(broken.issues.some((issue) => issue.code === 'INT_PARAM_UNKNOWN')).toBe(true);

		const removed = run(doc, [{ op: 'removeParameter', id: 'ghost' }]);
		expect(codes(removed)).toEqual(['PATCH_TARGET_MISSING']);
	});

	it('adds, updates and removes interactions', () => {
		const doc = loadDoc();
		const added = run(doc, [
			{ op: 'addInteraction', interaction: { id: 'btn', control: 'button', target: 'axes' } }
		]);
		expect(added.ok).toBe(true);
		expect(added.document!.interactions).toEqual([
			{ id: 'btn', control: 'button', target: 'axes' }
		]);

		const updated = applyPatch(
			added.document!,
			{ baseRevision: 4, ops: [{ op: 'updateInteraction', id: 'btn', patch: { target: 'vec-a' } }] },
			makeEnv()
		);
		expect(updated.ok).toBe(true);
		expect(updated.document!.interactions[0]!.target).toBe('vec-a');

		const removed = applyPatch(
			updated.document!,
			{ baseRevision: 5, ops: [{ op: 'removeInteraction', id: 'btn' }] },
			makeEnv()
		);
		expect(removed.ok).toBe(true);
		expect(removed.document!.interactions).toEqual([]);

		const missing = run(doc, [{ op: 'removeInteraction', id: 'ghost' }]);
		expect(codes(missing)).toEqual(['PATCH_TARGET_MISSING']);
	});
});

describe('applyPatch - definitions and document fields', () => {
	it('sets and removes geometry and texture definitions', () => {
		const doc = loadDoc();
		doc.assets = [{ id: 'tex', kind: 'texture', url: '/textures/grid.png' }];
		const set = run(doc, [
			{ op: 'setDefinition', id: 'shape', geometry: { kind: 'sphere' } },
			{ op: 'setDefinition', id: 'grid', texture: { asset: 'tex' } }
		]);
		expect(set.ok).toBe(true);
		expect(set.document!.definitions.geometries).toEqual({ shape: { kind: 'sphere' } });
		expect(set.document!.definitions.textures).toEqual({ grid: { asset: 'tex' } });

		const replaced = applyPatch(
			set.document!,
			{ baseRevision: 4, ops: [{ op: 'setDefinition', id: 'shape', geometry: { kind: 'box' } }] },
			makeEnv()
		);
		expect(replaced.ok).toBe(true);
		expect(replaced.document!.definitions.geometries).toEqual({ shape: { kind: 'box' } });

		const removed = applyPatch(
			replaced.document!,
			{
				baseRevision: 5,
				ops: [
					{ op: 'removeDefinition', id: 'shape' },
					{ op: 'removeDefinition', id: 'grid' }
				]
			},
			makeEnv()
		);
		expect(removed.ok).toBe(true);
		expect(removed.document!.definitions).toEqual({});

		const both = run(doc, [
			{ op: 'setDefinition', id: 'x', geometry: { kind: 'sphere' }, texture: { asset: 'tex' } }
		]);
		expect(codes(both)).toEqual(['PATCH_OP_INVALID']);

		const missing = run(doc, [{ op: 'removeDefinition', id: 'ghost' }]);
		expect(codes(missing)).toEqual(['PATCH_TARGET_MISSING']);
	});

	it('updates locale, meta, settings and modules', () => {
		const doc = loadDoc();
		const result = run(doc, [
			{ op: 'setDefaultLocale', locale: 'fa' },
			{
				op: 'setMeta',
				patch: { title: { localized: { en: { text: 'A' }, fa: { text: 'ب' } } } }
			},
			{ op: 'setSettings', patch: { background: '#000000', fps: 60 } },
			{ op: 'setModules', modules: [{ id: 'core', range: '^1.0.0' }] }
		]);
		expect(result.ok).toBe(true);
		const next = result.document!;
		expect(next.defaultLocale).toBe('fa');
		expect(next.meta.title).toEqual({ localized: { en: { text: 'A' }, fa: { text: 'ب' } } });
		expect(next.settings.background).toBe('#000000');
		expect(next.settings.fps).toBe(60);
		expect(next.settings.width).toBe(1280);
		expect(next.modules).toEqual([{ id: 'core', range: '^1.0.0' }]);
	});
});

describe('applyPatch - atomicity, revisions and limits', () => {
	it('rolls back the whole patch when one op fails', () => {
		const doc = loadDoc();
		const before = JSON.stringify(doc);
		const result = run(doc, [
			{ op: 'addNode', node: { id: 'ok-node', type: 'core.group' } },
			{ op: 'removeNode', id: 'ghost' }
		]);
		expect(result.ok).toBe(false);
		expect(result.revision).toBe(3);
		expect(result.document).toBeUndefined();
		expect(codes(result)).toEqual(['PATCH_TARGET_MISSING']);
		expect(JSON.stringify(doc)).toBe(before);
	});

	it('rolls back when the result fails validation', () => {
		const doc = loadDoc();
		const unknownType = run(doc, [
			{ op: 'addNode', node: { id: 'bad', type: 'math.nope' } }
		]);
		expect(unknownType.ok).toBe(false);
		expect(unknownType.revision).toBe(3);
		expect(unknownType.document).toBeUndefined();
		expect(unknownType.issues.some((issue) => issue.code === 'NODE_TYPE_UNKNOWN')).toBe(true);

		const missingTarget = run(doc, [
			{
				op: 'addAnimation',
				animation: {
					id: 'ghost-anim',
					target: 'ghost',
					kind: 'create',
					start: 0,
					duration: 1
				}
			}
		]);
		expect(missingTarget.ok).toBe(false);
		expect(missingTarget.issues.some((issue) => issue.code === 'ANIM_TARGET_MISSING')).toBe(true);
	});

	it('fails on a stale baseRevision with the current revision', () => {
		const doc = loadDoc();
		const result = applyPatch(
			doc as any,
			{ baseRevision: 2, ops: [{ op: 'setDefaultLocale', locale: 'en' }] } as any,
			makeEnv()
		);
		expect(result.ok).toBe(false);
		expect(result.revision).toBe(3);
		expect(result.issues).toHaveLength(1);
		expect(result.issues[0]?.code).toBe('PATCH_BASE_REVISION_STALE');
		expect(result.issues[0]?.path).toBe('baseRevision');
		expect(result.issues[0]?.params).toEqual({ expected: 2, actual: 3 });
	});

	it('increments the revision once per successful patch', () => {
		const doc = loadDoc();
		const first = run(doc, [{ op: 'setSettings', patch: { fps: 24 } }]);
		expect(first.ok).toBe(true);
		expect(first.revision).toBe(4);
		const second = applyPatch(
			first.document!,
			{ baseRevision: 4, ops: [{ op: 'setSettings', patch: { fps: 30 } }] },
			makeEnv()
		);
		expect(second.ok).toBe(true);
		expect(second.revision).toBe(5);
		expect(second.document!.revision).toBe(5);
		expect(doc.revision).toBe(3);
	});

	it('enforces the op, node and animation limits', () => {
		const doc = loadDoc();
		const manyOps = Array.from({ length: MAX_PATCH_OPS + 1 }, () => ({
			op: 'setSettings',
			patch: {}
		}));
		const tooManyOps = run(doc, manyOps);
		expect(tooManyOps.ok).toBe(false);
		expect(tooManyOps.issues[0]?.code).toBe('PATCH_LIMIT_EXCEEDED');
		expect(tooManyOps.issues[0]?.params).toEqual({ count: 65, limit: 64 });

		const allowedOps = run(
			doc,
			Array.from({ length: MAX_PATCH_OPS }, () => ({ op: 'setSettings', patch: {} }))
		);
		expect(allowedOps.ok).toBe(true);

		const fullNodes = loadDoc();
		fullNodes.nodes = Array.from({ length: MAX_PATCH_NODES }, (_, i) => ({
			id: `n${i}`,
			type: 'math.axes'
		}));
		fullNodes.animations = [];
		fullNodes.interactions = [];
		const tooManyNodes = run(fullNodes, [
			{ op: 'addNode', node: { id: 'extra', type: 'core.group' } }
		]);
		expect(tooManyNodes.ok).toBe(false);
		expect(tooManyNodes.issues[0]?.code).toBe('PATCH_LIMIT_EXCEEDED');
		expect(tooManyNodes.issues[0]?.path).toBe('nodes');
		expect(tooManyNodes.issues[0]?.params).toEqual({
			count: MAX_PATCH_NODES + 1,
			limit: MAX_PATCH_NODES
		});

		const fullAnimations = loadDoc();
		fullAnimations.animations = Array.from({ length: MAX_PATCH_ANIMATIONS }, (_, i) => ({
			id: `a${i}`,
			target: 'axes',
			kind: 'set',
			property: 'opacity',
			to: 1,
			start: 0,
			duration: 0
		}));
		const tooManyAnimations = run(fullAnimations, [
			{
				op: 'addAnimation',
				animation: {
					id: 'extra',
					target: 'axes',
					kind: 'set',
					property: 'opacity',
					to: 1,
					start: 0,
					duration: 0
				}
			}
		]);
		expect(tooManyAnimations.ok).toBe(false);
		expect(tooManyAnimations.issues[0]?.code).toBe('PATCH_LIMIT_EXCEEDED');
		expect(tooManyAnimations.issues[0]?.path).toBe('animations');
		expect(tooManyAnimations.issues[0]?.params).toEqual({
			count: MAX_PATCH_ANIMATIONS + 1,
			limit: MAX_PATCH_ANIMATIONS
		});
	});

	it('never throws on malformed patches or documents', () => {
		const doc = loadDoc();
		const badDocs: unknown[] = [null, undefined, 42, {}, { nodes: 'bad' }];
		for (const bad of badDocs) {
			expect(() =>
				applyPatch(bad as any, { baseRevision: 0, ops: [] } as any, makeEnv())
			).not.toThrow();
			const result = applyPatch(bad as any, { baseRevision: 0, ops: [] } as any, makeEnv());
			expect(result.ok).toBe(false);
			expect(result.issues.length).toBeGreaterThan(0);
		}

		const badPatches: unknown[] = [
			null,
			{},
			{ baseRevision: 3, ops: 'x' },
			{ baseRevision: 3, ops: [null] },
			{ baseRevision: 3, ops: [{}] },
			{ baseRevision: 3, ops: [{ op: 'bogus' }] },
			{ baseRevision: 3, ops: [{ op: 'setMeta', patch: {}, extra: 1 }] },
			{ baseRevision: 3, ops: [{ op: 'addNode', node: 'x' }] },
			{ baseRevision: 3, ops: [{ op: 'addNode', node: { id: 'x', type: '' } }] },
			{ baseRevision: '3', ops: [] }
		];
		for (const bad of badPatches) {
			expect(() => applyPatch(doc as any, bad as any, makeEnv())).not.toThrow();
			const result = applyPatch(doc as any, bad as any, makeEnv());
			expect(result.ok).toBe(false);
			expect(result.revision).toBe(3);
			expect(result.issues[0]?.code).toBe('PATCH_OP_INVALID');
		}
	});
});
