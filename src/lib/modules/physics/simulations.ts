// Physics simulations (Phase 11, PHYS-003 and the PHYS-001 decision):
// own fixed-step semi-implicit Euler integrators with no third-party engine.
// Spring oscillator, nonlinear pendulum and 1D two-body collisions.

import { z } from '../../core/ir/z.ts';
import type { SimulationTypeDef } from '../../core/module/sdk.ts';

const TWO_PI = Math.PI * 2;

function paramNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function stepSize(dt: number): number {
	return Number.isFinite(dt) && dt > 0 ? dt : 0;
}

// ---------------------------------------------------------------------------
// physics.spring: mass-spring-damper x'' = (-k x - c v) / m
// ---------------------------------------------------------------------------

export interface PhysicsSpringParams extends Record<string, unknown> {
	k?: number;
	mass?: number;
	damping?: number;
	x0?: number;
	v0?: number;
}

export interface PhysicsSpringState extends Record<string, unknown> {
	x: number;
	v: number;
	t: number;
	k: number;
	mass: number;
	damping: number;
}

export const physicsSpringParamsSchema = z.strictObject({
	k: z.number().positive().optional(),
	mass: z.number().positive().optional(),
	damping: z.number().nonnegative().optional(),
	x0: z.number().optional(),
	v0: z.number().optional()
});

function springParams(params: PhysicsSpringParams) {
	return {
		k: Math.max(1e-6, paramNumber(params.k, 16)),
		mass: Math.max(1e-6, paramNumber(params.mass, 1)),
		damping: Math.max(0, paramNumber(params.damping, 0))
	};
}

function springState(
	state: PhysicsSpringState,
	params: PhysicsSpringParams = {}
): PhysicsSpringState {
	const constants = springParams(params);
	return {
		x: paramNumber(state.x, 1),
		v: paramNumber(state.v, 0),
		t: paramNumber(state.t, 0),
		k: Math.max(1e-6, paramNumber(state.k, constants.k)),
		mass: Math.max(1e-6, paramNumber(state.mass, constants.mass)),
		damping: Math.max(0, paramNumber(state.damping, constants.damping))
	};
}

export const physicsSpringSimulation = {
	id: 'physics.spring',
	title: 'Spring oscillator',
	titleFa: 'نوسان‌گر فنر',
	summary:
		"Mass-spring-damper oscillator x'' = (-k x - c v) / m with fixed-step semi-implicit Euler. Outputs position, velocity, force and energies.",
	tags: ['physics', 'simulation', 'spring', 'oscillation'],
	paramsSchema: physicsSpringParamsSchema as unknown as SimulationTypeDef<
		PhysicsSpringState,
		PhysicsSpringParams
	>['paramsSchema'],
	defaultDt: 1 / 120,
	create(params: PhysicsSpringParams, _seed: number): PhysicsSpringState {
		const { k, mass, damping } = springParams(params);
		return { x: paramNumber(params.x0, 1), v: paramNumber(params.v0, 0), t: 0, k, mass, damping };
	},
	step(state: PhysicsSpringState, params: PhysicsSpringParams, dt: number): PhysicsSpringState {
		const current = springState(state, params);
		const step = stepSize(dt);
		const { k, mass, damping } = springParams(params);
		const acceleration = (-k * current.x - damping * current.v) / mass;
		const v = current.v + acceleration * step;
		const x = current.x + v * step;
		if (!Number.isFinite(x) || !Number.isFinite(v)) return current;
		return { x, v, t: current.t + step, k, mass, damping };
	},
	outputs: [
		{ path: 'x', type: 'number', summary: 'Displacement from the rest point.' },
		{ path: 'v', type: 'number', summary: 'Velocity along the spring axis.' },
		{ path: 't', type: 'number', summary: 'Simulated time in seconds.' },
		{ path: 'position', type: 'vec3', summary: 'Displacement position [x, 0, 0].' },
		{ path: 'velocity', type: 'vec3', summary: 'Velocity vector [v, 0, 0].' },
		{ path: 'acceleration', type: 'number', summary: 'Acceleration (-k x - c v) / m.' },
		{ path: 'force', type: 'number', summary: 'Restoring force -k x.' },
		{ path: 'potential', type: 'number', summary: 'Elastic potential energy 0.5 k x^2.' },
		{ path: 'kinetic', type: 'number', summary: 'Kinetic energy 0.5 m v^2.' },
		{ path: 'energy', type: 'number', summary: 'Total energy potential + kinetic.' },
		{ path: 'period', type: 'number', summary: 'Small-oscillation period 2*pi*sqrt(m/k).' }
	],
	read(state: PhysicsSpringState, path: string): number | [number, number, number] {
		const current = springState(state);
		const potential = 0.5 * current.k * current.x * current.x;
		const kinetic = 0.5 * current.mass * current.v * current.v;
		switch (path) {
			case 'x':
				return current.x;
			case 'v':
				return current.v;
			case 't':
				return current.t;
			case 'position':
				return [current.x, 0, 0];
			case 'velocity':
				return [current.v, 0, 0];
			case 'acceleration':
				return (-current.k * current.x - current.damping * current.v) / current.mass;
			case 'force':
				return -current.k * current.x;
			case 'potential':
				return potential;
			case 'kinetic':
				return kinetic;
			case 'energy':
				return potential + kinetic;
			case 'period':
				return TWO_PI * Math.sqrt(current.mass / current.k);
			default:
				return Number.NaN;
		}
	}
} as unknown as SimulationTypeDef<PhysicsSpringState, PhysicsSpringParams>;

// ---------------------------------------------------------------------------
// physics.pendulum: nonlinear pendulum theta'' = -(g/L) sin(theta) - c omega
// ---------------------------------------------------------------------------

export interface PhysicsPendulumParams extends Record<string, unknown> {
	length?: number;
	gravity?: number;
	damping?: number;
	theta0?: number;
	omega0?: number;
}

export interface PhysicsPendulumState extends Record<string, unknown> {
	theta: number;
	omega: number;
	t: number;
	length: number;
	gravity: number;
	damping: number;
}

export const physicsPendulumParamsSchema = z.strictObject({
	length: z.number().positive().optional(),
	gravity: z.number().positive().optional(),
	damping: z.number().nonnegative().optional(),
	theta0: z.number().optional(),
	omega0: z.number().optional()
});

function pendulumParams(params: PhysicsPendulumParams) {
	return {
		length: Math.max(1e-6, paramNumber(params.length, 2)),
		gravity: Math.max(1e-6, paramNumber(params.gravity, 9.8)),
		damping: Math.max(0, paramNumber(params.damping, 0))
	};
}

function pendulumState(
	state: PhysicsPendulumState,
	params: PhysicsPendulumParams = {}
): PhysicsPendulumState {
	const constants = pendulumParams(params);
	return {
		theta: paramNumber(state.theta, 0),
		omega: paramNumber(state.omega, 0),
		t: paramNumber(state.t, 0),
		length: Math.max(1e-6, paramNumber(state.length, constants.length)),
		gravity: Math.max(1e-6, paramNumber(state.gravity, constants.gravity)),
		damping: Math.max(0, paramNumber(state.damping, constants.damping))
	};
}

export const physicsPendulumSimulation = {
	id: 'physics.pendulum',
	title: 'Pendulum',
	titleFa: 'آونگ',
	summary:
		'Nonlinear pendulum theta\'\' = -(g/L) sin(theta) - c omega with fixed-step semi-implicit Euler. Outputs angle, bob position and energies.',
	tags: ['physics', 'simulation', 'pendulum', 'oscillation'],
	paramsSchema: physicsPendulumParamsSchema as unknown as SimulationTypeDef<
		PhysicsPendulumState,
		PhysicsPendulumParams
	>['paramsSchema'],
	defaultDt: 1 / 120,
	create(params: PhysicsPendulumParams, _seed: number): PhysicsPendulumState {
		const { length, gravity, damping } = pendulumParams(params);
		return {
			theta: paramNumber(params.theta0, 0.9),
			omega: paramNumber(params.omega0, 0),
			t: 0,
			length,
			gravity,
			damping
		};
	},
	step(state: PhysicsPendulumState, params: PhysicsPendulumParams, dt: number): PhysicsPendulumState {
		const current = pendulumState(state, params);
		const step = stepSize(dt);
		const { length, gravity, damping } = pendulumParams(params);
		const alpha = -(gravity / length) * Math.sin(current.theta) - damping * current.omega;
		const omega = current.omega + alpha * step;
		const theta = current.theta + omega * step;
		if (!Number.isFinite(theta) || !Number.isFinite(omega)) return current;
		return { theta, omega, t: current.t + step, length, gravity, damping };
	},
	outputs: [
		{ path: 'theta', type: 'number', summary: 'Angle from the downward vertical in radians.' },
		{ path: 'omega', type: 'number', summary: 'Angular velocity in radians per second.' },
		{ path: 't', type: 'number', summary: 'Simulated time in seconds.' },
		{
			path: 'position',
			type: 'vec3',
			summary: 'Bob position relative to the pivot [L sin(theta), -L cos(theta), 0].'
		},
		{
			path: 'velocity',
			type: 'vec3',
			summary: 'Bob velocity [L omega cos(theta), L omega sin(theta), 0].'
		},
		{ path: 'potential', type: 'number', summary: 'Potential energy g L (1 - cos(theta)) for mass 1.' },
		{ path: 'kinetic', type: 'number', summary: 'Kinetic energy 0.5 (L omega)^2 for mass 1.' },
		{ path: 'energy', type: 'number', summary: 'Total energy potential + kinetic.' },
		{ path: 'period', type: 'number', summary: 'Small-angle period 2*pi*sqrt(L/g).' }
	],
	read(state: PhysicsPendulumState, path: string): number | [number, number, number] {
		const current = pendulumState(state);
		const speed = current.length * current.omega;
		const potential = current.gravity * current.length * (1 - Math.cos(current.theta));
		const kinetic = 0.5 * speed * speed;
		switch (path) {
			case 'theta':
				return current.theta;
			case 'omega':
				return current.omega;
			case 't':
				return current.t;
			case 'position':
				return [
					current.length * Math.sin(current.theta),
					-current.length * Math.cos(current.theta),
					0
				];
			case 'velocity':
				return [
					current.length * current.omega * Math.cos(current.theta),
					current.length * current.omega * Math.sin(current.theta),
					0
				];
			case 'potential':
				return potential;
			case 'kinetic':
				return kinetic;
			case 'energy':
				return potential + kinetic;
			case 'period':
				return TWO_PI * Math.sqrt(current.length / current.gravity);
			default:
				return Number.NaN;
		}
	}
} as unknown as SimulationTypeDef<PhysicsPendulumState, PhysicsPendulumParams>;

// ---------------------------------------------------------------------------
// physics.collisions: 1D two-body collisions with restitution
// ---------------------------------------------------------------------------

export interface PhysicsCollisionsParams extends Record<string, unknown> {
	m1?: number;
	m2?: number;
	u1?: number;
	u2?: number;
	x1?: number;
	x2?: number;
	/** Contact distance between the body centers. Default 0.5. */
	radius?: number;
	/** Coefficient of restitution e in [0, 1]. Default 1 (elastic). */
	restitution?: number;
}

export interface PhysicsCollisionsState extends Record<string, unknown> {
	x1: number;
	x2: number;
	v1: number;
	v2: number;
	t: number;
	collisions: number;
	m1: number;
	m2: number;
	radius: number;
	restitution: number;
}

export const physicsCollisionsParamsSchema = z.strictObject({
	m1: z.number().positive().optional(),
	m2: z.number().positive().optional(),
	u1: z.number().optional(),
	u2: z.number().optional(),
	x1: z.number().optional(),
	x2: z.number().optional(),
	radius: z.number().positive().optional(),
	restitution: z.number().min(0).max(1).optional()
});

function collisionParams(params: PhysicsCollisionsParams) {
	return {
		m1: Math.max(1e-6, paramNumber(params.m1, 1)),
		m2: Math.max(1e-6, paramNumber(params.m2, 2)),
		radius: Math.max(0, paramNumber(params.radius, 0.5)),
		restitution: Math.min(1, Math.max(0, paramNumber(params.restitution, 1)))
	};
}

function collisionState(
	state: PhysicsCollisionsState,
	params: PhysicsCollisionsParams = {}
): PhysicsCollisionsState {
	const constants = collisionParams(params);
	return {
		x1: paramNumber(state.x1, -2.5),
		x2: paramNumber(state.x2, 2.5),
		v1: paramNumber(state.v1, 0),
		v2: paramNumber(state.v2, 0),
		t: paramNumber(state.t, 0),
		collisions: Math.max(0, Math.floor(paramNumber(state.collisions, 0))),
		m1: Math.max(1e-6, paramNumber(state.m1, constants.m1)),
		m2: Math.max(1e-6, paramNumber(state.m2, constants.m2)),
		radius: Math.max(0, paramNumber(state.radius, constants.radius)),
		restitution: Math.min(1, Math.max(0, paramNumber(state.restitution, constants.restitution)))
	};
}

export const physicsCollisionsSimulation = {
	id: 'physics.collisions',
	title: 'Collisions on a line',
	titleFa: 'برخورد روی خط',
	summary:
		'Two bodies on the x axis with fixed-step motion and impulse collisions with restitution e (0 = inelastic, 1 = elastic).',
	tags: ['physics', 'simulation', 'collision', 'momentum'],
	paramsSchema: physicsCollisionsParamsSchema as unknown as SimulationTypeDef<
		PhysicsCollisionsState,
		PhysicsCollisionsParams
	>['paramsSchema'],
	defaultDt: 1 / 120,
	create(params: PhysicsCollisionsParams, _seed: number): PhysicsCollisionsState {
		const { m1, m2, radius, restitution } = collisionParams(params);
		return {
			x1: paramNumber(params.x1, -2.5),
			x2: paramNumber(params.x2, 2.5),
			v1: paramNumber(params.u1, 2),
			v2: paramNumber(params.u2, -1),
			t: 0,
			collisions: 0,
			m1,
			m2,
			radius,
			restitution
		};
	},
	step(
		state: PhysicsCollisionsState,
		params: PhysicsCollisionsParams,
		dt: number
	): PhysicsCollisionsState {
		const current = collisionState(state, params);
		const step = stepSize(dt);
		const { m1, m2, radius, restitution } = collisionParams(params);
		let x1 = current.x1 + current.v1 * step;
		let x2 = current.x2 + current.v2 * step;
		let v1 = current.v1;
		let v2 = current.v2;
		let collisions = current.collisions;
		const relative = v1 - v2;
		if (x2 - x1 <= radius && relative > 0) {
			const total = m1 + m2;
			const momentum = m1 * v1 + m2 * v2;
			const nextV1 = (momentum - m2 * restitution * relative) / total;
			const nextV2 = (momentum + m1 * restitution * relative) / total;
			// Separate overlapping bodies in proportion to inverse mass.
			const overlap = Math.max(0, radius - (x2 - x1));
			x1 -= (overlap * m2) / total;
			x2 += (overlap * m1) / total;
			v1 = nextV1;
			v2 = nextV2;
			collisions += 1;
		}
		if (![x1, x2, v1, v2].every(Number.isFinite)) return current;
		return { x1, x2, v1, v2, t: current.t + step, collisions, m1, m2, radius, restitution };
	},
	outputs: [
		{ path: 'x1', type: 'number', summary: 'Center position of body 1 on the x axis.' },
		{ path: 'x2', type: 'number', summary: 'Center position of body 2 on the x axis.' },
		{ path: 'v1', type: 'number', summary: 'Velocity of body 1.' },
		{ path: 'v2', type: 'number', summary: 'Velocity of body 2.' },
		{ path: 't', type: 'number', summary: 'Simulated time in seconds.' },
		{ path: 'position1', type: 'vec3', summary: 'Body 1 position [x1, 0, 0].' },
		{ path: 'position2', type: 'vec3', summary: 'Body 2 position [x2, 0, 0].' },
		{ path: 'momentum', type: 'number', summary: 'Total momentum m1 v1 + m2 v2.' },
		{ path: 'kinetic', type: 'number', summary: 'Total kinetic energy 0.5 m1 v1^2 + 0.5 m2 v2^2.' },
		{ path: 'collisions', type: 'number', summary: 'Number of collisions so far.' }
	],
	read(state: PhysicsCollisionsState, path: string): number | [number, number, number] {
		const current = collisionState(state);
		switch (path) {
			case 'x1':
				return current.x1;
			case 'x2':
				return current.x2;
			case 'v1':
				return current.v1;
			case 'v2':
				return current.v2;
			case 't':
				return current.t;
			case 'position1':
				return [current.x1, 0, 0];
			case 'position2':
				return [current.x2, 0, 0];
			case 'momentum':
				return current.m1 * current.v1 + current.m2 * current.v2;
			case 'kinetic':
				return (
					0.5 * current.m1 * current.v1 * current.v1 +
					0.5 * current.m2 * current.v2 * current.v2
				);
			case 'collisions':
				return current.collisions;
			default:
				return Number.NaN;
		}
	}
} as unknown as SimulationTypeDef<PhysicsCollisionsState, PhysicsCollisionsParams>;

export const physicsSimulations = [
	physicsSpringSimulation,
	physicsPendulumSimulation,
	physicsCollisionsSimulation
];
