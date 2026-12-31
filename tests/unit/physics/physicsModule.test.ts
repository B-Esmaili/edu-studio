// Phase 11 physics module tests (PHYS-001..PHYS-004, M9): evaluator nodes,
// expression functions, simulations (spring, pendulum, collisions), simulation
// views, docs, examples and determinism with seeking and parameter changes.

import { describe, expect, it } from 'vitest';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import {
	createAppRegistry,
	createPendulumDocument,
	createSpringDocument,
	createWaveDocument
} from '../../../src/lib/modules/index.ts';
import {
	physicsModule,
	physicsNodes,
	physicsExamples,
	physicsFunctions,
	physicsSimulations
} from '../../../src/lib/modules/physics/index.ts';
import { compileExpression, evaluateExpression } from '../../../src/lib/core/expr/index.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

const REGISTRY = createAppRegistry();

const MODULES = [
	{ id: 'core', range: '^1.0.0' },
	{ id: 'math', range: '^0.1.0' },
	{ id: 'physics', range: '^0.1.0' }
];

function scene(overrides: Record<string, unknown>): SceneDocument {
	const base = createDemoDocument() as unknown as Record<string, unknown>;
	const baseSettings = (base.settings ?? {}) as Record<string, unknown>;
	return {
		...base,
		modules: MODULES,
		nodes: [],
		animations: [],
		simulations: [],
		timelineGroups: [],
		definitions: {},
		...overrides,
		settings: { ...baseSettings, ...((overrides.settings ?? {}) as Record<string, unknown>) }
	} as unknown as SceneDocument;
}

function runtimeFor(overrides: Record<string, unknown>) {
	return createSceneRuntime(scene(overrides), { registry: REGISTRY });
}

function itemOf(
	items: ReturnType<ReturnType<typeof runtimeFor>['evaluate']>['items'],
	key: string
) {
	const item = items.find((entry) => entry.key === key);
	if (!item) throw new Error(`Missing item ${key}`);
	return item;
}

function geometryParamsOf(item: ReturnType<typeof itemOf>): Record<string, any> {
	return ((item.geometry as { params?: Record<string, any> } | undefined)?.params ?? {}) as Record<string, any>;
}

function worldPosition(item: ReturnType<typeof itemOf>): [number, number, number] {
	return [item.world[12]!, item.world[13]!, item.world[14]!];
}

function evalExpr(source: string, vars: Record<string, number> = {}) {
	const functionLookup = (name: string) => REGISTRY.getExpressionFunction(name);
	const compiled = compileExpression(source, {
		functionLookup,
		...(Object.keys(vars).length > 0 ? { variables: { x: 'number' } } : {})
	});
	expect(compiled.issues).toEqual([]);
	expect(compiled.ast).not.toBeNull();
	return evaluateExpression(compiled.ast!, { vars, functionLookup });
}

function simOutputs(
	rt: ReturnType<typeof runtimeFor>,
	time: number,
	simId: string,
	params?: Record<string, unknown>
): Record<string, unknown> {
	const frame = rt.evaluate(time, params);
	const snapshot = (frame.sim as Record<string, { outputs?: Record<string, unknown> } | undefined>)[simId];
	if (!snapshot?.outputs) throw new Error(`Missing simulation ${simId}`);
	return snapshot.outputs;
}

describe('physics module registration (PHYS-002/PHYS-003)', () => {
	it('registers nodes, simulations, functions, examples and docs through the app registry', () => {
		const module = physicsModule();
		expect(module.manifest).toMatchObject({
			id: 'physics',
			version: '0.1.0',
			namespace: 'physics',
			dependencies: { core: '^1.0.0' }
		});
		expect(physicsNodes.map((node) => node.id)).toEqual([
			'physics.kinematics',
			'physics.forces',
			'physics.wave',
			'physics.optics',
			'physics.field',
			'physics.pendulumView',
			'physics.springView',
			'physics.collisionView'
		]);
		expect(physicsSimulations.map((sim) => sim.id)).toEqual([
			'physics.spring',
			'physics.pendulum',
			'physics.collisions'
		]);
		expect(physicsFunctions.map((fn) => fn.name)).toEqual([
			'weight',
			'kinetic',
			'springPotential',
			'gravitationalPotential',
			'friction',
			'snell',
			'speed',
			'springPeriod',
			'pendulumPeriod'
		]);
		expect(physicsExamples.map((example) => example.id)).toEqual([
			'kinematics-demo',
			'forces-demo',
			'wave-demo',
			'lens-demo',
			'field-demo',
			'spring-demo',
			'pendulum-demo',
			'collision-demo'
		]);
		for (const id of [
			'physics.kinematics',
			'physics.spring',
			'physics.pendulumView',
			'physics.collisions',
			'physics.snell'
		]) {
			expect(REGISTRY.describe(id), id).toBeDefined();
			expect(REGISTRY.describe(id)?.docs?.startsWith('# '), id).toBe(true);
		}
		expect(REGISTRY.getSimulationType('physics.pendulum')).toBeDefined();
		expect(REGISTRY.getExpressionFunction('physics.weight')).toBeDefined();
	});
});

describe('kinematics, forces, waves, optics and fields (PHYS-002)', () => {
	it('evaluates constant-acceleration kinematics with velocity and acceleration arrows', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'm',
					type: 'physics.kinematics',
					props: {
						x0: 1,
						v0: 2,
						a: 3,
						radius: 0.2,
						showVelocity: true,
						showAcceleration: true,
						arrowScale: 0.5
					}
				}
			]
		});
		const at0 = rt.evaluate(0);
		expect(worldPosition(itemOf(at0.items, 'm/body'))[0]).toBeCloseTo(1, 6);
		const vel0 = geometryParamsOf(itemOf(at0.items, 'm/velocity'));
		expect(vel0.from).toEqual([1, 0, 0]);
		expect(vel0.to[0]).toBeCloseTo(2, 6);
		expect(geometryParamsOf(itemOf(at0.items, 'm/acceleration')).to[0]).toBeCloseTo(2.5, 6);

		const at2 = rt.evaluate(2);
		// x = 1 + 2*2 + 0.5*3*4 = 11; v = 2 + 3*2 = 8.
		expect(worldPosition(itemOf(at2.items, 'm/body'))[0]).toBeCloseTo(11, 6);
		expect(geometryParamsOf(itemOf(at2.items, 'm/velocity')).to[0]).toBeCloseTo(11 + 8 * 0.5, 6);

		// Props are bindable: a keys animation on props.v0 moves the body earlier.
		const animated = runtimeFor({
			nodes: [
				{ id: 'm', type: 'physics.kinematics', props: { x0: 0, v0: 0, a: 0, showVelocity: false } }
			],
			animations: [
				{
					id: 'speed-up',
					target: 'm',
					kind: 'keys',
					property: 'props.v0',
					keys: [
						{ at: 0, to: 0 },
						{ at: 1, to: 4 }
					],
					start: 0,
					duration: 2
				}
			]
		});
		// At t = 1 s the track is halfway: v0 = 2, so x = v0 * t = 2.
		const animatedAt1 = animated.evaluate(1);
		expect(animatedAt1.items.map((item) => item.key)).toEqual(['m/body']);
		expect(worldPosition(itemOf(animatedAt1.items, 'm/body'))[0]).toBeCloseTo(2, 5);
		// At t = 2 s v0 = 4, so x = 4 * 2 = 8.
		expect(worldPosition(itemOf(animated.evaluate(2).items, 'm/body'))[0]).toBeCloseTo(8, 5);
	});

	it('draws one arrow per force in a free-body diagram and skips zero forces', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'fb',
					type: 'physics.forces',
					props: {
						at: [1, 2, 0],
						forces: [
							{ vector: [0, -10, 0], color: '#f87171' },
							{ vector: [4, 0, 0] },
							{ vector: [0, 0, 0] },
							{ vector: [0, 10, 0], color: '#34d399' }
						],
						scale: 0.2,
						bodyRadius: 0.25,
						color: '#60a5fa'
					}
				}
			]
		});
		const state = rt.evaluate(0);
		const keys = state.items.map((item) => item.key);
		expect(keys).toEqual(expect.arrayContaining(['fb/body', 'fb/force-0', 'fb/force-1', 'fb/force-3']));
		expect(keys).not.toContain('fb/force-2');
		expect(worldPosition(itemOf(state.items, 'fb/body'))).toEqual([1, 2, 0]);
		const weight = geometryParamsOf(itemOf(state.items, 'fb/force-0'));
		expect(weight.from).toEqual([1, 2, 0]);
		expect(weight.to).toEqual([1, 0, 0]);
		expect(itemOf(state.items, 'fb/force-0').material.color).toBe('#f87171');
		expect(itemOf(state.items, 'fb/force-1').material.color).toBe('#60a5fa');
	});

	it('evaluates the closed-form wave y = A sin(kx - omega t + phi)', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'w',
					type: 'physics.wave',
					props: {
						amplitude: 2,
						wavelength: 2,
						frequency: 0.5,
						phase: 0,
						domain: [0, 1],
						samples: 5,
						lineWidth: 3
					}
				}
			]
		});
		const at0 = rt.evaluate(0);
		const points0 = geometryParamsOf(itemOf(at0.items, 'w/wave-0')).points as number[][];
		expect(points0).toHaveLength(5);
		expect(points0[2]![0]).toBeCloseTo(0.5, 6);
		expect(points0[2]![1]).toBeCloseTo(2, 6);
		expect(points0[1]![1]).toBeCloseTo(2 * Math.SQRT1_2, 6);
		expect(itemOf(at0.items, 'w/wave-0').material?.line?.width).toBe(3);

		// At t = 1 s a half period has passed: the crest at x = 0.5 becomes a trough.
		const at1 = rt.evaluate(1);
		const points1 = geometryParamsOf(itemOf(at1.items, 'w/wave-0')).points as number[][];
		expect(points1[2]![1]).toBeCloseTo(-2, 6);

		// Animated amplitude follows a keys track.
		const animated = runtimeFor({
			nodes: [
				{
					id: 'w',
					type: 'physics.wave',
					props: { amplitude: 1, wavelength: 2, frequency: 0, domain: [0, 1], samples: 5 }
				}
			],
			animations: [
				{
					id: 'grow',
					target: 'w',
					kind: 'keys',
					property: 'props.amplitude',
					keys: [
						{ at: 0, to: 0 },
						{ at: 1, to: 1.5 }
					],
					start: 0,
					duration: 2
				}
			]
		});
		const grown = geometryParamsOf(itemOf(animated.evaluate(1.5).items, 'w/wave-0')).points as number[][];
		// Keys at t = 1.5 s of a 2 s track: progress 0.75 -> amplitude 1.125.
		expect(grown[2]![1]).toBeCloseTo(1.125, 5);

		// Invalid domain gives no items.
		const empty = runtimeFor({
			nodes: [{ id: 'w', type: 'physics.wave', props: { domain: [2, 2] } }]
		});
		expect(empty.evaluate(0).items).toEqual([]);
	});

	it('builds thin-lens images and principal rays for real and virtual images', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'lens',
					type: 'physics.optics',
					props: {
						focalLength: 2,
						objectDistance: 4,
						objectHeight: 1.2,
						lensHeight: 3,
						axisWidth: 6
					}
				}
			]
		});
		const state = rt.evaluate(0);
		const keys = state.items.map((item) => item.key);
		expect(keys).toEqual(
			expect.arrayContaining([
				'lens/axis',
				'lens/lens',
				'lens/object',
				'lens/image',
				'lens/ray-parallel',
				'lens/ray-center',
				'lens/ray-focus'
			])
		);
		// 1/f = 1/do + 1/di -> di = 4, m = -di/do = -1 -> hi = -1.2 (real, inverted).
		expect(geometryParamsOf(itemOf(state.items, 'lens/object')).to).toEqual([-4, 1.2, 0]);
		const image = geometryParamsOf(itemOf(state.items, 'lens/image'));
		expect(image.from).toEqual([4, 0, 0]);
		expect(image.to[0]).toBeCloseTo(4, 6);
		expect(image.to[1]).toBeCloseTo(-1.2, 6);
		const parallel = geometryParamsOf(itemOf(state.items, 'lens/ray-parallel')).points as number[][];
		expect(parallel[2]).toEqual([6, 1.2 * (1 - 6 / 2), 0]);
		const focusRay = geometryParamsOf(itemOf(state.items, 'lens/ray-focus')).points as number[][];
		expect(focusRay[1]![1]).toBeCloseTo(-1.2, 6);
		expect(focusRay[2]).toEqual([6, focusRay[1]![1], 0]);

		// Object inside the focal length: virtual, upright image on the object side.
		const virtual = runtimeFor({
			nodes: [
				{
					id: 'lens',
					type: 'physics.optics',
					props: { focalLength: 2, objectDistance: 1, objectHeight: 1, axisWidth: 6 }
				}
			]
		});
		const virtualState = virtual.evaluate(0);
		const virtualImage = geometryParamsOf(itemOf(virtualState.items, 'lens/image'));
		expect(virtualImage.from[0]).toBeCloseTo(-2, 6);
		expect(virtualImage.to[1]).toBeCloseTo(2, 6);
		expect(virtualState.items.some((item) => item.key === 'lens/ray-focus')).toBe(false);

		// showRays false keeps only the axis, lens, object and image.
		const noRays = runtimeFor({
			nodes: [
				{
					id: 'lens',
					type: 'physics.optics',
					props: { focalLength: 2, objectDistance: 4, showRays: false }
				}
			]
		});
		expect(noRays.evaluate(0).items.map((item) => item.key).sort()).toEqual([
			'lens/axis',
			'lens/image',
			'lens/lens',
			'lens/object'
		]);

		// Keys on props.objectDistance move the image.
		const animated = runtimeFor({
			nodes: [
				{
					id: 'lens',
					type: 'physics.optics',
					props: { focalLength: 2, objectDistance: 4, objectHeight: 1.2, showRays: false }
				}
			],
			animations: [
				{
					id: 'slide',
					target: 'lens',
					kind: 'keys',
					property: 'props.objectDistance',
					keys: [
						{ at: 0, to: 4 },
						{ at: 1, to: 3 }
					],
					start: 0,
					duration: 2
				}
			]
		});
		const imageAt2 = geometryParamsOf(itemOf(animated.evaluate(2).items, 'lens/image'));
		// do = 3, f = 2 -> di = 6.
		expect(imageAt2.from[0]).toBeCloseTo(6, 5);
	});

	it('superposes electric, gravitational and magnetic fields on a grid', () => {
		const electric = runtimeFor({
			nodes: [
				{
					id: 'f',
					type: 'physics.field',
					props: {
						kind: 'electric',
						sources: [
							{ at: [-1, 0], strength: 1 },
							{ at: [1, 0], strength: -1 }
						],
						domain: [-2, 2, -2, 2],
						nx: 1,
						ny: 1,
						scale: 0.1
					}
				}
			]
		});
		// At the center both charges point toward +x with magnitude 1 each.
		const arrow = geometryParamsOf(itemOf(electric.evaluate(0).items, 'f/arrow-0-0'));
		expect(arrow.from).toEqual([0, 0, 0]);
		expect(arrow.to[0]).toBeCloseTo(0.2, 6);
		expect(arrow.to[1]).toBeCloseTo(0, 6);

		const gravity = runtimeFor({
			nodes: [
				{
					id: 'f',
					type: 'physics.field',
					props: {
						kind: 'gravity',
						sources: [{ at: [0, 0], strength: 2 }],
						domain: [0.5, 1.5, -0.5, 0.5],
						nx: 1,
						ny: 1,
						scale: 0.1
					}
				}
			]
		});
		const toward = geometryParamsOf(itemOf(gravity.evaluate(0).items, 'f/arrow-0-0'));
		expect(toward.from).toEqual([1, 0, 0]);
		expect(toward.to[0]).toBeCloseTo(0.8, 6);
		expect(toward.to[1]).toBeCloseTo(0, 6);

		const magnetic = runtimeFor({
			nodes: [
				{
					id: 'f',
					type: 'physics.field',
					props: {
						kind: 'magnetic',
						sources: [{ at: [0, 0], strength: 1 }],
						domain: [0, 2, 0, 2],
						nx: 1,
						ny: 1,
						scale: 0.3
					}
				}
			]
		});
		const b = geometryParamsOf(itemOf(magnetic.evaluate(0).items, 'f/arrow-0-0'));
		const dx = b.to[0] - b.from[0];
		const dy = b.to[1] - b.from[1];
		expect(Math.hypot(dx, dy)).toBeCloseTo(0.3, 6);
		// B is perpendicular to the radius (1, 1): dx + dy = 0.
		expect(dx + dy).toBeCloseTo(0, 6);
		expect(dy).toBeGreaterThan(0);

		// Cells near a source are skipped; no sources means no items.
		const near = runtimeFor({
			nodes: [
				{
					id: 'f',
					type: 'physics.field',
					props: { sources: [{ at: [0, 0], strength: 1 }], domain: [-0.1, 0.1, -0.1, 0.1], nx: 1, ny: 1 }
				}
			]
		});
		expect(near.evaluate(0).items).toEqual([]);
		const none = runtimeFor({ nodes: [{ id: 'f', type: 'physics.field', props: {} }] });
		expect(none.evaluate(0).items).toEqual([]);
	});
});

describe('physics simulations (PHYS-003)', () => {
	it('steps the spring oscillator deterministically with the documented outputs', () => {
		const document = scene({
			simulations: [
				{
					id: 's',
					type: 'physics.spring',
					params: { k: 16, mass: 1, damping: 0, x0: 1, v0: 0 },
					dt: 1 / 120,
					checkpointEvery: 10,
					maxSteps: 1200
				}
			]
		});
		const rt = createSceneRuntime(document, { registry: REGISTRY });
		const at0 = simOutputs(rt, 0, 's');
		expect(at0.x).toBeCloseTo(1, 10);
		expect(at0.v).toBe(0);
		expect(at0.period).toBeCloseTo(Math.PI / 2, 6);
		expect(at0.potential).toBeCloseTo(8, 6);
		expect(at0.kinetic).toBe(0);
		expect(at0.energy).toBeCloseTo(8, 6);

		const at1 = simOutputs(rt, 1, 's');
		const energy = at1.energy as number;
		// Semi-implicit Euler keeps the energy within a small tolerance.
		expect(Math.abs(energy - 8) / 8).toBeLessThan(0.02);
		expect(at1.force).toBeCloseTo(-16 * (at1.x as number), 6);
		expect(at1.position).toEqual([at1.x, 0, 0]);
		expect(at1.velocity).toEqual([at1.v, 0, 0]);

		// Repeat and seek give the same state; a second runtime matches.
		const again = simOutputs(rt, 1, 's');
		expect(again.x).toBe(at1.x);
		expect(simOutputs(rt, 0.5, 's').x).toBe(
			simOutputs(createSceneRuntime(document, { registry: REGISTRY }), 0.5, 's').x
		);

		// Damping drains the energy.
		const damped = scene({
			simulations: [
				{
					id: 's',
					type: 'physics.spring',
					params: { k: 16, mass: 1, damping: 1.2, x0: 1, v0: 0 },
					dt: 1 / 60
				}
			]
		});
		const dampedRt = createSceneRuntime(damped, { registry: REGISTRY });
		expect(simOutputs(dampedRt, 3, 's').energy as number).toBeLessThan(1);
	});

	it('steps the nonlinear pendulum and drives the pendulum view', () => {
		const document = scene({
			nodes: [
				{
					id: 'view',
					type: 'physics.pendulumView',
					props: { simulation: 'pendulum', pivot: [0, 2.4, 0], length: 2, bobRadius: 0.2 }
				}
			],
			simulations: [
				{
					id: 'pendulum',
					type: 'physics.pendulum',
					params: { length: 2, gravity: 9.8, damping: 0, theta0: 1, omega0: 0 },
					dt: 1 / 240,
					checkpointEvery: 120,
					maxSteps: 24000
				}
			]
		});
		const rt = createSceneRuntime(document, { registry: REGISTRY });
		const at0 = simOutputs(rt, 0, 'pendulum');
		expect(at0.theta).toBeCloseTo(1, 10);
		expect(at0.period).toBeCloseTo(2 * Math.PI * Math.sqrt(2 / 9.8), 6);
		const start = rt.evaluate(0);
		const startBob = worldPosition(itemOf(start.items, 'view/bob'));
		expect(startBob[0]).toBeCloseTo(2 * Math.sin(1), 5);
		expect(startBob[1]).toBeCloseTo(2.4 - 2 * Math.cos(1), 5);
		expect(start.items.some((item) => item.key === 'view/rod')).toBe(true);
		expect(start.items.some((item) => item.key === 'view/pivot')).toBe(true);

		const at1 = simOutputs(rt, 1, 'pendulum');
		const theta = at1.theta as number;
		expect(theta).not.toBeCloseTo(1, 3);
		const frame1 = rt.evaluate(1);
		const bob1 = worldPosition(itemOf(frame1.items, 'view/bob'));
		expect(bob1[0]).toBeCloseTo(2 * Math.sin(theta), 5);
		expect(bob1[1]).toBeCloseTo(2.4 - 2 * Math.cos(theta), 5);

		// Energy stays nearly constant without damping and the motion is repeatable.
		expect(Math.abs((at1.energy as number) - (at0.energy as number)) / (at0.energy as number)).toBeLessThan(0.01);
		expect(simOutputs(rt, 1, 'pendulum').theta).toBe(at1.theta);
		expect(simOutputs(rt, 2, 'pendulum').theta).toBe(
			simOutputs(createSceneRuntime(document, { registry: REGISTRY }), 2, 'pendulum').theta
		);

		// Damping lowers the energy.
		const damped = scene({
			simulations: [
				{
					id: 'pendulum',
					type: 'physics.pendulum',
					params: { length: 2, gravity: 9.8, damping: 0.8, theta0: 1 },
					dt: 1 / 120
				}
			]
		});
		const dampedRt = createSceneRuntime(damped, { registry: REGISTRY });
		expect(simOutputs(dampedRt, 2, 'pendulum').energy as number).toBeLessThan(
			(simOutputs(dampedRt, 0, 'pendulum').energy as number) * 0.6
		);

		// Missing simulation falls back to the rest pose; theta0 can bind to a parameter.
		const rest = runtimeFor({
			nodes: [{ id: 'view', type: 'physics.pendulumView', props: { pivot: [0, 2, 0], length: 2 } }]
		});
		const restBob = worldPosition(itemOf(rest.evaluate(0).items, 'view/bob'));
		expect(restBob[0]).toBeCloseTo(0, 6);
		expect(restBob[1]).toBeCloseTo(0, 6);

		const bound = scene({
			parameters: [
				{
					id: 'angle',
					type: 'number',
					label: { localized: { en: { text: 'Angle' }, fa: { text: 'زاویه' } } },
					default: 1,
					min: 0,
					max: 2,
					step: 0.1
				}
			],
			simulations: [
				{
					id: 'pendulum',
					type: 'physics.pendulum',
					params: { theta0: { $expr: 'parameter.angle' } },
					dt: 1 / 120
				}
			]
		});
		const boundRt = createSceneRuntime(bound, { registry: REGISTRY });
		expect(simOutputs(boundRt, 0, 'pendulum', { angle: 0.5 }).theta).toBeCloseTo(0.5, 6);
		expect(simOutputs(boundRt, 1, 'pendulum', { angle: 0.5 }).theta).not.toBe(
			simOutputs(boundRt, 1, 'pendulum').theta
		);
	});

	it('collides two bodies on a line and conserves momentum', () => {
		const document = scene({
			nodes: [
				{
					id: 'bodies',
					type: 'physics.collisionView',
					props: { simulation: 'collide', bodyRadius: 0.3 }
				}
			],
			simulations: [
				{
					id: 'collide',
					type: 'physics.collisions',
					params: { m1: 1, m2: 2, u1: 2, u2: -1, x1: -1, x2: 1, radius: 0.5, restitution: 1 },
					dt: 1 / 120,
					checkpointEvery: 30,
					maxSteps: 1200
				}
			]
		});
		const rt = createSceneRuntime(document, { registry: REGISTRY });
		const before = simOutputs(rt, 0, 'collide');
		expect(before.momentum).toBeCloseTo(0, 10);
		expect(before.kinetic).toBeCloseTo(3, 10);
		expect(before.collisions).toBe(0);

		const after = simOutputs(rt, 1, 'collide');
		expect(after.collisions as number).toBeGreaterThanOrEqual(1);
		expect(after.momentum as number).toBeCloseTo(0, 6);
		expect(after.kinetic as number).toBeCloseTo(3, 1);
		// Elastic head-on collision: v1 = -2, v2 = 1 after contact.
		expect(after.v1 as number).toBeCloseTo(-2, 1);
		expect(after.v2 as number).toBeCloseTo(1, 1);
		expect(after.position1).toEqual([after.x1, 0, 0]);
		expect(after.position2).toEqual([after.x2, 0, 0]);
		expect((after.x2 as number) - (after.x1 as number)).toBeGreaterThanOrEqual(0.5 - 1e-6);
		const frame = rt.evaluate(1);
		expect(worldPosition(itemOf(frame.items, 'bodies/body-1'))[0]).toBeCloseTo(after.x1 as number, 6);
		expect(worldPosition(itemOf(frame.items, 'bodies/body-2'))[0]).toBeCloseTo(after.x2 as number, 6);

		// Perfectly inelastic collision: the bodies share the momentum velocity and lose kinetic energy.
		const inelastic = scene({
			simulations: [
				{
					id: 'collide',
					type: 'physics.collisions',
					params: { m1: 1, m2: 2, u1: 2, u2: -1, x1: -1, x2: 1, radius: 0.5, restitution: 0 },
					dt: 1 / 120
				}
			]
		});
		const inelasticRt = createSceneRuntime(inelastic, { registry: REGISTRY });
		const end = simOutputs(inelasticRt, 1, 'collide');
		expect(end.v1 as number).toBeCloseTo(0, 5);
		expect(end.v2 as number).toBeCloseTo(0, 5);
		expect(end.kinetic as number).toBeLessThan(0.01);
		expect(end.momentum as number).toBeCloseTo(0, 6);

		// Bodies that move apart never collide.
		const apart = scene({
			simulations: [
				{
					id: 'collide',
					type: 'physics.collisions',
					params: { m1: 1, m2: 1, u1: -1, u2: 1, x1: -1, x2: 1, radius: 0.5 },
					dt: 1 / 120
				}
			]
		});
		const apartRt = createSceneRuntime(apart, { registry: REGISTRY });
		expect(simOutputs(apartRt, 2, 'collide').collisions).toBe(0);

		// Determinism: repeat and seek give the same state.
		expect(simOutputs(rt, 1, 'collide').x1).toBe(after.x1);
		expect(simOutputs(rt, 1, 'collide').x2).toBe(after.x2);
		expect(simOutputs(rt, 0.5, 'collide').x1).toBe(
			simOutputs(createSceneRuntime(document, { registry: REGISTRY }), 0.5, 'collide').x1
		);
	});
});

describe('physics expression functions (PHYS-002)', () => {
	it('computes forces, energies, periods and Snell angles through the registry', () => {
		expect(evalExpr('weight(2, 9.8)')).toBeCloseTo(19.6, 6);
		expect(evalExpr('kinetic(2, 3)')).toBeCloseTo(9, 6);
		expect(evalExpr('kinetic(2, [3, 4, 0])')).toBeCloseTo(25, 6);
		expect(evalExpr('springPotential(16, 0.5)')).toBeCloseTo(2, 6);
		expect(evalExpr('gravitationalPotential(2, 10, 3)')).toBeCloseTo(60, 6);
		expect(evalExpr('friction(0.4, 50)')).toBeCloseTo(20, 6);
		expect(evalExpr('physics.friction(0.4, -50)')).toBeCloseTo(20, 6);
		expect(evalExpr('speed(3, 4)')).toBeCloseTo(5, 6);
		expect(evalExpr('speed(2, 3, 6)')).toBeCloseTo(7, 6);
		expect(evalExpr('springPeriod(16, 1)')).toBeCloseTo(Math.PI / 2, 6);
		expect(evalExpr('pendulumPeriod(2, 9.8)')).toBeCloseTo(2 * Math.PI * Math.sqrt(2 / 9.8), 6);
		expect(evalExpr('snell(1, 1.5, 0)')).toBeCloseTo(0, 10);
		expect(evalExpr('snell(1, 1.5, 0.5)')).toBeCloseTo(Math.asin(Math.sin(0.5) / 1.5), 10);
		// Total internal reflection and invalid arguments give NaN.
		expect(Number.isNaN(evalExpr('snell(1.5, 1, 1)'))).toBe(true);
		expect(Number.isNaN(evalExpr('snell(0, 1, 0.5)'))).toBe(true);
		expect(Number.isNaN(evalExpr('friction(-1, 10)'))).toBe(true);
		expect(Number.isNaN(evalExpr('springPeriod(0, 1)'))).toBe(true);
		expect(Number.isNaN(evalExpr('pendulumPeriod(2, -1)'))).toBe(true);
		expect(Number.isNaN(evalExpr('weight(1, 0 / 0)'))).toBe(true);
	});
});

describe('physics examples and docs (M9)', () => {
	it('validates, compiles and evaluates all eight examples in English and Persian', () => {
		const ids = new Set(physicsExamples.map((example) => `physics.${example.id}`));
		expect(ids.size).toBe(8);
		for (const example of physicsExamples) {
			const document = example.document;
			expect(validateDocument(document, { registry: REGISTRY }).issues.filter((i) => i.severity === 'error')).toEqual([]);
			expect(compileScene(document, { registry: REGISTRY }).ok).toBe(true);
			const rt = createSceneRuntime(document, { registry: REGISTRY });
			for (const time of [0, 1.4]) {
				const state = rt.evaluate(time);
				expect(state.items.length, `${example.id} items`).toBeGreaterThan(0);
				for (const item of state.items) {
					expect([...item.world].every(Number.isFinite), `${item.key} world`).toBe(true);
				}
			}
			const fa = rt.evaluate(1, undefined, { contentLocale: 'fa' });
			const text = fa.items.find(
				(item) => item.type === 'core.text' && item.text && /(^|-)caption\/text$/.test(item.key)
			);
			expect(text, `${example.id} fa caption`).toBeDefined();
			expect(text?.text?.dir, `${example.id} fa text`).toBe('rtl');
			expect(text?.text?.lang, `${example.id} fa lang`).toBe('fa');
		}
	});

	it('drives the spring and pendulum examples from their simulations', () => {
		const spring = createSceneRuntime(createSpringDocument(), { registry: REGISTRY });
		const start = worldPosition(itemOf(spring.evaluate(0).items, 'spring-view/bob'));
		const later = worldPosition(itemOf(spring.evaluate(1).items, 'spring-view/bob'));
		// anchor.x = -2.5, x0 = 1 -> start at -1.5; damping moves the bob.
		expect(start[0]).toBeCloseTo(-1.5, 5);
		expect(later[0]).not.toBeCloseTo(-1.5, 3);
		expect(spring.evaluate(1).items.some((item) => item.key === 'spring-view/coil')).toBe(true);

		const pendulum = createSceneRuntime(createPendulumDocument(), { registry: REGISTRY });
		const bobStart = worldPosition(itemOf(pendulum.evaluate(0).items, 'pendulum-view/bob'));
		const bobLater = worldPosition(itemOf(pendulum.evaluate(1).items, 'pendulum-view/bob'));
		expect(bobStart[0]).toBeCloseTo(2 * Math.sin(1), 5);
		expect(bobLater[0]).not.toBeCloseTo(bobStart[0], 3);
		expect(pendulum.evaluate(1).items.some((item) => item.key === 'pendulum-view/rod')).toBe(true);
	});

	it('keeps the wave example amplitude animation and Persian caption', () => {
		const wave = createWaveDocument();
		const rt = createSceneRuntime(wave, { registry: REGISTRY });
		const first = geometryParamsOf(itemOf(rt.evaluate(0).items, 'wave/wave-0')).points as number[][];
		const later = geometryParamsOf(itemOf(rt.evaluate(2).items, 'wave/wave-0')).points as number[][];
		const peak = (points: number[][]) => Math.max(...points.map((point) => point[1]!));
		expect(peak(first)).toBeCloseTo(0.4, 2);
		expect(peak(later)).toBeCloseTo(1.5, 2);
		const fa = rt.evaluate(1, undefined, { contentLocale: 'fa' });
		const caption = fa.items.find((item) => item.type === 'core.text' && item.text?.text);
		expect(caption?.text?.text).toContain('موج عبوری');
		expect(caption?.text?.dir).toBe('rtl');
	});
});
