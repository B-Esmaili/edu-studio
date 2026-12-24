// Easing library (docs section 9.5, ANIM-002).
//
// Every named ease is a pure exact function of progress u in [0, 1].
// `cubicBezier([x1, y1, x2, y2])` is solved in core with a deterministic
// binary search on the x curve (no dependency). x controls are clamped to
// [0, 1]; y controls may go outside for overshoot (for example easeOutBack).

import type { EaseSpec } from '../ir/types.ts';

export type EasingFunction = (u: number) => number;

export const NAMED_EASES = [
	'linear',
	'easeInQuad',
	'easeOutQuad',
	'easeInOutQuad',
	'easeInCubic',
	'easeOutCubic',
	'easeInOutCubic',
	'easeInOutSine',
	'easeOutBack',
	'easeOutExpo',
	'easeInExpo',
	'smoothstep'
] as const;

export type NamedEaseName = (typeof NAMED_EASES)[number];

const OUT_BACK_C1 = 1.70158;
const OUT_BACK_C3 = OUT_BACK_C1 + 1;

/** Named easing functions. Input is progress in [0, 1]. */
export const NAMED_EASE_FUNCTIONS: Record<NamedEaseName, EasingFunction> = {
	linear: (u) => u,
	easeInQuad: (u) => u * u,
	easeOutQuad: (u) => u * (2 - u),
	easeInOutQuad: (u) => (u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2),
	easeInCubic: (u) => u * u * u,
	easeOutCubic: (u) => 1 - (1 - u) ** 3,
	easeInOutCubic: (u) => (u < 0.5 ? 4 * u * u * u : 1 - ((-2 * u + 2) ** 3) / 2),
	easeInOutSine: (u) => 0.5 - 0.5 * Math.cos(Math.PI * u),
	easeOutBack: (u) => {
		const v = u - 1;
		return 1 + OUT_BACK_C3 * v * v * v + OUT_BACK_C1 * v * v;
	},
	easeOutExpo: (u) => (u >= 1 ? 1 : 1 - 2 ** (-10 * u)),
	easeInExpo: (u) => (u <= 0 ? 0 : 2 ** (10 * u - 10)),
	smoothstep: (u) => u * u * (3 - 2 * u)
};

/** True when `name` is one of the named eases. */
export function isNamedEase(name: string): name is NamedEaseName {
	return (NAMED_EASES as readonly string[]).includes(name);
}

/** Clamp progress to [0, 1]. NaN maps to 0. */
export function clampUnit(u: number): number {
	if (Number.isNaN(u)) return 0;
	if (u <= 0) return 0;
	if (u >= 1) return 1;
	return u;
}

function bezierCoordinate(a1: number, a2: number, t: number): number {
	const mt = 1 - t;
	return 3 * a1 * t * mt * mt + 3 * a2 * t * t * mt + t * t * t;
}

/**
 * Cubic-bezier timing function with control points (0,0), (x1,y1), (x2,y2),
 * (1,1). For an input progress u, finds t with x(t) = u and returns y(t).
 * The result is deterministic and exact at the endpoints (0 and 1).
 */
export function cubicBezierEase(
	x1: number,
	y1: number,
	x2: number,
	y2: number
): EasingFunction {
	if (![x1, y1, x2, y2].every(Number.isFinite)) {
		return NAMED_EASE_FUNCTIONS.linear;
	}
	const cx1 = clampUnit(x1);
	const cx2 = clampUnit(x2);
	const sampleX = (t: number): number => bezierCoordinate(cx1, cx2, t);
	const sampleY = (t: number): number => bezierCoordinate(y1, y2, t);

	return (u: number): number => {
		const x = clampUnit(u);
		if (x <= 0) return 0;
		if (x >= 1) return 1;
		// x(t) is monotonic when cx1 and cx2 are in [0, 1].
		// 48 bisections put the x error below 1e-14.
		let lo = 0;
		let hi = 1;
		for (let i = 0; i < 48; i++) {
			const mid = (lo + hi) / 2;
			if (sampleX(mid) < x) lo = mid;
			else hi = mid;
		}
		return sampleY((lo + hi) / 2);
	};
}

/** Build the easing function for an EaseSpec. Unknown specs fall back to linear. */
export function easingFunction(ease: EaseSpec | undefined): EasingFunction {
	if (ease === undefined) return NAMED_EASE_FUNCTIONS.linear;
	if ('name' in ease) {
		return NAMED_EASE_FUNCTIONS[ease.name] ?? NAMED_EASE_FUNCTIONS.linear;
	}
	const [x1, y1, x2, y2] = ease.cubicBezier;
	return cubicBezierEase(x1, y1, x2, y2);
}

/**
 * Apply an ease to progress u. The input is clamped to [0, 1] (NaN maps to
 * 0). The output can go outside [0, 1] for overshoot eases such as
 * easeOutBack.
 */
export function applyEase(ease: EaseSpec | undefined, u: number): number {
	return easingFunction(ease)(clampUnit(u));
}
