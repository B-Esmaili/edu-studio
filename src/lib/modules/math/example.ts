// Example scenes for the math module (Phase 7, MATH-007/MATH-008): vector
// projection, unit circle, polar and parametric curves, a vector field and a
// slope field with an ODE solution, in English and Persian.

import type { SceneDocument } from '../../core/ir/types.ts';
import type { ModuleExample } from '../../core/module/sdk.ts';

function localized(en: string, fa: string) {
	return { localized: { en: { text: en }, fa: { text: fa } } };
}

export function createVectorProjectionDocument(): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '2c7e9a1b-5d3f-4b8a-9c6d-1f2e3a4b5c6d',
		revision: 1,
		defaultLocale: 'en',
		meta: {
			title: localized('Projection of a onto b', 'تصویر a روی b')
		},
		modules: [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'math', range: '^0.1.0' }
		],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [0, 6, 0, 5], step: 1, labels: true },
				material: { color: '#64748b' }
			},
			{
				id: 'vec-b',
				type: 'math.vector',
				props: { start: [0, 0, 0], end: [4, 1, 0], label: 'b', labelOffset: [0.3, -0.4, 0] },
				material: { color: '#60a5fa' }
			},
			{
				id: 'vec-a',
				type: 'math.vector',
				props: { start: [0, 0, 0], end: [4, 3, 0], label: 'a', labelOffset: [0.3, 0.35, 0] },
				material: { color: '#f87171' }
			},
			{
				id: 'proj',
				type: 'math.projection',
				props: {
					vector: { $expr: 'node["vec-a"].props.end' },
					onto: { $expr: 'node["vec-b"].props.end' },
					color: '#34d399'
				}
			},
			{
				id: 'label-proj',
				type: 'core.label',
				props: {
					text: localized('projection of a onto b', 'تصویر a روی b'),
					target: 'vec-b',
					offset: [90, -8],
					leader: false
				},
				material: { color: '#a7f3d0' }
			},
			{
				id: 'caption',
				type: 'core.caption',
				props: {
					text: localized(
						'The projection keeps the part of a along b.',
						'تصویر، بخشی از بردار a را که در راستای b است نگه می‌دارد.'
					)
				},
				material: { color: '#cbd5e1' }
			}
		],
		simulations: [],
		animations: [
			{ id: 'axes-draw', target: 'axes', kind: 'draw', start: 0, duration: 1 },
			{ id: 'vec-b-draw', target: 'vec-b', kind: 'draw', start: 0.4, duration: 0.9 },
			{ id: 'vec-a-draw', target: 'vec-a', kind: 'draw', start: 0.9, duration: 0.9 },
			{ id: 'proj-draw', target: 'proj', kind: 'draw', start: 1.5, duration: 0.9 },
			{ id: 'label-in', target: 'label-proj', kind: 'create', start: 2.1, duration: 0.4 },
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 2.2, duration: 0.5 }
		],
		timelineGroups: [],
		interactions: [],
		assets: []
	} as unknown as SceneDocument;
}

export function createUnitCircleDocument(): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '6a1d2c3e-4f5b-4a6c-8d7e-9f0a1b2c3d4e',
		revision: 1,
		defaultLocale: 'en',
		meta: {
			title: localized('Unit circle and angle', 'دایره واحد و زاویه')
		},
		modules: [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'math', range: '^0.1.0' }
		],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [-1.5, 1.5, -1.5, 1.5], step: 1, labels: true },
				material: { color: '#64748b' }
			},
			{
				id: 'circle',
				type: 'math.unitCircle',
				props: { radius: 1, angle: 0 },
				material: { color: '#60a5fa' }
			},
			{
				id: 'arc',
				type: 'math.angleArc',
				props: {
					at: [0, 0, 0],
					radius: 0.35,
					from: 0,
					to: { $expr: 'node["circle"].props.angle' },
					showRays: true
				},
				material: { color: '#fbbf24' }
			},
			{
				id: 'caption',
				type: 'core.caption',
				props: {
					text: localized(
						'On the unit circle the angle gives (cos t, sin t).',
						'روی دایره واحد، زاویه نقطه (cos t, sin t) را می‌دهد.'
					)
				},
				material: { color: '#cbd5e1' }
			}
		],
		simulations: [],
		animations: [
			{
				id: 'angle-sweep',
				target: 'circle',
				kind: 'keys',
				property: 'props.angle',
				start: 0,
				duration: 4,
				keys: [
					{ at: 0, to: 0 },
					{ at: 1, to: 2 * Math.PI }
				]
			},
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.6, duration: 0.5 }
		],
		timelineGroups: [],
		interactions: [],
		assets: []
	} as unknown as SceneDocument;
}

export function createPolarCurvesDocument(): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '7b2e3d4f-5a6c-4b7d-9e8f-0a1b2c3d4e5f',
		revision: 1,
		defaultLocale: 'en',
		meta: {
			title: localized('Polar and parametric curves', 'منحنی‌های قطبی و پارامتری')
		},
		modules: [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'math', range: '^0.1.0' }
		],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [-3, 3, -3, 3], step: 1, labels: true },
				material: { color: '#64748b' }
			},
			{
				id: 'rose',
				type: 'math.polarCurve',
				props: { r: '2 * cos(3 * theta)', samples: 256 },
				material: { color: '#f472b6' }
			},
			{
				id: 'spiral',
				type: 'math.parametricCurve',
				props: {
					x: '0.25 * t * cos(t)',
					y: '0.25 * t * sin(t)',
					range: [0, 4 * Math.PI],
					samples: 128
				},
				material: { color: '#22d3ee' }
			},
			{
				id: 'caption',
				type: 'core.caption',
				props: {
					text: localized(
						'A polar rose r = 2 cos(3t) and a parametric spiral.',
						'گل قطبی r = 2 cos(3t) و یک مارپیچ پارامتری.'
					)
				},
				material: { color: '#cbd5e1' }
			}
		],
		simulations: [],
		animations: [
			{ id: 'rose-draw', target: 'rose', kind: 'draw', start: 0, duration: 1.5 },
			{ id: 'spiral-draw', target: 'spiral', kind: 'draw', start: 0.8, duration: 1.5 },
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 1.4, duration: 0.5 }
		],
		timelineGroups: [],
		interactions: [],
		assets: []
	} as unknown as SceneDocument;
}

export function createVectorFieldDocument(): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '8c3f4e5a-6b7d-4c8e-af9a-1b2c3d4e5f60',
		revision: 1,
		defaultLocale: 'en',
		meta: {
			title: localized('Rotation vector field', 'میدان برداری چرخشی')
		},
		modules: [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'math', range: '^0.1.0' }
		],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [-2.5, 2.5, -2.5, 2.5], step: 1, labels: true },
				material: { color: '#64748b' }
			},
			{
				id: 'field',
				type: 'math.vectorField',
				props: {
					fx: '-y',
					fy: 'x',
					domain: [-2, 2, -2, 2],
					nx: 7,
					ny: 7,
					scale: 0.3,
					normalize: true
				},
				material: { color: '#34d399' }
			},
			{
				id: 'path',
				type: 'math.polarCurve',
				props: { r: '2', samples: 64, closed: true },
				material: { color: '#94a3b8' }
			},
			{
				id: 'caption',
				type: 'core.caption',
				props: {
					text: localized(
						'F(x, y) = (-y, x) points around the origin.',
						'F(x, y) = (-y, x) دور مبدأ می‌چرخد.'
					)
				},
				material: { color: '#cbd5e1' }
			}
		],
		simulations: [],
		animations: [
			{ id: 'field-in', target: 'field', kind: 'create', start: 0, duration: 0.8 },
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.6, duration: 0.5 }
		],
		timelineGroups: [],
		interactions: [],
		assets: []
	} as unknown as SceneDocument;
}

export function createSlopeFieldDocument(): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '9d4a5f6b-7c8e-4d9f-8a0b-2c3d4e5f6a71',
		revision: 1,
		defaultLocale: 'en',
		meta: {
			title: localized('Slope field and ODE solution', 'میدان شیب و جواب معادله دیفرانسیلی')
		},
		modules: [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'math', range: '^0.1.0' }
		],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [
			{
				id: 'axes',
				type: 'math.axes',
				props: { span: [-3, 3, -3, 3], step: 1, labels: true },
				material: { color: '#64748b' }
			},
			{
				id: 'field',
				type: 'math.slopeField',
				props: {
					fx: '-y',
					fy: 'x',
					domain: [-3, 3, -3, 3],
					nx: 11,
					ny: 11,
					scale: 0.35,
					normalize: true,
					point: { $sim: { sim: 'ode', path: 'position' } },
					pointRadius: 0.1,
					pointColor: '#fbbf24'
				},
				material: { color: '#34d399' }
			},
			{
				id: 'caption',
				type: 'core.caption',
				props: {
					text: localized(
						'x\' = -y, y\' = x: the dot follows the RK4 solution from (2, 0).',
						'x\' = -y، y\' = x: نقطه جواب روش رانگ-کوتای مرتبه چهار را از (2, 0) دنبال می‌کند.'
					)
				},
				material: { color: '#cbd5e1' }
			}
		],
		simulations: [
			{
				id: 'ode',
				type: 'math.ode',
				params: { fx: '-y', fy: 'x', x0: 2, y0: 0, method: 'rk4' },
				dt: 1 / 60
			}
		],
		animations: [
			{ id: 'field-in', target: 'field', kind: 'create', start: 0, duration: 0.8 },
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.6, duration: 0.5 }
		],
		timelineGroups: [],
		interactions: [],
		assets: []
	} as unknown as SceneDocument;
}

export const mathExamples: ModuleExample[] = [
	{
		id: 'vector-projection',
		title: 'Vector projection',
		summary: 'Axes, two vectors, the projection of a onto b with drop line and right-angle mark, a label and a caption in English and Persian.',
		document: createVectorProjectionDocument()
	},
	{
		id: 'unit-circle',
		title: 'Unit circle',
		summary: 'Axes, a unit circle with an animated angle, a following angle arc and a caption in English and Persian.',
		document: createUnitCircleDocument()
	},
	{
		id: 'polar-curves',
		title: 'Polar and parametric curves',
		summary: 'Axes, a polar rose, a parametric spiral with draw animations and a caption in English and Persian.',
		document: createPolarCurvesDocument()
	},
	{
		id: 'vector-field',
		title: 'Vector field',
		summary: 'Axes, a rotation vector field, a circular path and a caption in English and Persian.',
		document: createVectorFieldDocument()
	},
	{
		id: 'slope-field',
		title: 'Slope field and ODE solution',
		summary: 'Axes, the slope field of x\' = -y, y\' = x, a dot bound to the RK4 solution and a caption in English and Persian.',
		document: createSlopeFieldDocument()
	}
];
