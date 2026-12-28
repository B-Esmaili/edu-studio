// Evaluator node types of the math module (Phase 7, MATH-004/MATH-005):
// functionGraph, tangent, integralRegion, riemannSum and linearTransform. They
// sample expressions per frame and return renderer-neutral derived items.

import { z } from '../../core/ir/z.ts';
import {
	BindableNumberSchema,
	ColorSchema
} from '../../core/ir/schema.ts';
import type { DerivedItem, NodeEvalInput, NodeTypeDef } from '../../core/module/sdk.ts';
import type { SceneNode, Vec3 } from '../../core/ir/types.ts';
import { mathFunctions } from './expressions.ts';
import { clamp, compileX, functionTable, num, record, vec2 } from './shared.ts';

const FUNCTIONS = functionTable(mathFunctions);

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

export const mathFunctionGraphSchema = z.strictObject({
	of: z.string().min(1),
	domain: z.tuple([BindableNumberSchema, BindableNumberSchema]).optional(),
	samples: z.number().int().min(2).max(2048).optional(),
	color: ColorSchema.optional(),
	lineWidth: z.number().positive().optional(),
	jumpThreshold: z.number().positive().optional()
});

export const mathTangentSchema = z.strictObject({
	of: z.string().min(1),
	at: BindableNumberSchema.optional(),
	derivative: z.string().min(1).optional(),
	length: BindableNumberSchema.optional(),
	h: z.number().positive().optional(),
	pointRadius: z.number().positive().optional(),
	lineColor: ColorSchema.optional(),
	pointColor: ColorSchema.optional()
});

export const mathIntegralRegionSchema = z.strictObject({
	of: z.string().min(1),
	a: BindableNumberSchema.optional(),
	b: BindableNumberSchema.optional(),
	samples: z.number().int().min(2).max(2048).optional(),
	baseline: z.number().optional(),
	color: ColorSchema.optional()
});

export const mathRiemannSumSchema = z.strictObject({
	of: z.string().min(1),
	a: BindableNumberSchema.optional(),
	b: BindableNumberSchema.optional(),
	count: BindableNumberSchema.optional(),
	mode: z.enum(['left', 'right', 'midpoint']).optional(),
	depth: z.number().positive().optional(),
	color: ColorSchema.optional()
});

export const mathLinearTransformSchema = z.strictObject({
	/** Row-major 2x2 matrix [m00, m01, m10, m11]. Default identity. */
	matrix: z
		.tuple([BindableNumberSchema, BindableNumberSchema, BindableNumberSchema, BindableNumberSchema])
		.optional(),
	range: BindableNumberSchema.optional(),
	step: z.number().positive().optional(),
	showGrid: z.boolean().optional(),
	showBasis: z.boolean().optional(),
	points: z.array(z.tuple([z.number(), z.number()])).max(64).optional(),
	gridColor: ColorSchema.optional(),
	xColor: ColorSchema.optional(),
	yColor: ColorSchema.optional(),
	pointRadius: z.number().positive().optional(),
	pointColor: ColorSchema.optional()
});

// ---------------------------------------------------------------------------
// Evaluators
// ---------------------------------------------------------------------------

function evaluateFunctionGraph(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const of = typeof props.of === 'string' ? props.of : '';
	const evaluator = compileX(of, FUNCTIONS);
	const [rawX0, rawX1] = Array.isArray(props.domain) && props.domain.length === 2
		? vec2(props.domain, [-4, 4])
		: ([-4, 4] as [number, number]);
	const x0 = Math.min(rawX0, rawX1);
	const x1 = Math.max(rawX0, rawX1);
	if (!(x1 > x0)) return [];
	const samples = clamp(Math.floor(num(props.samples, 128)), 2, 2048);
	const ys: number[] = [];
	const xs: number[] = [];
	for (let i = 0; i < samples; i++) {
		const x = x0 + ((x1 - x0) * i) / (samples - 1);
		xs.push(x);
		ys.push(evaluator.at(x));
	}
	const finite = ys.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
	if (finite.length === 0) return [];
	const lo = finite[Math.floor(0.05 * (finite.length - 1))]!;
	const hi = finite[Math.ceil(0.95 * (finite.length - 1))]!;
	const typicalRange = hi - lo;
	const threshold = Math.max(0.1, num(props.jumpThreshold, 2)) * Math.max(1, typicalRange);
	const segments: Vec3[][] = [];
	let current: Vec3[] = [];
	const flush = (): void => {
		if (current.length >= 2) segments.push(current);
		current = [];
	};
	let previous: number | null = null;
	for (let i = 0; i < samples; i++) {
		const y = ys[i]!;
		if (!Number.isFinite(y)) {
			flush();
			previous = null;
			continue;
		}
		if (previous !== null && Math.abs(y - previous) > threshold) flush();
		current.push([xs[i]!, y, 0]);
		previous = y;
	}
	flush();
	const color = typeof props.color === 'string' ? props.color : undefined;
	const lineWidth = num(props.lineWidth, 0);
	const material: DerivedItem['material'] = {
		...(color !== undefined ? { color } : {}),
		...(lineWidth > 0 ? { line: { width: lineWidth } } : {})
	};
	const hasMaterial = color !== undefined || lineWidth > 0;
	return segments.map((points, index) => ({
		slot: `curve-${index}`,
		geometry: { kind: 'polyline', params: { points, closed: false } },
		...(hasMaterial ? { material } : {})
	}));
}

function evaluateTangent(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const of = typeof props.of === 'string' ? props.of : '';
	const evaluator = compileX(of, FUNCTIONS);
	const x = num(props.at, 0);
	const y = evaluator.at(x);
	if (!Number.isFinite(y)) return [];
	const h = num(props.h, 1e-4);
	let slope: number;
	if (typeof props.derivative === 'string' && props.derivative.trim().length > 0) {
		slope = compileX(props.derivative, FUNCTIONS).at(x);
	} else {
		const forward = evaluator.at(x + h);
		const backward = evaluator.at(x - h);
		slope = (forward - backward) / (2 * h);
	}
	const length = Math.max(0.01, num(props.length, 1.5));
	const half = length / 2;
	const lineColor = typeof props.lineColor === 'string' ? props.lineColor : undefined;
	const pointColor = typeof props.pointColor === 'string' ? props.pointColor : '#fbbf24';
	const pointRadius = Math.max(0.01, num(props.pointRadius, 0.08));
	let from: Vec3;
	let to: Vec3;
	if (Number.isFinite(slope)) {
		from = [x - half, y - slope * half, 0];
		to = [x + half, y + slope * half, 0];
	} else {
		from = [x, y - half, 0];
		to = [x, y + half, 0];
	}
	return [
		{
			slot: 'line',
			geometry: { kind: 'line', params: { from, to } },
			material: {
				...(lineColor !== undefined ? { color: lineColor } : {}),
				line: { width: 2 }
			}
		},
		{
			slot: 'point',
			geometry: { kind: 'circle', params: { radius: pointRadius, filled: true } },
			transform: { position: [x, y, 0] },
			material: { color: pointColor }
		}
	];
}

function evaluateIntegralRegion(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const of = typeof props.of === 'string' ? props.of : '';
	const evaluator = compileX(of, FUNCTIONS);
	let a = num(props.a, 0);
	let b = num(props.b, 1);
	if (b < a) [a, b] = [b, a];
	if (!(b > a)) return [];
	const baseline = num(props.baseline, 0);
	const samples = clamp(Math.floor(num(props.samples, 64)), 2, 2048);
	const points: [number, number][] = [[a, baseline]];
	for (let i = 0; i < samples; i++) {
		const x = a + ((b - a) * i) / (samples - 1);
		const y = evaluator.at(x);
		if (!Number.isFinite(y)) return [];
		points.push([x, y]);
	}
	points.push([b, baseline]);
	const color = typeof props.color === 'string' ? props.color : undefined;
	return [
		{
			slot: 'region',
			geometry: { kind: 'polygon', params: { points, filled: true, triangulate: 'earcut' } },
			...(color !== undefined ? { material: { color } } : { opacity: 0.55 })
		}
	];
}

function evaluateRiemannSum(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const of = typeof props.of === 'string' ? props.of : '';
	const evaluator = compileX(of, FUNCTIONS);
	let a = num(props.a, 0);
	let b = num(props.b, 1);
	if (b < a) [a, b] = [b, a];
	if (!(b > a)) return [];
	const count = clamp(Math.floor(num(props.count, 8)), 1, 256);
	const mode = props.mode === 'right' || props.mode === 'midpoint' ? props.mode : 'left';
	const depth = Math.max(0.005, num(props.depth, 0.06));
	const dx = (b - a) / count;
	const color = typeof props.color === 'string' ? props.color : undefined;
	const items: DerivedItem[] = [];
	for (let i = 0; i < count; i++) {
		const left = a + i * dx;
		const sampleX = mode === 'left' ? left : mode === 'right' ? left + dx : left + dx / 2;
		const y = evaluator.at(sampleX);
		if (!Number.isFinite(y)) continue;
		const height = Math.abs(y);
		if (height < 1e-9) continue;
		items.push({
			slot: `rect-${i}`,
			geometry: { kind: 'box', params: { size: [dx, height, depth] } },
			transform: { position: [left + dx / 2, y / 2, 0] },
			...(color !== undefined ? { material: { color } } : { opacity: 0.35 })
		});
	}
	return items;
}

function evaluateLinearTransform(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const rawMatrix =
		Array.isArray(props.matrix) && props.matrix.length === 4
			? props.matrix.map((value) => num(value, Number.NaN))
			: [1, 0, 0, 1];
	const m = rawMatrix.every((value) => Number.isFinite(value)) ? rawMatrix : [1, 0, 0, 1];
	const [m00, m01, m10, m11] = [m[0]!, m[1]!, m[2]!, m[3]!];
	const map = (x: number, y: number): [number, number] => [m00 * x + m01 * y, m10 * x + m11 * y];
	const range = clamp(num(props.range, 2), 0, 12);
	const step = Math.max(0.25, num(props.step, 1));
	const gridColor = typeof props.gridColor === 'string' ? props.gridColor : undefined;
	const items: DerivedItem[] = [];
	if (props.showGrid !== false && range > 0) {
		const limit = Math.floor(range / step + 1e-9);
		for (let k = -limit; k <= limit; k++) {
			const value = k * step;
			const v0 = map(value, -range);
			const v1 = map(value, range);
			items.push({
				slot: `grid-v-${k + limit}`,
				geometry: { kind: 'line', params: { from: [v0[0], v0[1], 0], to: [v1[0], v1[1], 0] } },
				...(gridColor !== undefined ? { material: { color: gridColor } } : { opacity: 0.45 })
			});
			const h0 = map(-range, value);
			const h1 = map(range, value);
			items.push({
				slot: `grid-h-${k + limit}`,
				geometry: { kind: 'line', params: { from: [h0[0], h0[1], 0], to: [h1[0], h1[1], 0] } },
				...(gridColor !== undefined ? { material: { color: gridColor } } : { opacity: 0.45 })
			});
		}
	}
	if (props.showBasis !== false) {
		const xTip = map(1, 0);
		const yTip = map(0, 1);
		const arrow = (from: Vec3, to: Vec3) => ({
			kind: 'arrow' as const,
			params: { from, to, shaftRadius: 0.03, headRadius: 0.09, headLength: 0.24 }
		});
		items.push({
			slot: 'basis-x',
			geometry: arrow([0, 0, 0], [xTip[0], xTip[1], 0]),
			material: { color: typeof props.xColor === 'string' ? props.xColor : '#f87171' }
		});
		items.push({
			slot: 'basis-y',
			geometry: arrow([0, 0, 0], [yTip[0], yTip[1], 0]),
			material: { color: typeof props.yColor === 'string' ? props.yColor : '#60a5fa' }
		});
	}
	const rawPoints = Array.isArray(props.points) ? props.points : [];
	const radius = Math.max(0.01, num(props.pointRadius, 0.08));
	const pointColor = typeof props.pointColor === 'string' ? props.pointColor : undefined;
	rawPoints.forEach((raw, index) => {
		if (!Array.isArray(raw) || raw.length !== 2) return;
		const px = num(raw[0], Number.NaN);
		const py = num(raw[1], Number.NaN);
		if (!Number.isFinite(px) || !Number.isFinite(py)) return;
		const mapped = map(px, py);
		items.push({
			slot: `point-${index}`,
			geometry: { kind: 'circle', params: { radius, filled: true } },
			transform: { position: [mapped[0], mapped[1], 0] },
			...(pointColor !== undefined ? { material: { color: pointColor } } : {})
		});
	});
	return items;
}

// ---------------------------------------------------------------------------
// Node definitions
// ---------------------------------------------------------------------------

export const mathEvaluatorNodes: NodeTypeDef[] = [
	{
		id: 'math.functionGraph',
		title: 'Function graph',
		titleFa: 'نمودار تابع',
		summary: 'Plots y = f(x) over a domain by sampling an expression in x; jumps split the curve.',
		tags: ['math', 'function', 'graph', 'calculus'],
		animatable: ['props.of', 'props.domain', 'props.samples', 'props.color'],
		schema: mathFunctionGraphSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateFunctionGraph(input)
	},
	{
		id: 'math.tangent',
		title: 'Tangent line',
		titleFa: 'خط مماس',
		summary: 'Tangent line and point at x = at for a function expression; slope uses central difference or a derivative expression.',
		tags: ['math', 'tangent', 'derivative', 'calculus'],
		animatable: ['props.of', 'props.at', 'props.derivative', 'props.length'],
		schema: mathTangentSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateTangent(input)
	},
	{
		id: 'math.integralRegion',
		title: 'Integral region',
		titleFa: 'ناحیه انتگرال',
		summary: 'Filled region between a function curve and a baseline from a to b.',
		tags: ['math', 'integral', 'area', 'calculus'],
		animatable: ['props.of', 'props.a', 'props.b', 'props.samples', 'props.baseline'],
		schema: mathIntegralRegionSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateIntegralRegion(input)
	},
	{
		id: 'math.riemannSum',
		title: 'Riemann sum',
		titleFa: 'جمع ریمان',
		summary: 'Rectangles under a function curve for left, right or midpoint Riemann sums.',
		tags: ['math', 'integral', 'riemann', 'calculus'],
		animatable: ['props.of', 'props.a', 'props.b', 'props.count', 'props.mode'],
		schema: mathRiemannSumSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateRiemannSum(input)
	},
	{
		id: 'math.linearTransform',
		title: 'Linear transform',
		titleFa: 'تبدیل خطی',
		summary: 'Warped grid, transformed basis vectors and tracked points for a 2x2 matrix.',
		tags: ['math', 'linear-algebra', 'matrix', 'transform'],
		animatable: ['props.matrix', 'props.range', 'props.points'],
		schema: mathLinearTransformSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateLinearTransform(input)
	}
];

export { record };
