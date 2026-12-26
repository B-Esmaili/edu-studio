// Curve evaluation (GEOM-002, docs section 8.3).
//
// Every CurveSpec becomes a CurvePolyline: flattened points in world units,
// cumulative arc lengths and a 256-sample arc-length lookup table. Results are
// deterministic: segment counts come from a fixed tolerance formula, with no
// randomness and no time-based limits.
//
// Function curves need the expression engine, which sits outside the geometry
// layer (docs section 5.1). The caller passes an evaluator; without one, a
// function curve returns an error diagnostic instead of throwing.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import type { CurveSpec } from '../ir/types.ts';

export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

/** Default flattening tolerance in world units (docs section 8.1). */
export const DEFAULT_CURVE_TOLERANCE = 0.01;
/** Arc-length lookup table size (docs section 8.3). */
export const CURVE_LUT_SIZE = 256;

const MAX_CURVE_SEGMENTS = 1024;

export interface CurveLut {
	/** Arc length at each sample, 0 .. length. */
	lengths: Float64Array;
	/** Curve parameter (0..1) at each sample. */
	params: Float64Array;
}

export interface CurvePolyline {
	points: Vec3[];
	/** Cumulative arc length at each point; starts at 0. */
	cumulativeLengths: number[];
	length: number;
	closed: boolean;
	lut: CurveLut;
}

/** Evaluates a function expression at parameter `x` (bound to the `value` variable). */
export type FunctionCurveEvaluator = (source: string, x: number) => number;

export interface CurveOptions {
	/** Flattening tolerance in world units. Default 0.01. */
	tolerance?: number;
	/** Expression evaluator for `function` curves. */
	evalFunction?: FunctionCurveEvaluator;
}

export type CurveResult =
	| { ok: true; curve: CurvePolyline; issues: Diagnostic[] }
	| { ok: false; issues: Diagnostic[] };

function degenerate(path: string, hint: string): Diagnostic {
	return createDiagnostic('GEOM_DEGENERATE', { path, hint });
}

function isFiniteVec3(value: readonly number[]): boolean {
	return value.length === 3 && value.every((part) => Number.isFinite(part));
}

/** Segment count from a control length and tolerance: fixed, deterministic formula. */
function segmentsForLength(length: number, tolerance: number): number {
	const step = Math.max(1e-6, tolerance * 8);
	return Math.min(MAX_CURVE_SEGMENTS, Math.max(8, Math.ceil(length / step)));
}

/** Segment count for an arc or helix: angular step from the chord tolerance. */
function segmentsForArc(radius: number, sweep: number, tolerance: number): number {
	if (sweep <= 0) return 0;
	const ratio = tolerance >= 2 * radius ? 1 : Math.max(-1, 1 - tolerance / radius);
	const step = 2 * Math.acos(ratio);
	const count = step <= 1e-12 ? MAX_CURVE_SEGMENTS : Math.ceil(sweep / step);
	return Math.min(MAX_CURVE_SEGMENTS, Math.max(4, count));
}

function pointDistance(a: Vec3, b: Vec3): number {
	return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function polylineLength(points: readonly Vec3[]): number {
	let total = 0;
	for (let i = 1; i < points.length; i++) total += pointDistance(points[i - 1]!, points[i]!);
	return total;
}

function buildLut(points: readonly Vec3[], cumulative: readonly number[], length: number): CurveLut {
	const lengths = new Float64Array(CURVE_LUT_SIZE + 1);
	const params = new Float64Array(CURVE_LUT_SIZE + 1);
	if (length <= 0) return { lengths, params };
	let segment = 0;
	const last = points.length - 1;
	for (let i = 0; i <= CURVE_LUT_SIZE; i++) {
		const target = (i / CURVE_LUT_SIZE) * length;
		lengths[i] = target;
		if (i === CURVE_LUT_SIZE) {
			params[i] = last;
			continue;
		}
		while (segment < last - 1 && cumulative[segment + 1]! < target) segment++;
		const spanStart = cumulative[segment]!;
		const spanLength = cumulative[segment + 1]! - spanStart;
		const local = spanLength > 0 ? (target - spanStart) / spanLength : 0;
		params[i] = segment + Math.min(1, Math.max(0, local));
	}
	return { lengths, params };
}

function makeCurve(points: Vec3[], closed: boolean): CurvePolyline {
	if (closed && points.length > 1) {
		const first = points[0]!;
		const last = points[points.length - 1]!;
		if (pointDistance(first, last) > 1e-12) points = [...points, [first[0], first[1], first[2]]];
	}
	const cumulativeLengths: number[] = [0];
	for (let i = 1; i < points.length; i++) {
		cumulativeLengths.push(cumulativeLengths[i - 1]! + pointDistance(points[i - 1]!, points[i]!));
	}
	const length = cumulativeLengths[cumulativeLengths.length - 1] ?? 0;
	return { points, cumulativeLengths, length, closed, lut: buildLut(points, cumulativeLengths, length) };
}

function arcSweep(startAngle: number, endAngle: number): number {
	const sweep = endAngle - startAngle;
	return sweep === 0 ? 0 : sweep;
}

function flattenBezier(points: readonly Vec3[], tolerance: number): Vec3[] {
	const control = polylineLength(points);
	const segments = segmentsForLength(control, tolerance);
	const out: Vec3[] = [];
	const quad = points.length === 3;
	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		const u = 1 - t;
		if (quad) {
			const [p0, p1, p2] = points as [Vec3, Vec3, Vec3];
			out.push([
				u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
				u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
				u * u * p0[2] + 2 * u * t * p1[2] + t * t * p2[2]
			]);
		} else {
			const [p0, p1, p2, p3] = points as [Vec3, Vec3, Vec3, Vec3];
			const a = u * u * u;
			const b = 3 * u * u * t;
			const c = 3 * u * t * t;
			const d = t * t * t;
			out.push([
				a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
				a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
				a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]
			]);
		}
	}
	return out;
}

function flattenCatmullRom(
	points: readonly Vec3[],
	closed: boolean,
	tension: number,
	tolerance: number
): Vec3[] {
	const count = points.length;
	if (count === 2 && !closed) {
		const segments = segmentsForLength(pointDistance(points[0]!, points[1]!), tolerance);
		return Array.from({ length: segments + 1 }, (_, i): Vec3 => {
			const t = i / segments;
			return [
				points[0]![0] + (points[1]![0] - points[0]![0]) * t,
				points[0]![1] + (points[1]![1] - points[0]![1]) * t,
				points[0]![2] + (points[1]![2] - points[0]![2]) * t
			];
		});
	}
	const at = (index: number): Vec3 => {
		const wrapped = closed ? ((index % count) + count) % count : Math.min(count - 1, Math.max(0, index));
		return points[wrapped]!;
	};
	const spans = closed ? count : count - 1;
	const control = closed ? polylineLength([...points, points[0]!]) : polylineLength(points);
	const perSpan = Math.max(2, Math.ceil(segmentsForLength(control, tolerance) / spans));
	const out: Vec3[] = [];
	for (let span = 0; span < spans; span++) {
		const p0 = at(span - 1);
		const p1 = at(span);
		const p2 = at(span + 1);
		const p3 = at(span + 2);
		const m1: Vec3 = [0, 0, 0];
		const m2: Vec3 = [0, 0, 0];
		for (let axis = 0; axis < 3; axis++) {
			const d0 = closed ? p2[axis]! - p0[axis]! : span === 0 ? p2[axis]! - p1[axis]! : p2[axis]! - p0[axis]!;
			const d1 = closed
				? p3[axis]! - p1[axis]!
				: span === spans - 1
					? p2[axis]! - p1[axis]!
					: p3[axis]! - p1[axis]!;
			m1[axis] = tension * d0;
			m2[axis] = tension * d1;
		}
		for (let step = 0; step <= perSpan; step++) {
			if (span > 0 && step === 0) continue;
			const t = step / perSpan;
			const t2 = t * t;
			const t3 = t2 * t;
			const h00 = 2 * t3 - 3 * t2 + 1;
			const h10 = t3 - 2 * t2 + t;
			const h01 = -2 * t3 + 3 * t2;
			const h11 = t3 - t2;
			out.push([
				h00 * p1[0] + h10 * m1[0] + h01 * p2[0] + h11 * m2[0],
				h00 * p1[1] + h10 * m1[1] + h01 * p2[1] + h11 * m2[1],
				h00 * p1[2] + h10 * m1[2] + h01 * p2[2] + h11 * m2[2]
			]);
		}
	}
	return out;
}

const FUNCTION_CURVE_SEGMENTS = 64;

function flattenFunction(
	spec: Extract<CurveSpec, { kind: 'function' }>,
	evalFunction: FunctionCurveEvaluator
): { ok: true; points: Vec3[]; issues: Diagnostic[] } | { ok: false; issues: Diagnostic[] } {
	const [a, b] = spec.range;
	if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) {
		return { ok: false, issues: [degenerate('range', 'Use a finite range with different start and end values.')] };
	}
	const segments = FUNCTION_CURVE_SEGMENTS;
	const step = (b - a) / segments;
	const points: Vec3[] = [];
	const issues: Diagnostic[] = [];
	let previous = Number.NaN;
	let jumpReported = false;
	const plane = spec.axis ?? 'xy';
	for (let i = 0; i <= segments; i++) {
		const x = i === segments ? b : a + step * i;
		let value: number;
		try {
			value = evalFunction(spec.of, x);
		} catch {
			return { ok: false, issues: [degenerate('of', 'The function expression could not be evaluated.')] };
		}
		if (!Number.isFinite(value)) {
			return { ok: false, issues: [degenerate('of', 'The function expression returned a non-finite value.')] };
		}
		if (i > 0 && Math.abs(value - previous) > Math.max(10, Math.abs(b - a) * 2) && !jumpReported) {
			jumpReported = true;
			issues.push(
				createDiagnostic('GEOM_SAMPLE_JUMP', {
					path: 'of',
					hint: 'The curve jumps between two samples. Split the curve or narrow the range.'
				})
			);
		}
		previous = value;
		// The parameter runs along the first plane axis; the value goes on the
		// second axis for component "y", or on the first axis for component "x".
		if (plane === 'xz') {
			points.push(spec.component === 'y' ? [x, 0, value] : [value, 0, x]);
		} else {
			points.push(spec.component === 'y' ? [x, value, 0] : [value, x, 0]);
		}
	}
	return { ok: true, points, issues };
}

/** Point on the curve at normalized arc length `progress` (0..1, clamped). */
export function curvePointAt(curve: CurvePolyline, progress: number): Vec3 {
	const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
	const first = curve.points[0];
	if (!first) return [0, 0, 0];
	if (curve.length <= 0) return [first[0], first[1], first[2]];
	const target = p * curve.length;
	const cumulative = curve.cumulativeLengths;
	let lo = 0;
	let hi = cumulative.length - 1;
	while (lo < hi - 1) {
		const mid = (lo + hi) >> 1;
		if (cumulative[mid]! <= target) lo = mid;
		else hi = mid;
	}
	const a = curve.points[lo]!;
	const b = curve.points[hi]!;
	const spanStart = cumulative[lo]!;
	const span = cumulative[hi]! - spanStart;
	const t = span > 0 ? Math.min(1, Math.max(0, (target - spanStart) / span)) : 0;
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Evaluate a CurveSpec into a flattened polyline with arc-length data. */
export function evaluateCurve(spec: CurveSpec, options: CurveOptions = {}): CurveResult {
	const tolerance = Math.max(1e-6, options.tolerance ?? DEFAULT_CURVE_TOLERANCE);
	switch (spec.kind) {
		case 'polyline': {
			if (spec.points.length < 2 || !spec.points.every(isFiniteVec3)) {
				return { ok: false, issues: [degenerate('points', 'A polyline needs at least two finite points.')] };
			}
			const points = spec.points.map((p): Vec3 => [p[0], p[1], p[2]]);
			const curve = makeCurve(points, spec.closed ?? false);
			if (curve.length < 1e-9) {
				return { ok: false, issues: [degenerate('points', 'A polyline needs at least two different points.')] };
			}
			return { ok: true, curve, issues: [] };
		}
		case 'arc': {
			if (!isFiniteVec3(spec.center) || !Number.isFinite(spec.radius) || spec.radius <= 0) {
				return { ok: false, issues: [degenerate('radius', 'An arc needs a finite center and a positive radius.')] };
			}
			const sweep = arcSweep(spec.startAngle, spec.endAngle);
			if (sweep === 0 || !Number.isFinite(sweep)) {
				return { ok: false, issues: [degenerate('endAngle', 'An arc needs a non-zero angle sweep.')] };
			}
			const segments = segmentsForArc(spec.radius, Math.abs(sweep), tolerance);
			const plane = spec.plane ?? 'xy';
			const points: Vec3[] = [];
			for (let i = 0; i <= segments; i++) {
				const angle = spec.startAngle + (sweep * i) / segments;
				const cos = Math.cos(angle) * spec.radius;
				const sin = Math.sin(angle) * spec.radius;
				const [cx, cy, cz] = spec.center;
				if (plane === 'xz') points.push([cx + cos, cy, cz + sin]);
				else if (plane === 'yz') points.push([cx, cy + cos, cz + sin]);
				else points.push([cx + cos, cy + sin, cz]);
			}
			return {
				ok: true,
				curve: makeCurve(points, sweep % (Math.PI * 2) === 0),
				issues: []
			};
		}
		case 'bezier': {
			if (!spec.points.every(isFiniteVec3)) {
				return { ok: false, issues: [degenerate('points', 'Bezier control points must be finite.')] };
			}
			const points = flattenBezier(
				spec.points.map((p): Vec3 => [p[0], p[1], p[2]]),
				tolerance
			);
			return { ok: true, curve: makeCurve(points, false), issues: [] };
		}
		case 'catmullRom': {
			if (spec.points.length < 2 || !spec.points.every(isFiniteVec3)) {
				return { ok: false, issues: [degenerate('points', 'A catmullRom curve needs at least two finite points.')] };
			}
			const tension = spec.tension ?? 0.5;
			if (!Number.isFinite(tension)) {
				return { ok: false, issues: [degenerate('tension', 'The tension must be a finite number.')] };
			}
			const closed = spec.closed ?? false;
			const points = flattenCatmullRom(
				spec.points.map((p): Vec3 => [p[0], p[1], p[2]]),
				closed,
				tension,
				tolerance
			);
			return { ok: true, curve: makeCurve(points, closed), issues: [] };
		}
		case 'helix': {
			if (!Number.isFinite(spec.radius) || spec.radius <= 0 || !Number.isFinite(spec.pitch) || !Number.isFinite(spec.turns) || spec.turns <= 0) {
				return { ok: false, issues: [degenerate('radius', 'A helix needs a positive radius, pitch and turns.')] };
			}
			const sweep = spec.turns * Math.PI * 2;
			const segments = segmentsForArc(spec.radius, sweep, tolerance);
			const axis = spec.axis ?? 'y';
			const rise = spec.pitch * spec.turns;
			const points: Vec3[] = [];
			for (let i = 0; i <= segments; i++) {
				const t = i / segments;
				const angle = sweep * t;
				const u = spec.radius * Math.cos(angle);
				const v = spec.radius * Math.sin(angle);
				const w = rise * t;
				if (axis === 'x') points.push([w, u, v]);
				else if (axis === 'z') points.push([u, v, w]);
				else points.push([u, w, v]);
			}
			return { ok: true, curve: makeCurve(points, false), issues: [] };
		}
		case 'function': {
			if (!options.evalFunction) {
				return {
					ok: false,
					issues: [
						degenerate('of', 'Function curves need an expression evaluator. Pass evalFunction in the curve options.')
					]
				};
			}
			const flat = flattenFunction(spec, options.evalFunction);
			if (!flat.ok) return { ok: false, issues: flat.issues };
			return { ok: true, curve: makeCurve(flat.points, false), issues: flat.issues };
		}
	}
}
