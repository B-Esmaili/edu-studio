// Physics module v0 (Phase 11, PHYS-001..PHYS-004): kinematics, forces,
// waves, optics, fields, spring, pendulum and collision simulations. Depends
// on core only and adds no third-party engine (PHYS-001 decision, ADR-017).
// Every node type is a pure evaluator; there is no module-specific renderer
// path.

import { defineModule } from '../../core/module/sdk.ts';
import { physicsEvaluatorNodes } from './evaluators.ts';
import { physicsFunctions } from './expressions.ts';
import { physicsExamples } from './example.ts';
import { physicsSimulations } from './simulations.ts';

export const physicsNodes = [...physicsEvaluatorNodes];

export const physicsDocs: Record<string, string> = {
	'physics.kinematics':
		'# physics.kinematics\nProps: x0 (bindable, default 0), v0 (bindable, default 2), a (bindable, default 0.5), radius (default 0.2), color, showVelocity (default true), showAcceleration (default false), arrowScale (bindable, default 0.35), arrowColor (default #fbbf24), accelColor (default #34d399). Closed-form motion along x: x(t) = x0 + v0 t + a t^2 / 2, v(t) = v0 + a t. Returns the body item, an optional velocity arrow and an optional acceleration arrow.',
	'physics.forces':
		'# physics.forces\nProps: at (vec3, bindable, default [0, 0, 0]), forces (1..12 entries { vector: [fx, fy, fz], label?, color? }), color (fallback arrow color), scale (bindable, default 0.4), bodyRadius (default 0.18, 0 hides the body), bodyColor, shaftRadius, headRadius, headLength. Free-body diagram: one arrow item per force from the body point to at + scale * vector; zero vectors are skipped.',
	'physics.wave':
		'# physics.wave\nProps: amplitude (bindable, default 1), wavelength (bindable, default 2), frequency (bindable Hz, default 0.5), phase (bindable radians, default 0), domain [x0, x1] (default [-5, 5]), samples (2..2048, default 160), color, lineWidth. Closed-form traveling wave y = A sin(2*pi*(x/wavelength - frequency*t) + phase) in the XY plane; draw reveals the curve.',
	'physics.optics':
		'# physics.optics\nProps: focalLength (bindable, default 2), objectDistance (bindable, default 4), objectHeight (bindable, default 1.2), lensHeight (bindable, default 3), axisWidth (default 6), showRays (default true), axisColor, lensColor, objectColor, imageColor, rayColor. Thin-lens ray diagram: principal axis, lens line at x = 0, object arrow at x = -objectDistance, image arrow from 1/f = 1/do + 1/di with hi = -ho di/do, and up to three principal rays (parallel, through the center, through the near focal point).',
	'physics.field':
		'# physics.field\nProps: kind (electric | gravity | magnetic, default electric), sources (0..12 entries { at: [x, y], strength }), domain [x0, x1, y0, y1] (default [-3, 3, -3, 3]), nx, ny (1..24, default 9), scale (bindable, default 0.3), normalize (default true for magnetic, false otherwise), color, shaftRadius, headRadius, headLength. Superposition at grid cell centers: electric E = sum q (p - s) / r^3, gravity g = sum -m (p - s) / r^3, magnetic B = sum I (-dy, dx) / r^2 for currents along z. Cells within 0.15 of a source are skipped.',
	'physics.pendulumView':
		'# physics.pendulumView\nProps: simulation (simulation id, default pendulum), pivot (vec3, bindable, default [0, 0, 0]), length (bindable, default 2), bobRadius (default 0.18), rod (default true), rodColor, bobColor. Returns the rod line, the bob sphere and the pivot marker; the bob position is pivot + [L sin(theta), -L cos(theta), 0] from the simulation theta output.',
	'physics.springView':
		'# physics.springView\nProps: simulation (simulation id, default spring), anchor (vec3, bindable, default [0, 0, 0]), coils (2..40, default 8), amplitude (default 0.18), bobRadius (default 0.3), showBob (default true), coilColor, bobColor. Returns a zigzag coil polyline from the anchor to anchor + [x, 0, 0] and the bob sphere, driven by the simulation x output.',
	'physics.collisionView':
		'# physics.collisionView\nProps: simulation (simulation id, default collide), bodyRadius (default 0.28), color1, color2. Returns two sphere items at the position1 and position2 outputs of a physics.collisions simulation.',
	'physics.spring':
		'# physics.spring\nSimulation type. Params: k (positive, default 16), mass (positive, default 1), damping (non-negative, default 0), x0 (default 1), v0 (default 0). Default dt 1/120. Semi-implicit Euler for x\'\' = (-k x - c v) / m. Outputs: x, v, t, position, velocity, acceleration, force, potential, kinetic, energy, period.',
	'physics.pendulum':
		'# physics.pendulum\nSimulation type. Params: length (positive, default 2), gravity (positive, default 9.8), damping (non-negative, default 0), theta0 (default 0.9), omega0 (default 0). Default dt 1/120. Semi-implicit Euler for theta\'\' = -(g/L) sin(theta) - c omega. Outputs: theta, omega, t, position (bob relative to the pivot), velocity, potential, kinetic, energy, period (small-angle).',
	'physics.collisions':
		'# physics.collisions\nSimulation type. Params: m1, m2 (positive, default 1 and 2), u1, u2 (initial velocities, default 2 and -1), x1, x2 (initial positions, default -2.5 and 2.5), radius (contact distance, default 0.5), restitution e in [0, 1] (default 1). Bodies move along x; an impulse collision runs when they touch and approach. Outputs: x1, x2, v1, v2, t, position1, position2, momentum, kinetic, collisions.',
	'physics.weight':
		'# physics.weight\nweight(m, g): weight m * g. Returns NaN for non-finite input.',
	'physics.kinetic':
		'# physics.kinetic\nkinetic(m, v): kinetic energy 0.5 m v^2. v is a number (speed) or a vector (its length is used).',
	'physics.springPotential':
		'# physics.springPotential\nspringPotential(k, x): elastic potential energy 0.5 k x^2.',
	'physics.gravitationalPotential':
		'# physics.gravitationalPotential\ngravitationalPotential(m, g, h): potential energy m g h.',
	'physics.friction':
		'# physics.friction\nfriction(mu, normal): friction force magnitude mu * |normal|. Negative mu returns NaN.',
	'physics.snell':
		'# physics.snell\nsnell(n1, n2, theta1): refracted angle in radians for a ray at theta1 in medium n1 entering n2. Returns NaN for total internal reflection or invalid indices.',
	'physics.speed':
		'# physics.speed\nspeed(vx, vy) or speed(vx, vy, vz): length of a velocity vector.',
	'physics.springPeriod':
		'# physics.springPeriod\nspringPeriod(k, m): small-oscillation period 2*pi*sqrt(m/k).',
	'physics.pendulumPeriod':
		'# physics.pendulumPeriod\npendulumPeriod(length, g): small-angle period 2*pi*sqrt(length/g).'
};

export function physicsModule() {
	return defineModule({
		manifest: {
			id: 'physics',
			version: '0.1.0',
			title: 'Physics',
			titleFa: 'فیزیک',
			summary:
				'Physics vocabulary: kinematics, free-body forces, waves, optics, electric/gravity/magnetic fields, spring, pendulum and collision simulations with own fixed-step integrators.',
			dependencies: { core: '^1.0.0' },
			namespace: 'physics'
		},
		nodes: physicsNodes,
		simulations: physicsSimulations,
		expressions: physicsFunctions,
		examples: physicsExamples,
		docs: physicsDocs
	});
}

export {
	physicsFunctions,
	physicsExamples,
	physicsSimulations,
	physicsEvaluatorNodes
};
export {
	createCollisionDocument,
	createFieldDocument,
	createForcesDocument,
	createKinematicsDocument,
	createOpticsDocument,
	createPendulumDocument,
	createSpringDocument,
	createWaveDocument
} from './example.ts';
