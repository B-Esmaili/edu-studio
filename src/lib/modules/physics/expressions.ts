// Expression functions for the physics module (Phase 11, PHYS-002). Each
// function is pure and returns NaN for invalid arguments; they are usable in
// `$expr` bindings and in node text labels.

import type {
	ExpressionFunctionDef,
	ExpressionValue
} from '../../core/module/sdk.ts';

const TWO_PI = Math.PI * 2;

function asNumber(value: ExpressionValue): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN;
}

function asVectorLength(value: ExpressionValue): number {
	if (typeof value === 'number') return Number.isFinite(value) ? Math.abs(value) : Number.NaN;
	if (!Array.isArray(value)) return Number.NaN;
	let sum = 0;
	for (const part of value) {
		if (typeof part !== 'number' || !Number.isFinite(part)) return Number.NaN;
		sum += part * part;
	}
	return Math.sqrt(sum);
}

function positive(value: number): boolean {
	return Number.isFinite(value) && value > 0;
}

export const physicsFunctions: ExpressionFunctionDef[] = [
	{
		name: 'weight',
		title: 'Weight',
		titleFa: 'وزن',
		summary: 'weight(m, g): weight m * g of a mass in a gravity field.',
		tags: ['physics', 'forces'],
		args: 2,
		returns: 'number',
		evaluate: ([m, g]) => {
			const mass = asNumber(m!);
			const gravity = asNumber(g!);
			return Number.isFinite(mass) && Number.isFinite(gravity) ? mass * gravity : Number.NaN;
		}
	},
	{
		name: 'kinetic',
		title: 'Kinetic energy',
		titleFa: 'انرژی جنبشی',
		summary:
			'kinetic(m, v): kinetic energy 0.5 * m * v^2. v is a number (speed) or a vector (its length is used).',
		tags: ['physics', 'energy'],
		args: 2,
		returns: 'number',
		evaluate: ([m, v]) => {
			const mass = asNumber(m!);
			const speed = asVectorLength(v!);
			return Number.isFinite(mass) && Number.isFinite(speed) ? 0.5 * mass * speed * speed : Number.NaN;
		}
	},
	{
		name: 'springPotential',
		title: 'Spring potential energy',
		titleFa: 'انرژی پتانسیل فنر',
		summary: 'springPotential(k, x): elastic potential energy 0.5 * k * x^2.',
		tags: ['physics', 'energy', 'spring'],
		args: 2,
		returns: 'number',
		evaluate: ([k, x]) => {
			const spring = asNumber(k!);
			const stretch = asNumber(x!);
			return Number.isFinite(spring) && Number.isFinite(stretch)
				? 0.5 * spring * stretch * stretch
				: Number.NaN;
		}
	},
	{
		name: 'gravitationalPotential',
		title: 'Gravitational potential energy',
		titleFa: 'انرژی پتانسیل گرانشی',
		summary: 'gravitationalPotential(m, g, h): potential energy m * g * h.',
		tags: ['physics', 'energy', 'gravity'],
		args: 3,
		returns: 'number',
		evaluate: ([m, g, h]) => {
			const mass = asNumber(m!);
			const gravity = asNumber(g!);
			const height = asNumber(h!);
			return Number.isFinite(mass) && Number.isFinite(gravity) && Number.isFinite(height)
				? mass * gravity * height
				: Number.NaN;
		}
	},
	{
		name: 'friction',
		title: 'Friction force',
		titleFa: 'نیروی اصطکاک',
		summary: 'friction(mu, normal): friction force magnitude mu * |normal|. mu must be non-negative.',
		tags: ['physics', 'forces', 'friction'],
		args: 2,
		returns: 'number',
		evaluate: ([mu, normal]) => {
			const coefficient = asNumber(mu!);
			const force = asNumber(normal!);
			return coefficient >= 0 && Number.isFinite(force)
				? coefficient * Math.abs(force)
				: Number.NaN;
		}
	},
	{
		name: 'snell',
		title: 'Snell angle',
		titleFa: 'زاویه اسنل',
		summary:
			'snell(n1, n2, theta1): refracted angle in radians for a ray at theta1 in a medium n1 entering n2. Returns NaN for total internal reflection or invalid indices.',
		tags: ['physics', 'optics'],
		args: 3,
		returns: 'number',
		evaluate: ([n1, n2, theta]) => {
			const first = asNumber(n1!);
			const second = asNumber(n2!);
			const angle = asNumber(theta!);
			if (!positive(first) || !positive(second) || !Number.isFinite(angle)) return Number.NaN;
			const sine = (first / second) * Math.sin(angle);
			if (Math.abs(sine) > 1) return Number.NaN;
			return Math.asin(sine);
		}
	},
	{
		name: 'speed',
		title: 'Speed',
		titleFa: 'تندی',
		summary: 'speed(vx, vy) or speed(vx, vy, vz): length of a velocity vector.',
		tags: ['physics', 'kinematics'],
		args: { min: 2, max: 3 },
		returns: 'number',
		evaluate: (args) => {
			const values = args.map(asNumber);
			if (!values.every((value) => Number.isFinite(value))) return Number.NaN;
			return Math.hypot(...values);
		}
	},
	{
		name: 'springPeriod',
		title: 'Spring period',
		titleFa: 'دوره فنر',
		summary: 'springPeriod(k, m): small-oscillation period 2*pi*sqrt(m/k).',
		tags: ['physics', 'spring', 'oscillation'],
		args: 2,
		returns: 'number',
		evaluate: ([k, m]) => {
			const spring = asNumber(k!);
			const mass = asNumber(m!);
			if (!positive(spring) || !positive(mass)) return Number.NaN;
			return TWO_PI * Math.sqrt(mass / spring);
		}
	},
	{
		name: 'pendulumPeriod',
		title: 'Pendulum period',
		titleFa: 'دوره آونگ',
		summary: 'pendulumPeriod(length, g): small-angle period 2*pi*sqrt(length/g).',
		tags: ['physics', 'pendulum', 'oscillation'],
		args: 2,
		returns: 'number',
		evaluate: ([length, g]) => {
			const rod = asNumber(length!);
			const gravity = asNumber(g!);
			if (!positive(rod) || !positive(gravity)) return Number.NaN;
			return TWO_PI * Math.sqrt(rod / gravity);
		}
	}
];
