// IR-006 tests: compile pipeline (normalization, expansion, expression
// bindings, timeline flattening, simulations, resources, budgets, errors).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createDiagnostic, type Diagnostic } from '../../../src/lib/core/ir/diagnostics.ts';
import type { SceneNode } from '../../../src/lib/core/ir/types.ts';
import type { ExpansionContext, ModuleRegistry } from '../../../src/lib/core/module/sdk.ts';
import type { FunctionSignature } from '../../../src/lib/core/expr/index.ts';
import { compileScene, type CompileEnv } from '../../../src/lib/core/scene/compile.ts';
import {
	countGlyphs,
	estimateGeometryTriangles
} from '../../../src/lib/core/scene/budgets.ts';
import {
	resolveContentLocale,
	resolveLocalizedText
} from '../../../src/lib/core/scene/normalize.ts';

type Mutable = Record<string, any>;

const FIXTURE_PATH = join(process.cwd(), 'tests', 'fixtures', 'ir', 'rotation-scene.json');

function loadDoc(): Mutable {
	return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as Mutable;
}

// ---------------------------------------------------------------------------
// Mock registry
// ---------------------------------------------------------------------------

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

const coreTextSchema = z.object({
	text: z.unknown(),
	typography: z.unknown(),
	box: z.unknown().optional()
});

const coreGroupSchema = z.object({}).strict();
const coreMeshSchema = z.object({ geometry: z.unknown().optional() }).strict();
const coreMathSchema = z.object({}).strict();
const emptyPropsSchema = z.object({}).strict();

const vectorExpand = (node: SceneNode, ctx: ExpansionContext): SceneNode[] => {
	const props = (node.props ?? {}) as Record<string, unknown>;
	const end = Array.isArray(props.end) ? (props.end as number[]) : [1, 0, 0];
	const nodes: SceneNode[] = [
		{ id: ctx.derivedId('shaft'), type: 'core.mesh', props: { geometry: { kind: 'cylinder' } } },
		{ id: ctx.derivedId('head'), type: 'core.mesh', props: { geometry: { kind: 'sphere' } } }
	];
	if (typeof props.label === 'string') {
		nodes.push({
			id: ctx.derivedId('label'),
			type: 'core.text',
			props: { text: `${props.label} ${ctx.formatNumber(Number(end[0] ?? 0), 1)}` }
		});
	}
	return nodes;
};

const echoExpand = (node: SceneNode, ctx: ExpansionContext): SceneNode[] => [
	{
		id: ctx.derivedId('echo'),
		type: 'core.mesh',
		props: {
			marker: ctx.derivedId('marker'),
			formatted: ctx.formatNumber(3.14159, 2),
			expr: ctx.expr(`1 + 2`)
		}
	},
	{
		id: ctx.derivedId('echo2'),
		type: 'core.mesh',
		props: { marker: ctx.derivedId('marker') }
	}
];

function makeNodeTypes(): Record<string, any> {
	return {
		'math.axes': { container: false, animatable: [], schema: mathAxesSchema },
		'math.vector': {
			container: false,
			animatable: ['props.start', 'props.end', 'material.color', 'opacity'],
			schema: mathVectorSchema,
			expand: vectorExpand
		},
		'core.text': { container: false, animatable: [], schema: coreTextSchema },
		'core.group': { container: true, animatable: [], schema: coreGroupSchema },
		'core.mesh': { container: false, animatable: [], schema: coreMeshSchema },
		'core.math': { container: false, animatable: [], schema: coreMathSchema },
		'demo.dup': {
			container: false,
			animatable: [],
			schema: emptyPropsSchema,
			expand: () => [{ id: 'axes', type: 'core.mesh', props: {} }]
		},
		'demo.boom': {
			container: false,
			animatable: [],
			schema: emptyPropsSchema,
			expand: () => {
				throw new Error('boom!');
			}
		},
		'demo.echo': {
			container: false,
			animatable: [],
			schema: emptyPropsSchema,
			expand: echoExpand
		}
	};
}

function makeSimTypes(): Record<string, any> {
	return {
		'sim.pendulum': {
			id: 'sim.pendulum',
			title: 'Pendulum',
			summary: '',
			tags: [],
			paramsSchema: z.object({ length: z.number().positive().optional() }).strict(),
			defaultDt: 1 / 60,
			create: () => ({}),
			step: (state: unknown) => state,
			outputs: [{ path: 'angle', type: 'number', summary: '' }],
			read: () => 0
		}
	};
}

interface MockRegistryOptions {
	nodeTypes?: Record<string, any>;
	simTypes?: Record<string, any>;
	resolveIssues?: Diagnostic[];
	functions?: Record<string, FunctionSignature | undefined>;
}

function makeRegistry(options: MockRegistryOptions = {}): ModuleRegistry {
	const nodeTypes = options.nodeTypes ?? makeNodeTypes();
	const simTypes = options.simTypes ?? makeSimTypes();
	const functions = options.functions ?? {};
	return {
		resolve: () => ({ order: [], issues: options.resolveIssues ?? [] }),
		getNodeType: (id: string) => nodeTypes[id],
		listNodeTypes: () => Object.keys(nodeTypes),
		getExpressionFunction: (name: string) => functions[name],
		getSimulationType: (id: string) => simTypes[id]
	} as unknown as ModuleRegistry;
}

const REGISTRY = makeRegistry();

function run(
	mutate: (doc: Mutable) => void = () => {},
	env: CompileEnv = { registry: REGISTRY }
): ReturnType<typeof compileScene> {
	const doc = loadDoc();
	mutate(doc);
	return compileScene(doc, env);
}

function codes(result: ReturnType<typeof compileScene>): string[] {
	return result.issues.map((issue) => issue.code);
}

// ---------------------------------------------------------------------------
// Fixture compile and normalization
// ---------------------------------------------------------------------------

describe('compileScene - fixture and normalization', () => {
	it('compiles the fixture and fills defaults without changing the input', () => {
		const doc = loadDoc();
		const before = JSON.stringify(doc);
		const result = compileScene(doc, { registry: REGISTRY });
		expect(result.ok).toBe(true);
		expect(result.issues).toEqual([]);
		expect(JSON.stringify(doc)).toBe(before);

		const compiled = result.compiled!;
		expect(compiled.irVersion).toBe(1);
		expect(compiled.sceneId).toBe(doc.id);
		expect(compiled.revision).toBe(3);
		expect(compiled.defaultLocale).toBe('en');
		expect(compiled.contentLocale).toBe('en');
		expect(compiled.settings).toEqual({
			width: 1280,
			height: 720,
			fps: 30,
			background: '#0f172a',
			contentLocale: 'en',
			digits: 'latin',
			pixelRatio: 2,
			timeline: {}
		});

		const axes = compiled.nodes[0]!;
		expect(axes.id).toBe('axes');
		expect(axes.visible).toBe(true);
		expect(axes.opacity).toBe(1);
		expect(axes.space).toBe('world');
		expect(axes.transform).toEqual({ position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 });
		expect(axes.material).toEqual({
			color: '#93c5fd',
			opacity: 1,
			unlit: true,
			side: 'front',
			depthTest: true
		});

		// Derived nodes from math.vector.
		expect(Object.keys(compiled.derivedNodes)).toEqual(['vec-a']);
		expect(compiled.derivedNodes['vec-a']!.map((node) => node.id)).toEqual([
			'vec-a/shaft',
			'vec-a/head',
			'vec-a/label'
		]);
		const label = compiled.derivedNodes['vec-a']![2]!;
		expect(label.props?.text).toBe('a 3.0');

		// Timeline tracks and duration.
		expect(compiled.tracks.map((track) => track.animationId)).toEqual(['title-in', 'draw-a']);
		const titleTrack = compiled.tracks[0]!;
		expect(titleTrack.target).toBe('title');
		expect(titleTrack.kind).toBe('create');
		expect(titleTrack.start).toBe(0.2);
		expect(titleTrack.end).toBe(0.8);
		expect(titleTrack.order).toBe(1);
		expect(titleTrack.ease).toEqual({ name: 'linear' });
		expect(titleTrack.fill).toBe('hold');
		expect(titleTrack.priority).toBe(0);
		expect(titleTrack.relative).toBe(false);
		expect(titleTrack.keys).toEqual([]);
		expect('from' in titleTrack).toBe(false);
		expect('property' in titleTrack).toBe(false);

		const drawTrack = compiled.tracks[1]!;
		expect(drawTrack.start).toBe(0.5);
		expect(drawTrack.end).toBe(2);
		expect(drawTrack.order).toBe(0);
		expect(drawTrack.ease).toEqual({ name: 'easeInOutCubic' });
		expect(compiled.duration).toBe(2);

		// Resources and stats.
		expect(compiled.resources).toEqual({
			geometrySpecs: [],
			fonts: ['Vazirmatn'],
			textKeys: ['title'],
			mathKeys: []
		});
		expect(compiled.stats).toEqual({
			nodes: 3,
			derivedNodes: 3,
			glyphs: 21,
			animations: 2,
			estTriangles: 0
		});
		expect(compiled.budget.limits).toEqual({
			nodes: 2000,
			glyphs: 8000,
			triangles: 300000,
			animations: 200
		});
		expect(compiled.budget.usage).toEqual({
			nodes: 3,
			derivedNodes: 3,
			glyphs: 21,
			estTriangles: 0,
			animations: 2,
			simulationSteps: 0
		});
	});

	it('fills empty settings, locale digits and animation defaults', () => {
		const empty = run((doc) => {
			doc.settings = {};
		});
		expect(empty.ok).toBe(true);
		expect(empty.compiled!.settings).toEqual({
			width: 1280,
			height: 720,
			fps: 30,
			background: '#0f172a',
			contentLocale: 'en',
			digits: 'latin',
			pixelRatio: 2,
			timeline: {}
		});

		const fa = run((doc) => {
			doc.settings = { contentLocale: 'fa' };
		});
		expect(fa.compiled!.contentLocale).toBe('fa');
		expect(fa.compiled!.settings.digits).toBe('native');

		const faDefault = run((doc) => {
			doc.defaultLocale = 'fa';
			doc.nodes[2].props.text = { localized: { fa: { text: 'سلام' } } };
		});
		expect(faDefault.compiled!.contentLocale).toBe('fa');
		expect(faDefault.compiled!.settings.digits).toBe('native');

		const animationDefaults = run((doc) => {
			doc.animations = [
				{ id: 'a1', target: 'axes', kind: 'create', start: 0, duration: 1 }
			];
		});
		expect(animationDefaults.ok).toBe(true);
		const track = animationDefaults.compiled!.tracks[0]!;
		expect(track.ease).toEqual({ name: 'linear' });
		expect(track.fill).toBe('hold');
		expect(track.priority).toBe(0);
		expect(track.start).toBe(0);
		expect(track.end).toBe(1);
	});

	it('gives the same compiled result for repeated calls', () => {
		const first = run();
		const second = run();
		expect(first.ok).toBe(true);
		expect(JSON.stringify(first.compiled)).toBe(JSON.stringify(second.compiled));
		expect(first.issues).toEqual(second.issues);
	});
});

// ---------------------------------------------------------------------------
// Validation errors
// ---------------------------------------------------------------------------

describe('compileScene - validation and module errors', () => {
	it('returns validation errors and no compiled scene', () => {
		const unknownType = run((doc) => {
			doc.nodes[0].type = 'ghost.type';
		});
		expect(unknownType.ok).toBe(false);
		expect(unknownType.compiled).toBeUndefined();
		expect(codes(unknownType)).toContain('NODE_TYPE_UNKNOWN');

		const unknownProp = run((doc) => {
			doc.nodes[0].props.bogus = 1;
		});
		expect(unknownProp.ok).toBe(false);
		expect(unknownProp.compiled).toBeUndefined();
		expect(codes(unknownProp)).toContain('NODE_TYPE_UNKNOWN_PROP');

		const schema = run((doc) => {
			doc.nodes = 'oops';
		});
		expect(schema.ok).toBe(false);
		expect(schema.compiled).toBeUndefined();
		expect(codes(schema)).toContain('IR_SCHEMA');
	});

	it('returns module resolution errors from the registry', () => {
		const registry = makeRegistry({
			resolveIssues: [
				createDiagnostic('MODULE_VERSION', {
					path: 'modules/1/range',
					params: { id: 'math', range: '^0.1.0', version: '0.1.0' }
				})
			]
		});
		const result = run(() => {}, { registry });
		expect(result.ok).toBe(false);
		expect(result.compiled).toBeUndefined();
		expect(codes(result)).toEqual(['MODULE_VERSION']);
		const issue = result.issues[0]!;
		expect(issue.path).toBe('modules/1/range');
		expect(issue.params).toEqual({ id: 'math', range: '^0.1.0', version: '0.1.0' });
	});

	it('does not throw on malformed input', () => {
		for (const input of [null, undefined, 42, 'scene', {}, { format: 'other' }]) {
			expect(() => compileScene(input, { registry: REGISTRY })).not.toThrow();
			const result = compileScene(input, { registry: REGISTRY });
			expect(result.ok).toBe(false);
			expect(result.compiled).toBeUndefined();
			expect(result.issues.length).toBeGreaterThan(0);
		}
	});
});

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

describe('compileScene - expansion', () => {
	it('passes derivedId, formatNumber and expr through the expansion context', () => {
		const latin = run((doc) => {
			doc.nodes.push({ id: 'echo', type: 'demo.echo', props: {} });
		});
		expect(latin.ok).toBe(true);
		const derived = latin.compiled!.derivedNodes['echo']!;
		expect(derived.map((node) => node.id)).toEqual(['echo/echo', 'echo/echo2']);
		expect(derived[0]!.props).toEqual({
			marker: 'echo/marker',
			formatted: '3.14',
			expr: { $expr: '1 + 2' }
		});
		expect(derived[1]!.props).toEqual({ marker: 'echo/marker' });
		expect(latin.compiled!.stats.derivedNodes).toBe(5);

		const persian = run(
			(doc) => {
				doc.settings = { contentLocale: 'fa' };
				doc.nodes.push({ id: 'echo', type: 'demo.echo', props: {} });
			},
			{ registry: REGISTRY }
		);
		expect(persian.ok).toBe(true);
		expect(persian.compiled!.derivedNodes['echo']![0]!.props?.formatted).toBe('۳.۱۴');
	});

	it('reports duplicate derived ids', () => {
		const result = run((doc) => {
			doc.nodes.push({ id: 'dup', type: 'demo.dup', props: {} });
		});
		expect(result.ok).toBe(false);
		expect(result.compiled).toBeUndefined();
		const issue = result.issues.find((item) => item.code === 'IR_ID_DUPLICATE');
		expect(issue).toBeDefined();
		expect(issue!.severity).toBe('error');
		expect(issue!.path).toBe('nodes/3/derived/0/id');
		expect(issue!.nodeId).toBe('dup');
		expect(issue!.params).toEqual({ id: 'axes' });
	});

	it('turns a throwing expand into RENDER_ITEM_FAILED', () => {
		const result = run((doc) => {
			doc.nodes.push({ id: 'boom', type: 'demo.boom', props: {} });
		});
		expect(result.ok).toBe(false);
		expect(result.compiled).toBeUndefined();
		expect(codes(result)).toEqual(['RENDER_ITEM_FAILED']);
		const issue = result.issues[0]!;
		expect(issue.severity).toBe('error');
		expect(issue.path).toBe('nodes/3');
		expect(issue.nodeId).toBe('boom');
		expect(issue.params).toEqual({ id: 'boom', detail: 'boom!' });
	});

	it('does not expand derived nodes recursively', () => {
		const registry = makeRegistry({
			nodeTypes: {
				...makeNodeTypes(),
				'demo.rec': {
					container: false,
					animatable: [],
					schema: emptyPropsSchema,
					expand: (node: SceneNode, ctx: ExpansionContext) => [
						{ id: ctx.derivedId('a'), type: 'demo.rec', props: {} },
						{ id: ctx.derivedId('b'), type: 'demo.rec', props: {} }
					]
				}
			}
		});
		const result = run(
			(doc) => {
				doc.nodes.push({ id: 'rec', type: 'demo.rec', props: {} });
			},
			{ registry }
		);
		expect(result.ok).toBe(true);
		expect(result.compiled!.derivedNodes['rec']!.map((node) => node.id)).toEqual([
			'rec/a',
			'rec/b'
		]);
		expect(result.compiled!.stats.derivedNodes).toBe(5);
	});
});

// ---------------------------------------------------------------------------
// Timeline flattening
// ---------------------------------------------------------------------------

describe('compileScene - timeline flattening', () => {
	function timelineDoc(doc: Mutable): void {
		doc.animations = [
			{ id: 'a1', target: 'vec-a', kind: 'create', start: 0, duration: 1 },
			{ id: 'a2', target: 'vec-a', kind: 'create', start: 0.5, duration: 0.5, delay: 0.25 },
			{ id: 'a3', target: 'title', kind: 'create', start: 1, duration: 1 },
			{ id: 'a4', target: 'axes', kind: 'create', start: 0, duration: 2 },
			{ id: 'a5', target: 'title', kind: 'create', start: 0, duration: 0.5, group: 'seq' }
		];
		doc.timelineGroups = [
			{ id: 'par', mode: 'parallel', start: 0, children: ['a1', 'a2'] },
			{ id: 'seq', mode: 'sequence', start: 2, children: ['a3', 'inner'] },
			{ id: 'inner', mode: 'parallel', start: 0.5, children: ['a4'] }
		];
	}

	it('flattens parallel, sequence and nested groups, and includes animation.group members', () => {
		const result = run(timelineDoc);
		expect(result.ok).toBe(true);
		expect(result.issues).toEqual([]);
		const compiled = result.compiled!;
		expect(
			compiled.tracks.map((track) => ({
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
		expect(compiled.duration).toBe(7);
	});

	it('keeps an explicit settings.timeline.duration', () => {
		const result = run((doc) => {
			timelineDoc(doc);
			doc.settings = { timeline: { duration: 10 } };
		});
		expect(result.ok).toBe(true);
		expect(result.compiled!.duration).toBe(10);
		expect(result.compiled!.tracks).toHaveLength(5);
	});

	it('sorts tracks by start, priority, then document order', () => {
		const result = run((doc) => {
			doc.animations = [
				{ id: 'a1', target: 'axes', kind: 'create', start: 0, duration: 1, priority: 2 },
				{ id: 'a2', target: 'axes', kind: 'create', start: 0, duration: 1, priority: 0 },
				{ id: 'a3', target: 'axes', kind: 'create', start: 0, duration: 1 }
			];
		});
		expect(result.ok).toBe(true);
		expect(result.compiled!.tracks.map((track) => track.animationId)).toEqual([
			'a2',
			'a3',
			'a1'
		]);
		expect(result.compiled!.tracks.map((track) => track.order)).toEqual([1, 2, 0]);
	});

	it('warns about overlapping writes to the same target property', () => {
		const keyed = (id: string, start: number) => ({
			id,
			target: 'vec-a',
			kind: 'keys',
			property: 'props.end',
			start,
			duration: 1,
			keys: [
				{ at: 0, to: [1, 0, 0] },
				{ at: 1, to: [2, 0, 0] }
			]
		});
		const overlap = run((doc) => {
			doc.animations = [keyed('m1', 0), keyed('m2', 0.5)];
		});
		expect(overlap.ok).toBe(true);
		expect(overlap.compiled).toBeDefined();
		const warning = overlap.issues.find(
			(issue) => issue.code === 'ANIM_PROPERTY_WRITE_CONFLICT'
		);
		expect(warning).toBeDefined();
		expect(warning!.severity).toBe('warning');
		expect(warning!.path).toBe('animations/1/property');
		expect(warning!.animationId).toBe('m2');
		expect(warning!.params).toEqual({
			a: 'm1',
			b: 'm2',
			property: 'props.end',
			target: 'vec-a'
		});

		const sequential = run((doc) => {
			doc.animations = [keyed('m1', 0), keyed('m2', 1)];
		});
		expect(sequential.ok).toBe(true);
		expect(sequential.issues).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// Expressions and simulations
// ---------------------------------------------------------------------------

describe('compileScene - expressions and simulations', () => {
	it('compiles $expr bindings sorted by path and skips $sim', () => {
		const result = run((doc) => {
			doc.parameters = [{ id: 'k', label: 'K', type: 'number', default: 2 }];
			doc.simulations = [{ id: 'sim1', type: 'sim.pendulum' }];
			doc.nodes[1].transform = { position: { $expr: 'vec(parameter.k, 0, 0)' } };
			doc.nodes[1].opacity = { $expr: 'clamp(parameter.k, 0, 1)' };
			doc.nodes[2].opacity = { $sim: { sim: 'sim1', path: 'angle' } };
		});
		expect(result.ok).toBe(true);
		const expressions = result.compiled!.expressions;
		expect(Object.keys(expressions)).toEqual(['nodes/1/opacity', 'nodes/1/transform/position']);
		expect(expressions['nodes/1/opacity']).toMatchObject({
			path: 'nodes/1/opacity',
			source: 'clamp(parameter.k, 0, 1)',
			type: 'number'
		});
		expect(expressions['nodes/1/opacity']!.ast).not.toBeNull();
		expect(expressions['nodes/1/transform/position']).toMatchObject({
			path: 'nodes/1/transform/position',
			source: 'vec(parameter.k, 0, 0)',
			type: 'vec3'
		});
		expect(expressions['nodes/2/opacity']).toBeUndefined();
	});

	it('normalizes simulation defaults and compiles outputs', () => {
		const result = run((doc) => {
			doc.simulations = [
				{ id: 'sim1', type: 'sim.pendulum' },
				{ id: 'sim2', type: 'sim.pendulum', dt: 0.5, seed: 7, checkpointEvery: 5, maxSteps: 100, snapshotAtStart: false }
			];
		});
		expect(result.ok).toBe(true);
		const [sim1, sim2] = result.compiled!.simulations;
		expect(sim1).toEqual({
			id: 'sim1',
			type: 'sim.pendulum',
			params: {},
			dt: 1 / 60,
			seed: 1,
			checkpointEvery: 120,
			maxSteps: 36000,
			snapshotAtStart: true,
			outputs: ['angle'],
			estimatedSteps: 120
		});
		expect(sim2).toEqual({
			id: 'sim2',
			type: 'sim.pendulum',
			params: {},
			dt: 0.5,
			seed: 7,
			checkpointEvery: 5,
			maxSteps: 100,
			snapshotAtStart: false,
			outputs: ['angle'],
			estimatedSteps: 4
		});
		expect(result.compiled!.budget.usage.simulationSteps).toBe(124);
	});

	it('reports invalid simulation params and step budget overflow', () => {
		const invalid = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'sim.pendulum', params: { length: -1 } }];
		});
		expect(invalid.ok).toBe(false);
		expect(invalid.compiled).toBeUndefined();
		const issue = invalid.issues.find((item) => item.code === 'SIM_PARAM_INVALID');
		expect(issue).toBeDefined();
		expect(issue!.path).toBe('simulations/0/params/length');
		expect(issue!.params).toEqual({ id: 'sim1', name: 'length' });
		expect(typeof issue!.hint).toBe('string');

		const capped = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'sim.pendulum', maxSteps: 10 }];
		});
		expect(capped.ok).toBe(true);
		expect(capped.compiled!.simulations[0]!.estimatedSteps).toBe(10);
		const warning = capped.issues.find((item) => item.code === 'SIM_BUDGET_EXCEEDED');
		expect(warning).toBeDefined();
		expect(warning!.severity).toBe('warning');
		expect(warning!.path).toBe('simulations/0');
		expect(warning!.params).toEqual({ id: 'sim1', limit: 10 });
	});
});

// ---------------------------------------------------------------------------
// Resources and budgets
// ---------------------------------------------------------------------------

describe('compileScene - resources and budgets', () => {
	it('warns when localized text falls back to the default locale', () => {
		const result = run((doc) => {
			doc.settings = { contentLocale: 'fa' };
			doc.nodes[2].props.text = { localized: { en: { text: 'Hi' } } };
		});
		expect(result.ok).toBe(true);
		expect(result.compiled).toBeDefined();
		const warning = result.issues.find((item) => item.code === 'TEXT_LOCALE_FALLBACK');
		expect(warning).toBeDefined();
		expect(warning!.severity).toBe('warning');
		expect(warning!.path).toBe('nodes/2/props/text');
		expect(warning!.nodeId).toBe('title');
		expect(warning!.params).toEqual({ locale: 'fa', fallback: 'en' });
		expect(result.compiled!.stats.glyphs).toBe(2);
	});

	it('collects fonts, geometry specs, text and math keys, and triangle estimates', () => {
		const result = run((doc) => {
			doc.definitions.geometries = { base: { kind: 'box' } };
			doc.nodes.push({
				id: 'mesh1',
				type: 'core.mesh',
				props: { geometry: { kind: 'ref', ref: 'base' } }
			});
			doc.nodes.push({ id: 'calc', type: 'core.math', props: {} });
			doc.nodes[2].props.typography = {
				size: 20,
				fontFamily: 'Inter',
				segments: [{ kind: 'text', text: 'hi' }]
			};
		});
		expect(result.ok).toBe(true);
		const compiled = result.compiled!;
		expect(compiled.resources).toEqual({
			geometrySpecs: ['definitions/geometries/base', 'node:mesh1'],
			fonts: ['Inter'],
			textKeys: ['title'],
			mathKeys: ['calc']
		});
		expect(compiled.stats.nodes).toBe(5);
		expect(compiled.stats.derivedNodes).toBe(3);
		expect(compiled.stats.glyphs).toBe(23);
		expect(compiled.stats.estTriangles).toBe(12);
		expect(compiled.budget.usage.estTriangles).toBe(12);
	});

	it('reports custom budget limits as errors', () => {
		const result = run(
			(doc) => {
				doc.nodes.push({ id: 'mesh1', type: 'core.mesh', props: { geometry: { kind: 'box' } } });
			},
			{ registry: REGISTRY, limits: { nodes: 2, glyphs: 5, triangles: 5, animations: 1 } }
		);
		expect(result.ok).toBe(false);
		expect(result.compiled).toBeUndefined();
		expect(codes(result)).toEqual([
			'LIMIT_ANIMATIONS',
			'LIMIT_GLYPHS',
			'LIMIT_NODES',
			'LIMIT_TRIANGLES'
		]);
		expect(result.issues.every((issue) => issue.severity === 'error')).toBe(true);
		const byCode = new Map(result.issues.map((issue) => [issue.code, issue]));
		expect(byCode.get('LIMIT_ANIMATIONS')!.params).toEqual({ count: 2, limit: 1 });
		expect(byCode.get('LIMIT_GLYPHS')!.params).toEqual({ count: 21, limit: 5 });
		expect(byCode.get('LIMIT_NODES')!.params).toEqual({ count: 7, limit: 2 });
		expect(byCode.get('LIMIT_TRIANGLES')!.params).toEqual({ count: 12, limit: 5 });
	});

	it('merges partial limits with the defaults', () => {
		const result = run(() => {}, { registry: REGISTRY, limits: { glyphs: 100 } });
		expect(result.ok).toBe(true);
		expect(result.compiled!.budget.limits).toEqual({
			nodes: 2000,
			glyphs: 100,
			triangles: 300000,
			animations: 200
		});
	});

	it('estimates glyphs and primitive triangles deterministically', () => {
		expect(countGlyphs('abc')).toBe(3);
		expect(countGlyphs('بردار')).toBe(5);
		expect(countGlyphs('a\u{1F600}b')).toBe(3);
		expect(estimateGeometryTriangles({ kind: 'box' } as any)).toBe(12);
		expect(estimateGeometryTriangles({ kind: 'plane' } as any)).toBe(2);
		expect(estimateGeometryTriangles({ kind: 'plane', params: { segments: [2, 3] } } as any)).toBe(12);
		expect(estimateGeometryTriangles({ kind: 'sphere' } as any)).toBe(2 * 32 * 15);
		expect(
			estimateGeometryTriangles({ kind: 'ref', ref: 'base' } as any, {
				base: { kind: 'box' } as any
			})
		).toBe(12);
		expect(estimateGeometryTriangles({ kind: 'line' } as any)).toBe(0);
	});
});

// ---------------------------------------------------------------------------
// Normalization helpers
// ---------------------------------------------------------------------------

describe('normalization helpers', () => {
	it('resolves string, localized and text values', () => {
		expect(resolveLocalizedText('hello', 'fa', 'en')).toEqual({
			text: 'hello',
			lang: 'en',
			dir: 'ltr',
			missing: false
		});
		expect(
			resolveLocalizedText(
				{ localized: { en: { text: 'Hi' }, fa: { text: 'سلام' } } },
				'fa',
				'en'
			)
		).toEqual({ text: 'سلام', lang: 'fa', dir: 'rtl', missing: false });
		expect(
			resolveLocalizedText({ localized: { en: { text: 'Hi' } } }, 'fa', 'en')
		).toEqual({ text: 'Hi', lang: 'en', dir: 'ltr', missing: true });
		expect(
			resolveLocalizedText({ localized: { de: { text: 'Hallo' } } }, 'fa', 'en')
		).toEqual({ text: 'Hallo', lang: 'de', dir: 'ltr', missing: true });
		expect(
			resolveLocalizedText(
				{ localized: { en: { text: 'Hi', lang: 'en', dir: 'rtl' } } },
				'en',
				'en'
			)
		).toEqual({ text: 'Hi', lang: 'en', dir: 'rtl', missing: false });
		expect(resolveLocalizedText({ text: 'x' }, 'en', 'fa')).toEqual({
			text: 'x',
			lang: 'fa',
			dir: 'rtl',
			missing: false
		});
		expect(resolveLocalizedText({ localized: {} }, 'en', 'en')).toEqual({
			text: '',
			lang: 'en',
			dir: 'ltr',
			missing: true
		});
	});

	it('resolves content locale and digits', () => {
		expect(resolveContentLocale('en', undefined)).toEqual({
			contentLocale: 'en',
			digits: 'latin'
		});
		expect(resolveContentLocale('fa', undefined)).toEqual({
			contentLocale: 'fa',
			digits: 'native'
		});
		expect(resolveContentLocale('en', 'fa')).toEqual({
			contentLocale: 'fa',
			digits: 'native'
		});
	});
});
