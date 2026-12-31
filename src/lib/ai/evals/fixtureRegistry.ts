// Fixture registry for AI tests and evals (docs section 16.6, AI-006).
//
// A small deterministic registry with the core module. The node types live
// under the reserved `core.*` / `primitive.*` prefixes, as the module registry
// requires. It is not the full app registry; it exists so tests and evals can
// run without the scene/runtime modules.

import { z } from 'zod';
import {
	BindableNumberSchema,
	BindableVec3Schema,
	LocalizedTextSchema,
	Vec3Schema
} from '../../core/ir/schema.ts';
import type { SceneDocument } from '../../core/ir/types.ts';
import { createRegistry } from '../../core/module/registry.ts';
import {
	defineModule,
	type ModuleRegistry,
	type NodeTypeDef,
	type SimulationTypeDef
} from '../../core/module/sdk.ts';

export const FIXTURE_ENV = { engineVersion: '0.0.1', irVersion: 1 } as const;

// Minimal fixture copy of the core.oscillator simulation so eval fixtures that
// use parameters and interactions run against the fixture registry too. The
// evals test also runs them against the real app registry.
const fixtureOscillatorParamsSchema = z.strictObject({
	k: z.number().positive().optional(),
	mass: z.number().positive().optional(),
	damping: z.number().nonnegative().optional(),
	x0: z.number().optional(),
	v0: z.number().optional()
});

interface FixtureOscillatorState extends Record<string, unknown> {
	x: number;
	v: number;
	t: number;
	k: number;
	mass: number;
	damping: number;
}

function fixtureNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function fixtureOscillator(state: FixtureOscillatorState) {
	return {
		x: fixtureNumber(state.x, 1),
		v: fixtureNumber(state.v, 0),
		t: fixtureNumber(state.t, 0),
		k: fixtureNumber(state.k, 4),
		mass: fixtureNumber(state.mass, 1),
		damping: fixtureNumber(state.damping, 0)
	};
}

const fixtureOscillatorSimulation = {
	id: 'core.oscillator',
	title: 'Spring oscillator',
	titleFa: 'نوسان‌گر فنر',
	summary: 'Mass-spring-damper oscillator with fixed-step semi-implicit Euler.',
	tags: ['simulation', 'oscillator', 'spring', 'physics'],
	paramsSchema: fixtureOscillatorParamsSchema as unknown as SimulationTypeDef<
		FixtureOscillatorState,
		Record<string, unknown>
	>['paramsSchema'],
	defaultDt: 1 / 120,
	create(params: Record<string, unknown>, _seed: number): FixtureOscillatorState {
		return {
			x: fixtureNumber(params.x0, 1),
			v: fixtureNumber(params.v0, 0),
			t: 0,
			k: Math.max(1e-6, fixtureNumber(params.k, 4)),
			mass: Math.max(1e-6, fixtureNumber(params.mass, 1)),
			damping: Math.max(0, fixtureNumber(params.damping, 0))
		};
	},
	step(
		state: FixtureOscillatorState,
		params: Record<string, unknown>,
		dt: number
	): FixtureOscillatorState {
		const current = fixtureOscillator(state);
		const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
		const k = Math.max(1e-6, fixtureNumber(params.k, 4));
		const mass = Math.max(1e-6, fixtureNumber(params.mass, 1));
		const damping = Math.max(0, fixtureNumber(params.damping, 0));
		const acceleration = (-k * current.x - damping * current.v) / mass;
		const v = current.v + acceleration * step;
		const x = current.x + v * step;
		if (!Number.isFinite(x) || !Number.isFinite(v)) return current;
		return { x, v, t: current.t + step, k, mass, damping };
	},
	outputs: [
		{ path: 'x', type: 'number', summary: 'Position along the spring axis.' },
		{ path: 'v', type: 'number', summary: 'Velocity along the spring axis.' },
		{ path: 't', type: 'number', summary: 'Simulated time in seconds.' },
		{ path: 'position', type: 'vec3', summary: 'State position [x, 0, 0].' },
		{ path: 'energy', type: 'number', summary: 'Total energy.' }
	],
	read(state: FixtureOscillatorState, path: string): number | [number, number, number] {
		const current = fixtureOscillator(state);
		switch (path) {
			case 'x':
				return current.x;
			case 'v':
				return current.v;
			case 't':
				return current.t;
			case 'position':
				return [current.x, 0, 0];
			case 'energy':
				return 0.5 * current.k * current.x * current.x + 0.5 * current.mass * current.v * current.v;
			default:
				return Number.NaN;
		}
	}
} as unknown as SimulationTypeDef<FixtureOscillatorState, Record<string, unknown>>;

const coreTextSchema = z.strictObject({
	text: LocalizedTextSchema,
	typography: z.record(z.string(), z.unknown()).optional(),
	box: z.record(z.string(), z.unknown()).optional()
});

const primitiveSphereSchema = z.strictObject({
	radius: z.number().positive().optional()
});

const primitiveArrowSchema = z.strictObject({
	from: BindableVec3Schema,
	to: BindableVec3Schema,
	thickness: z.number().positive().optional(),
	shaftRadius: z.number().positive().optional(),
	headRadius: z.number().positive().optional(),
	headLength: z.number().positive().optional()
});

/** Empty valid scene document used by evals and session tests. */
export function createBaseDocument(
	options: { defaultLocale?: string; title?: string; id?: string; revision?: number } = {}
): SceneDocument {
	const locale = options.defaultLocale ?? 'en';
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: options.id ?? '11111111-2222-4333-8444-555555555555',
		revision: options.revision ?? 1,
		defaultLocale: locale,
		meta: { title: options.title ?? 'AI eval scene' },
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [],
		simulations: [],
		animations: [],
		interactions: [],
		assets: []
	} as unknown as SceneDocument;
}

export function fixtureCoreModule() {
	return defineModule({
		manifest: {
			id: 'core',
			version: '1.0.0',
			title: 'Core',
			summary: 'Core scene nodes and basic primitives',
			dependencies: {},
			namespace: 'core'
		},
		nodes: [
			{
				id: 'core.group',
				title: 'Group',
				summary: 'Groups child nodes under one transform.',
				tags: ['group', 'container'],
				container: true,
				mvp: true,
				schema: z.strictObject({})
			},
			{
				id: 'core.text',
				title: 'Text',
				summary: 'Text label with typography and box layout.',
				tags: ['text', 'label'],
				mvp: true,
				schema: coreTextSchema
			},
			{
				id: 'primitive.sphere',
				title: 'Sphere',
				summary: 'Sphere primitive with an optional radius.',
				tags: ['sphere', 'shape', '3d'],
				animatable: [],
				mvp: true,
				schema: primitiveSphereSchema
			},
			{
				id: 'primitive.arrow',
				title: 'Arrow',
				summary: 'Arrow from a start point to an end point.',
				tags: ['arrow', 'vector', 'shape'],
				animatable: ['props.from', 'props.to'],
				mvp: true,
				schema: primitiveArrowSchema
			}
		],
		examples: [
			{
				id: 'text-basic',
				title: 'Basic text label',
				summary: 'One screen-space text node.',
				document: {
					...createBaseDocument({ title: 'Basic text label' }),
					nodes: [
						{
							id: 'title',
							type: 'core.text',
							space: 'screen',
							props: { text: 'Hello' }
						}
					]
				} as unknown as SceneDocument
			},
			{
				id: 'sphere-arrow',
				title: 'Sphere and arrow',
				summary: 'A sphere with an arrow pointing to it.',
				document: {
					...createBaseDocument({ title: 'Sphere and arrow' }),
					nodes: [
						{
							id: 'ball',
							type: 'primitive.sphere',
							props: { radius: 0.5 },
							material: { color: '#60a5fa' }
						},
						{
							id: 'pointer',
							type: 'primitive.arrow',
							props: { from: [0, 0, 0], to: [2, 0, 0] }
						}
					]
				} as unknown as SceneDocument
			}
		],
		simulations: [fixtureOscillatorSimulation],
		docs: {
			'core.group': '# Group\nContainer node. Children move with the group transform.',
			'core.text': '# Text\nProps: text (string or localized text), typography, box.',
			'primitive.sphere': '# Sphere\nProps: radius. Animatable paths: transform, material.color.',
			'primitive.arrow':
				'# Arrow\nProps: from, to, thickness. Animatable paths: props.from, props.to.',
			'core.oscillator':
				'# core.oscillator\nParams: k, mass, damping, x0, v0; values may be { "$expr": "..." } bindings. Outputs: x, v, t, position, energy.'
		}
	});
}

/** Minimal math vocabulary for math eval fixtures (mirrors the math module props used). */
export function fixtureMathModule() {
	return defineModule({
		manifest: {
			id: 'math',
			version: '0.1.0',
			title: 'Mathematics (fixture)',
			summary: 'Math nodes used by the AI eval fixtures',
			dependencies: { core: '^1.0.0' },
			namespace: 'math'
		},
		nodes: [
			{
				id: 'math.axes',
				title: 'Axes',
				summary: '2D coordinate axes with ticks and labels.',
				tags: ['math', 'axes'],
				schema: z.strictObject({
					span: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
					step: z.number().positive().optional(),
					labels: z.boolean().optional(),
					grid: z.boolean().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.unitCircle',
				title: 'Unit circle',
				summary: 'Circle with radius line, angle point and projections.',
				tags: ['math', 'trigonometry', 'circle'],
				animatable: ['props.radius', 'props.angle'],
				schema: z.strictObject({
					radius: z.number().positive().optional(),
					angle: z.number().optional(),
					showRadius: z.boolean().optional(),
					showProjections: z.boolean().optional(),
					showPoint: z.boolean().optional(),
					samples: z.number().int().min(8).max(512).optional(),
					color: z.string().optional(),
					pointColor: z.string().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.angleArc',
				title: 'Angle arc',
				summary: 'Arc from one angle to another around a vertex.',
				tags: ['math', 'angle', 'arc'],
				animatable: ['props.at', 'props.radius', 'props.from', 'props.to'],
				schema: z.strictObject({
					at: Vec3Schema.optional(),
					radius: z.number().positive().optional(),
					from: z.number().optional(),
					to: z.number().optional(),
					samples: z.number().int().min(2).max(2048).optional(),
					showRays: z.boolean().optional(),
					color: z.string().optional(),
					lineWidth: z.number().positive().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.polarCurve',
				title: 'Polar curve',
				summary: 'Plots r(theta) in the XY plane.',
				tags: ['math', 'curve', 'polar'],
				schema: z.strictObject({
					r: z.string().min(1),
					range: z.tuple([z.number(), z.number()]).optional(),
					samples: z.number().int().min(2).max(2048).optional(),
					closed: z.boolean().optional(),
					jumpThreshold: z.number().positive().optional(),
					color: z.string().optional(),
					lineWidth: z.number().positive().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.vectorField',
				title: 'Vector field',
				summary: 'Grid of arrows for a 2D vector field.',
				tags: ['math', 'vector', 'field'],
				schema: z.strictObject({
					fx: z.string().min(1),
					fy: z.string().min(1),
					domain: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
					nx: z.number().int().min(1).max(24).optional(),
					ny: z.number().int().min(1).max(24).optional(),
					scale: z.number().optional(),
					normalize: z.boolean().optional(),
					color: z.string().optional(),
					shaftRadius: z.number().positive().optional(),
					headRadius: z.number().positive().optional(),
					headLength: z.number().positive().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.vector',
				title: 'Vector',
				summary: 'Arrow from start to end with an optional label.',
				tags: ['math', 'vector'],
				animatable: ['props.start', 'props.end', 'props.labelOffset'],
				schema: z.strictObject({
					start: BindableVec3Schema.optional(),
					end: BindableVec3Schema,
					label: LocalizedTextSchema.optional(),
					labelOffset: BindableVec3Schema.optional(),
					labelSize: z.number().positive().optional(),
					shaftRadius: z.number().positive().optional(),
					headRadius: z.number().positive().optional(),
					headLength: z.number().positive().optional(),
					flat: z.boolean().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.projection',
				title: 'Projection',
				summary: 'Projection of a vector onto another vector with a drop line and mark.',
				tags: ['math', 'vector', 'projection'],
				animatable: ['props.vector', 'props.onto', 'props.color'],
				schema: z.strictObject({
					vector: BindableVec3Schema,
					onto: BindableVec3Schema,
					color: z.string().optional(),
					showDrop: z.boolean().optional(),
					markSize: z.number().positive().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.functionGraph',
				title: 'Function graph',
				summary: 'Plots y = f(x) over a domain.',
				tags: ['math', 'function', 'graph'],
				animatable: ['props.of', 'props.domain', 'props.samples', 'props.color'],
				schema: z.strictObject({
					of: z.string().min(1),
					domain: z.tuple([BindableNumberSchema, BindableNumberSchema]).optional(),
					samples: z.number().int().min(2).max(2048).optional(),
					color: z.string().optional(),
					lineWidth: z.number().positive().optional(),
					jumpThreshold: z.number().positive().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.tangent',
				title: 'Tangent line',
				summary: 'Tangent line and point at x = at.',
				tags: ['math', 'tangent', 'derivative'],
				animatable: ['props.of', 'props.at', 'props.derivative', 'props.length'],
				schema: z.strictObject({
					of: z.string().min(1),
					at: BindableNumberSchema.optional(),
					derivative: z.string().min(1).optional(),
					length: BindableNumberSchema.optional(),
					h: z.number().positive().optional(),
					pointRadius: z.number().positive().optional(),
					lineColor: z.string().optional(),
					pointColor: z.string().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.matrix',
				title: 'Matrix',
				summary: 'Grid of numbers with brackets.',
				tags: ['math', 'matrix'],
				animatable: ['props.values'],
				schema: z.strictObject({
					values: z.array(z.array(z.number()).min(1)).min(1).max(8),
					decimals: z.number().int().min(0).max(6).optional(),
					cellWidth: z.number().positive().optional(),
					cellHeight: z.number().positive().optional(),
					fontSize: z.number().positive().optional(),
					bracketWidth: z.number().positive().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'math.linearTransform',
				title: 'Linear transform',
				summary: 'Warped grid, basis vectors and tracked points for a 2x2 matrix.',
				tags: ['math', 'linear-algebra', 'transform'],
				animatable: ['props.matrix', 'props.range', 'props.points'],
				schema: z.strictObject({
					matrix: z.tuple([BindableNumberSchema, BindableNumberSchema, BindableNumberSchema, BindableNumberSchema]).optional(),
					range: BindableNumberSchema.optional(),
					step: z.number().positive().optional(),
					showGrid: z.boolean().optional(),
					showBasis: z.boolean().optional(),
					points: z.array(z.tuple([z.number(), z.number()])).max(64).optional(),
					gridColor: z.string().optional(),
					xColor: z.string().optional(),
					yColor: z.string().optional(),
					pointRadius: z.number().positive().optional(),
					pointColor: z.string().optional()
				}) as unknown as NodeTypeDef['schema']
			}
		],
		docs: {
			'math.axes': '# math.axes\nProps: span, step, labels, grid.',
			'math.unitCircle': '# math.unitCircle\nProps: radius, angle, showRadius, showProjections, showPoint, samples.',
			'math.angleArc': '# math.angleArc\nProps: at, radius, from, to, samples, showRays.',
			'math.polarCurve': '# math.polarCurve\nProps: r, range, samples, closed.',
			'math.vectorField': '# math.vectorField\nProps: fx, fy, domain, nx, ny, scale, normalize.',
			'math.vector': '# math.vector\nProps: start, end, label, labelOffset, flat.',
			'math.projection': '# math.projection\nProps: vector, onto, color, showDrop, markSize.',
			'math.functionGraph': '# math.functionGraph\nProps: of, domain, samples, color, lineWidth, jumpThreshold.',
			'math.tangent': '# math.tangent\nProps: of, at, derivative, length, pointRadius.',
			'math.matrix': '# math.matrix\nProps: values, decimals, cellWidth, cellHeight, fontSize.',
			'math.linearTransform': '# math.linearTransform\nProps: matrix, range, step, showGrid, showBasis, points.'
		}
	});
}

// Minimal fixture copy of the physics.pendulum simulation and the physics nodes
// used by the physics eval fixtures (PHYS-002, PHYS-003).
interface FixturePendulumState extends Record<string, unknown> {
	theta: number;
	omega: number;
	t: number;
	length: number;
	gravity: number;
	damping: number;
}

const fixturePendulumParamsSchema = z.strictObject({
	length: z.number().positive().optional(),
	gravity: z.number().positive().optional(),
	damping: z.number().nonnegative().optional(),
	theta0: z.number().optional(),
	omega0: z.number().optional()
});

function fixturePendulum(state: FixturePendulumState) {
	return {
		theta: fixtureNumber(state.theta, 0.9),
		omega: fixtureNumber(state.omega, 0),
		t: fixtureNumber(state.t, 0),
		length: Math.max(1e-6, fixtureNumber(state.length, 2)),
		gravity: Math.max(1e-6, fixtureNumber(state.gravity, 9.8)),
		damping: Math.max(0, fixtureNumber(state.damping, 0))
	};
}

const fixturePendulumSimulation = {
	id: 'physics.pendulum',
	title: 'Pendulum',
	titleFa: 'آونگ',
	summary: 'Nonlinear pendulum with fixed-step semi-implicit Euler.',
	tags: ['simulation', 'pendulum', 'physics'],
	paramsSchema: fixturePendulumParamsSchema as unknown as SimulationTypeDef<
		FixturePendulumState,
		Record<string, unknown>
	>['paramsSchema'],
	defaultDt: 1 / 120,
	create(params: Record<string, unknown>, _seed: number): FixturePendulumState {
		return {
			theta: fixtureNumber(params.theta0, 0.9),
			omega: fixtureNumber(params.omega0, 0),
			t: 0,
			length: Math.max(1e-6, fixtureNumber(params.length, 2)),
			gravity: Math.max(1e-6, fixtureNumber(params.gravity, 9.8)),
			damping: Math.max(0, fixtureNumber(params.damping, 0))
		};
	},
	step(
		state: FixturePendulumState,
		_params: Record<string, unknown>,
		dt: number
	): FixturePendulumState {
		const current = fixturePendulum(state);
		const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
		const acceleration =
			-(current.gravity / current.length) * Math.sin(current.theta) - current.damping * current.omega;
		const omega = current.omega + acceleration * step;
		const theta = current.theta + omega * step;
		if (!Number.isFinite(theta) || !Number.isFinite(omega)) return current;
		return { ...current, theta, omega, t: current.t + step };
	},
	outputs: [
		{ path: 'theta', type: 'number', summary: 'Angle from the downward vertical in radians.' },
		{ path: 'omega', type: 'number', summary: 'Angular velocity.' },
		{ path: 't', type: 'number', summary: 'Simulated time in seconds.' },
		{ path: 'position', type: 'vec3', summary: 'Bob position relative to the pivot.' },
		{ path: 'energy', type: 'number', summary: 'Total mechanical energy per unit mass.' }
	],
	read(state: FixturePendulumState, path: string): number | [number, number, number] {
		const current = fixturePendulum(state);
		switch (path) {
			case 'theta':
				return current.theta;
			case 'omega':
				return current.omega;
			case 't':
				return current.t;
			case 'position':
				return [current.length * Math.sin(current.theta), -current.length * Math.cos(current.theta), 0];
			case 'energy':
				return 0.5 * current.length * current.length * current.omega * current.omega +
					current.gravity * current.length * (1 - Math.cos(current.theta));
			default:
				return Number.NaN;
		}
	}
} as unknown as SimulationTypeDef<FixturePendulumState, Record<string, unknown>>;

/** Minimal physics vocabulary for physics eval fixtures. */
export function fixturePhysicsModule() {
	return defineModule({
		manifest: {
			id: 'physics',
			version: '0.1.0',
			title: 'Physics (fixture)',
			summary: 'Physics nodes used by the AI eval fixtures',
			dependencies: { core: '^1.0.0' },
			namespace: 'physics'
		},
		nodes: [
			{
				id: 'physics.wave',
				title: 'Wave',
				summary: 'Traveling sine wave in the XY plane.',
				tags: ['physics', 'wave'],
				animatable: ['props.amplitude', 'props.wavelength', 'props.frequency', 'props.phase'],
				schema: z.strictObject({
					amplitude: BindableNumberSchema.optional(),
					wavelength: BindableNumberSchema.optional(),
					frequency: BindableNumberSchema.optional(),
					phase: BindableNumberSchema.optional(),
					domain: z.tuple([BindableNumberSchema, BindableNumberSchema]).optional(),
					samples: z.number().int().min(2).max(2048).optional(),
					color: z.string().optional(),
					lineWidth: z.number().positive().optional()
				}) as unknown as NodeTypeDef['schema']
			},
			{
				id: 'physics.pendulumView',
				title: 'Pendulum view',
				summary: 'Rod and bob driven by a physics.pendulum simulation.',
				tags: ['physics', 'pendulum', 'simulation'],
				schema: z.strictObject({
					simulation: z.string().min(1).optional(),
					pivot: BindableVec3Schema.optional(),
					length: BindableNumberSchema.optional(),
					bobRadius: z.number().positive().optional(),
					rod: z.boolean().optional(),
					rodColor: z.string().optional(),
					bobColor: z.string().optional()
				}) as unknown as NodeTypeDef['schema']
			}
		],
		simulations: [fixturePendulumSimulation],
		docs: {
			'physics.wave':
				'# physics.wave\nProps: amplitude, wavelength, frequency, phase, domain, samples, color, lineWidth. Traveling wave y = A sin(2*pi*(x/wavelength - frequency*t) + phase).',
			'physics.pendulumView':
				'# physics.pendulumView\nProps: simulation (default pendulum), pivot, length, bobRadius, rod, rodColor, bobColor. Rod, bob and pivot from the simulation theta output.',
			'physics.pendulum':
				'# physics.pendulum\nParams: length, gravity, damping, theta0, omega0. Outputs: theta, omega, t, position, energy.'
		}
	});
}

export function createFixtureRegistry(): ModuleRegistry {
	return createRegistry([fixtureCoreModule()], FIXTURE_ENV);
}

/** Fixture registry with the core and fixture math modules (for math fixtures). */
export function createMathFixtureRegistry(): ModuleRegistry {
	return createRegistry([fixtureCoreModule(), fixtureMathModule()], FIXTURE_ENV);
}

/** Fixture registry with the core and fixture physics modules (for physics fixtures). */
export function createPhysicsFixtureRegistry(): ModuleRegistry {
	return createRegistry([fixtureCoreModule(), fixturePhysicsModule()], FIXTURE_ENV);
}
