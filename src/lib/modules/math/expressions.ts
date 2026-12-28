// Expression functions for the math module (Phase 7, MATH-003/MATH-005).
// Each function is pure and returns NaN for invalid arguments. Vector helpers
// work on vec2 and vec3 values; 2x2 matrices are passed as two vec2 rows and
// 3x3 matrices as three vec3 rows (or as 4 / 9 scalar arguments). Matrix
// results (matMul, transpose, identity, eigen2) are nested arrays of numbers;
// index them in an expression, e.g. matMul(...)[0]. The expression value type
// has no matrix form, so these results use a cast.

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

/** Matrix results are nested arrays; expressions index them, e.g. m[0][1]. */
function matrixValue(rows: number[][]): ExpressionValue {
	return rows as unknown as ExpressionValue;
}

function rowArgs(args: ExpressionValue[], count: number, size: number): number[][] | null {
	const rows: number[][] = [];
	for (let i = 0; i < count; i++) {
		const row = asVector(args[i]!);
		if (!row || row.length !== size) return null;
		rows.push(row);
	}
	return rows;
}

/** Read square rows: two vec2 rows or three vec3 rows (or 4 / 9 numbers). */
function squareMatrix(args: ExpressionValue[]): number[][] | null {
	if (args.length === 2) return rowArgs(args, 2, 2);
	if (args.length === 3) return rowArgs(args, 3, 3);
	if (args.length === 4) {
		const values = args.map(asNumber);
		if (!values.every((value) => Number.isFinite(value))) return null;
		return [
			[values[0]!, values[1]!],
			[values[2]!, values[3]!]
		];
	}
	if (args.length === 9) {
		const values = args.map(asNumber);
		if (!values.every((value) => Number.isFinite(value))) return null;
		return [values.slice(0, 3), values.slice(3, 6), values.slice(6, 9)];
	}
	return null;
}

function transposeRows(rows: number[][]): number[][] {
	return rows[0]!.map((_, column) => rows.map((row) => row[column]!));
}

function multiplyRows(a: number[][], b: number[][]): number[][] {
	return a.map((row) =>
		b[0]!.map((_, column) => row.reduce((sum, value, k) => sum + value * b[k]![column]!, 0))
	);
}

/** One unit eigenvector for a 2x2 matrix and one eigenvalue. */
function eigenVector2(a: number, b: number, c: number, d: number, lambda: number): [number, number] {
	if (Math.abs(b) < 1e-12 && Math.abs(c) < 1e-12) {
		return Math.abs(a - lambda) <= Math.abs(d - lambda) ? [1, 0] : [0, 1];
	}
	const row1: [number, number] = [a - lambda, b];
	const row2: [number, number] = [c, d - lambda];
	const [p, q] =
		Math.hypot(row1[0], row1[1]) >= Math.hypot(row2[0], row2[1]) ? row1 : row2;
	const length = Math.hypot(q, -p);
	if (!(length > 1e-12)) return [1, 0];
	return [q / length, -p / length];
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
		name: 'matMul',
		title: 'Matrix product',
		titleFa: 'ضرب ماتریس‌ها',
		summary:
			'Multiply two square matrices given as rows: two vec2 rows of A then two vec2 rows of B, or three vec3 rows of A then three vec3 rows of B. Returns rows of the product.',
		tags: ['math', 'linear-algebra'],
		args: { min: 4, max: 6 },
		returns: POLYMORPHIC,
		evaluate: (args) => {
			if (args.length === 4) {
				const a = rowArgs(args, 2, 2);
				const b = rowArgs(args.slice(2), 2, 2);
				if (!a || !b) return Number.NaN;
				return matrixValue(multiplyRows(a, b));
			}
			if (args.length === 6) {
				const a = rowArgs(args, 3, 3);
				const b = rowArgs(args.slice(3), 3, 3);
				if (!a || !b) return Number.NaN;
				return matrixValue(multiplyRows(a, b));
			}
			return Number.NaN;
		}
	},
	{
		name: 'transpose',
		title: 'Transpose',
		titleFa: 'ترانهاده',
		summary:
			'Transpose a square matrix given as rows: two vec2 rows, three vec3 rows, or 4 / 9 numbers in row order. Returns rows of the transpose.',
		tags: ['math', 'linear-algebra'],
		args: { min: 2, max: 9 },
		returns: POLYMORPHIC,
		evaluate: (args) => {
			const matrix = squareMatrix(args);
			if (!matrix) return Number.NaN;
			return matrixValue(transposeRows(matrix));
		}
	},
	{
		name: 'identity',
		title: 'Identity matrix',
		titleFa: 'ماتریس همانی',
		summary: 'Identity matrix of size 2 or 3, returned as rows.',
		tags: ['math', 'linear-algebra'],
		args: 1,
		returns: POLYMORPHIC,
		evaluate: (args) => {
			const size = asNumber(args[0]!);
			if (size !== 2 && size !== 3) return Number.NaN;
			const rows: number[][] = [];
			for (let r = 0; r < size; r++) {
				const row: number[] = [];
				for (let c = 0; c < size; c++) row.push(r === c ? 1 : 0);
				rows.push(row);
			}
			return matrixValue(rows);
		}
	},
	{
		name: 'eigen2',
		title: '2x2 eigenvalues and eigenvectors',
		titleFa: 'مقادیر و بردارهای ویژه ۲×۲',
		summary:
			'Eigenvalues and unit eigenvectors of a 2x2 matrix (two vec2 rows or four numbers). Returns [[lambda1, lambda2], vector1, vector2], with lambda1 >= lambda2; NaN for complex eigenvalues.',
		tags: ['math', 'linear-algebra'],
		args: { min: 2, max: 4 },
		returns: POLYMORPHIC,
		evaluate: (args) => {
			const matrix = squareMatrix(args);
			if (!matrix || matrix.length !== 2) return Number.NaN;
			const [[a, b], [c, d]] = matrix as [[number, number], [number, number]];
			const trace = a + d;
			const discriminant = (a - d) * (a - d) + 4 * b * c;
			if (discriminant < -1e-12) return Number.NaN;
			const root = Math.sqrt(Math.max(0, discriminant));
			const lambda1 = (trace + root) / 2;
			const lambda2 = (trace - root) / 2;
			const vector1 = eigenVector2(a, b, c, d, lambda1);
			const vector2 = eigenVector2(a, b, c, d, lambda2);
			return matrixValue([[lambda1, lambda2], vector1, vector2]);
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
