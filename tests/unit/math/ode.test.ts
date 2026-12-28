// MATH-008 tests: math.ode simulation, simulation runtime stepping, $sim
// bindings and the math.slopeField node.

import { describe, expect, it } from 'vitest';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import { createAppRegistry } from '../../../src/lib/modules/index.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';
import type { SimSnapshot } from '../../../src/lib/core/scene/frame.ts';

const REGISTRY = createAppRegistry();

const MODULES = [
	{ id: 'core', range: '^1.0.0' },
	{ id: 'math', range: '^0.1.0' }
];

function scene(overrides: Record<string, unknown>): SceneDocument {
	const base = createDemoDocument() as unknown as Record<string, unknown>;
	const baseSettings = (base.settings ?? {}) as Record<string, unknown>;
	return {
		...base,
		modules: MODULES,
		nodes: [],
		simulations: [],
		animations: [],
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

function paramsOf(item: ReturnType<typeof itemOf>): Record<string, any> {
	return ((item.geometry as { params?: Record<string, any> } | undefined)?.params ?? {}) as Record<string, any>;
}

function worldPosition(item: ReturnType<typeof itemOf>): [number, number, number] {
	return [item.world[12]!, item.world[13]!, item.world[14]!];
}

const ROTATION_SIM = {
	id: 'ode',
	type: 'math.ode',
	params: { fx: '-y', fy: 'x', x0: 1, y0: 0, method: 'rk4' },
	dt: 0.01
};

describe('math.ode simulation (MATH-008)', () => {
	it('registers math.ode with outputs and docs', () => {
		const def = REGISTRY.getSimulationType('math.ode');
		expect(def).toBeDefined();
		expect(def!.outputs.map((output) => output.path)).toEqual(['x', 'y', 't', 'position']);
		expect(def!.defaultDt).toBeCloseTo(1 / 60, 10);
		expect(REGISTRY.listSimulationTypes()).toContain('math.ode');
		expect(REGISTRY.describe('math.ode')?.docs?.length ?? 0).toBeGreaterThan(0);
		const module = REGISTRY.capabilityDescriptor().modules.find((entry) => entry.id === 'math');
		expect(module).toBeDefined();
		const simulations = REGISTRY.capabilityDescriptor().kinds.simulation.map((entry) => entry.id);
		expect(simulations).toContain('math.ode');
	});

	it('integrates a rotation system with RK4 and reports snapshots', () => {
		const rt = runtimeFor({ simulations: [ROTATION_SIM] });
		const start = rt.evaluate(0);
		const atStart = start.sim.ode as SimSnapshot;
		expect(atStart.simId).toBe('ode');
		expect(atStart.step).toBe(0);
		expect(atStart.time).toBe(0);
		expect(atStart.paramsHash.length).toBeGreaterThan(0);
		expect(atStart.outputs).toEqual({ x: 1, y: 0, t: 0, position: [1, 0, 0] });

		const later = rt.evaluate(1);
		const snapshot = later.sim.ode as SimSnapshot;
		expect(snapshot.step).toBe(100);
		expect(snapshot.time).toBeCloseTo(1, 10);
		expect(snapshot.outputs.x as number).toBeCloseTo(Math.cos(1), 4);
		expect(snapshot.outputs.y as number).toBeCloseTo(Math.sin(1), 4);
		expect((snapshot.outputs.position as number[])[0]).toBeCloseTo(Math.cos(1), 4);
		expect((snapshot.outputs.position as number[])[2]).toBe(0);

		const inspected = rt.inspectSimulations(1) as SimSnapshot[];
		expect(inspected).toHaveLength(1);
		expect(inspected[0]).toEqual(snapshot);
	});

	it('compares Euler and RK4 on exponential decay', () => {
		const sim = (method: 'euler' | 'rk4') => ({
			id: 'ode',
			type: 'math.ode',
			params: { fx: '0', fy: '-y', x0: 0, y0: 1, method },
			dt: 0.01
		});
		const rk4 = runtimeFor({ simulations: [sim('rk4')] }).evaluate(2).sim.ode as SimSnapshot;
		const euler = runtimeFor({ simulations: [sim('euler')] }).evaluate(2).sim.ode as SimSnapshot;
		expect(rk4.outputs.y as number).toBeCloseTo(Math.exp(-2), 4);
		expect(euler.outputs.y as number).toBeCloseTo(0.99 ** 200, 6);
		expect(Math.abs((rk4.outputs.y as number) - (euler.outputs.y as number))).toBeGreaterThan(1e-4);
	});

	it('clamps negative time, freezes on non-finite values and caps maxSteps', () => {
		const rt = runtimeFor({ simulations: [ROTATION_SIM] });
		const before = rt.evaluate(-5).sim.ode as SimSnapshot;
		expect(before.step).toBe(0);
		expect(before.outputs.x).toBe(1);

		const singular = runtimeFor({
			simulations: [
				{
					id: 'ode',
					type: 'math.ode',
					params: { fx: '1 / x', fy: '0', x0: 0, y0: 0, method: 'euler' },
					dt: 0.1
				}
			]
		});
		const frozen = singular.evaluate(1).sim.ode as SimSnapshot;
		expect(frozen.step).toBe(10);
		expect(frozen.outputs.x).toBe(0);
		expect(frozen.outputs.y).toBe(0);

		const cappedScene = scene({
			settings: { timeline: { duration: 10 } },
			simulations: [
				{
					id: 'ode',
					type: 'math.ode',
					params: { fx: '1', fy: '0', x0: 0, y0: 0, method: 'euler' },
					dt: 0.1,
					maxSteps: 5
				}
			]
		});
		const compiled = compileScene(cappedScene, { registry: REGISTRY });
		expect(compiled.ok).toBe(true);
		expect(compiled.issues.some((issue) => issue.code === 'SIM_BUDGET_EXCEEDED')).toBe(true);
		const rtCapped = createSceneRuntime(cappedScene, { registry: REGISTRY });
		const snapshot = rtCapped.evaluate(10).sim.ode as SimSnapshot;
		expect(snapshot.step).toBe(5);
		expect(snapshot.time).toBeCloseTo(0.5, 10);
		expect(snapshot.outputs.x as number).toBeCloseTo(0.5, 10);
	});

	it('is deterministic for repeated and seek evaluations', () => {
		const rt = runtimeFor({ simulations: [ROTATION_SIM] });
		const first = rt.evaluate(1.5).sim.ode as SimSnapshot;
		const again = rt.evaluate(1.5).sim.ode as SimSnapshot;
		expect(again).toEqual(first);
		rt.evaluate(0.5);
		const afterSeek = rt.evaluate(1.5).sim.ode as SimSnapshot;
		expect(afterSeek).toEqual(first);
	});

	it('resolves $sim bindings in props and sim["id"] expressions', () => {
		const rt = runtimeFor({
			simulations: [ROTATION_SIM],
			nodes: [
				{
					id: 'v',
					type: 'math.vector',
					props: {
						start: [0, 0, 0],
						end: { $sim: { sim: 'ode', path: 'position' } }
					}
				},
				{
					id: 't',
					type: 'math.tangent',
					props: { of: 'x^2', at: { $expr: 'sim["ode"].x' } }
				},
				{
					id: 'lbl',
					type: 'math.numberLine',
					props: { span: [0, 1], labels: false }
				}
			]
		});
		const state = rt.evaluate(1);
		const snapshot = state.sim.ode as SimSnapshot;
		const arrow = paramsOf(itemOf(state.items, 'v/arrow'));
		expect(arrow.to[0]).toBeCloseTo(Math.cos(1), 4);
		expect(arrow.to[1]).toBeCloseTo(Math.sin(1), 4);
		expect(arrow.to[2]).toBe(0);
		const point = worldPosition(itemOf(state.items, 't/point'));
		expect(point[0]).toBeCloseTo(snapshot.outputs.x as number, 6);
		expect(point[1]).toBeCloseTo((snapshot.outputs.x as number) ** 2, 6);
	});

	it('reports unknown sim outputs and invalid simulation params', () => {
		const unknownOutput = validateDocument(
			scene({
				simulations: [ROTATION_SIM],
				nodes: [
					{
						id: 'sf',
						type: 'math.slopeField',
						props: {
							fx: '-y',
							fy: 'x',
							point: { $sim: { sim: 'ode', path: 'nope' } }
						}
					}
				]
			}),
			{ registry: REGISTRY }
		);
		expect(unknownOutput.ok).toBe(false);
		expect(unknownOutput.issues.some((issue) => issue.code === 'SIM_OUTPUT_UNKNOWN')).toBe(true);

		const badParams = compileScene(
			scene({
				simulations: [{ id: 'ode', type: 'math.ode', params: { fx: '-y' } }]
			}),
			{ registry: REGISTRY }
		);
		expect(badParams.ok).toBe(false);
		expect(badParams.issues.some((issue) => issue.code === 'SIM_PARAM_INVALID')).toBe(true);
	});
});

describe('math.slopeField node (MATH-008)', () => {
	it('draws unit direction arrows and skips zero vectors', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'sf',
					type: 'math.slopeField',
					props: { fx: '-y', fy: 'x', domain: [-1, 1, -1, 1], nx: 3, ny: 3, color: '#34d399' }
				}
			]
		});
		const state = rt.evaluate(0);
		const arrows = state.items.filter((item) => item.key.startsWith('sf/arrow-'));
		expect(arrows).toHaveLength(8);
		// Cell (i = 2, j = 1) is at (2/3, 0): direction (0, 2/3), normalized to (0, 1) * 0.35.
		const right = paramsOf(itemOf(arrows, 'sf/arrow-1-2'));
		expect(right.from[0]).toBeCloseTo(2 / 3, 5);
		expect(right.from[1]).toBeCloseTo(0, 5);
		expect(right.to[0]).toBeCloseTo(2 / 3, 5);
		expect(right.to[1]).toBeCloseTo(0.35, 5);
		// Cell (i = 1, j = 2) is at (0, 2/3): direction (-2/3, 0), normalized to (-1, 0) * 0.35.
		const up = paramsOf(itemOf(arrows, 'sf/arrow-2-1'));
		expect(up.to[0]).toBeCloseTo(-0.35, 5);
		expect(up.to[1]).toBeCloseTo(2 / 3, 5);
		expect(itemOf(arrows, 'sf/arrow-1-2').material.color).toBe('#34d399');
	});

	it('follows props.scale and draws a point bound to the simulation', () => {
		const rt = runtimeFor({
			simulations: [ROTATION_SIM],
			nodes: [
				{
					id: 'sf',
					type: 'math.slopeField',
					props: {
						fx: '-y',
						fy: 'x',
						domain: [-1, 1, -1, 1],
						nx: 3,
						ny: 3,
						scale: 0.35,
						point: { $sim: { sim: 'ode', path: 'position' } },
						pointRadius: 0.1
					}
				}
			],
			animations: [
				{
					id: 'scale-up',
					target: 'sf',
					kind: 'keys',
					property: 'props.scale',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: 0.35 },
						{ at: 1, to: 0.7 }
					]
				}
			]
		});
		const atStart = rt.evaluate(0);
		const pointStart = worldPosition(itemOf(atStart.items, 'sf/point'));
		expect(pointStart[0]).toBeCloseTo(1, 5);
		expect(pointStart[1]).toBeCloseTo(0, 5);
		expect(paramsOf(itemOf(atStart.items, 'sf/point'))).toMatchObject({ radius: 0.1, filled: true });
		const later = rt.evaluate(1);
		const pointLater = worldPosition(itemOf(later.items, 'sf/point'));
		expect(pointLater[0]).toBeCloseTo(Math.cos(1), 4);
		expect(pointLater[1]).toBeCloseTo(Math.sin(1), 4);
		expect(paramsOf(itemOf(later.items, 'sf/arrow-1-2')).to[1]).toBeCloseTo(0.7, 5);
	});
});
