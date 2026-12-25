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

export default createDemoDocument;
