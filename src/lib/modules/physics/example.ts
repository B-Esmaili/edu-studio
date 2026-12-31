// Example scenes for the physics module (Phase 11, M9): kinematics, forces,
// waves, optics, fields, spring, pendulum and collisions, in English and
// Persian. Every example validates, compiles and evaluates through the shared
// example gate.

import type { SceneDocument } from '../../core/ir/types.ts';
import type { ModuleExample } from '../../core/module/sdk.ts';

function localized(en: string, fa: string) {
	return { localized: { en: { text: en }, fa: { text: fa } } };
}

const PHYSICS_MODULES = [
	{ id: 'core', range: '^1.0.0' },
	{ id: 'math', range: '^0.1.0' },
	{ id: 'physics', range: '^0.1.0' }
];

function base(id: string, titleEn: string, titleFa: string, duration: number) {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id,
		revision: 1,
		defaultLocale: 'en',
		meta: { title: localized(titleEn, titleFa) },
		modules: PHYSICS_MODULES,
		settings: {
			width: 1280,
			height: 720,
			fps: 30,
			background: '#0f172a',
			timeline: { duration }
		},
		parameters: [],
		definitions: {},
		simulations: [],
		animations: [],
		timelineGroups: [],
		interactions: [],
		assets: []
	};
}

function caption(id: string, en: string, fa: string) {
	return {
		id,
		type: 'core.caption',
		props: { text: localized(en, fa), typography: { size: 18 } },
		material: { color: '#cbd5e1' }
	};
}

export function createKinematicsDocument(): SceneDocument {
	return {
		...base(
			'0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
			'Kinematics with constant acceleration',
			'سینماتیک با شتاب ثابت',
			4
		),
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [-1, 10, -3, 5], step: 1, labels: true },
				material: { color: '#64748b' }
			},
			{
				id: 'motion',
				type: 'physics.kinematics',
				props: {
					x0: 0,
					v0: 1.5,
					a: 0.8,
					radius: 0.24,
					color: '#60a5fa',
					showVelocity: true,
					showAcceleration: true,
					arrowScale: 0.35,
					arrowColor: '#fbbf24',
					accelColor: '#34d399'
				}
			},
			caption(
				'caption',
				'Constant acceleration: x = x0 + v0 t + a t^2 / 2. The yellow arrow is velocity; the green arrow is acceleration.',
				'شتاب ثابت: x = x0 + v0 t + a t^2 / 2. پیکان زرد سرعت و پیکان سبز شتاب است.'
			)
		],
		animations: [{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.2, duration: 0.5 }]
	} as unknown as SceneDocument;
}

export function createForcesDocument(): SceneDocument {
	return {
		...base('1a2b3c4d-5e6f-4a7b-9c8d-0e1f2a3b4c5e', 'Forces on a block', 'نیروهای وارد بر جسم', 2),
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [-3, 6, -3, 3], step: 1, labels: false },
				material: { color: '#64748b' }
			},
			{
				id: 'forces',
				type: 'physics.forces',
				props: {
					at: [0, 0, 0],
					forces: [
						{ vector: [0, 6, 0], label: 'N', color: '#34d399' },
						{ vector: [0, -6, 0], label: 'mg', color: '#f87171' },
						{ vector: [4.5, 0, 0], label: 'F', color: '#fbbf24' },
						{ vector: [-2, 0, 0], label: 'f', color: '#a78bfa' }
					],
					scale: 0.35,
					bodyRadius: 0.26,
					bodyColor: '#94a3b8',
					shaftRadius: 0.03,
					headRadius: 0.1,
					headLength: 0.24
				}
			},
			caption(
				'caption',
				'Free-body diagram: normal force, weight, pulling force and friction add as vectors on the block.',
				'نمودار نیروهای جسم: نیروی عمودی، وزن، نیروی کشش و اصطکاک به صورت برداری روی جسم جمع می‌شوند.'
			)
		],
		animations: [{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.2, duration: 0.5 }]
	} as unknown as SceneDocument;
}

export function createWaveDocument(): SceneDocument {
	return {
		...base(
			'2b3c4d5e-6f70-4b8c-9d1e-2f3a4b5c6d7f',
			'Traveling wave parameters',
			'پارامترهای موج عبوری',
			3
		),
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [-5, 5, -2, 2], step: 1, labels: false },
				material: { color: '#64748b' }
			},
			{
				id: 'wave',
				type: 'physics.wave',
				props: {
					amplitude: 0.4,
					wavelength: 2,
					frequency: 0.5,
					phase: 0,
					domain: [-5, 5],
					samples: 200,
					color: '#38bdf8',
					lineWidth: 3
				}
			},
			caption(
				'caption',
				'Traveling wave y = A sin(2 pi (x / wavelength - f t) + phase). The amplitude grows over time.',
				'موج عبوری y = A sin(2 pi (x / wavelength - f t) + phase). دامنه با زمان زیاد می‌شود.'
			)
		],
		animations: [
			{
				id: 'amplitude-keys',
				target: 'wave',
				kind: 'keys',
				property: 'props.amplitude',
				keys: [
					{ at: 0, to: 0.4 },
					{ at: 1, to: 1.5 }
				],
				start: 0,
				duration: 2
			},
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.2, duration: 0.5 }
		]
	} as unknown as SceneDocument;
}

export function createOpticsDocument(): SceneDocument {
	return {
		...base('3c4d5e6f-7a81-4c9d-8e2f-3a4b5c6d7e80', 'Thin lens ray diagram', 'نمودار پرتوهای عدسی نازک', 3),
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [-5, 6, -3, 3], step: 1, labels: false },
				material: { color: '#64748b' }
			},
			{
				id: 'lens',
				type: 'physics.optics',
				props: {
					focalLength: 2,
					objectDistance: 4.5,
					objectHeight: 1.2,
					lensHeight: 3,
					axisWidth: 5.5,
					showRays: true,
					axisColor: '#475569',
					lensColor: '#93c5fd',
					objectColor: '#f87171',
					imageColor: '#34d399',
					rayColor: '#fbbf24'
				}
			},
			caption(
				'caption',
				'Thin lens: 1/f = 1/do + 1/di. A parallel ray bends through the focal point; the center ray goes straight.',
				'عدسی نازک: 1/f = 1/do + 1/di. پرتو موازی از کانون می‌گذرد و پرتو مرکزی مستقیم می‌رود.'
			)
		],
		animations: [
			{
				id: 'object-slide',
				target: 'lens',
				kind: 'keys',
				property: 'props.objectDistance',
				keys: [
					{ at: 0, to: 4.5 },
					{ at: 1, to: 3.5 }
				],
				start: 0,
				duration: 2
			},
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.2, duration: 0.5 }
		]
	} as unknown as SceneDocument;
}

export function createFieldDocument(): SceneDocument {
	return {
		...base('4d5e6f70-8b92-4dae-9f30-4b5c6d7e8f91', 'Electric dipole field', 'میدان دوقطبی الکتریکی', 2),
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [-3, 3, -3, 3], step: 1, labels: false },
				material: { color: '#64748b' }
			},
			{
				id: 'dipole',
				type: 'physics.field',
				props: {
					kind: 'electric',
					sources: [
						{ at: [-1.2, 0], strength: 1 },
						{ at: [1.2, 0], strength: -1 }
					],
					domain: [-3, 3, -3, 3],
					nx: 11,
					ny: 11,
					scale: 0.16,
					normalize: false,
					color: '#f472b6',
					shaftRadius: 0.02,
					headRadius: 0.06,
					headLength: 0.14
				}
			},
			caption(
				'caption',
				'Electric dipole: arrows show the superposed electric field of a positive and a negative charge.',
				'دوقطبی الکتریکی: پیکان‌ها میدان الکتریکی برهم‌نهی بار مثبت و بار منفی را نشان می‌دهند.'
			)
		],
		animations: [
			{ id: 'field-in', target: 'dipole', kind: 'create', start: 0, duration: 0.8 },
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.4, duration: 0.5 }
		]
	} as unknown as SceneDocument;
}

export function createSpringDocument(): SceneDocument {
	return {
		...base('5e6f7081-9ca3-4ebf-8a41-5c6d7e8f90a2', 'Spring oscillator', 'نوسان‌گر فنر', 5),
		nodes: [
			{
				id: 'track',
				type: 'primitive.line',
				props: { from: [-3.2, -0.6, 0], to: [3.2, -0.6, 0] },
				material: { color: '#475569', line: { width: 2 } }
			},
			{
				id: 'wall',
				type: 'primitive.box',
				props: { size: [0.16, 1.3, 0.4] },
				transform: { position: [-2.5, 0, 0] },
				material: { color: '#94a3b8', roughness: 0.6 }
			},
			{
				id: 'spring-view',
				type: 'physics.springView',
				props: {
					simulation: 'spring',
					anchor: [-2.5, 0, 0],
					coils: 10,
					amplitude: 0.2,
					bobRadius: 0.34,
					coilColor: '#fbbf24',
					bobColor: '#60a5fa'
				}
			},
			caption(
				'spring-caption',
				'Spring oscillator: the coil and the bob follow x(t) from the fixed-step simulation. Damping drains the energy.',
				'نوسان‌گر فنر: فنر و وزنه از x(t) شبیه‌سازی گام‌ثابت پیروی می‌کنند. میرایی انرژی را کم می‌کند.'
			)
		],
		simulations: [
			{
				id: 'spring',
				type: 'physics.spring',
				params: { k: 16, mass: 1, damping: 0.4, x0: 1, v0: 0 },
				dt: 1 / 60,
				checkpointEvery: 30,
				maxSteps: 600
			}
		],
		animations: [
			{ id: 'caption-in', target: 'spring-caption', kind: 'create', start: 0.2, duration: 0.5 }
		]
	} as unknown as SceneDocument;
}

export function createPendulumDocument(): SceneDocument {
	return {
		...base('6f708192-adb4-4fc0-9b52-6d7e8f90a1b3', 'Pendulum', 'آونگ', 5),
		nodes: [
			{
				id: 'support',
				type: 'primitive.box',
				props: { size: [1.1, 0.12, 0.3] },
				transform: { position: [0, 2.46, 0] },
				material: { color: '#94a3b8', roughness: 0.6 }
			},
			{
				id: 'pendulum-view',
				type: 'physics.pendulumView',
				props: {
					simulation: 'pendulum',
					pivot: [0, 2.4, 0],
					length: 2,
					bobRadius: 0.2,
					rod: true,
					rodColor: '#94a3b8',
					bobColor: '#f97316'
				}
			},
			caption(
				'pendulum-caption',
				'Pendulum: angular acceleration = -(g/L) sin(angle). The bob follows the fixed-step solution.',
				'آونگ: شتاب زاویه‌ای برابر -(g/L) sin(angle) است و وزنه جواب گام‌ثابت را دنبال می‌کند.'
			)
		],
		simulations: [
			{
				id: 'pendulum',
				type: 'physics.pendulum',
				params: { length: 2, gravity: 9.8, damping: 0.05, theta0: 1, omega0: 0 },
				dt: 1 / 60,
				checkpointEvery: 30,
				maxSteps: 600
			}
		],
		animations: [
			{ id: 'caption-in', target: 'pendulum-caption', kind: 'create', start: 0.2, duration: 0.5 }
		]
	} as unknown as SceneDocument;
}

export function createCollisionDocument(): SceneDocument {
	return {
		...base('708192a3-bec5-4d0e-8c63-7e8f90a1b2c4', 'Elastic collision', 'برخورد کشسان', 4),
		nodes: [
			{
				id: 'track',
				type: 'primitive.line',
				props: { from: [-5, -0.55, 0], to: [5, -0.55, 0] },
				material: { color: '#475569', line: { width: 2 } }
			},
			{
				id: 'collision',
				type: 'physics.collisionView',
				props: {
					simulation: 'collide',
					bodyRadius: 0.32,
					color1: '#60a5fa',
					color2: '#f87171'
				}
			},
			caption(
				'collision-caption',
				'Elastic collision: momentum and kinetic energy are conserved. The lighter body bounces back.',
				'برخورد کشسان: تکانه و انرژی جنبشی پایسته می‌مانند. جسم سبک‌تر به عقب برمی‌گردد.'
			)
		],
		simulations: [
			{
				id: 'collide',
				type: 'physics.collisions',
				params: { m1: 1, m2: 2, u1: 2, u2: -1, x1: -3, x2: 3, radius: 0.64, restitution: 1 },
				dt: 1 / 60,
				checkpointEvery: 30,
				maxSteps: 600
			}
		],
		animations: [
			{ id: 'caption-in', target: 'collision-caption', kind: 'create', start: 0.2, duration: 0.5 }
		]
	} as unknown as SceneDocument;
}

export const physicsExamples: ModuleExample[] = [
	{
		id: 'kinematics-demo',
		title: 'Kinematics with constant acceleration',
		summary: 'Axes, a moving body with velocity and acceleration arrows and a caption in English and Persian.',
		document: createKinematicsDocument()
	},
	{
		id: 'forces-demo',
		title: 'Forces on a block',
		summary: 'Free-body diagram with normal force, weight, pull and friction arrows.',
		document: createForcesDocument()
	},
	{
		id: 'wave-demo',
		title: 'Traveling wave parameters',
		summary: 'A closed-form wave with an animated amplitude and a caption in English and Persian.',
		document: createWaveDocument()
	},
	{
		id: 'lens-demo',
		title: 'Thin lens ray diagram',
		summary: 'Object, image and principal rays for a thin lens with an animated object distance.',
		document: createOpticsDocument()
	},
	{
		id: 'field-demo',
		title: 'Electric dipole field',
		summary: 'A grid of superposed electric field arrows for a positive and a negative charge.',
		document: createFieldDocument()
	},
	{
		id: 'spring-demo',
		title: 'Spring oscillator',
		summary: 'A physics.spring simulation driving a spring view with a damped oscillation.',
		document: createSpringDocument()
	},
	{
		id: 'pendulum-demo',
		title: 'Pendulum',
		summary: 'A nonlinear physics.pendulum simulation driving a pendulum view with a distal bob.',
		document: createPendulumDocument()
	},
	{
		id: 'collision-demo',
		title: 'Elastic collision',
		summary: 'A physics.collisions simulation driving two bodies on a line with restitution 1.',
		document: createCollisionDocument()
	}
];
