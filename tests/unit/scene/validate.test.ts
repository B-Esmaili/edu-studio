// IR-003 tests: validation pipeline (schema, IDs, refs, modules, expressions,
// animations, budgets, deterministic ordering).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createDiagnostic } from '../../../src/lib/core/ir/diagnostics.ts';
import {
	sortDiagnostics,
	validateDocument,
	type ValidationEnv,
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

function makeRegistry(overrides: Partial<ValidationRegistry> = {}): ValidationRegistry {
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
		listNodeTypes: () => [...nodeTypes.keys()],
		...overrides
	};
}

const REGISTRY = makeRegistry();

function run(mutate: (doc: Mutable) => void = () => {}, env: ValidationEnv = { registry: REGISTRY }) {
	const doc = loadDoc();
	mutate(doc);
	return validateDocument(doc, env);
}

function find(result: ReturnType<typeof validateDocument>, code: string) {
	return result.issues.find((issue) => issue.code === code);
}

describe('validateDocument - valid documents and malformed input', () => {
	it('accepts the fixture with and without a registry', () => {
		const withRegistry = validateDocument(loadDoc(), { registry: REGISTRY });
		expect(withRegistry.issues).toEqual([]);
		expect(withRegistry.ok).toBe(true);
		expect(withRegistry.stats).toEqual({
			nodes: 3,
			derivedNodes: 0,
			glyphs: 0,
			animations: 2,
			estTriangles: 0
		});

		const withoutRegistry = validateDocument(loadDoc());
		expect(withoutRegistry.ok).toBe(true);
		expect(withoutRegistry.issues).toEqual([]);
	});

	it('never throws on malformed input and reports schema errors', () => {
		const inputs: unknown[] = [
			null,
			undefined,
			42,
			'scene',
			[],
			{},
			{ format: 'edu-scene' },
			{ format: 'other', irVersion: 1 },
			(() => {
				const doc = loadDoc();
				doc.nodes = 'not an array';
				return doc;
			})(),
			(() => {
				const doc = loadDoc();
				doc.nodes = [null];
				return doc;
			})()
		];
		for (const input of inputs) {
			expect(() => validateDocument(input)).not.toThrow();
			const result = validateDocument(input);
			expect(result.ok).toBe(false);
			expect(result.issues.length).toBeGreaterThan(0);
			expect(result.issues.every((issue) => issue.severity === 'error')).toBe(true);
			expect(result.issues[0]?.code).toBe('IR_SCHEMA');
			expect(result.stats).toEqual({
				nodes: 0,
				derivedNodes: 0,
				glyphs: 0,
				animations: 0,
				estTriangles: 0
			});
		}
	});

	it('reports unsupported IR versions with IR_VERSION_UNSUPPORTED', () => {
		for (const version of [0, 2, 99]) {
			const result = run((doc) => {
				doc.irVersion = version;
			});
			expect(result.ok).toBe(false);
			expect(result.issues).toHaveLength(1);
			const issue = result.issues[0]!;
			expect(issue.code).toBe('IR_VERSION_UNSUPPORTED');
			expect(issue.path).toBe('irVersion');
			expect(issue.params).toEqual({ version, max: 1 });
		}
	});

	it('reports schema errors with document paths', () => {
		const result = run((doc) => {
			doc.nodes[1].id = 'Vector A';
		});
		const issue = find(result, 'IR_SCHEMA');
		expect(issue?.path).toBe('nodes/1/id');
		expect(issue?.params?.path).toBe('nodes/1/id');

		const unknownRoot = run((doc) => {
			doc.extra = 1;
		});
		const rootIssue = find(unknownRoot, 'IR_SCHEMA');
		expect(rootIssue).toBeDefined();
		expect(rootIssue?.hint).toContain('extra');
	});
});

describe('validateDocument - identifiers and tree', () => {
	it('reports duplicate IDs across document sections', () => {
		const animation = run((doc) => {
			doc.animations[1].id = 'draw-a';
		});
		const animationIssue = find(animation, 'IR_ID_DUPLICATE');
		expect(animationIssue?.params).toEqual({ id: 'draw-a' });
		expect(animationIssue?.path).toBe('animations/1/id');
		expect(animationIssue?.hint).toContain('animations/0/id');

		const node = run((doc) => {
			doc.nodes[0].id = 'vec-a';
		});
		expect(find(node, 'IR_ID_DUPLICATE')?.path).toBe('nodes/1/id');

		const definition = run((doc) => {
			doc.definitions.geometries = { 'vec-a': { kind: 'sphere' } };
		});
		// Definitions are registered first, so the node is reported as the duplicate.
		expect(find(definition, 'IR_ID_DUPLICATE')?.path).toBe('nodes/1/id');
	});

	it('validates definition keys as IDs', () => {
		const result = run((doc) => {
			doc.definitions.geometries = { 'Bad-Key': { kind: 'sphere' } };
		});
		const issue = find(result, 'IR_ID_INVALID');
		expect(issue?.params).toEqual({ id: 'Bad-Key' });
		expect(issue?.path).toBe('definitions/geometries/Bad-Key');
	});

	it('reports a node that contains itself', () => {
		const result = run((doc) => {
			doc.nodes[0].children = [
				{
					id: 'axes',
					type: 'math.axes',
					props: { rangeX: [-1, 1], rangeY: [-1, 1], step: 1 }
				}
			];
		});
		const issue = find(result, 'IR_TREE_CYCLE');
		expect(issue?.params).toEqual({ id: 'axes' });
		expect(issue?.path).toBe('nodes/0/children/0');
		expect(find(result, 'IR_ID_DUPLICATE')).toBeDefined();
	});
});

describe('validateDocument - references', () => {
	it('checks geometry references and texture assets', () => {
		const missingGeom = run((doc) => {
			doc.definitions.geometries = {
				shape: { kind: 'extrude', of: { kind: 'ref', ref: 'missing' }, depth: 1 }
			};
		});
		const geomIssue = find(missingGeom, 'GEOM_REF_MISSING');
		expect(geomIssue?.params).toEqual({ id: 'missing' });
		expect(geomIssue?.path).toBe('definitions/geometries/shape/of/ref');

		const okGeom = run((doc) => {
			doc.definitions.geometries = {
				base: { kind: 'sphere' },
				merged: { kind: 'merge', of: [{ kind: 'ref', ref: 'base' }, { kind: 'box' }] }
			};
		});
		expect(okGeom.issues.filter((issue) => issue.code === 'GEOM_REF_MISSING')).toEqual([]);

		const missingTexture = run((doc) => {
			doc.definitions.textures = { grid: { asset: 'missing_tex' } };
		});
		const textureIssue = find(missingTexture, 'IR_REF_MISSING');
		expect(textureIssue?.params).toEqual({ id: 'missing_tex' });
		expect(textureIssue?.path).toBe('definitions/textures/grid/asset');

		const okTexture = run((doc) => {
			doc.assets = [{ id: 'grid_tex', kind: 'texture', url: '/textures/grid.png' }];
			doc.definitions.textures = { grid: { asset: 'grid_tex' } };
		});
		expect(okTexture.issues).toEqual([]);
	});

	it('checks parameter ranges and enum defaults', () => {
		const numberRange = run((doc) => {
			doc.parameters = [
				{ id: 'k', label: 'K', type: 'number', default: 5, min: 0, max: 1 }
			];
		});
		const issue = find(numberRange, 'INT_PARAM_RANGE');
		expect(issue?.params).toEqual({ name: 'k' });
		expect(issue?.path).toBe('parameters/0/default');

		const enumDefault = run((doc) => {
			doc.parameters = [
				{
					id: 'mode',
					label: 'Mode',
					type: 'enum',
					default: 'fast',
					options: [{ value: 'slow', label: 'Slow' }]
				}
			];
		});
		expect(find(enumDefault, 'INT_PARAM_RANGE')?.hint).toContain('option');

		const ok = run((doc) => {
			doc.parameters = [
				{ id: 'k', label: 'K', type: 'number', default: 0.5, min: 0, max: 1 }
			];
		});
		expect(ok.issues).toEqual([]);
	});
});

describe('validateDocument - animations and timeline groups', () => {
	it('reports missing animation targets', () => {
		const result = run((doc) => {
			doc.animations[0].target = 'ghost';
		});
		const issue = find(result, 'ANIM_TARGET_MISSING');
		expect(issue?.params).toEqual({ id: 'draw-a', target: 'ghost' });
		expect(issue?.path).toBe('animations/0/target');
		expect(issue?.animationId).toBe('draw-a');
	});

	it('checks animatable properties against core and module paths', () => {
		const unknown = run((doc) => {
			doc.animations[0] = {
				id: 'move',
				target: 'vec-a',
				kind: 'keys',
				property: 'bogus',
				start: 0,
				duration: 1,
				keys: [{ at: 0, to: [1, 2, 3] }]
			};
		});
		const issue = find(unknown, 'ANIM_PROPERTY_UNKNOWN');
		expect(issue?.params).toEqual({ target: 'vec-a', property: 'bogus' });
		expect(issue?.path).toBe('animations/0/property');

		const missing = run((doc) => {
			doc.animations[0] = {
				id: 'move',
				target: 'vec-a',
				kind: 'keys',
				start: 0,
				duration: 1,
				keys: [{ at: 1, to: [1, 2, 3] }]
			};
		});
		expect(find(missing, 'ANIM_PROPERTY_UNKNOWN')?.params).toEqual({
			target: 'vec-a',
			property: '(missing)'
		});

		const declared = run((doc) => {
			doc.animations[0] = {
				id: 'move',
				target: 'vec-a',
				kind: 'keys',
				property: 'props.end',
				start: 0,
				duration: 1,
				keys: [{ at: 1, to: [1, 2, 3] }]
			};
		});
		expect(declared.issues).toEqual([]);

		const corePath = run((doc) => {
			doc.animations[0] = {
				id: 'fade',
				target: 'vec-a',
				kind: 'set',
				property: 'material.color',
				to: '#ffffff',
				start: 0,
				duration: 0
			};
		});
		expect(corePath.issues).toEqual([]);
	});

	it('reports bad time ranges and keyframe order', () => {
		const negative = run((doc) => {
			doc.animations[0].start = -1;
		});
		const issue = find(negative, 'ANIM_BAD_RANGE');
		expect(issue?.params).toEqual({ id: 'draw-a', start: -1, duration: 1.5 });
		expect(issue?.path).toBe('animations/0');

		const zeroDuration = run((doc) => {
			doc.animations[0].duration = 0;
		});
		expect(find(zeroDuration, 'ANIM_BAD_RANGE')).toBeDefined();

		const negativeDelay = run((doc) => {
			doc.animations[0].delay = -0.5;
		});
		expect(find(negativeDelay, 'ANIM_BAD_RANGE')).toBeDefined();

		const emptyKeys = run((doc) => {
			doc.animations[0] = {
				id: 'move',
				target: 'vec-a',
				kind: 'keys',
				property: 'props.end',
				start: 0,
				duration: 1,
				keys: []
			};
		});
		expect(find(emptyKeys, 'ANIM_BAD_RANGE')?.hint).toContain('keyframe');

		const unordered = run((doc) => {
			doc.animations[0] = {
				id: 'move',
				target: 'vec-a',
				kind: 'keys',
				property: 'props.end',
				start: 0,
				duration: 1,
				keys: [
					{ at: 0.5, to: [1, 0, 0] },
					{ at: 0.5, to: [2, 0, 0] }
				]
			};
		});
		expect(find(unordered, 'ANIM_BAD_RANGE')?.path).toBe('animations/0/keys/1/at');
	});

	it('checks animation groups and timeline group cycles', () => {
		const groupRef = run((doc) => {
			doc.animations[0].group = 'nope';
		});
		const issue = find(groupRef, 'IR_REF_MISSING');
		expect(issue?.params).toEqual({ id: 'nope' });
		expect(issue?.path).toBe('animations/0/group');

		const okGroup = run((doc) => {
			doc.timelineGroups = [{ id: 'g1', mode: 'sequence', start: 0, children: ['draw-a', 'title-in'] }];
			doc.animations[0].group = 'g1';
		});
		expect(okGroup.issues).toEqual([]);

		const missingChild = run((doc) => {
			doc.timelineGroups = [{ id: 'g1', mode: 'parallel', start: 0, children: ['ghost'] }];
		});
		const childIssue = find(missingChild, 'IR_REF_MISSING');
		expect(childIssue?.params).toEqual({ id: 'ghost' });
		expect(childIssue?.path).toBe('timelineGroups/0/children/0');

		const cycle = run((doc) => {
			doc.timelineGroups = [
				{ id: 'g1', mode: 'sequence', start: 0, children: ['g2'] },
				{ id: 'g2', mode: 'sequence', start: 0, children: ['g1'] }
			];
		});
		const cycleIssue = find(cycle, 'ANIM_GROUP_CYCLE');
		expect(cycleIssue?.params).toEqual({ id: 'g1' });
		expect(cycleIssue?.path).toBe('timelineGroups/0/id');
	});
});

describe('validateDocument - interactions', () => {
	it('reports unknown interaction targets, parameters and action references', () => {
		const target = run((doc) => {
			doc.interactions = [{ id: 'btn', control: 'button', target: 'ghost' }];
		});
		const targetIssue = find(target, 'INT_TARGET_MISSING');
		expect(targetIssue?.params).toEqual({ id: 'btn', target: 'ghost' });
		expect(targetIssue?.path).toBe('interactions/0/target');

		const parameter = run((doc) => {
			doc.interactions = [{ id: 'slider', control: 'slider', parameter: 'nope' }];
		});
		const paramIssue = find(parameter, 'INT_PARAM_UNKNOWN');
		expect(paramIssue?.params).toEqual({ id: 'slider', name: 'nope' });
		expect(paramIssue?.path).toBe('interactions/0/parameter');

		const actions = run((doc) => {
			doc.interactions = [
				{
					id: 'btn',
					control: 'button',
					actions: [
						{ action: 'setParameter', parameter: 'nope', value: 1 },
						{ action: 'toggleVisibility', node: 'ghost' },
						{ action: 'resetSimulation', sim: 'missing_sim' },
						{ action: 'seek', time: { $expr: 'time + 1' } }
					]
				}
			];
		});
		expect(find(actions, 'INT_PARAM_UNKNOWN')?.path).toBe('interactions/0/actions/0/parameter');
		expect(find(actions, 'INT_TARGET_MISSING')?.path).toBe('interactions/0/actions/1/node');
		const simIssue = actions.issues.find(
			(issue) => issue.code === 'IR_REF_MISSING' && issue.params?.id === 'missing_sim'
		);
		expect(simIssue?.path).toBe('interactions/0/actions/2/sim');
		expect(actions.issues.some((issue) => issue.code.startsWith('EXPR_'))).toBe(false);
	});

	it('accepts a wired interaction', () => {
		const result = run((doc) => {
			doc.parameters = [{ id: 'scale_k', label: 'Scale', type: 'number', default: 1 }];
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.interactions = [
				{
					id: 'slider',
					control: 'slider',
					parameter: 'scale_k',
					target: 'vec-a',
					actions: [
						{ action: 'resetSimulation', sim: 'sim1' },
						{ action: 'toggleVisibility', node: 'axes' },
						{ action: 'seek', time: { $expr: 'time + 1' } }
					]
				}
			];
		});
		expect(result.issues).toEqual([]);
	});
});

describe('validateDocument - expressions and simulations', () => {
	it('checks expression syntax, functions, references and result types', () => {
		const syntax = run((doc) => {
			doc.nodes[1].transform = { position: { $expr: 'vec(1, 2' } };
		});
		const syntaxIssue = find(syntax, 'EXPR_SYNTAX');
		expect(syntaxIssue?.path).toBe('nodes/1/transform/position');
		expect(typeof syntaxIssue?.params?.position).toBe('number');

		const unknownFunction = run((doc) => {
			doc.nodes[1].transform = { position: { $expr: 'mystery(1)' } };
		});
		const fnIssue = find(unknownFunction, 'EXPR_UNKNOWN_FUNCTION');
		expect(fnIssue?.params).toEqual({ name: 'mystery' });
		expect(fnIssue?.path).toBe('nodes/1/transform/position');

		const unknownRef = run((doc) => {
			doc.nodes[1].transform = { position: { $expr: 'parameter.nope' } };
		});
		const refIssue = find(unknownRef, 'EXPR_UNKNOWN_REF');
		expect(refIssue?.params).toEqual({ name: 'parameter.nope' });

		const wrongType = run((doc) => {
			doc.nodes[1].transform = { position: { $expr: 'true' } };
		});
		const typeIssue = find(wrongType, 'EXPR_TYPE');
		expect(typeIssue?.path).toBe('nodes/1/transform/position');
		expect(typeIssue?.params).toMatchObject({
			path: 'nodes/1/transform/position',
			actual: 'boolean',
			expected: 'vec3'
		});

		const valid = run((doc) => {
			doc.parameters = [
				{ id: 'v', label: 'V', type: 'vec3', default: [1, 2, 3] },
				{ id: 'k', label: 'K', type: 'number', default: 2 }
			];
			doc.nodes[1].transform = { position: { $expr: 'scale(parameter.v, parameter.k)' } };
			doc.nodes[1].material = { color: { $expr: 'parameter.c' } };
		});
		// parameter.c is missing: only that reference should fail.
		expect(valid.issues.map((issue) => issue.code)).toEqual(['EXPR_UNKNOWN_REF']);
		expect(valid.issues[0]?.params).toEqual({ name: 'parameter.c' });

		const fullyValid = run((doc) => {
			doc.parameters = [
				{ id: 'v', label: 'V', type: 'vec3', default: [1, 2, 3] },
				{ id: 'k', label: 'K', type: 'number', default: 2 },
				{ id: 'c', label: 'C', type: 'color', default: '#ffffff' }
			];
			doc.nodes[1].transform = { position: { $expr: 'scale(parameter.v, parameter.k)' } };
			doc.nodes[1].material = { color: { $expr: 'parameter.c' } };
			doc.nodes[1].opacity = { $expr: 'clamp(parameter.k, 0, 1)' };
		});
		expect(fullyValid.issues).toEqual([]);
	});

	it('checks expressions inside props and geometry specs', () => {
		const propsExpr = run((doc) => {
			doc.nodes[1].props.end = { $expr: 'mystery(1)' };
		});
		expect(find(propsExpr, 'EXPR_UNKNOWN_FUNCTION')?.path).toBe('nodes/1/props/end');

		const curveOk = run((doc) => {
			doc.definitions.geometries = {
				curve1: {
					kind: 'curve',
					params: {
						curve: { kind: 'function', of: 'sin(x)', range: [-1, 1], component: 'x' }
					}
				}
			};
		});
		expect(curveOk.issues).toEqual([]);

		const curveBad = run((doc) => {
			doc.definitions.geometries = {
				curve1: {
					kind: 'curve',
					params: {
						curve: { kind: 'function', of: 'sin(y)', range: [-1, 1], component: 'x' }
					}
				}
			};
		});
		const curveIssue = find(curveBad, 'EXPR_UNKNOWN_REF');
		expect(curveIssue?.params).toEqual({ name: 'y' });
		expect(curveIssue?.path).toBe('definitions/geometries/curve1/params/curve/of');

		const surfaceOk = run((doc) => {
			doc.definitions.geometries = {
				surface: {
					kind: 'parametricSurface',
					params: { position: { $expr: 'vec(u, v, 0)' } }
				}
			};
		});
		expect(surfaceOk.issues).toEqual([]);

		const surfaceBad = run((doc) => {
			doc.definitions.geometries = {
				surface: {
					kind: 'parametricSurface',
					params: { position: { $expr: 'u' } }
				}
			};
		});
		const surfaceIssue = find(surfaceBad, 'EXPR_TYPE');
		expect(surfaceIssue?.path).toBe('definitions/geometries/surface/params/position');
		expect(surfaceIssue?.params).toMatchObject({ actual: 'number', expected: 'vec3' });
	});

	it('resolves module expression functions from the registry', () => {
		const registry = makeRegistry({
			getExpressionFunction: (name) =>
				name === 'math.angle'
					? { name, args: 2, returns: 'number' }
					: undefined
		});
		const ok = run((doc) => {
			doc.parameters = [
				{ id: 'a', label: 'A', type: 'vec3', default: [1, 0, 0] },
				{ id: 'b', label: 'B', type: 'vec3', default: [0, 1, 0] }
			];
			doc.nodes[1].opacity = { $expr: 'math.angle(parameter.a, parameter.b)' };
		}, { registry });
		expect(ok.issues).toEqual([]);

		const missing = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'math.nope(1, 2)' };
		}, { registry });
		const issue = find(missing, 'EXPR_UNKNOWN_FUNCTION');
		expect(issue?.params).toEqual({ name: 'math.nope' });
		expect(issue?.path).toBe('nodes/1/opacity');
	});

	it('checks $sim references and simulation outputs', () => {
		const missingSim = run((doc) => {
			doc.nodes[1].opacity = { $sim: { sim: 'ghost', path: 'body.x' } };
		});
		const missingIssue = find(missingSim, 'IR_REF_MISSING');
		expect(missingIssue?.params).toEqual({ id: 'ghost' });
		expect(missingIssue?.path).toBe('nodes/1/opacity/$sim/sim');

		const badPath = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $sim: { sim: 'sim1', path: 'not a path' } };
		});
		const pathIssue = find(badPath, 'SIM_OUTPUT_UNKNOWN');
		expect(pathIssue?.params).toEqual({ id: 'sim1', path: 'not a path' });
		expect(pathIssue?.path).toBe('nodes/1/opacity/$sim/path');

		const registry = makeRegistry({
			getSimulationType: (id) =>
				id === 'core.particles' ? { outputs: ['body.position'] } : undefined
		});
		const knownOutput = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $sim: { sim: 'sim1', path: 'body.position.x' } };
		}, { registry });
		expect(knownOutput.issues).toEqual([]);

		const unknownOutput = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $sim: { sim: 'sim1', path: 'other.x' } };
		}, { registry });
		expect(find(unknownOutput, 'SIM_OUTPUT_UNKNOWN')?.params).toEqual({
			id: 'sim1',
			path: 'other.x'
		});

		const unknownType = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'physics.pendulum' }];
		}, { registry });
		const typeIssue = find(unknownType, 'SIM_TYPE_UNKNOWN');
		expect(typeIssue?.params).toEqual({ type: 'physics.pendulum' });
		expect(typeIssue?.path).toBe('simulations/0/type');
	});
});

describe('validateDocument - modules, node types and props', () => {
	it('passes module resolution issues through', () => {
		const registry = makeRegistry({
			resolve: () => ({
				issues: [
					createDiagnostic('MODULE_MISSING', { params: { module: 'math' } }),
					createDiagnostic('MODULE_VERSION', {
						params: { module: 'core', required: '^1.0.0', installed: '2.0.0' }
					})
				]
			})
		});
		const result = run(() => {}, { registry });
		expect(result.ok).toBe(false);
		expect(result.issues.map((issue) => issue.code)).toEqual([
			'MODULE_MISSING',
			'MODULE_VERSION'
		]);
	});

	it('suggests close node type IDs with NODE_TYPE_UNKNOWN', () => {
		const result = run((doc) => {
			doc.nodes[1].type = 'math.vectr';
		});
		const issue = find(result, 'NODE_TYPE_UNKNOWN');
		expect(issue?.path).toBe('nodes/1/type');
		expect(issue?.nodeId).toBe('vec-a');
		expect(issue?.params).toEqual({ type: 'math.vectr', suggestion: 'math.vector' });
	});

	it('validates node props against the node type schema', () => {
		const unknownProp = run((doc) => {
			doc.nodes[1].props.extra = 1;
		});
		const propIssue = find(unknownProp, 'NODE_TYPE_UNKNOWN_PROP');
		expect(propIssue?.path).toBe('nodes/1/props/extra');
		expect(propIssue?.params).toEqual({
			id: 'vec-a',
			type: 'math.vector',
			path: 'nodes/1/props/extra'
		});

		const wrongPropType = run((doc) => {
			doc.nodes[1].props.flat = 'yes';
		});
		const schemaIssue = find(wrongPropType, 'IR_SCHEMA');
		expect(schemaIssue?.path).toBe('nodes/1/props/flat');
		expect(schemaIssue?.hint).toBeTypeOf('string');

		const ok = run((doc) => {
			doc.nodes[1].props.flat = true;
		});
		expect(ok.issues).toEqual([]);
	});

	it('rejects children on non-container node types', () => {
		const result = run((doc) => {
			doc.nodes[2].children = [
				{
					id: 'child',
					type: 'core.text',
					props: { text: 'Hi', typography: { size: 16 } }
				}
			];
		});
		const issue = find(result, 'NODE_CONTAINER_INVALID');
		expect(issue?.params).toEqual({ id: 'title', type: 'core.text' });
		expect(issue?.path).toBe('nodes/2/children');
		expect(issue?.nodeId).toBe('title');

		const group = run((doc) => {
			doc.nodes = [
				{
					id: 'root',
					type: 'core.group',
					children: [
						{ id: 'child', type: 'core.text', props: { text: 'Hi', typography: { size: 16 } } }
					]
				}
			];
			doc.animations = [];
		});
		expect(group.issues).toEqual([]);
	});
});

describe('validateDocument - budgets, ordering and ok flag', () => {
	it('enforces node and animation budgets', () => {
		const tooManyNodes = run((doc) => {
			doc.nodes = Array.from({ length: 2001 }, (_, i) => ({
				id: `n${i}`,
				type: 'core.text'
			}));
			doc.animations = [];
		}, {});
		const nodeIssue = find(tooManyNodes, 'LIMIT_NODES');
		expect(nodeIssue?.path).toBe('nodes');
		expect(nodeIssue?.params).toEqual({ count: 2001, limit: 2000 });
		expect(tooManyNodes.stats.nodes).toBe(2001);

		const tooManyAnimations = run((doc) => {
			doc.animations = Array.from({ length: 201 }, (_, i) => ({
				id: `a${i}`,
				target: 'axes',
				kind: 'set',
				property: 'opacity',
				start: 0,
				duration: 0
			}));
		});
		const animIssue = find(tooManyAnimations, 'LIMIT_ANIMATIONS');
		expect(animIssue?.path).toBe('animations');
		expect(animIssue?.params).toEqual({ count: 201, limit: 200 });
	});

	it('sorts diagnostics by path and then code', () => {
		const doc = loadDoc();
		doc.nodes[1].opacity = { $expr: 'mystery(1)' };
		doc.animations[0].target = 'ghost';
		doc.interactions = [{ id: 'btn', control: 'button', target: 'ghost' }];
		doc.parameters = [{ id: 'k', label: 'K', type: 'number', default: 5, min: 0, max: 1 }];

		const first = validateDocument(doc, { registry: REGISTRY });
		const second = validateDocument(doc, { registry: REGISTRY });
		expect(first).toEqual(second);

		const paths = first.issues.map((issue) => issue.path ?? '');
		expect(paths).toEqual([...paths].sort());
		expect(paths).toEqual([
			'animations/0/target',
			'interactions/0/target',
			'nodes/1/opacity',
			'parameters/0/default'
		]);

		const samePath = validateDocument(
			(() => {
				const d = loadDoc();
				d.animations[0] = {
					id: 'move',
					target: 'vec-a',
					kind: 'keys',
					property: 'bogus',
					start: -1,
					duration: 0,
					keys: [{ at: 1, to: 1 }]
				};
				return d;
			})(),
			{ registry: REGISTRY }
		);
		const sorted = sortDiagnostics(samePath.issues);
		expect(sorted.map((issue) => issue.path)).toEqual([
			'animations/0',
			'animations/0/property'
		]);
		expect(sorted.map((issue) => issue.code)).toEqual([
			'ANIM_BAD_RANGE',
			'ANIM_PROPERTY_UNKNOWN'
		]);
	});

	it('sets ok=false only when an error diagnostic exists', () => {
		const warningOnly = makeRegistry({
			resolve: () => ({
				issues: [createDiagnostic('MODULE_MISSING', { severity: 'warning', params: { module: 'x' } })]
			})
		});
		const result = run(() => {}, { registry: warningOnly });
		expect(result.issues).toHaveLength(1);
		expect(result.issues[0]?.severity).toBe('warning');
		expect(result.ok).toBe(true);

		const errorResult = run((doc) => {
			doc.animations[0].target = 'ghost';
		});
		expect(errorResult.ok).toBe(false);
	});
});

describe('validateDocument - expression references and cycles (EXPR-003)', () => {
	it('checks self references against the current node', () => {
		const ok = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'self.props.end[0] / 3' };
			doc.nodes[1].transform = { position: { $expr: 'self.transform.position + vec(0, 1, 0)' } };
			doc.nodes[2].opacity = { $expr: 'clamp(self.props.box.anchor[0], 0, 1)' };
		});
		expect(ok.issues).toEqual([]);

		const unknown = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'self.bogus' };
		});
		const unknownIssue = find(unknown, 'EXPR_UNKNOWN_REF');
		expect(unknownIssue?.params).toEqual({ name: 'self.bogus' });
		expect(unknownIssue?.path).toBe('nodes/1/opacity');

		const wrongType = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'self.material.color' };
		});
		const typeIssue = find(wrongType, 'EXPR_TYPE');
		expect(typeIssue?.params).toMatchObject({ actual: 'color', expected: 'number' });

		// Outside a node binding there is no self.
		const geometry = run((doc) => {
			doc.definitions.geometries = {
				surface: {
					kind: 'parametricSurface',
					params: { position: { $expr: 'self.props.x' } }
				}
			};
		});
		const geometryIssue = find(geometry, 'EXPR_UNKNOWN_REF');
		expect(geometryIssue?.params).toEqual({ name: 'self.props.x' });
		expect(geometryIssue?.path).toBe('definitions/geometries/surface/params/position');
	});

	it('checks node[id] references for existence, path and type', () => {
		const ok = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["axes"].transform.position[0] * 0 + 0.5' };
			doc.nodes[1].transform = { scale: { $expr: 'node["axes"].transform.position[0] + 1' } };
			doc.nodes[2].transform = { position: { $expr: 'node["vec-a"].transform.position' } };
			doc.nodes[2].opacity = { $expr: 'node["vec-a"].props.end[1] / 3' };
		});
		expect(ok.issues).toEqual([]);

		const unknownNode = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["ghost"].opacity' };
		});
		const missing = find(unknownNode, 'EXPR_UNKNOWN_REF');
		expect(missing?.params).toEqual({ name: 'node.ghost' });
		expect(missing?.path).toBe('nodes/1/opacity');

		const unknownPath = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["vec-a"].bogus' };
		});
		expect(find(unknownPath, 'EXPR_UNKNOWN_REF')?.params).toEqual({ name: 'node.vec-a.bogus' });

		const typeMismatch = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["vec-a"].visible' };
		});
		const typeIssue = find(typeMismatch, 'EXPR_TYPE');
		expect(typeIssue?.params).toMatchObject({ actual: 'boolean', expected: 'number' });

		const dynamicId = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node[parameter.x].opacity' };
		});
		expect(find(dynamicId, 'EXPR_UNKNOWN_REF')?.params).toEqual({ name: 'node[...]' });
	});

	it('checks sim[id] references against simulations and declared outputs', () => {
		const registry = makeRegistry({
			getSimulationType: (id) =>
				id === 'core.particles'
					? {
							outputs: [
								{ path: 'body.position', type: 'vec3', summary: 'Position' },
								{ path: 'energy', type: 'number', summary: 'Energy' }
							]
						}
					: undefined
		});
		const ok = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].transform = { position: { $expr: 'sim["sim1"].body.position' } };
			doc.nodes[1].opacity = { $expr: 'clamp(sim["sim1"].energy, 0, 1)' };
			doc.nodes[2].opacity = { $expr: 'sim["sim1"].body.position[1] / 2' };
		}, { registry });
		expect(ok.issues).toEqual([]);

		const unknownSim = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $expr: 'sim["ghost"].energy' };
		}, { registry });
		const missing = find(unknownSim, 'EXPR_UNKNOWN_REF');
		expect(missing?.params).toEqual({ name: 'sim.ghost' });
		expect(missing?.path).toBe('nodes/1/opacity');

		const unknownOutput = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $expr: 'sim["sim1"].other.x' };
		}, { registry });
		const outputIssue = find(unknownOutput, 'SIM_OUTPUT_UNKNOWN');
		expect(outputIssue?.params).toEqual({ id: 'sim1', path: 'other.x' });
		expect(outputIssue?.path).toBe('nodes/1/opacity');

		// Without declared outputs, only the output path syntax is checked.
		const syntaxOnly = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $expr: 'sim["sim1"].body.position[0]' };
		});
		expect(syntaxOnly.issues).toEqual([]);

		const badSyntax = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $expr: 'sim["sim1"]["not a path"]' };
		});
		expect(find(badSyntax, 'SIM_OUTPUT_UNKNOWN')?.params).toEqual({
			id: 'sim1',
			path: 'not a path'
		});
	});

	it('detects self and cross-node expression cycles with EXPR_CYCLE', () => {
		const selfLoop = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["vec-a"].opacity * 0.5' };
		});
		const selfIssue = find(selfLoop, 'EXPR_CYCLE');
		expect(selfIssue?.params).toEqual({ cycle: 'vec-a -> vec-a' });
		expect(selfIssue?.path).toBe('nodes/1');
		expect(selfIssue?.nodeId).toBe('vec-a');
		expect(selfLoop.ok).toBe(false);

		const mutual = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["title"].opacity' };
			doc.nodes[2].opacity = { $expr: 'node["vec-a"].opacity' };
		});
		const cycles = mutual.issues.filter((issue) => issue.code === 'EXPR_CYCLE');
		expect(cycles).toHaveLength(1);
		expect(cycles[0]?.params).toEqual({ cycle: 'vec-a -> title -> vec-a' });
		expect(cycles[0]?.path).toBe('nodes/1');

		const acyclic = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["title"].opacity * 0.5' };
			doc.nodes[2].opacity = { $expr: 'node["axes"].transform.position[0] * 0 + 1' };
		});
		expect(acyclic.issues).toEqual([]);
	});
});
