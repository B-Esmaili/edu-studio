// Phase 7 math module tests (MATH-003, MATH-004, MATH-005, MATH-006): expansion
// nodes, evaluator nodes, expression functions, docs, examples and the app
// registry.

import { describe, expect, it } from 'vitest';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import { createAppRegistry, createVectorProjectionDocument } from '../../../src/lib/modules/index.ts';
import { mathModule, mathNodes, mathExamples } from '../../../src/lib/modules/math/index.ts';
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

describe('curves, trigonometry and vector fields (MATH-006)', () => {
	it('samples math.parametricCurve into a polyline and supports draw', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'pc',
					type: 'math.parametricCurve',
					props: {
						x: 'cos(t)',
						y: 'sin(t)',
						range: [0, 2 * Math.PI],
						samples: 5,
						color: '#f472b6'
					}
				}
			],
			animations: [{ id: 'draw', target: 'pc', kind: 'draw', start: 0, duration: 1 }]
		});
		const state = rt.evaluate(0.5);
		const curve = itemOf(state.items, 'pc/curve-0');
		expect(curve.geometry!.kind).toBe('polyline');
		const points = paramsOf(curve).points as number[][];
		const expected = [
			[1, 0],
			[0, 1],
			[-1, 0],
			[0, -1],
			[1, 0]
		];
		expect(points).toHaveLength(expected.length);
		points.forEach((point, index) => {
			expect(point[0]).toBeCloseTo(expected[index]![0]!, 5);
			expect(point[1]).toBeCloseTo(expected[index]![1]!, 5);
			expect(point[2]).toBe(0);
		});
		expect(paramsOf(curve).closed).toBe(false);
		expect(curve.drawProgress).toBeCloseTo(0.5, 5);
		expect(curve.material.color).toBe('#f472b6');
	});

	it('splits math.parametricCurve at a non-finite sample and closes when asked', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'pc',
					type: 'math.parametricCurve',
					props: { x: 't', y: '1 / t', range: [-1, 1], samples: 5 }
				}
			]
		});
		const state = rt.evaluate(0);
		const curves = state.items.filter((item) => item.key.startsWith('pc/curve-'));
		expect(curves).toHaveLength(2);
		expect(paramsOf(curves[0]!)).toEqual({
			points: [[-1, -1, 0], [-0.5, -2, 0]],
			closed: false
		});
		expect(paramsOf(curves[1]!)).toEqual({
			points: [[0.5, 2, 0], [1, 1, 0]],
			closed: false
		});

		const closed = runtimeFor({
			nodes: [
				{
					id: 'pc',
					type: 'math.parametricCurve',
					props: { x: 'cos(t)', y: 'sin(t)', samples: 4, closed: true }
				}
			]
		});
		expect(paramsOf(itemOf(closed.evaluate(0).items, 'pc/curve-0')).closed).toBe(true);
	});

	it('samples math.polarCurve in theta', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'po',
					type: 'math.polarCurve',
					props: { r: 'theta', range: [0, Math.PI], samples: 3, color: '#facc15' }
				}
			]
		});
		const curve = itemOf(rt.evaluate(0).items, 'po/curve-0');
		const points = paramsOf(curve).points as number[][];
		expect(points).toHaveLength(3);
		expect(points[0]![0]).toBeCloseTo(0, 5);
		expect(points[0]![1]).toBeCloseTo(0, 5);
		expect(points[1]![0]).toBeCloseTo(0, 5);
		expect(points[1]![1]).toBeCloseTo(Math.PI / 2, 5);
		expect(points[2]![0]).toBeCloseTo(-Math.PI, 5);
		expect(points[2]![1]).toBeCloseTo(0, 5);
		expect(curve.material.color).toBe('#facc15');
		expect(paramsOf(curve).closed).toBe(false);
	});

	it('draws math.unitCircle with radius, point and projections and follows props.angle', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'uc',
					type: 'math.unitCircle',
					props: { radius: 2, angle: Math.PI / 4, samples: 8 }
				}
			],
			animations: [
				{
					id: 'angle-move',
					target: 'uc',
					kind: 'keys',
					property: 'props.angle',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: Math.PI / 4 },
						{ at: 1, to: Math.PI / 2 }
					]
				}
			]
		});
		const state = rt.evaluate(0);
		const circle = itemOf(state.items, 'uc/circle');
		expect(circle.geometry!.kind).toBe('polyline');
		expect(paramsOf(circle).closed).toBe(true);
		expect(paramsOf(circle).points).toHaveLength(8);
		const diagonal = Math.SQRT2;
		const radiusLine = paramsOf(itemOf(state.items, 'uc/radius'));
		expect(radiusLine.from).toEqual([0, 0, 0]);
		expect(radiusLine.to[0]).toBeCloseTo(diagonal, 4);
		expect(radiusLine.to[1]).toBeCloseTo(diagonal, 4);
		const point = worldPosition(itemOf(state.items, 'uc/point'));
		expect(point[0]).toBeCloseTo(diagonal, 4);
		expect(point[1]).toBeCloseTo(diagonal, 4);
		expect(itemOf(state.items, 'uc/sin').geometry!.kind).toBe('line');
		expect(itemOf(state.items, 'uc/sin').material.line?.dashed).toBe(true);
		expect(paramsOf(itemOf(state.items, 'uc/sin')).to).toEqual([
			paramsOf(itemOf(state.items, 'uc/sin')).to[0],
			0,
			0
		]);
		expect(paramsOf(itemOf(state.items, 'uc/cos')).to).toEqual([
			0,
			paramsOf(itemOf(state.items, 'uc/cos')).to[1],
			0
		]);

		const end = rt.evaluate(1);
		const endPoint = worldPosition(itemOf(end.items, 'uc/point'));
		expect(endPoint[0]).toBeCloseTo(0, 4);
		expect(endPoint[1]).toBeCloseTo(2, 4);
		const endRadius = paramsOf(itemOf(end.items, 'uc/radius'));
		expect(endRadius.to[0]).toBeCloseTo(0, 4);
		expect(endRadius.to[1]).toBeCloseTo(2, 4);

		const plain = runtimeFor({
			nodes: [
				{
					id: 'uc',
					type: 'math.unitCircle',
					props: { showRadius: false, showProjections: false }
				}
			]
		});
		const plainKeys = plain.evaluate(0).items.map((item) => item.key);
		expect(plainKeys).toEqual(expect.arrayContaining(['uc/circle', 'uc/point']));
		expect(plainKeys).not.toContain('uc/radius');
		expect(plainKeys).not.toContain('uc/sin');
		expect(plainKeys).not.toContain('uc/cos');

		const noPoint = runtimeFor({
			nodes: [
				{
					id: 'uc',
					type: 'math.unitCircle',
					props: { showPoint: false }
				}
			]
		});
		const noPointKeys = noPoint.evaluate(0).items.map((item) => item.key);
		expect(noPointKeys).not.toContain('uc/point');
		expect(noPointKeys).toEqual(
			expect.arrayContaining(['uc/circle', 'uc/radius', 'uc/sin', 'uc/cos'])
		);
	});

	it('draws math.angleArc from one angle to another with optional rays', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'arc',
					type: 'math.angleArc',
					props: {
						at: [1, 1, 0],
						radius: 1,
						from: 0,
						to: Math.PI / 2,
						samples: 3,
						showRays: true,
						color: '#38bdf8'
					}
				}
			]
		});
		const state = rt.evaluate(0);
		const arc = itemOf(state.items, 'arc/arc');
		const points = paramsOf(arc).points as number[][];
		expect(points).toHaveLength(3);
		expect(points[0]).toEqual([2, 1, 0]);
		expect(points[1]![0]).toBeCloseTo(1 + Math.SQRT2 / 2, 5);
		expect(points[1]![1]).toBeCloseTo(1 + Math.SQRT2 / 2, 5);
		expect(points[2]![0]).toBeCloseTo(1, 5);
		expect(points[2]![1]).toBeCloseTo(2, 5);
		expect(arc.material.color).toBe('#38bdf8');
		const rayStart = paramsOf(itemOf(state.items, 'arc/ray-start'));
		expect(rayStart).toEqual({ from: [1, 1, 0], to: [2, 1, 0] });
		const rayEnd = paramsOf(itemOf(state.items, 'arc/ray-end'));
		expect(rayEnd.from).toEqual([1, 1, 0]);
		expect(rayEnd.to[0]).toBeCloseTo(1, 5);
		expect(rayEnd.to[1]).toBeCloseTo(2, 5);

		const zero = runtimeFor({
			nodes: [
				{ id: 'arc', type: 'math.angleArc', props: { from: 1, to: 1 } }
			]
		});
		expect(zero.evaluate(0).items).toHaveLength(0);
	});

	it('builds math.vectorField arrows at cell centers and skips zero vectors', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'vf',
					type: 'math.vectorField',
					props: {
						fx: '-y',
						fy: 'x',
						domain: [-1, 1, -1, 1],
						nx: 3,
						ny: 3,
						scale: 0.5,
						color: '#34d399'
					}
				}
			]
		});
		const arrows = rt.evaluate(0).items.filter((item) => item.key.startsWith('vf/arrow-'));
		expect(arrows).toHaveLength(8);
		// Cell (i = 2, j = 1) is at (2/3, 0): vector (-y, x) = (0, 2/3), scaled by 0.5.
		const arrow = paramsOf(itemOf(arrows, 'vf/arrow-1-2'));
		expect(arrow.from[0]).toBeCloseTo(2 / 3, 5);
		expect(arrow.from[1]).toBeCloseTo(0, 5);
		expect(arrow.to[0]).toBeCloseTo(2 / 3, 5);
		expect(arrow.to[1]).toBeCloseTo(1 / 3, 5);
		expect(arrow.to[2]).toBe(0);
		expect(itemOf(arrows, 'vf/arrow-1-2').material.color).toBe('#34d399');
	});

	it('normalizes math.vectorField arrows when asked and follows props.scale', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'vf',
					type: 'math.vectorField',
					props: {
						fx: '3',
						fy: '4',
						domain: [0, 1, 0, 1],
						nx: 1,
						ny: 1,
						normalize: true,
						scale: 2
					}
				}
			],
			animations: [
				{
					id: 'scale-up',
					target: 'vf',
					kind: 'keys',
					property: 'props.scale',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: 2 },
						{ at: 1, to: 1 }
					]
				}
			]
		});
		const arrow = paramsOf(itemOf(rt.evaluate(0).items, 'vf/arrow-0-0'));
		expect(arrow.from).toEqual([0.5, 0.5, 0]);
		expect(arrow.to[0]).toBeCloseTo(0.5 + 1.2, 5);
		expect(arrow.to[1]).toBeCloseTo(0.5 + 1.6, 5);
		const later = paramsOf(itemOf(rt.evaluate(1).items, 'vf/arrow-0-0'));
		expect(later.to[0]).toBeCloseTo(0.5 + 0.6, 5);
		expect(later.to[1]).toBeCloseTo(0.5 + 0.8, 5);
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

	it('multiplies and transposes 2x2 and 3x3 matrices', () => {
		// [1, 2; 3, 4] * [5, 6; 7, 8] = [19, 22; 43, 50]
		expect(evalExpr('matMul([1, 2], [3, 4], [5, 6], [7, 8])')).toEqual([
			[19, 22],
			[43, 50]
		]);
		// Row indexing on the result works in expressions.
		expect(evalExpr('math.matMul([1, 2], [3, 4], [5, 6], [7, 8])[1][0]')).toBe(43);
		expect(
			evalExpr('matMul([1, 0, 0], [0, 2, 0], [0, 0, 3], [0, 1, 0], [1, 0, 0], [0, 0, 1])')
		).toEqual([
			[0, 1, 0],
			[2, 0, 0],
			[0, 0, 3]
		]);
		expect(evalExpr('transpose([1, 2], [3, 4])')).toEqual([
			[1, 3],
			[2, 4]
		]);
		expect(evalExpr('transpose(1, 2, 3, 4)')).toEqual([
			[1, 3],
			[2, 4]
		]);
		expect(evalExpr('math.transpose([1, 2, 3], [4, 5, 6], [7, 8, 9])[2]')).toEqual([3, 6, 9]);
		expect(evalExpr('math.transpose(1, 2, 3, 4, 5, 6, 7, 8, 9)[0]')).toEqual([1, 4, 7]);
		expect(Number.isNaN(evalExpr('matMul([1, 2], [3, 4], [5, 6], [7, 8, 9])'))).toBe(true);
		expect(Number.isNaN(evalExpr('transpose([1, 2, 3], [4, 5, 6])'))).toBe(true);
	});

	it('builds identity matrices of size 2 and 3', () => {
		expect(evalExpr('identity(2)')).toEqual([
			[1, 0],
			[0, 1]
		]);
		expect(evalExpr('math.identity(3)')).toEqual([
			[1, 0, 0],
			[0, 1, 0],
			[0, 0, 1]
		]);
		expect(evalExpr('identity(3)[0][0]')).toBe(1);
		expect(evalExpr('identity(3)[0][1]')).toBe(0);
		expect(Number.isNaN(evalExpr('identity(4)'))).toBe(true);
	});

	it('computes 2x2 eigenvalues and unit eigenvectors', () => {
		// [2, 1; 1, 2] has eigenvalues 3 and 1 with vectors (1, 1)/sqrt(2) and (1, -1)/sqrt(2).
		const result = evalExpr('eigen2([2, 1], [1, 2])') as unknown as number[][];
		const s = Math.SQRT1_2;
		expect(result[0]![0]).toBeCloseTo(3, 8);
		expect(result[0]![1]).toBeCloseTo(1, 8);
		expect(result[1]![0]).toBeCloseTo(s, 8);
		expect(result[1]![1]).toBeCloseTo(s, 8);
		expect(result[2]![0]).toBeCloseTo(s, 8);
		expect(result[2]![1]).toBeCloseTo(-s, 8);
		// Diagonal matrix: vectors are the standard basis.
		const diagonal = evalExpr('math.eigen2(4, 0, 0, 2)') as unknown as number[][];
		expect(diagonal[0]).toEqual([4, 2]);
		expect(diagonal[1]).toEqual([1, 0]);
		expect(diagonal[2]).toEqual([0, 1]);
		// Rotation matrix [[0, -1], [1, 0]] has complex eigenvalues.
		expect(Number.isNaN(evalExpr('eigen2([0, -1], [1, 0])'))).toBe(true);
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
				'math.matVec',
				'math.matMul',
				'math.transpose',
				'math.identity',
				'math.eigen2'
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
				'math.angleArc',
				'math.axes',
				'math.functionGraph',
				'math.integralRegion',
				'math.linearTransform',
				'math.matrix',
				'math.numberLine',
				'math.parametricCurve',
				'math.polarCurve',
				'math.projection',
				'math.riemannSum',
				'math.rightAngle',
				'math.slopeField',
				'math.tangent',
				'math.unitCircle',
				'math.vector',
				'math.vectorField',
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
			'math.matVec',
			'math.matMul',
			'math.transpose',
			'math.identity',
			'math.eigen2'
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

	it('validates, compiles and evaluates all math example documents', () => {
		expect(mathExamples.map((example) => example.id)).toEqual([
			'vector-projection',
			'unit-circle',
			'polar-curves',
			'vector-field',
			'slope-field'
		]);
		const expectedKeys: Record<string, string[]> = {
			'vector-projection': ['axes/axis-x', 'vec-a/arrow', 'proj/projected', 'caption/text'],
			'unit-circle': [
				'axes/axis-x',
				'circle/circle',
				'circle/radius',
				'circle/point',
				'arc/arc',
				'arc/ray-start',
				'caption/text'
			],
			'polar-curves': ['axes/axis-x', 'rose/curve-0', 'spiral/curve-0', 'caption/text'],
			'vector-field': ['axes/axis-x', 'field/arrow-3-4', 'path/curve-0', 'caption/text'],
			'slope-field': ['axes/axis-x', 'field/arrow-8-8', 'field/point', 'caption/text']
		};
		for (const example of mathExamples) {
			const validation = validateDocument(example.document, { registry: REGISTRY });
			expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
			const compiled = compileScene(example.document, { registry: REGISTRY });
			expect(compiled.ok).toBe(true);
			const rt = createSceneRuntime(example.document, { registry: REGISTRY });
			const state = rt.evaluate(2.8);
			const keys = state.items.map((item) => item.key);
			expect(keys).toEqual(expect.arrayContaining(expectedKeys[example.id]!));
			const fa = rt.evaluate(2.8, undefined, { contentLocale: 'fa' });
			expect(itemOf(fa.items, 'caption/text').text!.dir).toBe('rtl');
		}
		const unitCircle = mathExamples.find((example) => example.id === 'unit-circle')!;
		const rt = createSceneRuntime(unitCircle.document, { registry: REGISTRY });
		const anglePoint = worldPosition(itemOf(rt.evaluate(0).items, 'circle/point'));
		expect(anglePoint[0]).toBeCloseTo(1, 4);
		expect(anglePoint[1]).toBeCloseTo(0, 4);
		const quarter = rt.evaluate(1);
		const arc = paramsOf(itemOf(quarter.items, 'arc/arc'));
		expect(arc.points.length).toBeGreaterThan(2);
		const last = arc.points[arc.points.length - 1] as number[];
		expect(last[0]).toBeCloseTo(0.35 * Math.cos(Math.PI / 2), 4);
		expect(last[1]).toBeCloseTo(0.35 * Math.sin(Math.PI / 2), 4);
	});

	it('binds the slope field example point to its ODE simulation', () => {
		const example = mathExamples.find((item) => item.id === 'slope-field')!;
		const rt = createSceneRuntime(example.document, { registry: REGISTRY });
		const start = rt.evaluate(0);
		expect(start.sim.ode?.outputs.position).toEqual([2, 0, 0]);
		const pointStart = worldPosition(itemOf(start.items, 'field/point'));
		expect(pointStart[0]).toBeCloseTo(2, 5);
		const pointStartY = pointStart[1];
		expect(pointStartY).toBeCloseTo(0, 5);
		const later = rt.evaluate(1);
		const point = worldPosition(itemOf(later.items, 'field/point'));
		expect(point[0]).toBeCloseTo(2 * Math.cos(1), 3);
		expect(point[1]).toBeCloseTo(2 * Math.sin(1), 3);
		const fa = rt.evaluate(1, undefined, { contentLocale: 'fa' });
		expect(itemOf(fa.items, 'caption/text').text!.dir).toBe('rtl');
	});

	it('includes the math module in the app registry', () => {
		expect(REGISTRY.listNodeTypes()).toContain('math.vector');
		expect(REGISTRY.listExamples('vector').some((example) => example.id === 'math.vector-projection')).toBe(true);
		expect(REGISTRY.listExamples('circle').some((example) => example.id === 'math.unit-circle')).toBe(true);
		expect(REGISTRY.listExamples('polar').some((example) => example.id === 'math.polar-curves')).toBe(true);
		expect(REGISTRY.listExamples('field').some((example) => example.id === 'math.vector-field')).toBe(true);
		expect(REGISTRY.listExamples('slope').some((example) => example.id === 'math.slope-field')).toBe(true);
	});
});
