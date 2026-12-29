// Demo scene for the studio (MVP-0 thin vertical slice, docs section 23.1).
// One sphere, one vector arrow, one box, English and Persian text labels and
// simple animations.

import type { SceneDocument } from '../../core/ir/types.ts';

export function createDemoDocument(): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '6b1f0e2a-3c1d-4f0a-9d7e-2a6b8c4d1e00',
		revision: 1,
		defaultLocale: 'en',
		meta: {
			title: {
				localized: {
					en: { text: 'Vectors on the plane' },
					fa: { text: 'بردارها روی صفحه' }
				}
			}
		},
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [
			{
				id: 'title',
				type: 'core.text',
				space: 'screen',
				props: {
					text: {
						localized: {
							en: { text: 'Vectors on the plane' },
							fa: { text: 'بردارها روی صفحه' }
						}
					},
					typography: { size: 36, weight: 500, align: 'start' },
					box: { anchor: [0.06, 0.1] }
				},
				material: { color: '#f8fafc' }
			},
			{
				id: 'caption',
				type: 'core.text',
				space: 'screen',
				props: {
					text: {
						localized: {
							en: { text: 'Sphere, box and vector a. سال ۱۴۰۵ / 2026' },
							fa: { text: 'کره، مکعب و بردار a. سال ۱۴۰۵ / 2026' }
						}
					},
					typography: { size: 20, weight: 400, align: 'start' },
					box: { anchor: [0.06, 0.92] }
				},
				material: { color: '#cbd5e1' }
			},
			{
				id: 'ball',
				type: 'primitive.sphere',
				props: { radius: 0.55 },
				transform: { position: [-1.5, 0, 0] },
				material: { color: '#60a5fa', unlit: false, roughness: 0.4 }
			},
			{
				id: 'vec-a',
				type: 'primitive.arrow',
				props: { from: [0, 0, 0], to: [2.5, 1.6, 0], shaftRadius: 0.035, headRadius: 0.1, headLength: 0.26 },
				material: { color: '#f87171' }
			},
			{
				id: 'cube',
				type: 'primitive.box',
				props: { size: [1, 1, 1] },
				transform: { position: [2.5, 0.5, 0], rotation: [0, 0.5, 0] },
				material: { color: '#34d399', unlit: false, roughness: 0.5 }
			},
			{
				id: 'ground',
				type: 'primitive.line',
				props: { from: [-3.5, 0, 0], to: [4, 0, 0] },
				material: { color: '#475569', line: { width: 2 } }
			},
			{
				id: 'vec-label',
				type: 'core.text',
				props: {
					text: { localized: { en: { text: 'a' }, fa: { text: 'a' } } },
					typography: { size: 0.5, weight: 500, align: 'start' },
					box: { billboard: true }
				},
				transform: { position: [2.8, 1.8, 0] },
				material: { color: '#fca5a5' }
			}
		],
		simulations: [],
		animations: [
			{
				id: 'ball-in',
				target: 'ball',
				kind: 'create',
				start: 0.1,
				duration: 0.5,
				ease: { name: 'easeOutCubic' }
			},
			{
				id: 'vec-draw',
				target: 'vec-a',
				kind: 'draw',
				start: 0.4,
				duration: 1.4,
				ease: { name: 'easeInOutCubic' }
			},
			{
				id: 'cube-spin',
				target: 'cube',
				kind: 'keys',
				property: 'transform.rotation',
				start: 0.6,
				duration: 2,
				keys: [
					{ at: 0, to: [0, 0.5, 0] },
					{ at: 1, to: [0, 2.5, 0] }
				]
			},
			{
				id: 'title-in',
				target: 'title',
				kind: 'create',
				start: 0,
				duration: 0.6,
				ease: { name: 'easeOutCubic' }
			}
		],
		timelineGroups: [],
		interactions: [],
		assets: []
	} as unknown as SceneDocument;
}

/**
 * Phase 9 interactive demo (INTERACT-001..005, exit criterion P9): sliders,
 * a toggle, a drag target and buttons drive a `core.oscillator` simulation.
 * Simulation params use `$expr` bindings to the document parameters, so a
 * parameter change invalidates the cached checkpoints.
 */
export function createOscillatorDemoDocument(): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '3f9c2b7e-8a4d-4c61-b5e2-7d1a9c0e4f83',
		revision: 1,
		defaultLocale: 'en',
		meta: {
			title: {
				localized: {
					en: { text: 'Spring oscillator (interactive)' },
					fa: { text: 'نوسان‌گر فنر (تعاملی)' }
				}
			}
		},
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: {
			width: 1280,
			height: 720,
			fps: 30,
			background: '#0f172a',
			timeline: { duration: 8 }
		},
		parameters: [
			{
				id: 'start',
				type: 'number',
				label: { localized: { en: { text: 'Start position' }, fa: { text: 'جایگاه آغازین' } } },
				default: 1,
				min: -2,
				max: 2,
				step: 0.1
			},
			{
				id: 'stiffness',
				type: 'number',
				label: { localized: { en: { text: 'Stiffness' }, fa: { text: 'سختی فنر' } } },
				default: 4,
				min: 1,
				max: 9,
				step: 0.5
			},
			{
				id: 'damped',
				type: 'boolean',
				label: { localized: { en: { text: 'Damping' }, fa: { text: 'میرایی' } } },
				default: false
			}
		],
		definitions: {},
		nodes: [
			{
				id: 'title',
				type: 'core.text',
				space: 'screen',
				props: {
					text: { localized: { en: { text: 'Spring oscillator' }, fa: { text: 'نوسان‌گر فنر' } } },
					typography: { size: 34, weight: 500, align: 'start' },
					box: { anchor: [0.06, 0.09] }
				},
				material: { color: '#f8fafc' }
			},
			{
				id: 'caption',
				type: 'core.text',
				space: 'screen',
				props: {
					text: {
						localized: {
							en: {
								text: 'Move the sliders or drag the ball. Live playback and seek use the same fixed-step oscillator.'
							},
							fa: {
								text: 'لغزنده‌ها را تغییر دهید یا توپ را بکشید. پخش زنده و پرش زمانی از یک نوسان‌گر گام‌ثابت استفاده می‌کنند.'
							}
						}
					},
					typography: { size: 18, weight: 400, align: 'start', wrap: true, maxWidth: 1120 },
					box: { anchor: [0.06, 0.9] }
				},
				material: { color: '#cbd5e1' }
			},
			{
				id: 'ground',
				type: 'primitive.line',
				props: { from: [-3.2, -0.5, 0], to: [3.2, -0.5, 0] },
				material: { color: '#475569', line: { width: 2 } }
			},
			{
				id: 'anchor',
				type: 'primitive.box',
				props: { size: [0.18, 1.3, 0.4] },
				transform: { position: [-2.6, 0, 0] },
				material: { color: '#94a3b8', roughness: 0.6 }
			},
			{
				id: 'spring',
				type: 'primitive.arrow',
				props: {
					from: [-2.6, 0, 0],
					to: { $sim: { sim: 'osc', path: 'position' } },
					shaftRadius: 0.025,
					headRadius: 0.08,
					headLength: 0.18
				},
				material: { color: '#fbbf24' }
			},
			{
				id: 'ball',
				type: 'primitive.sphere',
				props: { radius: 0.35 },
				transform: { position: { $sim: { sim: 'osc', path: 'position' } } },
				material: { color: '#60a5fa', unlit: false, roughness: 0.4 }
			}
		],
		simulations: [
			{
				id: 'osc',
				type: 'core.oscillator',
				params: {
					k: { $expr: 'parameter.stiffness' },
					mass: 1,
					damping: { $expr: 'parameter.damped ? 0.6 : 0' },
					x0: { $expr: 'parameter.start' },
					v0: 0
				},
				dt: 1 / 60,
				checkpointEvery: 30,
				maxSteps: 600
			}
		],
		animations: [
			{ id: 'title-in', target: 'title', kind: 'create', start: 0, duration: 0.4 },
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.2, duration: 0.5 }
		],
		timelineGroups: [],
		interactions: [
			{
				id: 'start-slider',
				control: 'slider',
				parameter: 'start',
				label: { localized: { en: { text: 'Start position' }, fa: { text: 'جایگاه آغازین' } } }
			},
			{
				id: 'stiffness-slider',
				control: 'slider',
				parameter: 'stiffness',
				label: { localized: { en: { text: 'Stiffness' }, fa: { text: 'سختی فنر' } } }
			},
			{
				id: 'damping-toggle',
				control: 'toggle',
				parameter: 'damped',
				label: { localized: { en: { text: 'Damping' }, fa: { text: 'میرایی' } } }
			},
			{ id: 'drag-ball', control: 'drag', target: 'ball', parameter: 'start', plane: 'xy' },
			{
				id: 'play-button',
				control: 'button',
				label: { localized: { en: { text: 'Play' }, fa: { text: 'پخش' } } },
				actions: [{ action: 'play' }]
			},
			{
				id: 'pause-button',
				control: 'button',
				label: { localized: { en: { text: 'Pause' }, fa: { text: 'توقف' } } },
				actions: [{ action: 'pause' }]
			},
			{
				id: 'reset-button',
				control: 'button',
				label: { localized: { en: { text: 'Reset simulation' }, fa: { text: 'بازنشانی شبیه‌سازی' } } },
				actions: [{ action: 'resetSimulation', sim: 'osc' }]
			},
			{
				id: 'hide-spring',
				control: 'button',
				label: { localized: { en: { text: 'Hide spring' }, fa: { text: 'پنهان کردن فنر' } } },
				actions: [{ action: 'toggleVisibility', node: 'spring' }]
			}
		],
		assets: []
	} as unknown as SceneDocument;
}

export default createDemoDocument;
