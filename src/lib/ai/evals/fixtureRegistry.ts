// Fixture registry for AI tests and evals (docs section 16.6, AI-006).
//
// A small deterministic registry with the core module. The node types live
// under the reserved `core.*` / `primitive.*` prefixes, as the module registry
// requires. It is not the full app registry; it exists so tests and evals can
// run without the scene/runtime modules.

import { z } from 'zod';
import { LocalizedTextSchema, Vec3Schema } from '../../core/ir/schema.ts';
import type { SceneDocument } from '../../core/ir/types.ts';
import { createRegistry } from '../../core/module/registry.ts';
import { defineModule, type ModuleRegistry } from '../../core/module/sdk.ts';

export const FIXTURE_ENV = { engineVersion: '0.0.1', irVersion: 1 } as const;

const coreTextSchema = z.strictObject({
	text: LocalizedTextSchema,
	typography: z.record(z.string(), z.unknown()).optional(),
	box: z.record(z.string(), z.unknown()).optional()
});

const primitiveSphereSchema = z.strictObject({
	radius: z.number().positive().optional()
});

const primitiveArrowSchema = z.strictObject({
	from: Vec3Schema,
	to: Vec3Schema,
	thickness: z.number().positive().optional()
});

/** Empty valid scene document used by evals and session tests. */
export function createBaseDocument(
	options: { defaultLocale?: string; title?: string; id?: string; revision?: number } = {}
): SceneDocument {
	const locale = options.defaultLocale ?? 'en';
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: options.id ?? '11111111-2222-4333-8444-555555555555',
		revision: options.revision ?? 1,
		defaultLocale: locale,
		meta: { title: options.title ?? 'AI eval scene' },
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [],
		simulations: [],
		animations: [],
		interactions: [],
		assets: []
	} as unknown as SceneDocument;
}

export function fixtureCoreModule() {
	return defineModule({
		manifest: {
			id: 'core',
			version: '1.0.0',
			title: 'Core',
			summary: 'Core scene nodes and basic primitives',
			dependencies: {},
			namespace: 'core'
		},
		nodes: [
			{
				id: 'core.group',
				title: 'Group',
				summary: 'Groups child nodes under one transform.',
				tags: ['group', 'container'],
				container: true,
				mvp: true,
				schema: z.strictObject({})
			},
			{
				id: 'core.text',
				title: 'Text',
				summary: 'Text label with typography and box layout.',
				tags: ['text', 'label'],
				mvp: true,
				schema: coreTextSchema
			},
			{
				id: 'primitive.sphere',
				title: 'Sphere',
				summary: 'Sphere primitive with an optional radius.',
				tags: ['sphere', 'shape', '3d'],
				animatable: [],
				mvp: true,
				schema: primitiveSphereSchema
			},
			{
				id: 'primitive.arrow',
				title: 'Arrow',
				summary: 'Arrow from a start point to an end point.',
				tags: ['arrow', 'vector', 'shape'],
				animatable: ['props.from', 'props.to'],
				mvp: true,
				schema: primitiveArrowSchema
			}
		],
		examples: [
			{
				id: 'text-basic',
				title: 'Basic text label',
				summary: 'One screen-space text node.',
				document: {
					...createBaseDocument({ title: 'Basic text label' }),
					nodes: [
						{
							id: 'title',
							type: 'core.text',
							space: 'screen',
							props: { text: 'Hello' }
						}
					]
				} as unknown as SceneDocument
			},
			{
				id: 'sphere-arrow',
				title: 'Sphere and arrow',
				summary: 'A sphere with an arrow pointing to it.',
				document: {
					...createBaseDocument({ title: 'Sphere and arrow' }),
					nodes: [
						{
							id: 'ball',
							type: 'primitive.sphere',
							props: { radius: 0.5 },
							material: { color: '#60a5fa' }
						},
						{
							id: 'pointer',
							type: 'primitive.arrow',
							props: { from: [0, 0, 0], to: [2, 0, 0] }
						}
					]
				} as unknown as SceneDocument
			}
		],
		docs: {
			'core.group': '# Group\nContainer node. Children move with the group transform.',
			'core.text': '# Text\nProps: text (string or localized text), typography, box.',
			'primitive.sphere': '# Sphere\nProps: radius. Animatable paths: transform, material.color.',
			'primitive.arrow':
				'# Arrow\nProps: from, to, thickness. Animatable paths: props.from, props.to.'
		}
	});
}

export function createFixtureRegistry(): ModuleRegistry {
	return createRegistry([fixtureCoreModule()], FIXTURE_ENV);
}
