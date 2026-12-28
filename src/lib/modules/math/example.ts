// Example scene for the math module (Phase 7): projection of vector a onto
// vector b with axes, labels and a caption in English and Persian.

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

export const mathExamples: ModuleExample[] = [
	{
		id: 'vector-projection',
		title: 'Vector projection',
		summary: 'Axes, two vectors, the projection of a onto b with drop line and right-angle mark, a label and a caption in English and Persian.',
		document: createVectorProjectionDocument()
	}
];
