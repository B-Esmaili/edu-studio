// Built-in expression functions and constants (docs section 6.4, EXPR-002).
// Every function is pure. Domain errors return NaN instead of throwing.

import type { ExprFunction, ExprValue } from './types.ts';

export const EXPR_CONSTANTS: Readonly<Record<string, number>> = {
	pi: Math.PI,
	tau: Math.PI * 2,
	e: Math.E
};

const num = (value: unknown): number => (typeof value === 'number' ? value : Number.NaN);

function vec(value: unknown): number[] | null {
	if (!Array.isArray(value)) return null;
	return value.every((part) => typeof part === 'number') ? (value as number[]) : null;
}

function sameSize(a: number[] | null, b: number[] | null): boolean {
	return a !== null && b !== null && a.length === b.length;
}

function unaryNumber(fn: (x: number) => number): ExprFunction['evaluate'] {
	return (args) => fn(num(args[0]));
}

function binaryNumber(fn: (a: number, b: number) => number): ExprFunction['evaluate'] {
	return (args) => fn(num(args[0]), num(args[1]));
}

function ternaryNumber(fn: (a: number, b: number, c: number) => number): ExprFunction['evaluate'] {
	return (args) => fn(num(args[0]), num(args[1]), num(args[2]));
}

function dot(a: number[], b: number[]): number {
	let sum = 0;
	for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
	return sum;
}

function vectorDefine(
	name: string,
	args: ExprFunction['args'],
	returns: ExprFunction['returns'],
	evaluate: ExprFunction['evaluate']
): [string, ExprFunction] {
	return [name, { name, args, returns, evaluate }];
}

const UNARY_MATH: Array<[string, (x: number) => number]> = [
	['sin', Math.sin],
	['cos', Math.cos],
	['tan', Math.tan],
	['asin', Math.asin],
	['acos', Math.acos],
	['atan', Math.atan],
	['abs', Math.abs],
	['sqrt', Math.sqrt],
	['cbrt', Math.cbrt],
	['exp', Math.exp],
	// 6.4 lists both "log" and "ln". Both are the natural logarithm.
	['log', Math.log],
	['ln', Math.log],
	['floor', Math.floor],
	['ceil', Math.ceil],
	['round', Math.round],
	['sign', Math.sign]
];

const BINARY_MATH: Array<[string, (a: number, b: number) => number]> = [
	['atan2', Math.atan2],
	['pow', Math.pow]
];

export const BUILTIN_FUNCTIONS: Readonly<Record<string, ExprFunction>> = Object.fromEntries([
	...UNARY_MATH.map(([name, fn]) =>
		vectorDefine(name, 1, 'number', unaryNumber(fn))
	),
	...BINARY_MATH.map(([name, fn]) =>
		vectorDefine(name, 2, 'number', binaryNumber(fn))
	),
	vectorDefine('hypot', { min: 2 }, 'number', (args) =>
		Math.hypot(...args.map((value) => num(value)))
	),
	vectorDefine('min', { min: 2 }, 'number', (args) => Math.min(...args.map((value) => num(value)))),
	vectorDefine('max', { min: 2 }, 'number', (args) => Math.max(...args.map((value) => num(value)))),
	vectorDefine('clamp', 3, 'number', ternaryNumber((x, lo, hi) => Math.min(Math.max(x, lo), hi))),
	vectorDefine('lerp', 3, 'number', ternaryNumber((a, b, t) => a + (b - a) * t)),
	vectorDefine('smoothstep', 3, 'number', ternaryNumber((edge0, edge1, x) => {
		const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
		return t * t * (3 - 2 * t);
	})),
	vectorDefine('vec', { min: 2, max: 3 }, 'vec3', (args) => args.map((value) => num(value)) as ExprValue),
	vectorDefine('add', 2, 'vec3', (args) => {
		const a = vec(args[0]);
		const b = vec(args[1]);
		if (!sameSize(a, b)) return Number.NaN;
		return a!.map((value, i) => value + b![i]!) as ExprValue;
	}),
	vectorDefine('sub', 2, 'vec3', (args) => {
		const a = vec(args[0]);
		const b = vec(args[1]);
		if (!sameSize(a, b)) return Number.NaN;
		return a!.map((value, i) => value - b![i]!) as ExprValue;
	}),
	vectorDefine('scale', 2, 'vec3', (args) => {
		const v = vec(args[0]);
		if (!v) return Number.NaN;
		const s = num(args[1]);
		return v.map((value) => value * s) as ExprValue;
	}),
	vectorDefine('dot', 2, 'number', (args) => {
		const a = vec(args[0]);
		const b = vec(args[1]);
		return sameSize(a, b) ? dot(a!, b!) : Number.NaN;
	}),
	vectorDefine('cross', 2, 'vec3', (args) => {
		const a = vec(args[0]);
		const b = vec(args[1]);
		if (!a || !b || a.length !== 3 || b.length !== 3) return Number.NaN;
		return [
			a[1]! * b[2]! - a[2]! * b[1]!,
			a[2]! * b[0]! - a[0]! * b[2]!,
			a[0]! * b[1]! - a[1]! * b[0]!
		] as ExprValue;
	}),
	vectorDefine('length', 1, 'number', (args) => {
		const v = vec(args[0]);
		return v ? Math.sqrt(dot(v, v)) : Number.NaN;
	}),
	vectorDefine('normalize', 1, 'vec3', (args) => {
		const v = vec(args[0]);
		if (!v) return Number.NaN;
		const len = Math.sqrt(dot(v, v));
		if (len === 0) return v.map(() => Number.NaN) as ExprValue;
		return v.map((value) => value / len) as ExprValue;
	}),
	vectorDefine('project', 2, 'vec3', (args) => {
		const a = vec(args[0]);
		const b = vec(args[1]);
		if (!sameSize(a, b)) return Number.NaN;
		const bb = dot(b!, b!);
		if (bb === 0) return a!.map(() => Number.NaN) as ExprValue;
		const factor = dot(a!, b!) / bb;
		return b!.map((value) => value * factor) as ExprValue;
	}),
	// Deterministic value noise in [0, 1). No unseeded randomness.
	vectorDefine('noise', 2, 'number', (args) => noise(num(args[0]), num(args[1])))
]);

/** 32-bit integer hash mapped to [0, 1). Deterministic across platforms. */
function hash01(seed: number, cell: number): number {
	let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(cell | 0, 0x85ebca6b)) >>> 0;
	h ^= h >>> 16;
	h = Math.imul(h, 0x7feb352d);
	h ^= h >>> 15;
	h = Math.imul(h, 0x846ca68b);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}

/** Smooth 1D value noise: hash samples at integer cells and interpolate. */
function noise(seed: number, x: number): number {
	if (!Number.isFinite(seed) || !Number.isFinite(x)) return Number.NaN;
	const cell = Math.floor(x);
	const fraction = x - cell;
	const smooth = fraction * fraction * (3 - 2 * fraction);
	return hash01(seed, cell) * (1 - smooth) + hash01(seed, cell + 1) * smooth;
}
