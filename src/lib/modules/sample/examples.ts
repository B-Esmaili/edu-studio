// Example scene document for the sample module (SDK-004, SDK-003). The example
// gate compiles and smoke-renders it in CI.

import type { ModuleExample } from '../../core/module/sdk.ts';
import type { SceneDocument } from '../../core/ir/types.ts';

const markers: SceneDocument = {
	format: 'edu-scene',
	irVersion: 1,
	id: '44444444-4444-4444-8444-444444444441',
	revision: 1,
	defaultLocale: 'en',
	meta: { title: 'Sample module markers' },
	modules: [
		{ id: 'core', range: '^1.0.0' },
		{ id: 'sample', range: '^0.1.0' }
	],
	settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
	parameters: [],
	definitions: {},
	nodes: [
		{
			id: 'marker-a',
			type: 'sample.marker',
			transform: { position: [-1.2, 0, 0] },
			props: { radius: 0.35, color: '#93c5fd' }
		},
		{
			id: 'dots-a',
			type: 'sample.dots',
			props: { count: 3, spacing: 0.6, radius: 0.12, color: '#f472b6' },
			// Distance from (0,0,0) to (3,4,0) is 5, so opacity is 1.
			opacity: { $expr: 'sample.distance(vec(0, 0, 0), vec(3, 4, 0)) / 5' }
		},
		{
			id: 'label-a',
			type: 'core.text',
			space: 'screen',
			props: {
				text: { text: 'Sample module', lang: 'en' },
				typography: { size: 30, weight: 500, align: 'start', lang: 'en' },
				box: { anchor: [0.06, 0.1] }
			},
			material: { color: '#e2e8f0', unlit: true }
		}
	],
	simulations: [],
	animations: [
		{
			id: 'fade-a',
			target: 'marker-a',
			kind: 'keys',
			property: 'opacity',
			keys: [
				{ at: 0, to: 0 },
				{ at: 1, to: 1 }
			],
			start: 0,
			duration: 1,
			ease: { name: 'easeOutQuad' }
		} as SceneDocument['animations'][number]
	],
	timelineGroups: [],
	interactions: [],
	assets: []
};

export const SAMPLE_EXAMPLES: ModuleExample[] = [
	{
		id: 'markers',
		title: 'Marker, row of dots and an English label',
		summary: 'A sample.marker sphere, a sample.dots row and a label using sample.distance.',
		document: markers
	}
];
