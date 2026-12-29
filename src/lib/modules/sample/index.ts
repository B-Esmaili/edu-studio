// Sample module (Phase 8, SDK-004): a small second module that proves the
// module SDK. It depends on core only, adds one evaluator node, one expression
// function, one example scene and docs. No core file knows about it.

import { z } from '../../core/ir/z.ts';
import {
	BindableNumberSchema,
	BindableVec3Schema,
	ColorSchema
} from '../../core/ir/schema.ts';
import { defineModule } from '../../core/module/sdk.ts';
import type {
	DerivedItem,
	ExpressionFunctionDef,
	ModuleExample,
	NodeEvalInput,
	NodeTypeDef
} from '../../core/module/sdk.ts';
import type { SceneDocument, Vec3 } from '../../core/ir/types.ts';

const DEFAULT_COLOR = '#f472b6';

export const sampleMarkerSchema = z.strictObject({
	/** Center of the marker. Default [0, 0, 0]. */
	at: BindableVec3Schema.optional(),
	/** Marker radius, bindable. Default 0.5. */
	radius: BindableNumberSchema.optional(),
	shape: z.enum(['sphere', 'box']).optional(),
	color: ColorSchema.optional()
});

function isVec3(value: unknown): value is Vec3 {
	return (
		Array.isArray(value) &&
		value.length === 3 &&
		value.every((part) => typeof part === 'number' && Number.isFinite(part))
	);
}

function isPositiveNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function evaluateMarker(input: NodeEvalInput): DerivedItem[] {
	const props = input.props;
	const at: Vec3 = isVec3(props.at) ? [...props.at] : [0, 0, 0];
	const radius = isPositiveNumber(props.radius) ? props.radius : 0.5;
	const shape = props.shape === 'box' ? 'box' : 'sphere';
	const color = typeof props.color === 'string' ? props.color : DEFAULT_COLOR;
	const geometry: DerivedItem['geometry'] =
		shape === 'box'
			? { kind: 'box', params: { size: [2, 2, 2] } }
			: { kind: 'sphere', params: { radius: 1, widthSegments: 24, heightSegments: 16 } };
	return [
		{
			slot: 'marker',
			geometry,
			transform: { position: at, scale: [radius, radius, radius] },
			material: { color }
		}
	];
}

export const sampleMarkerNode: NodeTypeDef = {
	id: 'sample.marker',
	title: 'Pulse marker',
	titleFa: 'نشانگر',
	summary: 'Sphere or box marker at a point whose radius can be bound or animated.',
	tags: ['sample', 'marker', 'geometry'],
	animatable: ['props.at', 'props.radius', 'props.color'],
	schema: sampleMarkerSchema as unknown as NodeTypeDef['schema'],
	evaluate: (_node, input) => evaluateMarker(input)
};

export const sampleTwiceFunction: ExpressionFunctionDef = {
	name: 'twice',
	args: 1,
	returns: 'number',
	summary: 'twice(x): returns 2 * x. Non-finite input returns NaN.',
	tags: ['sample', 'number'],
	evaluate: ([x]) => (typeof x === 'number' && Number.isFinite(x) ? 2 * x : Number.NaN)
};

export const sampleNodes = [sampleMarkerNode];
export const sampleFunctions = [sampleTwiceFunction];

function localized(en: string, fa: string) {
	return { localized: { en: { text: en }, fa: { text: fa } } };
}

export function createSampleDocument(): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: 'b2c3d4e5-6f70-4a8b-9c0d-1e2f3a4b5c6d',
		revision: 1,
		defaultLocale: 'en',
		meta: {
			title: localized('Sample module marker', 'نشانگر ماژول نمونه')
		},
		modules: [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'sample', range: '^0.1.0' }
		],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [
			{
				id: 'marker',
				type: 'sample.marker',
				props: { at: [0, 0, 0], radius: 0.4, shape: 'sphere', color: '#f472b6' }
			},
			{
				id: 'caption',
				type: 'core.caption',
				props: {
					text: localized(
						'Sample module: the marker grows through sample.marker and a keys animation.',
						'ماژول نمونه: نشانگر با sample.marker و یک انیمیشن بزرگ می‌شود.'
					)
				},
				material: { color: '#cbd5e1' }
			}
		],
		simulations: [],
		animations: [
			{
				id: 'marker-grow',
				target: 'marker',
				kind: 'keys',
				property: 'props.radius',
				keys: [
					{ at: 0, to: 0.4 },
					{ at: 1, to: 1 }
				],
				start: 0,
				duration: 1
			},
			{ id: 'caption-in', target: 'caption', kind: 'create', start: 0.5, duration: 0.5 }
		],
		timelineGroups: [],
		interactions: [],
		assets: []
	} as unknown as SceneDocument;
}

export const sampleExamples: ModuleExample[] = [
	{
		id: 'marker-demo',
		title: 'Sample marker',
		summary: 'A sample.marker sphere with an animated radius and a bilingual caption.',
		document: createSampleDocument()
	}
];

export const sampleDocs: Record<string, string> = {
	'sample.marker':
		'# sample.marker\nProps: at (vec3, bindable, default [0, 0, 0]), radius (bindable number, default 0.5), shape (sphere | box, default sphere), color (default #f472b6). Evaluator node. Returns one item named `marker`: a unit sphere or box scaled by radius at `at`. Animation: create/draw on the node, keys on props.radius, props.at and props.color.',
	'sample.twice':
		'# sample.twice\ntwice(x): returns 2 * x. Call it as sample.twice(x) or twice(x). Non-finite input returns NaN.'
};

export function sampleModule() {
	return defineModule({
		manifest: {
			id: 'sample',
			version: '0.1.0',
			title: 'Sample',
			titleFa: 'نمونه',
			summary: 'Small reference module: one marker node, one expression function, one example and docs.',
			dependencies: { core: '^1.0.0' },
			namespace: 'sample'
		},
		nodes: sampleNodes,
		expressions: sampleFunctions,
		examples: sampleExamples,
		docs: sampleDocs
	});
}
