// Interpolators for animated values (docs section 9.5, ANIM-002).
//
// Value kinds:
// - number: linear after ease; eased progress may overshoot (easeOutBack)
// - vec2 / vec3: component-wise linear
// - rotation (Euler XYZ vec3): shortest-arc quaternion slerp, returned as Euler
// - scale: number or vec3, linear; a uniform number broadcasts to a vec3
// - color: sRGB hex mixed in OKLab, alpha mixed linearly
// - boolean / enum / text / other: step (changes at the end of the segment)
//
// Pure functions that never throw. Invalid or mismatched values fall back to
// a step. Rotation and color clamp the eased progress to [0, 1].

import { clampUnit, type EasingFunction } from './easing.ts';

export type InterpolationKind =
	| 'number'
	| 'vec2'
	| 'vec3'
	| 'rotation'
	| 'scale'
	| 'color'
	| 'step';

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/** Linear interpolation. u outside [0, 1] extrapolates. */
export function lerp(from: number, to: number, u: number): number {
	return from + (to - from) * u;
}

/** Step interpolation: the value changes only at the end of the segment. */
export function stepValue<T>(from: T, to: T, u: number): T {
	return u >= 1 ? to : from;
}

export function isVec2(value: unknown): value is [number, number] {
	return (
		Array.isArray(value) &&
		value.length === 2 &&
		isFiniteNumber(value[0]) &&
		isFiniteNumber(value[1])
	);
}

export function isVec3(value: unknown): value is [number, number, number] {
	return (
		Array.isArray(value) &&
		value.length === 3 &&
		isFiniteNumber(value[0]) &&
		isFiniteNumber(value[1]) &&
		isFiniteNumber(value[2])
	);
}

// ---------------------------------------------------------------------------
// Scale
// ---------------------------------------------------------------------------

function scaleVector(value: unknown): [number, number, number] | null {
	if (isFiniteNumber(value)) return [value, value, value];
	if (isVec3(value)) return [value[0], value[1], value[2]];
	return null;
}

/**
 * Interpolate a scale value. Two numbers give a number; a number and a vec3
 * (or two vec3s) give a vec3, with a number broadcast as [s, s, s].
 */
export function interpolateScale(from: unknown, to: unknown, u: number): unknown {
	if (isFiniteNumber(from) && isFiniteNumber(to)) return lerp(from, to, u);
	const a = scaleVector(from);
	const b = scaleVector(to);
	if (a === null || b === null) return stepValue(from, to, u);
	return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
}

// ---------------------------------------------------------------------------
// Rotation: Euler XYZ <-> quaternion, shortest-arc slerp
// ---------------------------------------------------------------------------

export interface Quaternion {
	x: number;
	y: number;
	z: number;
	w: number;
}

/** Convert Euler angles [x, y, z] in radians (order XYZ) to a quaternion. */
export function eulerToQuaternion(euler: readonly number[]): Quaternion {
	const x = euler[0] ?? 0;
	const y = euler[1] ?? 0;
	const z = euler[2] ?? 0;
	const c1 = Math.cos(x / 2);
	const c2 = Math.cos(y / 2);
	const c3 = Math.cos(z / 2);
	const s1 = Math.sin(x / 2);
	const s2 = Math.sin(y / 2);
	const s3 = Math.sin(z / 2);
	return {
		x: s1 * c2 * c3 + c1 * s2 * s3,
		y: c1 * s2 * c3 - s1 * c2 * s3,
		z: c1 * c2 * s3 + s1 * s2 * c3,
		w: c1 * c2 * c3 - s1 * s2 * s3
	};
}

/** Convert a quaternion to Euler angles [x, y, z] in radians (order XYZ). */
export function quaternionToEuler(q: Quaternion): [number, number, number] {
	const x = q.x;
	const y = q.y;
	const z = q.z;
	const w = q.w;
	const x2 = x + x;
	const y2 = y + y;
	const z2 = z + z;
	const xx = x * x2;
	const xy = x * y2;
	const xz = x * z2;
	const yy = y * y2;
	const yz = y * z2;
	const zz = z * z2;
	const wx = w * x2;
	const wy = w * y2;
	const wz = w * z2;
	const m11 = 1 - (yy + zz);
	const m12 = xy - wz;
	const m13 = xz + wy;
	const m21 = xy + wz;
	const m22 = 1 - (xx + zz);
	const m23 = yz - wx;
	const m32 = yz + wx;
	const m33 = 1 - (xx + yy);

	const ey = Math.asin(Math.min(1, Math.max(-1, m13)));
	let ex: number;
	let ez: number;
	if (Math.abs(m13) < 0.9999999) {
		ex = Math.atan2(-m23, m33);
		ez = Math.atan2(-m12, m11);
	} else {
		ex = Math.atan2(m32, m22);
		ez = 0;
	}
	return [ex, ey, ez];
}

function normalizeQuaternion(q: Quaternion): Quaternion {
	const length = Math.hypot(q.x, q.y, q.z, q.w);
	if (!(length > 0)) return { x: 0, y: 0, z: 0, w: 1 };
	return { x: q.x / length, y: q.y / length, z: q.z / length, w: q.w / length };
}

/** Shortest-arc spherical interpolation between two quaternions. */
export function quaternionSlerp(from: Quaternion, to: Quaternion, u: number): Quaternion {
	const t = clampUnit(u);
	if (t <= 0) return normalizeQuaternion(from);
	if (t >= 1) return normalizeQuaternion(to);

	const ax = from.x;
	const ay = from.y;
	const az = from.z;
	const aw = from.w;
	let bx = to.x;
	let by = to.y;
	let bz = to.z;
	let bw = to.w;
	let dot = ax * bx + ay * by + az * bz + aw * bw;
	// Negate the second quaternion for the shortest arc.
	if (dot < 0) {
		bx = -bx;
		by = -by;
		bz = -bz;
		bw = -bw;
		dot = -dot;
	}
	if (dot > 0.9995) {
		// Nearly equal: normalized linear interpolation avoids a zero sine.
		return normalizeQuaternion({
			x: ax + (bx - ax) * t,
			y: ay + (by - ay) * t,
			z: az + (bz - az) * t,
			w: aw + (bw - aw) * t
		});
	}
	const angle = Math.acos(Math.min(1, dot));
	const sin = Math.sin(angle);
	const wa = Math.sin((1 - t) * angle) / sin;
	const wb = Math.sin(t * angle) / sin;
	return normalizeQuaternion({
		x: ax * wa + bx * wb,
		y: ay * wa + by * wb,
		z: az * wa + bz * wb,
		w: aw * wa + bw * wb
	});
}

/**
 * Interpolate two Euler rotations (radians, order XYZ) along the shortest
 * arc. Returns a new vec3. Invalid values fall back to a step.
 */
export function interpolateRotation(from: unknown, to: unknown, u: number): unknown {
	if (!isVec3(from) || !isVec3(to)) return stepValue(from, to, u);
	const t = clampUnit(u);
	if (t <= 0) return [from[0], from[1], from[2]];
	if (t >= 1) return [to[0], to[1], to[2]];
	const q = quaternionSlerp(eulerToQuaternion(from), eulerToQuaternion(to), t);
	return quaternionToEuler(q);
}

// ---------------------------------------------------------------------------
// Color: sRGB hex <-> OKLab
// ---------------------------------------------------------------------------

export interface Rgba {
	r: number;
	g: number;
	b: number;
	a: number;
}

export interface Oklab {
	l: number;
	a: number;
	b: number;
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/;

/** Parse `#rrggbb` or `#rrggbbaa` into channels in [0, 1]. Null when invalid. */
export function parseHexColor(hex: string): Rgba | null {
	if (typeof hex !== 'string') return null;
	const match = HEX_COLOR_RE.exec(hex.trim());
	if (!match) return null;
	const rgb = match[1]!;
	const alpha = match[2];
	return {
		r: parseInt(rgb.slice(0, 2), 16) / 255,
		g: parseInt(rgb.slice(2, 4), 16) / 255,
		b: parseInt(rgb.slice(4, 6), 16) / 255,
		a: alpha === undefined ? 1 : parseInt(alpha, 16) / 255
	};
}

function srgbToLinear(c: number): number {
	const v = clampUnit(c);
	return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c: number): number {
	const v = Number.isNaN(c) ? 0 : Math.min(1, Math.max(0, c));
	return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

/** Convert sRGB channels in [0, 1] to OKLab. */
export function srgbToOklab(r: number, g: number, b: number): Oklab {
	const lr = srgbToLinear(r);
	const lg = srgbToLinear(g);
	const lb = srgbToLinear(b);
	const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
	const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
	const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;
	const l_ = Math.cbrt(l);
	const m_ = Math.cbrt(m);
	const s_ = Math.cbrt(s);
	return {
		l: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
		a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
		b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_
	};
}

/** Convert OKLab to sRGB channels in [0, 1] (clamped to the sRGB gamut). */
export function oklabToSrgb(lab: Oklab): [number, number, number] {
	const l_ = lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
	const m_ = lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
	const s_ = lab.l - 0.0894841775 * lab.a - 1.291485548 * lab.b;
	const l = l_ * l_ * l_;
	const m = m_ * m_ * m_;
	const s = s_ * s_ * s_;
	const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
	const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
	const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
	return [linearToSrgb(r), linearToSrgb(g), linearToSrgb(b)];
}

/** Parse a hex color and convert it to OKLab. Null when the hex is invalid. */
export function hexToOklab(hex: string): Oklab | null {
	const parsed = parseHexColor(hex);
	if (parsed === null) return null;
	return srgbToOklab(parsed.r, parsed.g, parsed.b);
}

function hexByte(value: number): string {
	return Math.round(clampUnit(value) * 255)
		.toString(16)
		.padStart(2, '0');
}

/** Convert OKLab to lowercase `#rrggbb`, or `#rrggbbaa` when alpha is given. */
export function oklabToHex(lab: Oklab, alpha?: number): string {
	const [r, g, b] = oklabToSrgb(lab);
	let out = `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
	if (alpha !== undefined) out += hexByte(alpha);
	return out;
}

/**
 * Mix two sRGB hex colors in OKLab. Alpha mixes linearly. When either input
 * has an alpha suffix, the result has one too. Invalid hex values fall back
 * to a step.
 */
export function interpolateColor(from: string, to: string, u: number): string {
	const fromParsed = parseHexColor(from);
	const toParsed = parseHexColor(to);
	if (fromParsed === null || toParsed === null) return stepValue(from, to, u);
	const t = clampUnit(u);
	if (t <= 0) return from;
	if (t >= 1) return to;

	const a = srgbToOklab(fromParsed.r, fromParsed.g, fromParsed.b);
	const b = srgbToOklab(toParsed.r, toParsed.g, toParsed.b);
	const mixed: Oklab = {
		l: lerp(a.l, b.l, t),
		a: lerp(a.a, b.a, t),
		b: lerp(a.b, b.b, t)
	};
	const hasAlpha = fromParsed.a < 1 || toParsed.a < 1 || /^#[0-9a-fA-F]{8}$/.test(from.trim()) ||
		/^#[0-9a-fA-F]{8}$/.test(to.trim());
	const alpha = hasAlpha ? lerp(fromParsed.a, toParsed.a, t) : undefined;
	return oklabToHex(mixed, alpha);
}

// ---------------------------------------------------------------------------
// Kind inference and dispatch
// ---------------------------------------------------------------------------

/** Infer the interpolation kind from two values alone. */
export function inferKind(from: unknown, to: unknown): InterpolationKind {
	if (isFiniteNumber(from) && isFiniteNumber(to)) return 'number';
	if (isVec2(from) && isVec2(to)) return 'vec2';
	if (isVec3(from) && isVec3(to)) return 'vec3';
	if (
		typeof from === 'string' &&
		typeof to === 'string' &&
		parseHexColor(from) !== null &&
		parseHexColor(to) !== null
	) {
		return 'color';
	}
	return 'step';
}

/**
 * Pick the interpolation kind for a property path and its values. Rotation
 * and scale paths get their special kinds; all other paths infer from values.
 */
export function interpolationKindFor(
	property: string | undefined,
	from: unknown,
	to: unknown
): InterpolationKind {
	if (property === 'transform.rotation' && isVec3(from) && isVec3(to)) return 'rotation';
	if (property === 'transform.scale') {
		const fromOk = isFiniteNumber(from) || isVec3(from);
		const toOk = isFiniteNumber(to) || isVec3(to);
		if (fromOk && toOk) return 'scale';
	}
	return inferKind(from, to);
}

/**
 * Interpolate between two values. `kind` defaults to `inferKind(from, to)`.
 * `u` is the eased progress: numbers and vectors extrapolate outside [0, 1],
 * rotation/color clamp it, and `step` changes only when `u >= 1`.
 */
export function interpolateValue(
	from: unknown,
	to: unknown,
	u: number,
	kind?: InterpolationKind
): unknown {
	const resolved = kind ?? inferKind(from, to);
	switch (resolved) {
		case 'number':
			if (isFiniteNumber(from) && isFiniteNumber(to)) return lerp(from, to, u);
			return stepValue(from, to, u);
		case 'vec2':
		case 'vec3': {
			if (
				Array.isArray(from) &&
				Array.isArray(to) &&
				from.length === to.length &&
				from.length >= 1 &&
				from.every(isFiniteNumber) &&
				to.every(isFiniteNumber)
			) {
				return from.map((value, index) => lerp(value as number, to[index] as number, u));
			}
			return stepValue(from, to, u);
		}
		case 'rotation':
			return interpolateRotation(from, to, u);
		case 'scale':
			return interpolateScale(from, to, u);
		case 'color':
			if (typeof from === 'string' && typeof to === 'string') {
				return interpolateColor(from, to, u);
			}
			return stepValue(from, to, u);
		case 'step':
		default:
			return stepValue(from, to, u);
	}
}

/** Re-export for callers that only import interpolators. */
export type { EasingFunction };
