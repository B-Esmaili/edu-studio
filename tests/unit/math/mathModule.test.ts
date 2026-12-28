// Phase 7 math module tests (MATH-003, MATH-004, MATH-005): expansion nodes,
// evaluator nodes, expression functions, docs, examples and the app registry.

import { describe, expect, it } from 'vitest';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import { createAppRegistry, createVectorProjectionDocument } from '../../../src/lib/modules/index.ts';
import { mathModule, mathNodes } from '../../../src/lib/modules/math/index.ts';
import { compileExpression, evaluateExpression } from '../../../src/lib/core/expr/index.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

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

describe('coordinate systems (MATH-003)', () => {
	it('expands math.axes into axis lines, ticks, labels and optional grid', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'ax',
					type: 'math.axes',
					props: { span: [0, 2, 0, 1], step: 1, grid: true }
				}
			]
		});
		const state = rt.evaluate(0);
		const keys = state.items.map((item) => item.key);
		expect(keys).toEqual(
			expect.arrayContaining(['ax/axis-x', 'ax/axis-y', 'ax/tick-x-1', 'ax/tick-y-1', 'ax/label-origin'])
		);
		const axisX = itemOf(state.items, 'ax/axis-x');
		expect(paramsOf(axisX)).toEqual({ from: [0, 0, 0], to: [2, 0, 0] });
		expect(paramsOf(itemOf(state.items, 'ax/axis-y'))).toEqual({ from: [0, 0, 0], to: [0, 1, 0] });
		expect(paramsOf(itemOf(state.items, 'ax/tick-x-1'))).toEqual({
			from: [1, -0.05, 0],
			to: [1, 0.05, 0]
		});
		// Grid lines exist away from the axes and are dimmed.
		const grid = itemOf(state.items, 'ax/grid-x-1');
		expect(paramsOf(grid)).toEqual({ from: [1, 0, 0], to: [1, 1, 0] });
		expect(grid.material.opacity).toBeCloseTo(0.3, 5);
		// Origin is labelled once; tick labels skip the origin.
		expect(itemOf(state.items, 'ax/label-x-1').text!.text).toBe('1');
		expect(itemOf(state.items, 'ax/label-y-1').text!.text).toBe('1');
		expect(itemOf(state.items, 'ax/label-origin').text!.text).toBe('0');
		expect(keys.some((key) => key === 'ax/label-x-0')).toBe(false);
	});

	it('formats axis labels with Persian digits in fa content', () => {
		const rt = runtimeFor({
			nodes: [{ id: 'ax', type: 'math.axes', props: { span: [0, 2, 0, 1], step: 1 } }],
			settings: { contentLocale: 'fa', digits: 'native' }
		});
		const state = rt.evaluate(0, { contentLocale: 'fa' });
		expect(itemOf(state.items, 'ax/label-x-2').text!.text).toBe('۲');
		expect(itemOf(state.items, 'ax/label-y-1').text!.text).toBe('۱');
	});

	it('expands math.numberLine with ticks and labels', () => {
		const rt = runtimeFor({
			nodes: [{ id: 'nl', type: 'math.numberLine', props: { span: [-1, 1], step: 1 } }]
		});
		const state = rt.evaluate(0);
		expect(paramsOf(itemOf(state.items, 'nl/axis'))).toEqual({
			from: [-1, 0, 0],
			to: [1, 0, 0]
		});
		expect(itemOf(state.items, 'nl/label-0').text!.text).toBe('-1');
		expect(itemOf(state.items, 'nl/label-1').text!.text).toBe('0');
		expect(itemOf(state.items, 'nl/label-2').text!.text).toBe('1');
		expect(state.items.filter((item) => item.key.startsWith('nl/tick-'))).toHaveLength(3);
	});
});

describe('vectors and angles (MATH-003)', () => {
	it('expands math.vector and follows props.end animation', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'v',
					type: 'math.vector',
					props: { start: [0, 0, 0], end: [3, 4, 0], label: 'a' },
					material: { color: '#f87171' }
				}
			],
			animations: [
				{
					id: 'grow',
					target: 'v',
					kind: 'keys',
					property: 'props.end',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: [3, 4, 0] },
						{ at: 1, to: [6, 8, 0] }
					]
				}
			]
		});
		const atStart = rt.evaluate(0).items;
		expect(paramsOf(itemOf(atStart, 'v/arrow'))).toMatchObject({
			from: [0, 0, 0],
			to: [3, 4, 0]
		});
		const labelStart = worldPosition(itemOf(atStart, 'v/label'));
		expect(labelStart[0]).toBeCloseTo(1.5, 5);
		expect(labelStart[1]).toBeCloseTo(2.35, 5);
		expect(labelStart[2]).toBeCloseTo(0, 5);
		expect(itemOf(atStart, 'v/label').text!.text).toBe('a');
		expect(itemOf(atStart, 'v/arrow').material.color).toBe('#f87171');

		const atEnd = rt.evaluate(1).items;
		expect(paramsOf(itemOf(atEnd, 'v/arrow')).to).toEqual([6, 8, 0]);
		const labelEnd = worldPosition(itemOf(atEnd, 'v/label'));
		expect(labelEnd[0]).toBeCloseTo(3, 5);
		expect(labelEnd[1]).toBeCloseTo(4.35, 5);
	});

	it('expands math.vectorSum tip-to-tail with a colored resultant', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'sum',
					type: 'math.vectorSum',
					props: { a: [3, 0, 0], b: [0, 4, 0], bColor: '#60a5fa' }
				}
			],
			animations: [
				{
					id: 'a-move',
					target: 'sum',
					kind: 'keys',
					property: 'props.a',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: [3, 0, 0] },
						{ at: 1, to: [6, 0, 0] }
					]
				}
			]
		});
		const state = rt.evaluate(0);
		expect(paramsOf(itemOf(state.items, 'sum/vector-a'))).toMatchObject({
			from: [0, 0, 0],
			to: [3, 0, 0]
		});
		expect(paramsOf(itemOf(state.items, 'sum/vector-b'))).toMatchObject({
			from: [3, 0, 0],
			to: [3, 4, 0]
		});
		expect(paramsOf(itemOf(state.items, 'sum/vector-sum'))).toMatchObject({
			from: [0, 0, 0],
			to: [3, 4, 0]
		});
		expect(itemOf(state.items, 'sum/vector-b').material.color).toBe('#60a5fa');
		expect(itemOf(state.items, 'sum/vector-sum').material.color).toBe('#34d399');

		const later = rt.evaluate(1).items;
		expect(paramsOf(itemOf(later, 'sum/vector-sum')).to).toEqual([6, 4, 0]);
	});

	it('expands math.projection with a dashed drop line and a right-angle mark', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'p',
					type: 'math.projection',
					props: { vector: [4, 3, 0], onto: [4, 1, 0], markSize: 0.2 }
				}
			]
		});
		const state = rt.evaluate(0);
		const foot: [number, number, number] = [(4 * 19) / 17, 19 / 17, 0];
		const projected = paramsOf(itemOf(state.items, 'p/projected'));
		expect(projected.from).toEqual([0, 0, 0]);
		expect(projected.to[0]).toBeCloseTo(foot[0], 5);
		expect(projected.to[1]).toBeCloseTo(foot[1], 5);
		expect(projected.to[2]).toBeCloseTo(0, 5);

		const drop = itemOf(state.items, 'p/drop');
		expect(paramsOf(drop)).toEqual({ from: [4, 3, 0], to: [foot[0], foot[1], 0] });
		expect(drop.material.line?.dashed).toBe(true);

		const markA = paramsOf(itemOf(state.items, 'p/mark-a'));
		const markB = paramsOf(itemOf(state.items, 'p/mark-b'));
		const cornerGap = Math.hypot(
			markA.to[0] - markB.from[0],
			markA.to[1] - markB.from[1]
		);
		expect(cornerGap).toBeCloseTo(0, 5);
		const legA = Math.hypot(markA.to[0] - markA.from[0], markA.to[1] - markA.from[1]);
		const legB = Math.hypot(markB.to[0] - markB.from[0], markB.to[1] - markB.from[1]);
		expect(legA).toBeCloseTo(0.2, 5);
		expect(legB).toBeCloseTo(0.2, 5);
		const armA = [markA.from[0] - foot[0], markA.from[1] - foot[1]];
		const armB = [markB.to[0] - foot[0], markB.to[1] - foot[1]];
		expect(armA[0] * armB[0] + armA[1] * armB[1]).toBeCloseTo(0, 5);
	});

	it('projects a vector that is bound to another node and updates with it', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'v',
					type: 'math.vector',
					props: { end: [4, 3, 0] }
				},
				{
					id: 'p',
					type: 'math.projection',
					props: {
						vector: { $expr: 'node["v"].props.end' },
						onto: [1, 0, 0],
						showDrop: false
					}
				}
			],
			animations: [
				{
					id: 'v-move',
					target: 'v',
					kind: 'keys',
					property: 'props.end',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: [4, 3, 0] },
						{ at: 1, to: [2, 2, 0] }
					]
				}
			]
		});
		const start = rt.evaluate(0);
		expect(paramsOf(itemOf(start.items, 'p/projected')).to).toEqual([4, 0, 0]);
		expect(start.items.find((item) => item.key === 'p/drop')).toBeUndefined();
		const end = rt.evaluate(1);
		expect(paramsOf(itemOf(end.items, 'p/projected')).to).toEqual([2, 0, 0]);
	});

	it('expands math.rightAngle into a square corner mark', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'ra',
					type: 'math.rightAngle',
					props: { at: [1, 2, 0], dirA: [1, 0, 0], dirB: [0, 1, 0], size: 0.5 }
				}
			]
		});
		const state = rt.evaluate(0);
		expect(paramsOf(itemOf(state.items, 'ra/seg-a'))).toEqual({
			from: [1.5, 2, 0],
			to: [1.5, 2.5, 0]
		});
		expect(paramsOf(itemOf(state.items, 'ra/seg-b'))).toEqual({
			from: [1.5, 2.5, 0],
			to: [1, 2.5, 0]
		});
	});
});

describe('functions and calculus (MATH-004)', () => {
	it('samples math.functionGraph into a polyline and draws by progress', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'g',
					type: 'math.functionGraph',
					props: { of: 'x^2', domain: [-2, 2], samples: 5, color: '#22d3ee' }
				}
			],
			animations: [{ id: 'draw', target: 'g', kind: 'draw', start: 0, duration: 1 }]
		});
		const state = rt.evaluate(0.5);
		const curve = itemOf(state.items, 'g/curve-0');
		expect(curve.geometry!.kind).toBe('polyline');
		expect(paramsOf(curve).points).toEqual([
			[-2, 4, 0],
			[-1, 1, 0],
			[0, 0, 0],
			[1, 1, 0],
			[2, 4, 0]
		]);
		expect(curve.drawProgress).toBeCloseTo(0.5, 5);
		expect(curve.material.color).toBe('#22d3ee');
	});

	it('splits math.functionGraph at a vertical asymptote', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'g',
					type: 'math.functionGraph',
					props: { of: '1 / x', domain: [-2, 2], samples: 21 }
				}
			]
		});
		const state = rt.evaluate(0);
		const curves = state.items.filter((item) => item.key.startsWith('g/curve-'));
		expect(curves.length).toBeGreaterThanOrEqual(2);
		for (const curve of curves) {
			for (const point of paramsOf(curve).points as [number, number, number][]) {
				expect(Number.isFinite(point[1])).toBe(true);
				expect(Math.abs(point[1])).toBeLessThan(100);
			}
		}
	});

	it('follows props.domain animation for math.functionGraph', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'g',
					type: 'math.functionGraph',
					props: { of: 'x', domain: [-1, 1], samples: 3 }
				}
			],
			animations: [
				{
					id: 'domain-move',
					target: 'g',
					kind: 'keys',
					property: 'props.domain',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: [-1, 1] },
						{ at: 1, to: [0, 4] }
					]
				}
			]
		});
		const points = paramsOf(itemOf(rt.evaluate(1).items, 'g/curve-0')).points as number[][];
		expect(points.map((point) => point[0])).toEqual([0, 2, 4]);
	});

	it('draws math.tangent line and point and follows props.at', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 't',
					type: 'math.tangent',
					props: { of: 'x^2', at: 1, length: 2, pointRadius: 0.1 }
				}
			],
			animations: [
				{
					id: 'at-move',
					target: 't',
					kind: 'keys',
					property: 'props.at',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: 1 },
						{ at: 1, to: 0 }
					]
				}
			]
		});
		const state = rt.evaluate(0);
		const line = paramsOf(itemOf(state.items, 't/line'));
		expect(line.from[0]).toBeCloseTo(0, 4);
		expect(line.from[1]).toBeCloseTo(-1, 3);
		expect(line.to[0]).toBeCloseTo(2, 4);
		expect(line.to[1]).toBeCloseTo(3, 3);
		expect(worldPosition(itemOf(state.items, 't/point'))).toEqual([1, 1, 0]);
		expect(paramsOf(itemOf(state.items, 't/point'))).toMatchObject({ radius: 0.1, filled: true });

		const later = rt.evaluate(1).items;
		expect(worldPosition(itemOf(later, 't/point'))).toEqual([0, 0, 0]);
		const flat = paramsOf(itemOf(later, 't/line'));
		expect(flat.from[0]).toBeCloseTo(-1, 4);
		expect(flat.from[1]).toBeCloseTo(0, 3);
		expect(flat.to[0]).toBeCloseTo(1, 4);
		expect(flat.to[1]).toBeCloseTo(0, 3);
	});

	it('uses the derivative expression for math.tangent when given', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 't',
					type: 'math.tangent',
					props: { of: 'x^3', derivative: '3 * x^2', at: 2, length: 2 }
				}
			]
		});
		const line = paramsOf(itemOf(rt.evaluate(0).items, 't/line'));
		// y = 8, slope = 12, half length = 1.
		expect(line.from[1]).toBeCloseTo(-4, 3);
		expect(line.to[1]).toBeCloseTo(20, 3);
	});

	it('builds the math.integralRegion polygon between the curve and baseline', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'r',
					type: 'math.integralRegion',
					props: { of: 'x', a: 0, b: 2, samples: 5, baseline: 0.5, color: '#a78bfa' }
				}
			]
		});
		const region = itemOf(rt.evaluate(0).items, 'r/region');
		expect(region.geometry!.kind).toBe('polygon');
		const points = paramsOf(region).points as number[][];
		expect(points).toHaveLength(7);
		expect(points[0]).toEqual([0, 0.5]);
		expect(points[1]).toEqual([0, 0]);
		expect(points[3]).toEqual([1, 1]);
		expect(points[6]).toEqual([2, 0.5]);
		expect(region.material.color).toBe('#a78bfa');
	});

	it('builds math.riemannSum rectangles for left and midpoint modes', () => {
		const left = runtimeFor({
			nodes: [
				{
					id: 'rs',
					type: 'math.riemannSum',
					props: { of: 'x + 1', a: 0, b: 2, count: 2, mode: 'left' }
				}
			]
		});
		const leftState = left.evaluate(0);
		expect(leftState.items.filter((item) => item.key.startsWith('rs/rect-'))).toHaveLength(2);
		const first = paramsOf(itemOf(leftState.items, 'rs/rect-0'));
		expect(first.size[0]).toBeCloseTo(1, 6);
		expect(first.size[1]).toBeCloseTo(1, 6);
		expect(worldPosition(itemOf(leftState.items, 'rs/rect-0'))).toEqual([0.5, 0.5, 0]);
		const second = paramsOf(itemOf(leftState.items, 'rs/rect-1'));
		expect(second.size[1]).toBeCloseTo(2, 6);
		expect(worldPosition(itemOf(leftState.items, 'rs/rect-1'))).toEqual([1.5, 1, 0]);

		const mid = runtimeFor({
			nodes: [
				{
					id: 'rs',
					type: 'math.riemannSum',
					props: { of: 'x + 1', a: 0, b: 2, count: 2, mode: 'midpoint' }
				}
			]
		});
		const midState = mid.evaluate(0);
		expect(paramsOf(itemOf(midState.items, 'rs/rect-0')).size[1]).toBeCloseTo(1.5, 6);
		expect(paramsOf(itemOf(midState.items, 'rs/rect-1')).size[1]).toBeCloseTo(2.5, 6);
	});

	it('follows props.count animation for math.riemannSum', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'rs',
					type: 'math.riemannSum',
					props: { of: 'x + 1', a: 0, b: 2, count: 2, mode: 'left' }
				}
			],
			animations: [
				{
					id: 'count-up',
					target: 'rs',
					kind: 'keys',
					property: 'props.count',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: 2 },
						{ at: 1, to: 4 }
					]
				}
			]
		});
		expect(rt.evaluate(0).items.filter((item) => item.key.startsWith('rs/rect-'))).toHaveLength(2);
		expect(rt.evaluate(1).items.filter((item) => item.key.startsWith('rs/rect-'))).toHaveLength(4);
	});
});

describe('linear algebra (MATH-005)', () => {
	it('expands math.matrix with formatted cells and brackets', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'm',
					type: 'math.matrix',
					props: { values: [[1, 2], [3, 4]], decimals: 1 }
				}
			]
		});
		const state = rt.evaluate(0);
		const cell = itemOf(state.items, 'm/cell-0-0');
		expect(cell.text!.text).toBe('1.0');
		expect(itemOf(state.items, 'm/cell-1-1').text!.text).toBe('4.0');
		const cellPos = worldPosition(itemOf(state.items, 'm/cell-1-0'));
		expect(cellPos[0]).toBeCloseTo(-0.5, 5);
		expect(cellPos[1]).toBeCloseTo(-0.35, 5);
		expect(itemOf(state.items, 'm/bracket-left-vertical').geometry!.kind).toBe('line');
		expect(
			state.items.filter((item) => item.key.startsWith('m/bracket-')).length
		).toBe(6);

		const fa = runtimeFor({
			nodes: [
				{
					id: 'm',
					type: 'math.matrix',
					props: { values: [[1, 2], [3, 4]], decimals: 1 }
				}
			],
			settings: { contentLocale: 'fa', digits: 'native' }
		});
		const faState = fa.evaluate(0, { contentLocale: 'fa' });
		expect(itemOf(faState.items, 'm/cell-0-0').text!.text).toBe('۱.۰');
	});

	it('warps the grid, basis vectors and tracked points for math.linearTransform', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'lt',
					type: 'math.linearTransform',
					props: {
						matrix: [2, 1, 0, 1],
						range: 1,
						step: 1,
						points: [[1, 1]]
					}
				}
			]
		});
		const state = rt.evaluate(0);
		const gridKeys = state.items
			.map((item) => item.key)
			.filter((key) => key.startsWith('lt/grid-'));
		expect(gridKeys).toHaveLength(6);
		// k = -1 vertical line: x = -1 from y = -1 to 1 maps to (2x + y, y).
		expect(paramsOf(itemOf(state.items, 'lt/grid-v-0'))).toEqual({
			from: [-3, -1, 0],
			to: [-1, 1, 0]
		});
		expect(paramsOf(itemOf(state.items, 'lt/basis-x')).to).toEqual([2, 0, 0]);
		expect(paramsOf(itemOf(state.items, 'lt/basis-y')).to).toEqual([1, 1, 0]);
		expect(worldPosition(itemOf(state.items, 'lt/point-0'))).toEqual([3, 1, 0]);
		expect(itemOf(state.items, 'lt/basis-x').material.color).toBe('#f87171');
		expect(itemOf(state.items, 'lt/basis-y').material.color).toBe('#60a5fa');
	});

	it('resolves bindable matrix entries in math.linearTransform', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'lt',
					type: 'math.linearTransform',
					props: {
						matrix: [{ $expr: 'time' }, 0, 0, 1],
						range: 1,
						step: 1,
						showGrid: false
					}
				}
			]
		});
		expect(paramsOf(itemOf(rt.evaluate(1).items, 'lt/basis-x')).to).toEqual([1, 0, 0]);
		expect(paramsOf(itemOf(rt.evaluate(2).items, 'lt/basis-x')).to).toEqual([2, 0, 0]);
		const state = rt.evaluate(2);
		expect(state.items.some((item) => item.key.startsWith('lt/grid-'))).toBe(false);
	});
});

describe('math expression functions', () => {
	it('evaluates vector helpers on vec2 and vec3', () => {
		expect(evalExpr('math.reject([3, 4, 0], [1, 0, 0])')).toEqual([0, 4, 0]);
		expect(evalExpr('midpoint([0, 0, 0], [2, 4, 0])')).toEqual([1, 2, 0]);
		const angle = evalExpr('angleBetween([1, 0, 0], [0, 1, 0])') as number;
		expect(angle).toBeCloseTo(Math.PI / 2, 6);
		expect(evalExpr('deg(pi)') as number).toBeCloseTo(180, 6);
		expect(evalExpr('rad(180)') as number).toBeCloseTo(Math.PI, 6);
		const rotated = evalExpr('rotate([1, 0, 0], pi / 2)') as number[];
		expect(rotated[0]).toBeCloseTo(0, 6);
		expect(rotated[1]).toBeCloseTo(1, 6);
		expect(evalExpr('math.reject([1, 2, 3], [10, 0, 0])')).toEqual([0, 2, 3]);
	});

	it('evaluates determinants and matrix-vector products', () => {
		expect(evalExpr('det2([1, 2], [3, 4])')).toBe(-2);
		expect(evalExpr('math.det2(1, 2, 3, 4)')).toBe(-2);
		expect(evalExpr('det3([1, 0, 0], [0, 1, 0], [0, 0, 1])')).toBe(1);
		expect(evalExpr('math.det3(2, 0, 0, 0, 3, 0, 0, 0, 4)')).toBe(24);
		expect(evalExpr('matVec([1, 2], [3, 4], [5, 6])')).toEqual([17, 39]);
		expect(evalExpr('math.matVec([1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 2, 3])')).toEqual([
			1, 2, 3
		]);
	});

	it('registers namespaced and short aliases', () => {
		expect(REGISTRY.getExpressionFunction('math.det2')).toBeDefined();
		expect(REGISTRY.getExpressionFunction('det2')).toBeDefined();
		expect(REGISTRY.listExpressionFunctions()).toEqual(
			expect.arrayContaining([
				'math.deg',
				'math.rad',
				'math.reject',
				'math.angleBetween',
				'math.midpoint',
				'math.rotate',
				'math.det2',
				'math.det3',
				'math.matVec'
			])
		);
	});
});

describe('module registration, docs and example', () => {
	it('registers all math v0 node types with docs and capabilities', () => {
		const module = mathModule();
		expect(module.manifest.id).toBe('math');
		expect(module.manifest.version).toBe('0.1.0');
		expect(module.manifest.namespace).toBe('math');
		const ids = mathNodes.map((node) => node.id).sort();
		expect(ids).toEqual(
			[
				'math.axes',
				'math.functionGraph',
				'math.integralRegion',
				'math.linearTransform',
				'math.matrix',
				'math.numberLine',
				'math.projection',
				'math.riemannSum',
				'math.rightAngle',
				'math.tangent',
				'math.vector',
				'math.vectorSum'
			].sort()
		);
		for (const id of ids) {
			expect(REGISTRY.getNodeType(id)).toBeDefined();
			expect(REGISTRY.describe(id)?.docs?.length ?? 0).toBeGreaterThan(0);
		}
		expect(REGISTRY.listNodeTypes()).toEqual(expect.arrayContaining(ids));
		const descriptor = REGISTRY.capabilityDescriptor();
		expect(descriptor.modules.some((entry) => entry.id === 'math')).toBe(true);
		for (const name of [
			'math.deg',
			'math.rad',
			'math.reject',
			'math.angleBetween',
			'math.midpoint',
			'math.rotate',
			'math.det2',
			'math.det3',
			'math.matVec'
		]) {
			expect(REGISTRY.describe(name)?.docs?.length ?? 0).toBeGreaterThan(0);
		}
	});

	it('rejects unknown props on math nodes', () => {
		const result = validateDocument(
			scene({
				nodes: [
					{
						id: 'v',
						type: 'math.vector',
						props: { end: [1, 0, 0], bogus: true }
					}
				]
			}),
			{ registry: REGISTRY }
		);
		expect(result.ok).toBe(false);
		expect(
			result.issues.some(
				(issue) => issue.code === 'NODE_TYPE_UNKNOWN_PROP' && issue.nodeId === 'v'
			)
		).toBe(true);
	});

	it('compiles, validates and evaluates the vector projection example', () => {
		const doc = createVectorProjectionDocument();
		const validation = validateDocument(doc, { registry: REGISTRY });
		expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		const compiled = compileScene(doc, { registry: REGISTRY });
		expect(compiled.ok).toBe(true);
		expect(compiled.compiled!.duration).toBeGreaterThan(2);
		const rt = createSceneRuntime(doc, { registry: REGISTRY });
		const state = rt.evaluate(2.8);
		const keys = state.items.map((item) => item.key);
		expect(keys).toEqual(
			expect.arrayContaining([
				'axes/axis-x',
				'vec-a/arrow',
				'vec-b/arrow',
				'proj/projected',
				'proj/drop',
				'proj/mark-a',
				'label-proj',
				'caption/text'
			])
		);
		expect(itemOf(state.items, 'label-proj').text!.text).toBe('projection of a onto b');
		const fa = rt.evaluate(2.8, undefined, { contentLocale: 'fa' });
		expect(itemOf(fa.items, 'label-proj').text!.text).toBe('تصویر a روی b');
		expect(itemOf(fa.items, 'caption/text').text!.dir).toBe('rtl');
	});

	it('includes the math module in the app registry', () => {
		expect(REGISTRY.listNodeTypes()).toContain('math.vector');
		expect(REGISTRY.listExamples('vector').some((example) => example.id === 'math.vector-projection')).toBe(true);
	});
});
