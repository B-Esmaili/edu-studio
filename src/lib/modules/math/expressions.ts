// Expression functions for the math module (Phase 7, MATH-003/MATH-005).
// Each function is pure and returns NaN for invalid arguments. Vector helpers
// work on vec2 and vec3 values; 2x2 matrices are passed as two vec2 rows and
// 3x3 matrices as three vec3 rows (or as 4 / 9 scalar arguments).

import type {
	ExpressionFunctionDef,
	ExpressionReturnType,
	ExpressionValue
} from '../../core/module/sdk.ts';

// Size-polymorphic functions return vec2 or vec3 depending on the input. The
// SDK return type list has no 'unknown'; the type checker accepts it through
// the registry signature (ExprType includes 'unknown').
const POLYMORPHIC = 'unknown' as unknown as ExpressionReturnType;

function asNumber(value: ExpressionValue): number {
	return typeof value === 'number' ? value : Number.NaN;
}

function asVector(value: ExpressionValue): number[] | null {
	if (!Array.isArray(value)) return null;
	return value.every((part) => typeof part === 'number') ? (value as number[]) : null;
}

function toValue(values: number[]): ExpressionValue {
	return values.length === 2 ? ([values[0]!, values[1]!] as ExpressionValue) : ([values[0]!, values[1]!, values[2]!] as ExpressionValue);
}

function dot(a: readonly number[], b: readonly number[]): number {
	let sum = 0;
	for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
	return sum;
}

function project(a: readonly number[], b: readonly number[]): number[] | null {
	const bb = dot(b, b);
	if (!(bb > 0)) return null;
	const factor = dot(a, b) / bb;
	return b.map((value) => value * factor);
}

export const mathFunctions: ExpressionFunctionDef[] = [
	{
		name: 'deg',
		title: 'Degrees',
		titleFa: 'درجه',
		summary: 'Convert radians to degrees.',
		tags: ['math', 'trigonometry'],
		args: 1,
		returns: 'number',
		evaluate: (args) => (asNumber(args[0]!) * 180) / Math.PI
	},
	{
		name: 'rad',
		title: 'Radians',
		titleFa: 'رادیان',
		summary: 'Convert degrees to radians.',
		tags: ['math', 'trigonometry'],
		args: 1,
		returns: 'number',
		evaluate: (args) => (asNumber(args[0]!) * Math.PI) / 180
	},
	{
		name: 'reject',
		title: 'Reject',
		titleFa: 'رد بردار',
		summary: 'Component of vector a perpendicular to vector b (a - project(a, b)).',
		tags: ['math', 'vector'],
		args: 2,
		returns: POLYMORPHIC,
		evaluate: (args) => {
			const a = asVector(args[0]!);
			const b = asVector(args[1]!);
			if (!a || !b || a.length !== b.length) return Number.NaN;
			const projected = project(a, b);
			if (!projected) return Number.NaN;
			return toValue(a.map((value, i) => value - projected[i]!));
		}
	},
	{
		name: 'angleBetween',
		title: 'Angle between vectors',
		titleFa: 'زاویه بین دو بردار',
		summary: 'Angle between two vectors in radians, in [0, pi].',
		tags: ['math', 'vector'],
		args: 2,
		returns: 'number',
		evaluate: (args) => {
			const a = asVector(args[0]!);
			const b = asVector(args[1]!);
			if (!a || !b || a.length !== b.length) return Number.NaN;
			const la = Math.sqrt(dot(a, a));
			const lb = Math.sqrt(dot(b, b));
			if (!(la > 0) || !(lb > 0)) return Number.NaN;
			const cosine = Math.max(-1, Math.min(1, dot(a, b) / (la * lb)));
			return Math.acos(cosine);
		}
	},
	{
		name: 'midpoint',
		title: 'Midpoint',
		titleFa: 'نقطه میانی',
		summary: 'Point halfway between two vectors or points.',
		tags: ['math', 'vector'],
		args: 2,
		returns: POLYMORPHIC,
		evaluate: (args) => {
			const a = asVector(args[0]!);
			const b = asVector(args[1]!);
			if (!a || !b || a.length !== b.length) return Number.NaN;
			return toValue(a.map((value, i) => (value + b[i]!) / 2));
		}
	},
	{
		name: 'rotate',
		title: 'Rotate vector',
		titleFa: 'چرخش بردار',
		summary: 'Rotate a vec2 or vec3 vector around the z axis by an angle in radians.',
		tags: ['math', 'vector'],
		args: 2,
		returns: POLYMORPHIC,
		evaluate: (args) => {
			const v = asVector(args[0]!);
			const angle = asNumber(args[1]!);
			if (!v || (v.length !== 2 && v.length !== 3)) return Number.NaN;
			const c = Math.cos(angle);
			const s = Math.sin(angle);
			const out = [v[0]! * c - v[1]! * s, v[0]! * s + v[1]! * c];
			if (v.length === 3) out.push(v[2]!);
			return toValue(out);
		}
	},
	{
		name: 'det2',
		title: '2x2 determinant',
		titleFa: 'دترمینان ۲×۲',
		summary: 'Determinant of a 2x2 matrix given as two vec2 rows or four numbers [a, b, c, d].',
		tags: ['math', 'linear-algebra'],
		args: { min: 2, max: 4 },
		returns: 'number',
		evaluate: (args) => {
			if (args.length === 2) {
				const r1 = asVector(args[0]!);
				const r2 = asVector(args[1]!);
				if (!r1 || !r2 || r1.length !== 2 || r2.length !== 2) return Number.NaN;
				return r1[0]! * r2[1]! - r1[1]! * r2[0]!;
			}
			if (args.length === 4) {
				const [a, b, c, d] = args.map(asNumber);
				return a! * d! - b! * c!;
			}
			return Number.NaN;
		}
	},
	{
		name: 'det3',
		title: '3x3 determinant',
		titleFa: 'دترمینان ۳×۳',
		summary: 'Determinant of a 3x3 matrix given as three vec3 rows or nine numbers in row order.',
		tags: ['math', 'linear-algebra'],
		args: { min: 3, max: 9 },
		returns: 'number',
		evaluate: (args) => {
			if (args.length === 3) {
				const r1 = asVector(args[0]!);
				const r2 = asVector(args[1]!);
				const r3 = asVector(args[2]!);
				if (!r1 || !r2 || !r3 || r1.length !== 3 || r2.length !== 3 || r3.length !== 3) {
					return Number.NaN;
				}
				return (
					r1[0]! * (r2[1]! * r3[2]! - r2[2]! * r3[1]!) -
					r1[1]! * (r2[0]! * r3[2]! - r2[2]! * r3[0]!) +
					r1[2]! * (r2[0]! * r3[1]! - r2[1]! * r3[0]!)
				);
			}
			if (args.length === 9) {
				const m = args.map(asNumber);
				return (
					m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) -
					m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) +
					m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!)
				);
			}
			return Number.NaN;
		}
	},
	{
		name: 'matVec',
		title: 'Matrix times vector',
		titleFa: 'ماتریس ضرب در بردار',
		summary:
			'Multiply a matrix by a vector. Pass the rows then the vector: two vec2 rows + vec2 for 2D, or three vec3 rows + vec3 for 3D.',
		tags: ['math', 'linear-algebra'],
		args: { min: 3, max: 4 },
		returns: POLYMORPHIC,
		evaluate: (args) => {
			const vector = asVector(args[args.length - 1]!);
			if (!vector) return Number.NaN;
			const rows: number[][] = [];
			for (let i = 0; i < args.length - 1; i++) {
				const row = asVector(args[i]!);
				if (!row) return Number.NaN;
				rows.push(row);
			}
			if (rows.length !== vector.length) return Number.NaN;
			if (rows.some((row) => row.length !== vector.length)) return Number.NaN;
			const out = rows.map((row) => dot(row, vector));
			return toValue(out);
		}
	}
];
