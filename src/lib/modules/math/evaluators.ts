// Evaluator node types of the math module (Phase 7, MATH-004/MATH-005/MATH-006):
// functionGraph, tangent, integralRegion, riemannSum, linearTransform,
// parametricCurve, polarCurve, unitCircle, angleArc and vectorField. They
// sample expressions per frame and return renderer-neutral derived items.

import { z } from '../../core/ir/z.ts';
import {
	BindableNumberSchema,
	BindableVec3Schema,
	ColorSchema
} from '../../core/ir/schema.ts';
import type { DerivedItem, NodeEvalInput, NodeTypeDef } from '../../core/module/sdk.ts';
import type { SceneNode, Vec3 } from '../../core/ir/types.ts';
import { mathFunctions } from './expressions.ts';
import { clamp, compileVars, compileX, functionTable, num, record, vec2, vec3 } from './shared.ts';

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

export const mathParametricCurveSchema = z.strictObject({
	x: z.string().min(1),
	y: z.string().min(1),
	range: z.tuple([BindableNumberSchema, BindableNumberSchema]).optional(),
	samples: z.number().int().min(2).max(2048).optional(),
	closed: z.boolean().optional(),
	jumpThreshold: z.number().positive().optional(),
	color: ColorSchema.optional(),
	lineWidth: z.number().positive().optional()
});

export const mathPolarCurveSchema = z.strictObject({
	r: z.string().min(1),
	range: z.tuple([BindableNumberSchema, BindableNumberSchema]).optional(),
	samples: z.number().int().min(2).max(2048).optional(),
	closed: z.boolean().optional(),
	jumpThreshold: z.number().positive().optional(),
	color: ColorSchema.optional(),
	lineWidth: z.number().positive().optional()
});

export const mathUnitCircleSchema = z.strictObject({
	radius: BindableNumberSchema.optional(),
	angle: BindableNumberSchema.optional(),
	showRadius: z.boolean().optional(),
	showProjections: z.boolean().optional(),
	showPoint: z.boolean().optional(),
	samples: z.number().int().min(8).max(512).optional(),
	color: ColorSchema.optional(),
	pointColor: ColorSchema.optional()
});

export const mathAngleArcSchema = z.strictObject({
	at: BindableVec3Schema.optional(),
	radius: BindableNumberSchema.optional(),
	from: BindableNumberSchema.optional(),
	to: BindableNumberSchema.optional(),
	samples: z.number().int().min(2).max(2048).optional(),
	showRays: z.boolean().optional(),
	color: ColorSchema.optional(),
	lineWidth: z.number().positive().optional()
});

export const mathVectorFieldSchema = z.strictObject({
	fx: z.string().min(1),
	fy: z.string().min(1),
	/** [x0, x1, y0, y1] in the XY plane. Default [-3, 3, -3, 3]. */
	domain: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
	nx: z.number().int().min(1).max(24).optional(),
	ny: z.number().int().min(1).max(24).optional(),
	scale: BindableNumberSchema.optional(),
	normalize: z.boolean().optional(),
	color: ColorSchema.optional(),
	shaftRadius: z.number().positive().optional(),
	headRadius: z.number().positive().optional(),
	headLength: z.number().positive().optional()
});

export const mathSlopeFieldSchema = z.strictObject({
	fx: z.string().min(1),
	fy: z.string().min(1),
	/** [x0, x1, y0, y1] in the XY plane. Default [-3, 3, -3, 3]. */
	domain: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
	nx: z.number().int().min(1).max(24).optional(),
	ny: z.number().int().min(1).max(24).optional(),
	scale: BindableNumberSchema.optional(),
	/** Unit-length arrows (direction field). Default true. */
	normalize: z.boolean().optional(),
	/** Optional state point, for example bound to a simulation: { "$sim": { "sim": "ode", "path": "position" } }. */
	point: BindableVec3Schema.optional(),
	pointRadius: z.number().positive().optional(),
	color: ColorSchema.optional(),
	pointColor: ColorSchema.optional(),
	shaftRadius: z.number().positive().optional(),
	headRadius: z.number().positive().optional(),
	headLength: z.number().positive().optional()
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
// Curves, trigonometry and vector fields (MATH-006)
// ---------------------------------------------------------------------------

const TWO_PI = 2 * Math.PI;

/** Split sampled points at large jumps (relative to the 5th-95th percentile span). */
function splitByJumps(points: Vec3[], jumpThreshold: number): Vec3[][] {
	if (points.length === 0) return [];
	const xs = points.map((point) => point[0]).sort((a, b) => a - b);
	const ys = points.map((point) => point[1]).sort((a, b) => a - b);
	const pct = (sorted: number[], q: number): number => sorted[Math.floor(q * (sorted.length - 1))]!;
	const typical = Math.max(
		1,
		pct(xs, 0.95) - pct(xs, 0.05),
		pct(ys, 0.95) - pct(ys, 0.05)
	);
	const threshold = Math.max(0.1, jumpThreshold) * typical;
	const segments: Vec3[][] = [];
	let current: Vec3[] = [];
	const flush = (): void => {
		if (current.length >= 2) segments.push(current);
		current = [];
	};
	for (const point of points) {
		const previous = current[current.length - 1];
		if (previous && Math.hypot(point[0] - previous[0], point[1] - previous[1]) > threshold) flush();
		current.push(point);
	}
	flush();
	return segments;
}

function lineMaterial(props: Record<string, unknown>): DerivedItem['material'] | undefined {
	const color = typeof props.color === 'string' ? props.color : undefined;
	const lineWidth = num(props.lineWidth, 0);
	if (color === undefined && lineWidth <= 0) return undefined;
	return {
		...(color !== undefined ? { color } : {}),
		...(lineWidth > 0 ? { line: { width: lineWidth } } : {})
	};
}

function curveItems(
	points: (Vec3 | null)[],
	closed: boolean,
	jumpThreshold: number,
	material: DerivedItem['material'] | undefined
): DerivedItem[] {
	const chunks: Vec3[][] = [];
	let current: Vec3[] = [];
	const flush = (): void => {
		if (current.length > 0) chunks.push(current);
		current = [];
	};
	for (const point of points) {
		if (point === null) {
			flush();
			continue;
		}
		current.push(point);
	}
	flush();
	const segments: Vec3[][] = [];
	for (const chunk of chunks) {
		for (const segment of splitByJumps(chunk, jumpThreshold)) segments.push(segment);
	}
	return segments.map((segment, index) => ({
		slot: `curve-${index}`,
		geometry: { kind: 'polyline', params: { points: segment, closed } },
		...(material !== undefined ? { material } : {})
	}));
}

function evaluateParametricCurve(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const xExpr = typeof props.x === 'string' ? props.x : '';
	const yExpr = typeof props.y === 'string' ? props.y : '';
	const xEval = compileVars(xExpr, ['t'], FUNCTIONS);
	const yEval = compileVars(yExpr, ['t'], FUNCTIONS);
	const [rawT0, rawT1] = Array.isArray(props.range) && props.range.length === 2
		? vec2(props.range, [0, TWO_PI])
		: ([0, TWO_PI] as [number, number]);
	const t0 = Math.min(rawT0, rawT1);
	const t1 = Math.max(rawT0, rawT1);
	if (!(t1 > t0)) return [];
	const samples = clamp(Math.floor(num(props.samples, 128)), 2, 2048);
	const points: (Vec3 | null)[] = [];
	for (let i = 0; i < samples; i++) {
		const t = t0 + ((t1 - t0) * i) / (samples - 1);
		const x = xEval.at({ t });
		const y = yEval.at({ t });
		points.push(Number.isFinite(x) && Number.isFinite(y) ? [x, y, 0] : null);
	}
	return curveItems(
		points,
		props.closed === true,
		num(props.jumpThreshold, 2),
		lineMaterial(props)
	);
}

function evaluatePolarCurve(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const rExpr = typeof props.r === 'string' ? props.r : '';
	const rEval = compileVars(rExpr, ['theta'], FUNCTIONS);
	const [rawT0, rawT1] = Array.isArray(props.range) && props.range.length === 2
		? vec2(props.range, [0, TWO_PI])
		: ([0, TWO_PI] as [number, number]);
	const t0 = Math.min(rawT0, rawT1);
	const t1 = Math.max(rawT0, rawT1);
	if (!(t1 > t0)) return [];
	const samples = clamp(Math.floor(num(props.samples, 256)), 2, 2048);
	const points: (Vec3 | null)[] = [];
	for (let i = 0; i < samples; i++) {
		const theta = t0 + ((t1 - t0) * i) / (samples - 1);
		const r = rEval.at({ theta });
		const x = r * Math.cos(theta);
		const y = r * Math.sin(theta);
		points.push(Number.isFinite(x) && Number.isFinite(y) ? [x, y, 0] : null);
	}
	return curveItems(
		points,
		props.closed === true,
		num(props.jumpThreshold, 2),
		lineMaterial(props)
	);
}

function evaluateUnitCircle(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const radius = Math.max(0.01, num(props.radius, 1));
	const angle = num(props.angle, 0);
	const samples = clamp(Math.floor(num(props.samples, 64)), 8, 512);
	const color = typeof props.color === 'string' ? props.color : undefined;
	const pointColor = typeof props.pointColor === 'string' ? props.pointColor : '#fbbf24';
	const circlePoints: Vec3[] = [];
	for (let i = 0; i < samples; i++) {
		const theta = (TWO_PI * i) / samples;
		circlePoints.push([radius * Math.cos(theta), radius * Math.sin(theta), 0]);
	}
	const px = radius * Math.cos(angle);
	const py = radius * Math.sin(angle);
	const items: DerivedItem[] = [
		{
			slot: 'circle',
			geometry: { kind: 'polyline', params: { points: circlePoints, closed: true } },
			...(color !== undefined ? { material: { color } } : {})
		}
	];
	if (props.showRadius !== false) {
		items.push({
			slot: 'radius',
			geometry: { kind: 'line', params: { from: [0, 0, 0], to: [px, py, 0] } },
			material: {
				...(color !== undefined ? { color } : {}),
				line: { width: 2 }
			}
		});
	}
	if (props.showProjections !== false) {
		const dashed = { line: { dashed: true, width: 2 } };
		items.push({
			slot: 'sin',
			geometry: { kind: 'line', params: { from: [px, py, 0], to: [px, 0, 0] } },
			material: dashed
		});
		items.push({
			slot: 'cos',
			geometry: { kind: 'line', params: { from: [px, py, 0], to: [0, py, 0] } },
			material: dashed
		});
	}
	if (props.showPoint !== false) {
		items.push({
			slot: 'point',
			geometry: { kind: 'circle', params: { radius: Math.max(0.04, radius * 0.05), filled: true } },
			transform: { position: [px, py, 0] },
			material: { color: pointColor }
		});
	}
	return items;
}

function evaluateAngleArc(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const at = vec3(props.at, [0, 0, 0]);
	const radius = Math.max(0.01, num(props.radius, 0.8));
	const from = num(props.from, 0);
	const to = num(props.to, Math.PI / 2);
	if (Math.abs(to - from) < 1e-9) return [];
	const samples = clamp(Math.floor(num(props.samples, 32)), 2, 2048);
	const points: Vec3[] = [];
	for (let i = 0; i < samples; i++) {
		const theta = from + ((to - from) * i) / (samples - 1);
		points.push([at[0] + radius * Math.cos(theta), at[1] + radius * Math.sin(theta), at[2]]);
	}
	const color = typeof props.color === 'string' ? props.color : undefined;
	const lineWidth = Math.max(0, num(props.lineWidth, 0));
	const material: DerivedItem['material'] | undefined =
		color !== undefined || lineWidth > 0
			? {
					...(color !== undefined ? { color } : {}),
					...(lineWidth > 0 ? { line: { width: lineWidth } } : {})
				}
			: undefined;
	const items: DerivedItem[] = [
		{
			slot: 'arc',
			geometry: { kind: 'polyline', params: { points, closed: false } },
			...(material !== undefined ? { material } : {})
		}
	];
	if (props.showRays === true) {
		const first = points[0]!;
		const last = points[points.length - 1]!;
		const rayMaterial = { ...(color !== undefined ? { color } : {}), line: { width: 1 } };
		items.push({
			slot: 'ray-start',
			geometry: { kind: 'line', params: { from: at, to: first } },
			material: rayMaterial
		});
		items.push({
			slot: 'ray-end',
			geometry: { kind: 'line', params: { from: at, to: last } },
			material: rayMaterial
		});
	}
	return items;
}

function evaluateVectorField(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const fxExpr = typeof props.fx === 'string' ? props.fx : '';
	const fyExpr = typeof props.fy === 'string' ? props.fy : '';
	const fxEval = compileVars(fxExpr, ['x', 'y'], FUNCTIONS);
	const fyEval = compileVars(fyExpr, ['x', 'y'], FUNCTIONS);
	const rawDomain = Array.isArray(props.domain) && props.domain.length === 4 ? props.domain : null;
	const rawX0 = rawDomain ? num(rawDomain[0], -3) : -3;
	const rawX1 = rawDomain ? num(rawDomain[1], 3) : 3;
	const rawY0 = rawDomain ? num(rawDomain[2], -3) : -3;
	const rawY1 = rawDomain ? num(rawDomain[3], 3) : 3;
	const [x0, x1] = rawX0 <= rawX1 ? [rawX0, rawX1] : [rawX1, rawX0];
	const [y0, y1] = rawY0 <= rawY1 ? [rawY0, rawY1] : [rawY1, rawY0];
	if (!(x1 > x0) || !(y1 > y0)) return [];
	const nx = clamp(Math.floor(num(props.nx, 9)), 1, 24);
	const ny = clamp(Math.floor(num(props.ny, 9)), 1, 24);
	const scale = Math.max(0, num(props.scale, 0.35));
	const normalize = props.normalize === true;
	const color = typeof props.color === 'string' ? props.color : undefined;
	const shaftRadius = Math.max(0.001, num(props.shaftRadius, 0.015));
	const headRadius = Math.max(0.002, num(props.headRadius, 0.05));
	const headLength = Math.max(0.002, num(props.headLength, 0.12));
	const items: DerivedItem[] = [];
	for (let j = 0; j < ny; j++) {
		const y = y0 + ((y1 - y0) * (j + 0.5)) / ny;
		for (let i = 0; i < nx; i++) {
			const x = x0 + ((x1 - x0) * (i + 0.5)) / nx;
			const vx = fxEval.at({ x, y });
			const vy = fyEval.at({ x, y });
			if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
			const magnitude = Math.hypot(vx, vy);
			if (!(magnitude > 1e-9)) continue;
			const factor = normalize ? scale / magnitude : scale;
			const dx = vx * factor;
			const dy = vy * factor;
			items.push({
				slot: `arrow-${j}-${i}`,
				geometry: {
					kind: 'arrow',
					params: {
						from: [x, y, 0],
						to: [x + dx, y + dy, 0],
						shaftRadius,
						headRadius,
						headLength
					}
				},
				...(color !== undefined ? { material: { color } } : {})
			});
		}
	}
	return items;
}

function evaluateSlopeField(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const fxExpr = typeof props.fx === 'string' ? props.fx : '';
	const fyExpr = typeof props.fy === 'string' ? props.fy : '';
	const fxEval = compileVars(fxExpr, ['x', 'y'], FUNCTIONS);
	const fyEval = compileVars(fyExpr, ['x', 'y'], FUNCTIONS);
	const rawDomain = Array.isArray(props.domain) && props.domain.length === 4 ? props.domain : null;
	const rawX0 = rawDomain ? num(rawDomain[0], -3) : -3;
	const rawX1 = rawDomain ? num(rawDomain[1], 3) : 3;
	const rawY0 = rawDomain ? num(rawDomain[2], -3) : -3;
	const rawY1 = rawDomain ? num(rawDomain[3], 3) : 3;
	const [x0, x1] = rawX0 <= rawX1 ? [rawX0, rawX1] : [rawX1, rawX0];
	const [y0, y1] = rawY0 <= rawY1 ? [rawY0, rawY1] : [rawY1, rawY0];
	if (!(x1 > x0) || !(y1 > y0)) return [];
	const nx = clamp(Math.floor(num(props.nx, 11)), 1, 24);
	const ny = clamp(Math.floor(num(props.ny, 11)), 1, 24);
	const scale = Math.max(0, num(props.scale, 0.35));
	const normalize = props.normalize !== false;
	const color = typeof props.color === 'string' ? props.color : undefined;
	const shaftRadius = Math.max(0.001, num(props.shaftRadius, 0.012));
	const headRadius = Math.max(0.002, num(props.headRadius, 0.045));
	const headLength = Math.max(0.002, num(props.headLength, 0.1));
	const items: DerivedItem[] = [];
	for (let j = 0; j < ny; j++) {
		const y = y0 + ((y1 - y0) * (j + 0.5)) / ny;
		for (let i = 0; i < nx; i++) {
			const x = x0 + ((x1 - x0) * (i + 0.5)) / nx;
			const vx = fxEval.at({ x, y });
			const vy = fyEval.at({ x, y });
			if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
			const magnitude = Math.hypot(vx, vy);
			if (!(magnitude > 1e-9)) continue;
			const factor = normalize ? scale / magnitude : scale;
			items.push({
				slot: `arrow-${j}-${i}`,
				geometry: {
					kind: 'arrow',
					params: {
						from: [x, y, 0],
						to: [x + vx * factor, y + vy * factor, 0],
						shaftRadius,
						headRadius,
						headLength
					}
				},
				...(color !== undefined ? { material: { color } } : {})
			});
		}
	}
	if (Array.isArray(props.point) && props.point.length === 3) {
		const point = vec3(props.point, [Number.NaN, Number.NaN, Number.NaN]);
		if (point.every((value) => Number.isFinite(value))) {
			const pointColor = typeof props.pointColor === 'string' ? props.pointColor : '#fbbf24';
			items.push({
				slot: 'point',
				geometry: {
					kind: 'circle',
					params: { radius: Math.max(0.01, num(props.pointRadius, 0.08)), filled: true }
				},
				transform: { position: point },
				material: { color: pointColor }
			});
		}
	}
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
	},
	{
		id: 'math.parametricCurve',
		title: 'Parametric curve',
		titleFa: 'منحنی پارامتری',
		summary: 'Plots x(t), y(t) in the XY plane over a parameter range; large jumps split the curve.',
		tags: ['math', 'curve', 'parametric', 'function'],
		animatable: ['props.x', 'props.y', 'props.range', 'props.samples', 'props.closed'],
		schema: mathParametricCurveSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateParametricCurve(input)
	},
	{
		id: 'math.polarCurve',
		title: 'Polar curve',
		titleFa: 'منحنی قطبی',
		summary: 'Plots r(theta) as a curve in the XY plane; large jumps split the curve.',
		tags: ['math', 'curve', 'polar', 'function'],
		animatable: ['props.r', 'props.range', 'props.samples', 'props.closed'],
		schema: mathPolarCurveSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluatePolarCurve(input)
	},
	{
		id: 'math.unitCircle',
		title: 'Unit circle',
		titleFa: 'دایره واحد',
		summary: 'Circle of a given radius with a radius line, an angle point and optional sine and cosine projections.',
		tags: ['math', 'trigonometry', 'circle', 'angle'],
		animatable: ['props.radius', 'props.angle', 'props.samples'],
		mvp: true,
		schema: mathUnitCircleSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateUnitCircle(input)
	},
	{
		id: 'math.angleArc',
		title: 'Angle arc',
		titleFa: 'کمان زاویه',
		summary: 'Arc from one angle to another around a vertex with an optional ray at each end.',
		tags: ['math', 'trigonometry', 'angle', 'arc'],
		animatable: ['props.at', 'props.radius', 'props.from', 'props.to', 'props.samples'],
		schema: mathAngleArcSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateAngleArc(input)
	},
	{
		id: 'math.vectorField',
		title: 'Vector field',
		titleFa: 'میدان برداری',
		summary: 'Grid of arrows for a 2D vector field (fx(x, y), fy(x, y)) over a rectangle.',
		tags: ['math', 'vector', 'field', 'calculus'],
		animatable: ['props.fx', 'props.fy', 'props.scale', 'props.normalize', 'props.color'],
		schema: mathVectorFieldSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateVectorField(input)
	},
	{
		id: 'math.slopeField',
		title: 'Slope field',
		titleFa: 'میدان شیب',
		summary:
			'Direction field of unit arrows for (fx(x, y), fy(x, y)) with an optional state point bound to a simulation.',
		tags: ['math', 'ode', 'slope-field', 'calculus'],
		animatable: ['props.fx', 'props.fy', 'props.scale', 'props.normalize', 'props.point', 'props.color'],
		schema: mathSlopeFieldSchema as unknown as NodeTypeDef['schema'],
		evaluate: (node: SceneNode, input) => evaluateSlopeField(input)
	}
];

export { record };
