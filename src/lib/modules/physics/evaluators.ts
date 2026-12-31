// Evaluator node types of the physics module (Phase 11, PHYS-002):
// kinematics, free-body forces, waves, optics, fields and simulation views.
// They are pure functions of time, props and simulation outputs, and return
// renderer-neutral derived items.

import { z } from '../../core/ir/z.ts';
import {
	BindableNumberSchema,
	BindableVec3Schema,
	ColorSchema,
	Vec3Schema
} from '../../core/ir/schema.ts';
import type { DerivedItem, NodeEvalInput, NodeTypeDef } from '../../core/module/sdk.ts';
import type { SceneNode, Vec3 } from '../../core/ir/types.ts';
import {
	arrowGeometry,
	clamp,
	colorOf,
	lineGeometry,
	lineMaterial,
	num,
	polylineGeometry,
	record,
	sphereGeometry,
	vec2,
	vec3
} from './shared.ts';

const TWO_PI = Math.PI * 2;

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

export const physicsKinematicsSchema = z.strictObject({
	x0: BindableNumberSchema.optional(),
	v0: BindableNumberSchema.optional(),
	a: BindableNumberSchema.optional(),
	radius: z.number().positive().optional(),
	color: ColorSchema.optional(),
	showVelocity: z.boolean().optional(),
	showAcceleration: z.boolean().optional(),
	arrowScale: BindableNumberSchema.optional(),
	arrowColor: ColorSchema.optional(),
	accelColor: ColorSchema.optional()
});

const forceEntrySchema = z.strictObject({
	vector: Vec3Schema,
	label: z.string().optional(),
	color: ColorSchema.optional()
});

export const physicsForcesSchema = z.strictObject({
	at: BindableVec3Schema.optional(),
	forces: z.array(forceEntrySchema).min(1).max(12),
	color: ColorSchema.optional(),
	scale: BindableNumberSchema.optional(),
	bodyRadius: z.number().min(0).optional(),
	bodyColor: ColorSchema.optional(),
	shaftRadius: z.number().positive().optional(),
	headRadius: z.number().positive().optional(),
	headLength: z.number().positive().optional()
});

export const physicsWaveSchema = z.strictObject({
	amplitude: BindableNumberSchema.optional(),
	wavelength: BindableNumberSchema.optional(),
	frequency: BindableNumberSchema.optional(),
	phase: BindableNumberSchema.optional(),
	domain: z.tuple([BindableNumberSchema, BindableNumberSchema]).optional(),
	samples: z.number().int().min(2).max(2048).optional(),
	color: ColorSchema.optional(),
	lineWidth: z.number().positive().optional()
});

export const physicsOpticsSchema = z.strictObject({
	focalLength: BindableNumberSchema.optional(),
	objectDistance: BindableNumberSchema.optional(),
	objectHeight: BindableNumberSchema.optional(),
	lensHeight: BindableNumberSchema.optional(),
	axisWidth: z.number().positive().optional(),
	showRays: z.boolean().optional(),
	axisColor: ColorSchema.optional(),
	lensColor: ColorSchema.optional(),
	objectColor: ColorSchema.optional(),
	imageColor: ColorSchema.optional(),
	rayColor: ColorSchema.optional()
});

const fieldSourceSchema = z.strictObject({
	at: z.tuple([z.number(), z.number()]),
	/** Charge (electric), mass (gravity) or current (magnetic). */
	strength: z.number()
});

export const physicsFieldSchema = z.strictObject({
	kind: z.enum(['electric', 'gravity', 'magnetic']).optional(),
	sources: z.array(fieldSourceSchema).max(12).optional(),
	/** [x0, x1, y0, y1] in the XY plane. Default [-3, 3, -3, 3]. */
	domain: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
	nx: z.number().int().min(1).max(24).optional(),
	ny: z.number().int().min(1).max(24).optional(),
	scale: BindableNumberSchema.optional(),
	/** Unit-length arrows. Default false for electric/gravity, true for magnetic. */
	normalize: z.boolean().optional(),
	color: ColorSchema.optional(),
	shaftRadius: z.number().positive().optional(),
	headRadius: z.number().positive().optional(),
	headLength: z.number().positive().optional()
});

export const physicsPendulumViewSchema = z.strictObject({
	simulation: z.string().min(1).optional(),
	pivot: BindableVec3Schema.optional(),
	length: BindableNumberSchema.optional(),
	bobRadius: z.number().positive().optional(),
	rod: z.boolean().optional(),
	rodColor: ColorSchema.optional(),
	bobColor: ColorSchema.optional()
});

export const physicsSpringViewSchema = z.strictObject({
	simulation: z.string().min(1).optional(),
	anchor: BindableVec3Schema.optional(),
	coils: z.number().int().min(2).max(40).optional(),
	amplitude: z.number().positive().optional(),
	bobRadius: z.number().positive().optional(),
	showBob: z.boolean().optional(),
	coilColor: ColorSchema.optional(),
	bobColor: ColorSchema.optional()
});

export const physicsCollisionViewSchema = z.strictObject({
	simulation: z.string().min(1).optional(),
	bodyRadius: z.number().positive().optional(),
	color1: ColorSchema.optional(),
	color2: ColorSchema.optional()
});

// ---------------------------------------------------------------------------
// Evaluators
// ---------------------------------------------------------------------------

function evaluateKinematics(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const x0 = num(props.x0, 0);
	const v0 = num(props.v0, 2);
	const a = num(props.a, 0.5);
	const radius = Math.max(0.01, num(props.radius, 0.2));
	const arrowScale = num(props.arrowScale, 0.35);
	const t = input.time;
	const x = x0 + v0 * t + 0.5 * a * t * t;
	const v = v0 + a * t;
	if (!Number.isFinite(x) || !Number.isFinite(v)) return [];
	const bodyColor = colorOf(props.color);
	const items: DerivedItem[] = [
		{
			slot: 'body',
			geometry: sphereGeometry(),
			transform: { position: [x, 0, 0], scale: [radius, radius, radius] },
			...(bodyColor !== undefined ? { material: { color: bodyColor } } : {})
		}
	];
	if (props.showVelocity !== false && Math.abs(v) > 1e-6) {
		items.push({
			slot: 'velocity',
			geometry: arrowGeometry(
				[x, 0, 0],
				[x + v * arrowScale, 0, 0],
				0.03,
				0.09,
				0.2
			),
			material: { color: colorOf(props.arrowColor) ?? '#fbbf24' }
		});
	}
	if (props.showAcceleration === true && Math.abs(a) > 1e-6) {
		const offset = radius + 0.28;
		items.push({
			slot: 'acceleration',
			geometry: arrowGeometry(
				[x, offset, 0],
				[x + a * arrowScale, offset, 0],
				0.03,
				0.09,
				0.2
			),
			material: { color: colorOf(props.accelColor) ?? '#34d399' }
		});
	}
	return items;
}

function evaluateForces(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const at = vec3(props.at, [0, 0, 0]);
	const scale = num(props.scale, 0.4);
	const shaftRadius = Math.max(0.001, num(props.shaftRadius, 0.03));
	const headRadius = Math.max(0.002, num(props.headRadius, 0.1));
	const headLength = Math.max(0.002, num(props.headLength, 0.24));
	const bodyRadius = Math.max(0, num(props.bodyRadius, 0.18));
	const items: DerivedItem[] = [];
	if (bodyRadius > 0) {
		const bodyColor = colorOf(props.bodyColor) ?? '#94a3b8';
		items.push({
			slot: 'body',
			geometry: sphereGeometry(),
			transform: { position: at, scale: [bodyRadius, bodyRadius, bodyRadius] },
			material: { color: bodyColor }
		});
	}
	const fallbackColor = colorOf(props.color);
	const forces = Array.isArray(props.forces) ? props.forces : [];
	for (let i = 0; i < forces.length && i < 12; i++) {
		const force = record(forces[i]);
		const vector = vec3(force.vector, [0, 0, 0]);
		const magnitude = Math.hypot(vector[0], vector[1], vector[2]);
		if (!(magnitude > 1e-9)) continue;
		const to: Vec3 = [
			at[0] + vector[0] * scale,
			at[1] + vector[1] * scale,
			at[2] + vector[2] * scale
		];
		const color = colorOf(force.color) ?? fallbackColor;
		items.push({
			slot: `force-${i}`,
			geometry: arrowGeometry(at, to, shaftRadius, headRadius, headLength),
			...(color !== undefined ? { material: { color } } : {})
		});
	}
	return items;
}

function evaluateWave(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const amplitude = num(props.amplitude, 1);
	const wavelength = Math.max(1e-3, Math.abs(num(props.wavelength, 2)));
	const frequency = num(props.frequency, 0.5);
	const phase = num(props.phase, 0);
	const [rawX0, rawX1] =
		Array.isArray(props.domain) && props.domain.length === 2
			? vec2(props.domain, [-5, 5])
			: ([-5, 5] as [number, number]);
	const x0 = Math.min(rawX0, rawX1);
	const x1 = Math.max(rawX0, rawX1);
	if (!(x1 > x0)) return [];
	const samples = clamp(Math.floor(num(props.samples, 160)), 2, 2048);
	const k = TWO_PI / wavelength;
	const omega = TWO_PI * frequency;
	const points: Vec3[] = [];
	for (let i = 0; i < samples; i++) {
		const x = x0 + ((x1 - x0) * i) / (samples - 1);
		const y = amplitude * Math.sin(k * x - omega * input.time + phase);
		if (Number.isFinite(y)) points.push([x, y, 0]);
	}
	if (points.length < 2) return [];
	// Split the curve when non-finite samples break it.
	const segments: Vec3[][] = [];
	let current: Vec3[] = [];
	for (let i = 0; i < samples; i++) {
		const x = x0 + ((x1 - x0) * i) / (samples - 1);
		const y = amplitude * Math.sin(k * x - omega * input.time + phase);
		if (!Number.isFinite(y)) {
			if (current.length >= 2) segments.push(current);
			current = [];
			continue;
		}
		current.push([x, y, 0]);
	}
	if (current.length >= 2) segments.push(current);
	const material = lineMaterial(colorOf(props.color), num(props.lineWidth, 2));
	return segments.map((segment, index) => ({
		slot: `wave-${index}`,
		geometry: polylineGeometry(segment),
		...(material !== undefined ? { material } : {})
	}));
}

function evaluateOptics(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const f = num(props.focalLength, 2);
	const doValue = Math.max(0.05, Math.abs(num(props.objectDistance, 4)));
	const ho = num(props.objectHeight, 1.2);
	const lensHeight = Math.max(0.2, num(props.lensHeight, 3));
	const axisWidth = Math.max(0.5, num(props.axisWidth, 6));
	const axisColor = colorOf(props.axisColor) ?? '#475569';
	const lensColor = colorOf(props.lensColor) ?? '#93c5fd';
	const objectColor = colorOf(props.objectColor) ?? '#f87171';
	const imageColor = colorOf(props.imageColor) ?? '#34d399';
	const rayColor = colorOf(props.rayColor) ?? '#fbbf24';
	const items: DerivedItem[] = [
		{
			slot: 'axis',
			geometry: lineGeometry([-axisWidth, 0, 0], [axisWidth, 0, 0]),
			material: { color: axisColor, line: { width: 2 } }
		},
		{
			slot: 'lens',
			geometry: lineGeometry([0, -lensHeight / 2, 0], [0, lensHeight / 2, 0]),
			material: { color: lensColor, line: { width: 4 } }
		},
		{
			slot: 'object',
			geometry: arrowGeometry([-doValue, 0, 0], [-doValue, ho, 0], 0.025, 0.08, 0.18),
			material: { color: objectColor }
		}
	];
	const hasFocal = Math.abs(f) > 1e-6;
	const di = hasFocal ? (f * doValue) / (doValue - f) : Number.NaN;
	const hi = Number.isFinite(di) ? (-ho * di) / doValue : Number.NaN;
	if (Number.isFinite(di) && Number.isFinite(hi)) {
		items.push({
			slot: 'image',
			geometry: arrowGeometry([di, 0, 0], [di, hi, 0], 0.025, 0.08, 0.18),
			material: { color: imageColor }
		});
	}
	if (props.showRays !== false) {
		const tip: Vec3 = [-doValue, ho, 0];
		const rayMaterial = { color: rayColor, line: { width: 2 } };
		// Ray 1: parallel to the axis, then through the far focal point (or away from the near one).
		const y1 = ho * (1 - axisWidth / f);
		if (hasFocal && Number.isFinite(y1)) {
			items.push({
				slot: 'ray-parallel',
				geometry: polylineGeometry([tip, [0, ho, 0], [axisWidth, y1, 0]]),
				material: rayMaterial
			});
		}
		// Ray 2: through the optical center.
		const y2 = (-ho * axisWidth) / doValue;
		items.push({
			slot: 'ray-center',
			geometry: polylineGeometry([tip, [0, 0, 0], [axisWidth, y2, 0]]),
			material: rayMaterial
		});
		// Ray 3: through the near focal point, then parallel to the axis (real image case).
		if (f > 0 && doValue > f + 1e-6) {
			const y3 = (ho * f) / (f - doValue);
			if (Number.isFinite(y3)) {
				items.push({
					slot: 'ray-focus',
					geometry: polylineGeometry([tip, [0, y3, 0], [axisWidth, y3, 0]]),
					material: rayMaterial
				});
			}
		}
	}
	return items;
}

interface FieldSource {
	x: number;
	y: number;
	strength: number;
}

function evaluateField(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const kind = props.kind === 'gravity' || props.kind === 'magnetic' ? props.kind : 'electric';
	const rawSources = Array.isArray(props.sources) ? props.sources : [];
	const sources: FieldSource[] = [];
	for (let i = 0; i < rawSources.length && i < 12; i++) {
		const source = record(rawSources[i]);
		const at = vec2(source.at, [0, 0]);
		const strength = num(source.strength, 0);
		if (strength !== 0) sources.push({ x: at[0], y: at[1], strength });
	}
	if (sources.length === 0) return [];
	const [rawX0, rawX1, rawY0, rawY1] =
		Array.isArray(props.domain) && props.domain.length === 4
			? (props.domain as [number, number, number, number])
			: ([-3, 3, -3, 3] as [number, number, number, number]);
	const x0 = Math.min(rawX0, rawX1);
	const x1 = Math.max(rawX0, rawX1);
	const y0 = Math.min(rawY0, rawY1);
	const y1 = Math.max(rawY0, rawY1);
	if (!(x1 > x0) || !(y1 > y0)) return [];
	const nx = clamp(Math.floor(num(props.nx, 9)), 1, 24);
	const ny = clamp(Math.floor(num(props.ny, 9)), 1, 24);
	const scale = Math.max(0, num(props.scale, 0.3));
	const normalize = props.normalize === undefined ? kind === 'magnetic' : props.normalize === true;
	const color = colorOf(props.color);
	const shaftRadius = Math.max(0.001, num(props.shaftRadius, 0.015));
	const headRadius = Math.max(0.002, num(props.headRadius, 0.05));
	const headLength = Math.max(0.002, num(props.headLength, 0.12));
	const items: DerivedItem[] = [];
	for (let j = 0; j < ny; j++) {
		const y = y0 + ((y1 - y0) * (j + 0.5)) / ny;
		for (let i = 0; i < nx; i++) {
			const x = x0 + ((x1 - x0) * (i + 0.5)) / nx;
			let fx = 0;
			let fy = 0;
			let valid = true;
			for (const source of sources) {
				const dx = x - source.x;
				const dy = y - source.y;
				const r = Math.hypot(dx, dy);
				if (r < 0.15) {
					valid = false;
					break;
				}
				if (kind === 'magnetic') {
					// Straight current along z: B = I * (-dy, dx) / r^2.
					fx += (source.strength * -dy) / (r * r);
					fy += (source.strength * dx) / (r * r);
				} else {
					// Electric: E = q (p - s) / r^3. Gravity: g = -m (p - s) / r^3.
					const sign = kind === 'gravity' ? -1 : 1;
					const factor = (sign * source.strength) / (r * r * r);
					fx += dx * factor;
					fy += dy * factor;
				}
			}
			if (!valid) continue;
			const magnitude = Math.hypot(fx, fy);
			if (!Number.isFinite(magnitude) || !(magnitude > 1e-9)) continue;
			const factor = normalize ? scale / magnitude : scale;
			items.push({
				slot: `arrow-${j}-${i}`,
				geometry: arrowGeometry(
					[x, y, 0],
					[x + fx * factor, y + fy * factor, 0],
					shaftRadius,
					headRadius,
					headLength
				),
				...(color !== undefined ? { material: { color } } : {})
			});
		}
	}
	return items;
}

function simValue(input: NodeEvalInput, simId: string, path: string): number {
	return num(input.sim(simId, path), Number.NaN);
}

function evaluatePendulumView(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const simId = typeof props.simulation === 'string' && props.simulation.length > 0 ? props.simulation : 'pendulum';
	const pivot = vec3(props.pivot, [0, 0, 0]);
	const length = Math.max(0.05, num(props.length, 2));
	const bobRadius = Math.max(0.01, num(props.bobRadius, 0.18));
	const rawTheta = simValue(input, simId, 'theta');
	const theta = Number.isFinite(rawTheta) ? rawTheta : 0;
	const bob: Vec3 = [
		pivot[0] + length * Math.sin(theta),
		pivot[1] - length * Math.cos(theta),
		pivot[2]
	];
	const items: DerivedItem[] = [];
	if (props.rod !== false) {
		items.push({
			slot: 'rod',
			geometry: lineGeometry(pivot, bob),
			material: { color: colorOf(props.rodColor) ?? '#94a3b8', line: { width: 3 } }
		});
	}
	items.push({
		slot: 'bob',
		geometry: sphereGeometry(),
		transform: { position: bob, scale: [bobRadius, bobRadius, bobRadius] },
		material: { color: colorOf(props.bobColor) ?? '#60a5fa' }
	});
	// Pivot marker.
	items.push({
		slot: 'pivot',
		geometry: sphereGeometry(),
		transform: { position: pivot, scale: [0.07, 0.07, 0.07] },
		material: { color: '#cbd5e1' }
	});
	return items;
}

function evaluateSpringView(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const simId = typeof props.simulation === 'string' && props.simulation.length > 0 ? props.simulation : 'spring';
	const anchor = vec3(props.anchor, [0, 0, 0]);
	const coils = clamp(Math.floor(num(props.coils, 8)), 2, 40);
	const amplitude = Math.max(0.01, num(props.amplitude, 0.18));
	const bobRadius = Math.max(0.01, num(props.bobRadius, 0.3));
	const rawX = simValue(input, simId, 'x');
	const displacement = Number.isFinite(rawX) ? rawX : 0;
	const end: Vec3 = [anchor[0] + displacement, anchor[1], anchor[2]];
	const points: Vec3[] = [];
	const count = coils * 2;
	for (let i = 0; i <= count; i++) {
		const t = i / count;
		const x = anchor[0] + (end[0] - anchor[0]) * t;
		const offset = i === 0 || i === count ? 0 : i % 2 === 1 ? amplitude : -amplitude;
		points.push([x, anchor[1] + offset, anchor[2]]);
	}
	const items: DerivedItem[] = [
		{
			slot: 'coil',
			geometry: polylineGeometry(points),
			material: { color: colorOf(props.coilColor) ?? '#fbbf24', line: { width: 3 } }
		}
	];
	if (props.showBob !== false) {
		items.push({
			slot: 'bob',
			geometry: sphereGeometry(),
			transform: { position: end, scale: [bobRadius, bobRadius, bobRadius] },
			material: { color: colorOf(props.bobColor) ?? '#60a5fa' }
		});
	}
	return items;
}

function evaluateCollisionView(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const simId =
		typeof props.simulation === 'string' && props.simulation.length > 0 ? props.simulation : 'collide';
	const bodyRadius = Math.max(0.01, num(props.bodyRadius, 0.28));
	const color1 = colorOf(props.color1) ?? '#60a5fa';
	const color2 = colorOf(props.color2) ?? '#f87171';
	const items: DerivedItem[] = [];
	const raw1 = input.sim(simId, 'position1');
	const raw2 = input.sim(simId, 'position2');
	if (Array.isArray(raw1)) {
		const p1 = vec3(raw1, [Number.NaN, 0, 0]);
		if (p1.every(Number.isFinite)) {
			items.push({
				slot: 'body-1',
				geometry: sphereGeometry(),
				transform: { position: p1, scale: [bodyRadius, bodyRadius, bodyRadius] },
				material: { color: color1 }
			});
		}
	}
	if (Array.isArray(raw2)) {
		const p2 = vec3(raw2, [Number.NaN, 0, 0]);
		if (p2.every(Number.isFinite)) {
			items.push({
				slot: 'body-2',
				geometry: sphereGeometry(),
				transform: { position: p2, scale: [bodyRadius, bodyRadius, bodyRadius] },
				material: { color: color2 }
			});
		}
	}
	return items;
}

// ---------------------------------------------------------------------------
// Node type definitions
// ---------------------------------------------------------------------------

export const physicsEvaluatorNodes: NodeTypeDef[] = [
	{
		id: 'physics.kinematics',
		title: 'Kinematics motion',
		titleFa: 'حرکت سینماتیکی',
		summary:
			'Closed-form motion with constant acceleration: x(t) = x0 + v0 t + a t^2 / 2, with optional velocity and acceleration arrows.',
		tags: ['physics', 'kinematics', 'motion'],
		animatable: ['props.x0', 'props.v0', 'props.a', 'props.arrowScale'],
		schema: physicsKinematicsSchema as unknown as NodeTypeDef['schema'],
		evaluate: (_node, input) => evaluateKinematics(input)
	},
	{
		id: 'physics.forces',
		title: 'Free-body forces',
		titleFa: 'نیروهای جسم',
		summary:
			'Free-body diagram: one arrow per force vector from a body point, scaled by a common factor.',
		tags: ['physics', 'forces', 'free-body'],
		animatable: ['props.at', 'props.scale'],
		schema: physicsForcesSchema as unknown as NodeTypeDef['schema'],
		evaluate: (_node, input) => evaluateForces(input)
	},
	{
		id: 'physics.wave',
		title: 'Wave',
		titleFa: 'موج',
		summary:
			'Closed-form traveling wave y = A sin(kx - omega t + phi) with k = 2*pi/wavelength and omega = 2*pi*frequency.',
		tags: ['physics', 'wave', 'oscillation'],
		animatable: ['props.amplitude', 'props.wavelength', 'props.frequency', 'props.phase', 'props.domain'],
		schema: physicsWaveSchema as unknown as NodeTypeDef['schema'],
		evaluate: (_node, input) => evaluateWave(input)
	},
	{
		id: 'physics.optics',
		title: 'Thin lens optics',
		titleFa: 'عدسی نازک',
		summary:
			'Thin-lens ray diagram: principal axis, lens, object arrow, image arrow from 1/f = 1/do + 1/di and up to three principal rays.',
		tags: ['physics', 'optics', 'lens', 'rays'],
		animatable: [
			'props.focalLength',
			'props.objectDistance',
			'props.objectHeight',
			'props.lensHeight'
		],
		schema: physicsOpticsSchema as unknown as NodeTypeDef['schema'],
		evaluate: (_node, input) => evaluateOptics(input)
	},
	{
		id: 'physics.field',
		title: 'Electric, gravitational or magnetic field',
		titleFa: 'میدان الکتریکی، گرانشی یا مغناطیسی',
		summary:
			'Grid of field arrows from superposed point sources: electric charges, gravitational masses or electric currents along z.',
		tags: ['physics', 'field', 'electric', 'gravity', 'magnetic'],
		animatable: ['props.scale', 'props.normalize', 'props.color'],
		schema: physicsFieldSchema as unknown as NodeTypeDef['schema'],
		evaluate: (_node, input) => evaluateField(input)
	},
	{
		id: 'physics.pendulumView',
		title: 'Pendulum view',
		titleFa: 'نمای آونگ',
		summary:
			'Rod, bob and pivot for a physics.pendulum simulation. Reads the theta output of the named simulation.',
		tags: ['physics', 'pendulum', 'simulation', 'view'],
		animatable: ['props.pivot', 'props.length', 'props.bobRadius'],
		schema: physicsPendulumViewSchema as unknown as NodeTypeDef['schema'],
		evaluate: (_node, input) => evaluatePendulumView(input)
	},
	{
		id: 'physics.springView',
		title: 'Spring view',
		titleFa: 'نمای فنر',
		summary:
			'Zigzag coil and bob for a physics.spring simulation. Reads the x output of the named simulation.',
		tags: ['physics', 'spring', 'simulation', 'view'],
		animatable: ['props.anchor', 'props.amplitude', 'props.bobRadius'],
		schema: physicsSpringViewSchema as unknown as NodeTypeDef['schema'],
		evaluate: (_node, input) => evaluateSpringView(input)
	},
	{
		id: 'physics.collisionView',
		title: 'Collision view',
		titleFa: 'نمای برخورد',
		summary:
			'Two spheres for a physics.collisions simulation, at the position1 and position2 outputs.',
		tags: ['physics', 'collision', 'simulation', 'view'],
		animatable: ['props.bodyRadius'],
		schema: physicsCollisionViewSchema as unknown as NodeTypeDef['schema'],
		evaluate: (_node, input) => evaluateCollisionView(input)
	}
];
