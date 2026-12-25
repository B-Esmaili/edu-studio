// Recorded AI eval fixtures (AI-006, docs section 16.7). Each scenario is a
// scripted MockProvider turn list plus declarative assertions.

import type { ScenePatchOp } from '../../core/scene/patch.ts';
import type { MockTurn } from '../providers/mock.ts';

export interface EvalAssertions {
	defaultLocale: string;
	requiredNodeTypes: string[];
	/** When set, every core.text node must declare this lang for text and typography. */
	textLang?: string;
	animationCount?: number;
	minPreviews?: number;
	/** First apply_patch must fail with this code and a later one must succeed. */
	expectRepair?: { failedCode: string };
}

export interface EvalScenario {
	id: string;
	title: string;
	contentLocale: string;
	userMessage: string;
	turns: MockTurn[];
	assertions: EvalAssertions;
}

const EN_SCENE_OPS: ScenePatchOp[] = [
	{
		op: 'addNode',
		node: {
			id: 'sphere-a',
			type: 'primitive.sphere',
			transform: { position: [-1, 0, 0] },
			props: { radius: 0.6 },
			material: { color: '#93c5fd', unlit: true }
		}
	},
	{
		op: 'addNode',
		node: {
			id: 'vec-a',
			type: 'primitive.arrow',
			props: {
				from: [0, 0, 0],
				to: [2, 1, 0],
				shaftRadius: 0.04,
				headRadius: 0.12,
				headLength: 0.28
			},
			material: { color: '#f59e0b', unlit: true }
		}
	},
	{
		op: 'addNode',
		node: {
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
	},
	{
		op: 'addAnimation',
		animation: {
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
		}
	}
];

const FA_SCENE_OPS: ScenePatchOp[] = [
	{ op: 'setDefaultLocale', locale: 'fa' },
	{
		op: 'addNode',
		node: {
			id: 'label-fa',
			type: 'core.text',
			space: 'screen',
			props: {
				text: { text: 'بردار a', lang: 'fa' },
				typography: { size: 34, weight: 500, align: 'start', lang: 'fa' },
				box: { anchor: [0.09, 0.12] }
			},
			material: { color: '#fde68a', unlit: true }
		}
	}
];

const REPAIR_GOOD_OPS: ScenePatchOp[] = [
	{
		op: 'addNode',
		node: {
			id: 'ball',
			type: 'primitive.sphere',
			props: { radius: 0.5 },
			material: { color: '#34d399', unlit: true }
		}
	},
	{
		op: 'addAnimation',
		animation: {
			id: 'fade-ball',
			target: 'ball',
			kind: 'keys',
			property: 'opacity',
			keys: [
				{ at: 0, to: 0 },
				{ at: 1, to: 1 }
			],
			start: 0,
			duration: 1
		}
	}
];

const REPAIR_BAD_OPS: ScenePatchOp[] = [
	REPAIR_GOOD_OPS[0]!,
	{
		op: 'addAnimation',
		animation: {
			id: 'fade-ball',
			target: 'ball',
			kind: 'keys',
			property: 'opacity.typo',
			keys: [
				{ at: 0, to: 0 },
				{ at: 1, to: 1 }
			],
			start: 0,
			duration: 1
		}
	}
];

export const EVAL_SCENARIOS: EvalScenario[] = [
	{
		id: 'en-intro-scene',
		title: 'English: sphere, vector arrow, label and one animation',
		contentLocale: 'en',
		userMessage: 'Create a sphere, a vector arrow and a label, then fade the sphere in.',
		turns: [
			{ toolCalls: [{ name: 'discover_capabilities', arguments: { query: 'sphere arrow text' } }] },
			{
				toolCalls: [
					{ name: 'describe', arguments: { id: 'primitive.sphere' } },
					{ name: 'describe', arguments: { id: 'core.text' } }
				]
			},
			{ toolCalls: [{ name: 'apply_patch', arguments: { baseRevision: 0, ops: EN_SCENE_OPS } }] },
			{ toolCalls: [{ name: 'render_preview', arguments: { time: 0 } }] },
			{ text: 'Created a sphere, a vector arrow and a label, and added a fade-in for the sphere.' }
		],
		assertions: {
			defaultLocale: 'en',
			requiredNodeTypes: ['primitive.sphere', 'primitive.arrow', 'core.text'],
			textLang: 'en',
			animationCount: 1,
			minPreviews: 1
		}
	},
	{
		id: 'fa-label-scene',
		title: 'Persian: localized default locale and a Persian label',
		contentLocale: 'fa',
		userMessage: 'یک برچسب فارسی برای بردار a بساز.',
		turns: [
			{
				toolCalls: [
					{ name: 'discover_capabilities', arguments: { modules: ['core'], query: 'text' } }
				]
			},
			{ toolCalls: [{ name: 'apply_patch', arguments: { baseRevision: 0, ops: FA_SCENE_OPS } }] },
			{ toolCalls: [{ name: 'render_preview', arguments: { time: 0 } }] },
			{ text: 'برچسب «بردار a» ساخته شد و زبان پیش‌فرض صحنه فارسی شد.' }
		],
		assertions: {
			defaultLocale: 'fa',
			requiredNodeTypes: ['core.text'],
			textLang: 'fa',
			animationCount: 0,
			minPreviews: 1
		}
	},
	{
		id: 'repair-injected-error',
		title: 'Repair: invalid animation property repaired in the next patch',
		contentLocale: 'en',
		userMessage: 'Add a green ball and fade it in.',
		turns: [
			{ toolCalls: [{ name: 'apply_patch', arguments: { baseRevision: 0, ops: REPAIR_BAD_OPS } }] },
			{ toolCalls: [{ name: 'apply_patch', arguments: { baseRevision: 0, ops: REPAIR_GOOD_OPS } }] },
			{ text: 'Fixed the animation property and added the green ball with a fade-in.' }
		],
		assertions: {
			defaultLocale: 'en',
			requiredNodeTypes: ['primitive.sphere'],
			animationCount: 1,
			expectRepair: { failedCode: 'ANIM_PROPERTY_UNKNOWN' }
		}
	}
];
