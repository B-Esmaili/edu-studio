// Curve evaluator tests (GEOM-002, docs section 8.3).

import { describe, expect, it } from 'vitest';
import {
	CURVE_LUT_SIZE,
	curvePointAt,
	evaluateCurve,
	type FunctionCurveEvaluator
} from '../../../src/lib/core/geometry/curves.ts';
import { compileExpression } from '../../../src/lib/core/expr/index.ts';
import { evaluateExpression } from '../../../src/lib/core/expr/evaluate.ts';
import type { CurveSpec } from '../../../src/lib/core/ir/types.ts';

/** Expression evaluator bound to the `value` variable, as scene code does. */
const evalFunction: FunctionCurveEvaluator = (source, x) => {
	const compiled = compileExpression(source);
	if (!compiled.ast) throw new Error('bad test expression');
	const result = evaluateExpression(compiled.ast, { value: x });
	if (typeof result !== 'number') throw new Error('expected a number');
	return result;
};

function curveOf(spec: CurveSpec, options = {}) {
	const result = evaluateCurve(spec, options);
	if (!result.ok) throw new Error(`curve failed: ${result.issues.map((i) => i.code).join(', ')}`);
	return result;
}

function near(a: number, b: number, tolerance = 1e-3): void {
	expect(Math.abs(a - b)).toBeLessThan(tolerance);
}

describe('curve evaluator (GEOM-002)', () => {
	it('flattens polylines, closes loops and builds the arc-length table', () => {
		const line = curveOf({
			kind: 'polyline',
			points: [
				[0, 0, 0],
				[3, 0, 0],
				[3, 4, 0]
			]
		});
		near(line.curve.length, 7, 1e-6);
		expect(line.curve.points.length).toBe(3);
		expect(line.curve.closed).toBe(false);
		expect(line.curve.lut.lengths.length).toBe(CURVE_LUT_SIZE + 1);
		near(line.curve.lut.lengths[0]!, 0, 1e-9);
		near(line.curve.lut.lengths[CURVE_LUT_SIZE]!, 7, 1e-6);
		const mid = curvePointAt(line.curve, 0.5);
		near(mid[0], 3, 1e-6);
		near(mid[1], 0.5, 1e-6);

		const square = curveOf({
			kind: 'polyline',
			closed: true,
			points: [
				[0, 0, 0],
				[1, 0, 0],
				[1, 1, 0],
				[0, 1, 0]
			]
		});
		expect(square.curve.points.length).toBe(5);
		near(square.curve.length, 4, 1e-6);
		const end = curvePointAt(square.curve, 1);
		near(end[0], 0, 1e-6);
		near(end[1], 0, 1e-6);
	});

	it('flattens arcs with a tolerance-based segment count', () => {
		const quarter = curveOf({
			kind: 'arc',
			center: [0, 0, 0],
			radius: 2,
			startAngle: 0,
			endAngle: Math.PI / 2,
			plane: 'xy'
		});
		near(quarter.curve.length, Math.PI, 0.02);
		const first = quarter.curve.points[0]!;
		const last = quarter.curve.points[quarter.curve.points.length - 1]!;
		near(first[0], 2, 1e-6);
		near(last[1], 2, 1e-6);
		expect(quarter.curve.closed).toBe(false);

		const full = curveOf({
			kind: 'arc',
			center: [1, 2, 3],
			radius: 1,
			startAngle: 0,
			endAngle: Math.PI * 2,
			plane: 'xz'
		});
		expect(full.curve.closed).toBe(true);
		near(full.curve.length, Math.PI * 2, 0.05);
		// The arc lies in the XZ plane at y = 2.
		for (const point of full.curve.points) near(point[1], 2, 1e-9);

		const coarse = curveOf(
			{ kind: 'arc', center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: Math.PI },
			{ tolerance: 0.5 }
		);
		const fine = curveOf(
			{ kind: 'arc', center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: Math.PI },
			{ tolerance: 0.001 }
		);
		expect(fine.curve.points.length).toBeGreaterThan(coarse.curve.points.length);
	});

	it('flattens quadratic and cubic beziers through their endpoints', () => {
		const quad = curveOf({
			kind: 'bezier',
			points: [
				[0, 0, 0],
				[1, 1, 0],
				[2, 0, 0]
			]
		});
		const first = quad.curve.points[0]!;
		const last = quad.curve.points[quad.curve.points.length - 1]!;
		near(first[0], 0, 1e-6);
		near(last[0], 2, 1e-6);
		near(last[1], 0, 1e-6);
		const top = Math.max(...quad.curve.points.map((point) => point[1]));
		near(top, 0.5, 0.02);

		const cubic = curveOf({
			kind: 'bezier',
			points: [
				[0, 0, 0],
				[0, 1, 0],
				[1, 1, 0],
				[1, 0, 0]
			]
		});
		const cLast = cubic.curve.points[cubic.curve.points.length - 1]!;
		near(cLast[0], 1, 1e-6);
		expect(cubic.curve.length).toBeGreaterThan(1);
		expect(cubic.curve.length).toBeLessThan(2);
	});

	it('interpolates catmullRom curves and passes through the control points', () => {
		const open = curveOf({
			kind: 'catmullRom',
			points: [
				[0, 0, 0],
				[1, 1, 0],
				[2, 0, 0]
			]
		});
		const start = open.curve.points[0]!;
		const end = open.curve.points[open.curve.points.length - 1]!;
		near(start[0], 0, 1e-6);
		near(end[0], 2, 1e-6);
		expect(open.curve.points.some((p) => Math.abs(p[0] - 1) < 0.05 && Math.abs(p[1] - 1) < 0.06)).toBe(true);

		const straight = curveOf({
			kind: 'catmullRom',
			points: [
				[0, 0, 0],
				[3, 0, 0]
			]
		});
		near(straight.curve.length, 3, 1e-6);

		const closed = curveOf({
			kind: 'catmullRom',
			closed: true,
			points: [
				[0, 0, 0],
				[1, 0, 0],
				[1, 1, 0],
				[0, 1, 0]
			]
		});
		expect(closed.curve.closed).toBe(true);
		expect(closed.curve.length).toBeGreaterThan(3.5);
	});

	it('builds helices along an axis', () => {
		const helix = curveOf({ kind: 'helix', radius: 1, pitch: 0.5, turns: 2, axis: 'y' });
		const last = helix.curve.points[helix.curve.points.length - 1]!;
		near(last[1], 1, 1e-6);
		near(last[0], 1, 1e-3);
		near(last[2], 0, 1e-3);
		// 2 turns: the arc length is longer than the circle circumference of 2 turns.
		expect(helix.curve.length).toBeGreaterThan(2 * Math.PI * 2 * 0.9);
		const ys = helix.curve.points.map((point) => point[1]);
		near(Math.min(...ys), 0, 1e-9);
		near(Math.max(...ys), 1, 1e-6);
		const xHelix = curveOf({ kind: 'helix', radius: 1, pitch: 1, turns: 1, axis: 'x' });
		near(xHelix.curve.points[xHelix.curve.points.length - 1]![0], 1, 1e-6);
	});

	it('samples function curves with the injected evaluator and warns on jumps', () => {
		const wave = curveOf(
			{ kind: 'function', of: 'sin(value)', range: [0, Math.PI * 2], component: 'y' },
			{ evalFunction }
		);
		expect(wave.curve.points.length).toBe(65);
		const first = wave.curve.points[0]!;
		const last = wave.curve.points[wave.curve.points.length - 1]!;
		near(first[0], 0, 1e-9);
		near(first[1], 0, 0.01);
		near(last[0], Math.PI * 2, 1e-9);
		near(last[1], 0, 0.01);
		const peak = Math.max(...wave.curve.points.map((point) => point[1]));
		near(peak, 1, 0.01);

		const jump = evaluateCurve(
			{ kind: 'function', of: 'value < 0.5 ? 0 : 100', range: [0, 1], component: 'y' },
			{ evalFunction }
		);
		expect(jump.ok).toBe(true);
		expect(jump.issues.some((issue) => issue.code === 'GEOM_SAMPLE_JUMP')).toBe(true);

		const missing = evaluateCurve({
			kind: 'function',
			of: 'sin(value)',
			range: [0, 1],
			component: 'y'
		});
		expect(missing.ok).toBe(false);
		if (!missing.ok) expect(missing.issues[0]?.code).toBe('GEOM_DEGENERATE');

		const infinite = evaluateCurve(
			{ kind: 'function', of: '1 / value', range: [0, 1], component: 'y' },
			{ evalFunction }
		);
		expect(infinite.ok).toBe(false);
	});

	it('returns diagnostics for bad curve input instead of throwing', () => {
		const badPolyline = evaluateCurve({ kind: 'polyline', points: [[0, 0, 0], [0, 0, 0]] });
		expect(badPolyline.ok).toBe(false);
		const zeroArc = evaluateCurve({
			kind: 'arc',
			center: [0, 0, 0],
			radius: 1,
			startAngle: 1,
			endAngle: 1
		});
		expect(zeroArc.ok).toBe(false);
		if (!zeroArc.ok) expect(zeroArc.issues[0]?.code).toBe('GEOM_DEGENERATE');
		const badHelix = evaluateCurve({ kind: 'helix', radius: -1, pitch: 1, turns: 1 });
		expect(badHelix.ok).toBe(false);
		const badBezier = evaluateCurve({
			kind: 'bezier',
			points: [
				[0, 0, 0],
				[Number.NaN, 0, 0],
				[1, 0, 0]
			]
		});
		expect(badBezier.ok).toBe(false);
	});

	it('clamps arc-length queries to the curve', () => {
		const line = curveOf({
			kind: 'polyline',
			points: [
				[0, 0, 0],
				[2, 0, 0]
			]
		});
		const before = curvePointAt(line.curve, -1);
		const after = curvePointAt(line.curve, 2);
		near(before[0], 0, 1e-9);
		near(after[0], 2, 1e-9);
	});
});
