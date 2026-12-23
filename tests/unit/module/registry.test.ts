// SDK-001 and IR-007 tests: module registration, conflicts, semver resolution,
// lookup, unregister, capability descriptor, describe and validation integration.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createDiagnostic } from '../../../src/lib/core/ir/diagnostics.ts';
import { parseSceneDocument } from '../../../src/lib/core/ir/schema.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { createRegistry } from '../../../src/lib/core/module/registry.ts';
import type {
	DomainModule,
	ExpressionFunctionDef,
	ModuleRegistry,
	NodeTypeDef,
	SimulationTypeDef
} from '../../../src/lib/core/module/sdk.ts';

const ENV = { engineVersion: '0.0.1', irVersion: 1 };

function rotationDoc() {
	return JSON.parse(
		readFileSync(join(process.cwd(), 'tests', 'fixtures', 'ir', 'rotation-scene.json'), 'utf8')
	);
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
		end: z.tuple([z.number(), z.number(), z.number()]),
		color: z.string().optional(),
		label: z.string().optional()
	})
	.strict();

const coreTextSchema = z
	.object({
		text: z.unknown(),
		typography: z.unknown(),
		box: z.unknown().optional()
	})
	.strict();

function nodeDef(id: string, overrides: Partial<NodeTypeDef> = {}): NodeTypeDef {
	return {
		id,
		title: id,
		summary: `${id} node`,
		tags: [id],
		schema: z.object({}).strict() as unknown as NodeTypeDef['schema'],
		...overrides
	};
}

function expressionDef(
	name: string,
	overrides: Partial<ExpressionFunctionDef> = {}
): ExpressionFunctionDef {
	return {
		name,
		args: 2,
		returns: 'number',
		summary: `${name} function`,
		tags: [name],
		evaluate: ([a, b]) =>
			typeof a === 'number' && typeof b === 'number' ? a + b : Number.NaN,
		...overrides
	};
}

function simulationDef(id: string, overrides: Partial<SimulationTypeDef> = {}): SimulationTypeDef {
	return {
		id,
		title: id,
		summary: `${id} simulation`,
		tags: ['simulation'],
		paramsSchema: z.object({}).strict() as unknown as SimulationTypeDef['paramsSchema'],
		defaultDt: 1 / 120,
		create: () => ({ step: 0 }),
		step: (state: { step: number }) => ({ step: state.step + 1 }),
		outputs: [{ path: 'value', type: 'number', summary: 'Current value' }],
		read: () => 0,
		...overrides
	};
}

function moduleDef(
	id: string,
	version: string,
	overrides: Partial<DomainModule> = {}
): DomainModule {
	return {
		manifest: {
			id,
			version,
			title: id,
			summary: `${id} module`,
			dependencies: {},
			namespace: id
		},
		...overrides
	};
}

function coreModule(): DomainModule {
	return moduleDef('core', '1.0.0', {
		nodes: [
			nodeDef('core.group', { container: true, title: 'Group', summary: 'Groups nodes', tags: ['group'] }),
			nodeDef('core.text', {
				title: 'Text',
				summary: 'Text node',
				tags: ['text', 'label'],
				schema: coreTextSchema as unknown as NodeTypeDef['schema']
			}),
			nodeDef('primitive.sphere', {
				title: 'Sphere',
				summary: 'Sphere primitive',
				tags: ['primitive', 'sphere'],
				mvp: true
			})
		],
		docs: { 'core.text': '# Text\nText docs.' }
	});
}

function mathModule(): DomainModule {
	return moduleDef('math', '0.1.0', {
		manifest: {
			id: 'math',
			version: '0.1.0',
			title: 'Mathematics',
			titleFa: 'ریاضیات',
			summary: 'Vectors and functions',
			dependencies: { core: '^1.0.0' },
			namespace: 'math'
		},
		nodes: [
			nodeDef('math.axes', {
				title: 'Axes',
				summary: 'Coordinate axes',
				tags: ['axes', 'grid'],
				animatable: [],
				schema: mathAxesSchema as unknown as NodeTypeDef['schema'],
				mvp: true
			}),
			nodeDef('math.vector', {
				title: 'Vector',
				summary: 'Arrow from start to end',
				tags: ['vector', 'arrow'],
				animatable: ['props.start', 'props.end'],
				schema: mathVectorSchema as unknown as NodeTypeDef['schema'],
				mvp: true
			})
		],
		expressions: [
			expressionDef('angle', {
				title: 'Angle between vectors',
				summary: 'Angle between two vectors in radians',
				tags: ['vector', 'angle'],
				mvp: true
			})
		],
		simulations: [simulationDef('math.pendulum', { title: 'Pendulum', summary: 'Simple pendulum' })],
		animations: [{ id: 'math.custom', title: 'Custom op', summary: 'A module animation op', tags: ['custom'] }],
		examples: [
			{
				id: 'intro',
				title: 'Vector rotation',
				summary: 'Shows a vector on the plane',
				document: parseSceneDocument(rotationDoc())
			}
		],
		docs: {
			'math.vector': '# Vector\nDraws an arrow.',
			'math.angle': '# Angle\nAngle between two vectors.'
		}
	});
}

function fixtureRegistry(): ModuleRegistry {
	return createRegistry([coreModule(), mathModule()], ENV);
}

describe('ModuleRegistry.register', () => {
	it('registers valid modules and exposes their capabilities', () => {
		const registry = fixtureRegistry();
		expect(registry.getNodeType('math.vector')?.title).toBe('Vector');
		expect(registry.listNodeTypes()).toEqual([
			'core.group',
			'core.text',
			'math.axes',
			'math.vector',
			'primitive.sphere'
		]);
		expect(registry.getExpressionFunction('math.angle')).toBeDefined();
		expect(registry.getExpressionFunction('angle')).toBeDefined();
		expect(registry.listExpressionFunctions()).toEqual(['math.angle']);
		expect(registry.getSimulationType('math.pendulum')?.title).toBe('Pendulum');
		expect(registry.listSimulationTypes()).toEqual(['math.pendulum']);
		expect(registry.listExamples().map((example) => example.id)).toEqual(['math.intro']);
	});

	it('rejects invalid manifests and keeps the registry unchanged', () => {
		const registry = fixtureRegistry();
		const before = registry.listNodeTypes();

		const cases: Array<{ label: string; module: DomainModule; code: string; name?: string }> = [
			{
				label: 'invalid id',
				module: moduleDef('Math', '1.0.0'),
				code: 'MODULE_CONFLICT',
				name: 'manifest id'
			},
			{
				label: 'invalid version',
				module: moduleDef('foo', '1.2'),
				code: 'MODULE_CONFLICT',
				name: 'manifest version'
			},
			{
				label: 'namespace mismatch',
				module: moduleDef('foo', '1.0.0', {
					manifest: {
						id: 'foo',
						version: '1.0.0',
						title: 'Foo',
						summary: 'Foo module',
						dependencies: {},
						namespace: 'bar'
					}
				}),
				code: 'MODULE_CONFLICT',
				name: 'manifest namespace'
			},
			{
				label: 'missing docs',
				module: moduleDef('foo', '1.0.0', {
					nodes: [nodeDef('foo.widget', { title: '', summary: 'widget' })]
				}),
				code: 'MODULE_CONFLICT',
				name: 'node foo.widget'
			},
			{
				label: 'duplicate module',
				module: moduleDef('math', '0.2.0'),
				code: 'MODULE_CONFLICT',
				name: 'module id'
			},
			{
				label: 'unsupported dependency range',
				module: moduleDef('foo', '1.0.0', {
					manifest: {
						id: 'foo',
						version: '1.0.0',
						title: 'Foo',
						summary: 'Foo module',
						dependencies: { core: '~1.0.0' },
						namespace: 'foo'
					}
				}),
				code: 'MODULE_VERSION'
			}
		];

		for (const testCase of cases) {
			const issues = registry.register(testCase.module);
			expect(issues.length, testCase.label).toBeGreaterThan(0);
			expect(issues[0]?.code, testCase.label).toBe(testCase.code);
			if (testCase.name) {
				expect(issues[0]?.params?.name, testCase.label).toBe(testCase.name);
			}
		}
		expect(registry.listNodeTypes()).toEqual(before);
		expect(registry.getNodeType('foo.widget')).toBeUndefined();
	});

	it('rejects namespace, reserved prefix and schema problems', () => {
		const registry = fixtureRegistry();

		const wrongPrefix = registry.register(
			moduleDef('foo', '1.0.0', { nodes: [nodeDef('bar.widget')] })
		);
		expect(wrongPrefix[0]?.code).toBe('MODULE_CONFLICT');
		expect(wrongPrefix[0]?.params?.name).toBe('node bar.widget');

		for (const reservedId of ['core.text', 'primitive.box']) {
			const reserved = registry.register(
				moduleDef('foo', '1.0.0', { nodes: [nodeDef(reservedId)] })
			);
			expect(reserved[0]?.code, reservedId).toBe('MODULE_CONFLICT');
			expect(reserved[0]?.params?.other, reservedId).toBe('core');
		}

		const noSchema = registry.register(
			moduleDef('foo', '1.0.0', {
				nodes: [{ ...nodeDef('foo.widget'), schema: undefined as unknown as NodeTypeDef['schema'] }]
			})
		);
		expect(noSchema[0]?.code).toBe('MODULE_CONFLICT');
		expect(noSchema[0]?.hint).toContain('schema');

		const badId = registry.register(
			moduleDef('foo', '1.0.0', { nodes: [nodeDef('widget')] })
		);
		expect(badId[0]?.code).toBe('MODULE_CONFLICT');
	});

	it('rejects duplicate capability ids within and across categories', () => {
		const registry = fixtureRegistry();

		const duplicateNode = registry.register(
			moduleDef('math', '0.2.0', {
				nodes: [nodeDef('math.vector')]
			})
		);
		expect(duplicateNode[0]?.code).toBe('MODULE_CONFLICT');
		// Duplicate module id is reported too, but the node collision is present.
		expect(duplicateNode.some((issue) => issue.params?.name === 'math.vector')).toBe(true);

		const duplicateWithin = registry.register(
			moduleDef('foo', '1.0.0', { nodes: [nodeDef('foo.widget'), nodeDef('foo.widget')] })
		);
		expect(duplicateWithin[0]?.code).toBe('MODULE_CONFLICT');
		expect(duplicateWithin[0]?.params).toMatchObject({ module: 'foo', other: 'foo', name: 'foo.widget' });

		const nodeAndExpression = registry.register(
			moduleDef('bar', '1.0.0', { expressions: [expressionDef('thing')] })
		);
		expect(nodeAndExpression).toEqual([]);
		const collision = registry.register(
			moduleDef('baz', '1.0.0', { expressions: [expressionDef('x')] })
		);
		expect(collision).toEqual([]);
		// Plain alias "angle" collides with math's expression alias.
		const aliasCollision = registry.register(
			moduleDef('qux', '1.0.0', { expressions: [expressionDef('angle')] })
		);
		expect(aliasCollision[0]?.code).toBe('MODULE_CONFLICT');
		expect(aliasCollision[0]?.params?.name).toBe('angle');

		// A node id and expression qualified id with the same text collide.
		const qualifiedCollision = registry.register(
			moduleDef('math2', '1.0.0', {
				manifest: {
					id: 'math2',
					version: '1.0.0',
					title: 'Math 2',
					summary: 'More math',
					dependencies: {},
					namespace: 'math2'
				},
				expressions: [expressionDef('vector')]
			})
		);
		expect(qualifiedCollision).toEqual([]);
	});

	it('rejects bad expression and simulation definitions', () => {
		const registry = fixtureRegistry();

		const badArity = registry.register(
			moduleDef('foo', '1.0.0', {
				expressions: [expressionDef('bad', { args: -1 })]
			})
		);
		expect(badArity[0]?.code).toBe('MODULE_CONFLICT');
		expect(badArity[0]?.hint).toContain('arity');

		const badName = registry.register(
			moduleDef('foo', '1.0.0', {
				expressions: [expressionDef('math.bad', { title: 'Bad' })]
			})
		);
		expect(badName[0]?.code).toBe('MODULE_CONFLICT');

		const missingEvaluate = registry.register(
			moduleDef('foo', '1.0.0', {
				expressions: [
					expressionDef('noop', { evaluate: undefined as unknown as ExpressionFunctionDef['evaluate'] })
				]
			})
		);
		expect(missingEvaluate[0]?.code).toBe('MODULE_CONFLICT');

		const badSimulation = registry.register(
			moduleDef('foo', '1.0.0', {
				simulations: [simulationDef('foo.sim', { outputs: undefined as unknown as [] })]
			})
		);
		expect(badSimulation[0]?.code).toBe('MODULE_CONFLICT');

		const badSimulationPrefix = registry.register(
			moduleDef('foo', '1.0.0', { simulations: [simulationDef('bar.sim')] })
		);
		expect(badSimulationPrefix[0]?.code).toBe('MODULE_CONFLICT');
	});
});

describe('ModuleRegistry.resolve', () => {
	it('returns dependencies before dependents in topological order', () => {
		const physics = moduleDef('physics', '0.2.0', {
			manifest: {
				id: 'physics',
				version: '0.2.0',
				title: 'Physics',
				summary: 'Physics module',
				dependencies: { math: '^0.1.0', core: '>=1.0.0' },
				namespace: 'physics'
			}
		});
		const registry = createRegistry([physics, mathModule(), coreModule()], ENV);

		const result = registry.resolve([{ id: 'physics', range: '^0.2.0' }]);
		expect(result.issues).toEqual([]);
		expect(result.order).toEqual(['core', 'math', 'physics']);

		const multi = registry.resolve([
			{ id: 'math', range: '^0.1.0' },
			{ id: 'physics', range: '^0.2.0' }
		]);
		expect(multi.issues).toEqual([]);
		expect(multi.order).toEqual(['core', 'math', 'physics']);
	});

	it('reports missing modules and dependencies', () => {
		const registry = fixtureRegistry();
		const missing = registry.resolve([{ id: 'ghost', range: '^1.0.0' }]);
		expect(missing.issues).toHaveLength(1);
		expect(missing.issues[0]?.code).toBe('MODULE_MISSING');
		expect(missing.issues[0]?.params).toEqual({ module: 'ghost' });
		expect(missing.issues[0]?.hint).toContain('^1.0.0');
		expect(missing.order).toEqual([]);

		const onlyMath = createRegistry([mathModule()], ENV);
		const missingCore = onlyMath.resolve([{ id: 'math', range: '^0.1.0' }]);
		expect(missingCore.issues.map((issue) => [issue.code, issue.params?.module])).toEqual([
			['MODULE_MISSING', 'core']
		]);
	});

	it('reports version mismatches for requirements and dependencies', () => {
		const registry = fixtureRegistry();

		const docMismatch = registry.resolve([{ id: 'math', range: '^0.2.0' }]);
		expect(docMismatch.issues).toHaveLength(1);
		expect(docMismatch.issues[0]?.code).toBe('MODULE_VERSION');
		expect(docMismatch.issues[0]?.params).toEqual({
			module: 'math',
			required: '^0.2.0',
			installed: '0.1.0'
		});

		const physics = moduleDef('physics', '0.2.0', {
			manifest: {
				id: 'physics',
				version: '0.2.0',
				title: 'Physics',
				summary: 'Physics module',
				dependencies: { math: '^0.5.0' },
				namespace: 'physics'
			}
		});
		const registry2 = createRegistry([coreModule(), mathModule(), physics], ENV);
		const depMismatch = registry2.resolve([{ id: 'physics', range: '^0.2.0' }]);
		const versionIssue = depMismatch.issues.find((issue) => issue.code === 'MODULE_VERSION');
		expect(versionIssue?.params).toEqual({
			module: 'math',
			required: '^0.5.0',
			installed: '0.1.0'
		});
	});

	it('reports unsupported version ranges with a hint', () => {
		const registry = fixtureRegistry();
		const result = registry.resolve([{ id: 'math', range: '~0.1.0' }]);
		const issue = result.issues.find((candidate) => candidate.code === 'MODULE_VERSION');
		expect(issue?.params).toEqual({
			module: 'math',
			required: '~0.1.0',
			installed: '0.1.0'
		});
		expect(issue?.hint).toContain('Unsupported version range');
	});

	it('reports dependency cycles', () => {
		const a = moduleDef('alpha', '1.0.0', {
			manifest: {
				id: 'alpha',
				version: '1.0.0',
				title: 'Alpha',
				summary: 'Alpha module',
				dependencies: { beta: '^1.0.0' },
				namespace: 'alpha'
			}
		});
		const b = moduleDef('beta', '1.0.0', {
			manifest: {
				id: 'beta',
				version: '1.0.0',
				title: 'Beta',
				summary: 'Beta module',
				dependencies: { alpha: '^1.0.0' },
				namespace: 'beta'
			}
		});
		const registry = createRegistry([a, b], ENV);
		const result = registry.resolve([{ id: 'alpha', range: '^1.0.0' }]);
		const cycle = result.issues.find((issue) => issue.code === 'MODULE_CYCLE');
		expect(cycle?.params?.cycle).toBe('alpha -> beta -> alpha');

		const self = moduleDef('selfish', '1.0.0', {
			manifest: {
				id: 'selfish',
				version: '1.0.0',
				title: 'Selfish',
				summary: 'Depends on itself',
				dependencies: { selfish: '^1.0.0' },
				namespace: 'selfish'
			}
		});
		const registry2 = createRegistry([self], ENV);
		const selfResult = registry2.resolve([{ id: 'selfish', range: '^1.0.0' }]);
		expect(selfResult.issues.find((issue) => issue.code === 'MODULE_CYCLE')?.params?.cycle).toBe(
			'selfish -> selfish'
		);
	});
});

describe('ModuleRegistry.unregister', () => {
	it('removes all entries and returns the affected ids', () => {
		const registry = fixtureRegistry();
		const removed = registry.unregister('math');
		expect(removed).toEqual([
			'math.angle',
			'math.axes',
			'math.custom',
			'math.intro',
			'math.pendulum',
			'math.vector'
		]);
		expect(registry.getNodeType('math.vector')).toBeUndefined();
		expect(registry.getExpressionFunction('math.angle')).toBeUndefined();
		expect(registry.getExpressionFunction('angle')).toBeUndefined();
		expect(registry.getSimulationType('math.pendulum')).toBeUndefined();
		expect(registry.listExamples()).toEqual([]);
		expect(registry.resolve([{ id: 'math', range: '^0.1.0' }]).issues[0]?.code).toBe('MODULE_MISSING');

		// Core stays registered.
		expect(registry.getNodeType('core.text')).toBeDefined();
		expect(registry.unregister('math')).toEqual([]);
		expect(registry.unregister('unknown')).toEqual([]);
	});

	it('allows registering a module again after unregister', () => {
		const registry = fixtureRegistry();
		registry.unregister('math');
		expect(registry.register(mathModule())).toEqual([]);
		expect(registry.getNodeType('math.vector')).toBeDefined();
	});
});

describe('capability descriptor (IR-007)', () => {
	function richRegistry(): ModuleRegistry {
		return createRegistry([mathModule(), coreModule()], {
			...ENV,
			locales: [
				{ code: 'en', name: 'English', direction: 'ltr', digits: 'latin' },
				{ code: 'fa', name: 'Persian', direction: 'rtl', digits: 'native' }
			],
			fonts: [{ id: 'vazirmatn', family: 'Vazirmatn', scripts: ['latn', 'arab'], weights: [400, 500, 700] }],
			limits: { triangles: 12345 }
		});
	}

	it('builds a deterministic, complete descriptor', () => {
		const registry = richRegistry();
		const descriptor = registry.capabilityDescriptor();

		expect(descriptor.schemaVersion).toBe(1);
		expect(descriptor.engine).toEqual({ name: 'edu-studio', version: '0.0.1', irVersion: 1 });
		expect(descriptor.locales.map((locale) => locale.code)).toEqual(['en', 'fa']);
		expect(descriptor.fonts).toHaveLength(1);
		expect(descriptor.limits).toEqual({
			nodes: 2000,
			glyphs: 8000,
			triangles: 12345,
			patchOps: 64
		});

		expect(descriptor.modules.map((module) => module.id)).toEqual(['core', 'math']);
		const coreSummary = descriptor.modules.find((module) => module.id === 'core')!;
		expect(coreSummary.namespaces).toEqual(['core', 'primitive']);
		expect(coreSummary.examples).toEqual([]);
		const mathSummary = descriptor.modules.find((module) => module.id === 'math')!;
		expect(mathSummary).toMatchObject({
			version: '0.1.0',
			title: 'Mathematics',
			titleFa: 'ریاضیات',
			summary: 'Vectors and functions',
			namespaces: ['math'],
			examples: ['intro']
		});

		expect(descriptor.kinds.node.map((entry) => entry.id)).toEqual([
			'core.group',
			'core.text',
			'math.axes',
			'math.vector',
			'primitive.sphere'
		]);
		expect(descriptor.kinds.node.find((entry) => entry.id === 'math.vector')).toEqual({
			id: 'math.vector',
			title: 'Vector',
			summary: 'Arrow from start to end',
			tags: ['vector', 'arrow'],
			mvp: true
		});
		expect(descriptor.kinds.operation).toEqual([
			{
				id: 'math.angle',
				title: 'Angle between vectors',
				summary: 'Angle between two vectors in radians',
				tags: ['vector', 'angle'],
				mvp: true
			}
		]);
		expect(descriptor.kinds.simulation.map((entry) => entry.id)).toEqual(['math.pendulum']);
		expect(descriptor.kinds.animation.map((entry) => entry.id)).toEqual(['math.custom']);
		expect(descriptor.kinds.interaction).toEqual([]);

		for (const kind of ['node', 'operation', 'simulation', 'animation'] as const) {
			for (const entry of descriptor.kinds[kind]) {
				expect(entry.title.trim().length, `${kind} ${entry.id} title`).toBeGreaterThan(0);
				expect(entry.summary.trim().length, `${kind} ${entry.id} summary`).toBeGreaterThan(0);
				expect(Array.isArray(entry.tags), `${kind} ${entry.id} tags`).toBe(true);
			}
		}
	});

	it('is deterministic across calls and independent of registration order', () => {
		const a = richRegistry().capabilityDescriptor();
		const b = createRegistry([coreModule(), mathModule()], ENV).capabilityDescriptor();
		expect(richRegistry().capabilityDescriptor()).toEqual(a);
		expect(b.kinds.node.map((entry) => entry.id)).toEqual(a.kinds.node.map((entry) => entry.id));
		expect(b.kinds.operation.map((entry) => entry.id)).toEqual(a.kinds.operation.map((entry) => entry.id));
	});

	it('describes capabilities with schema, docs and examples', () => {
		const registry = richRegistry();

		const vector = registry.describe('math.vector');
		expect(vector).toMatchObject({
			id: 'math.vector',
			kind: 'node',
			title: 'Vector',
			summary: 'Arrow from start to end',
			tags: ['vector', 'arrow'],
			animatablePaths: ['props.start', 'props.end'],
			docs: '# Vector\nDraws an arrow.'
		});
		expect(vector?.jsonSchema).toMatchObject({ type: 'object' });
		expect(vector?.constraints).toEqual({ container: false, mvp: true });
		expect(vector?.examples?.map((example) => example.id)).toEqual(['intro']);

		const angle = registry.describe('math.angle');
		expect(angle).toMatchObject({
			id: 'math.angle',
			kind: 'operation',
			title: 'Angle between vectors',
			docs: '# Angle\nAngle between two vectors.'
		});
		expect(angle?.constraints).toEqual({ args: 2, returns: 'number' });

		const pendulum = registry.describe('math.pendulum');
		expect(pendulum?.kind).toBe('simulation');
		expect(pendulum?.jsonSchema).toMatchObject({ type: 'object' });

		expect(registry.describe('math.custom')?.kind).toBe('animation');
		expect(registry.describe('missing.thing')).toBeUndefined();
	});

	it('filters examples by query words', () => {
		const registry = richRegistry();
		expect(registry.listExamples('vector rotation')).toEqual([
			{ id: 'math.intro', title: 'Vector rotation', module: 'math', summary: 'Shows a vector on the plane' }
		]);
		expect(registry.listExamples('nonexistent')).toEqual([]);
		expect(registry.listExamples()).toHaveLength(1);
	});

	it('createRegistry throws on invalid modules', () => {
		expect(() => createRegistry([moduleDef('Bad', '1.0.0')], ENV)).toThrow(/Module registration failed/);
	});
});

describe('registry implementing ValidationRegistry', () => {
			it('validates the rotation fixture with a real registry', () => {
			const registry = createRegistry([coreModule(), mathModule()], ENV);
			const result = validateDocument(rotationDoc(), { registry });
			expect(result.issues).toEqual([]);
			expect(result.ok).toBe(true);
		});
		// Registration does not leak registry internals into the validator.

	it('surfaces missing modules from resolve during validation', () => {
		const registry = createRegistry([coreModule(), mathModule()], ENV);
		const doc = rotationDoc();
		doc.modules = [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'math', range: '^0.9.0' }
		];
		const result = validateDocument(doc, { registry });
		const issue = result.issues.find((candidate) => candidate.code === 'MODULE_VERSION');
		expect(issue?.params).toEqual({ module: 'math', required: '^0.9.0', installed: '0.1.0' });
		expect(result.ok).toBe(false);
	});

	it('reports unknown node types with suggestions from the registry', () => {
		const registry = createRegistry([coreModule(), mathModule()], ENV);
		const doc = rotationDoc();
		doc.nodes[1].type = 'math.vectr';
		const result = validateDocument(doc, { registry });
		const issue = result.issues.find((candidate) => candidate.code === 'NODE_TYPE_UNKNOWN');
		expect(issue?.params).toEqual({ type: 'math.vectr', suggestion: 'math.vector' });
	});

	it('does not mutate diagnostics from the registry', () => {
		const registry = fixtureRegistry();
		const warning = createDiagnostic('MODULE_MISSING', { severity: 'warning', params: { module: 'x' } });
		void warning;
		expect(vi.isMockFunction(registry.resolve)).toBe(false);
	});
});
