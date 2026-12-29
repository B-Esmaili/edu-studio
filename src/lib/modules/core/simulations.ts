// Built-in core simulation types (INTERACT-005). One deterministic
// mass-spring-damper oscillator stepped with semi-implicit Euler.

import { z } from '../../core/ir/z.ts';
import type { SimulationTypeDef } from '../../core/module/sdk.ts';

export interface CoreOscillatorParams extends Record<string, unknown> {
	/** Spring constant (positive). Default 4. */
	k?: number;
	/** Mass (positive). Default 1. */
	mass?: number;
	/** Damping coefficient (non-negative). Default 0. */
	damping?: number;
	/** Initial position. Default 1. */
	x0?: number;
	/** Initial velocity. Default 0. */
	v0?: number;
}

export interface CoreOscillatorState extends Record<string, unknown> {
	x: number;
	v: number;
	t: number;
	k: number;
	mass: number;
	damping: number;
}

export const coreOscillatorParamsSchema = z.strictObject({
	k: z.number().positive().optional(),
	mass: z.number().positive().optional(),
	damping: z.number().nonnegative().optional(),
	x0: z.number().optional(),
	v0: z.number().optional()
});

function paramNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function oscillatorParams(params: CoreOscillatorParams) {
	const k = Math.max(1e-6, paramNumber(params.k, 4));
	const mass = Math.max(1e-6, paramNumber(params.mass, 1));
	const damping = Math.max(0, paramNumber(params.damping, 0));
	return { k, mass, damping };
}

function energy(state: CoreOscillatorState): number {
	return 0.5 * state.k * state.x * state.x + 0.5 * state.mass * state.v * state.v;
}

function isOscillatorState(value: unknown): value is CoreOscillatorState {
	if (value === null || typeof value !== 'object') return false;
	const record = value as Record<string, unknown>;
	return (
		typeof record.x === 'number' &&
		Number.isFinite(record.x) &&
		typeof record.v === 'number' &&
		Number.isFinite(record.v) &&
		typeof record.t === 'number' &&
		Number.isFinite(record.t) &&
		typeof record.k === 'number' &&
		typeof record.mass === 'number' &&
		typeof record.damping === 'number'
	);
}

export const coreOscillatorSimulation = {
	id: 'core.oscillator',
	title: 'Spring oscillator',
	titleFa: 'نوسان‌گر فنر',
	summary: 'Mass-spring-damper oscillator x\'\' = (-k x - c v) / m with fixed-step semi-implicit Euler.',
	tags: ['simulation', 'oscillator', 'spring', 'physics'],
	paramsSchema: coreOscillatorParamsSchema as unknown as SimulationTypeDef<
		CoreOscillatorState,
		CoreOscillatorParams
	>['paramsSchema'],
	defaultDt: 1 / 120,
	create(params: CoreOscillatorParams, _seed: number): CoreOscillatorState {
		const { k, mass, damping } = oscillatorParams(params);
		return {
			x: paramNumber(params.x0, 1),
			v: paramNumber(params.v0, 0),
			t: 0,
			k,
			mass,
			damping
		};
	},
	step(state: CoreOscillatorState, params: CoreOscillatorParams, dt: number): CoreOscillatorState {
		const current = isOscillatorState(state)
			? state
			: { x: 1, v: 0, t: 0, k: 4, mass: 1, damping: 0 };
		const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
		const { k, mass, damping } = oscillatorParams(params);
		const acceleration = (-k * current.x - damping * current.v) / mass;
		const v = current.v + acceleration * step;
		const x = current.x + v * step;
		if (!Number.isFinite(x) || !Number.isFinite(v)) return current;
		return { x, v, t: current.t + step, k, mass, damping };
	},
	outputs: [
		{ path: 'x', type: 'number', summary: 'Position along the spring axis.' },
		{ path: 'v', type: 'number', summary: 'Velocity along the spring axis.' },
		{ path: 't', type: 'number', summary: 'Simulated time in seconds.' },
		{ path: 'position', type: 'vec3', summary: 'State position [x, 0, 0].' },
		{ path: 'energy', type: 'number', summary: 'Total energy 0.5 k x^2 + 0.5 m v^2.' }
	],
	read(state: CoreOscillatorState, path: string): number | [number, number, number] {
		const current = isOscillatorState(state)
			? state
			: { x: 1, v: 0, t: 0, k: 4, mass: 1, damping: 0 };
		switch (path) {
			case 'x':
				return current.x;
			case 'v':
				return current.v;
			case 't':
				return current.t;
			case 'position':
				return [current.x, 0, 0];
			case 'energy':
				return energy(current);
			default:
				return Number.NaN;
		}
	}
} as unknown as SimulationTypeDef<CoreOscillatorState, CoreOscillatorParams>;
