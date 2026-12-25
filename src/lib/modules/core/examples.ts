// Example scene documents for the core module (AI-002, AI-006). They are
// small, valid scenes that show the node, text and animation shapes. Tests
// validate and compile every registered example.

import type { ModuleExample } from '../../core/module/sdk.ts';
import type { SceneDocument } from '../../core/ir/types.ts';

function base(id: string, title: string, defaultLocale: 'en' | 'fa'): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id,
		revision: 1,
		defaultLocale,
		meta: { title },
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [],
		simulations: [],
		animations: [],
		timelineGroups: [],
		interactions: [],
		assets: []
	};
}

const intro = base('33333333-3333-4333-8333-333333333331', 'Intro scene', 'en');
intro.nodes = [
	{
		id: 'sphere-a',
		type: 'primitive.sphere',
		transform: { position: [-1, 0, 0] },
		props: { radius: 0.6 },
		material: { color: '#93c5fd', unlit: true }
	},
	{
		id: 'vec-a',
		type: 'primitive.arrow',
		props: { from: [0, 0, 0], to: [2, 1, 0] },
		material: { color: '#f59e0b', unlit: true }
	},
	{
		id: 'label-a',
		type: 'core.text',
		space: 'screen',
		props: {
			text: { text: 'Vector a', lang: 'en' },
			typography: { size: 32, weight: 500, align: 'start', lang: 'en' },
			box: { anchor: [0.08, 0.1] }
		},
		material: { color: '#e2e8f0', unlit: true }
	}
];
intro.animations = [
	{
		id: 'fade-a',
		target: 'sphere-a',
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
];

const persianLabel = base('33333333-3333-4333-8333-333333333332', 'صحنه فارسی', 'fa');
persianLabel.nodes = [
	{
		id: 'label-fa',
		type: 'core.text',
		space: 'screen',
		props: {
			text: { text: 'بردار a', lang: 'fa' },
			typography: { size: 34, weight: 500, align: 'start', lang: 'fa' },
			box: { anchor: [0.92, 0.12] }
		},
		material: { color: '#fde68a', unlit: true }
	}
];

export const CORE_EXAMPLES: ModuleExample[] = [
	{
		id: 'intro',
		title: 'Sphere, vector arrow and a fade-in label',
		summary: 'A sphere with a fade-in animation, a vector arrow and an English text label.',
		document: intro
	},
	{
		id: 'persian-label',
		title: 'Persian text label for a vector',
		summary: 'A Persian label with lang "fa" in defaultLocale "fa".',
		document: persianLabel
	}
];
