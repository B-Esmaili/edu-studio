// Shared helpers for the IR-006 compile/evaluate tests: the Phase 1 fixture
// scene, a minimal valid document builder and a small test module with an
// expanding node type and an evaluator-backed node type.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { SceneDocument, SceneNode } from '../../../src/lib/core/ir/types.ts';
import type { NodeTypeDef, SimulationTypeDef } from '../../../src/lib/core/module/sdk.ts';
import { defineModule } from '../../../src/lib/core/module/sdk.ts';

export const FIXTURE_PATH = join(
	process.cwd(),
	'tests',
	'fixtures',
	'scenes',
	'phase1-slice.eduscene.json'
);

export function fixture(): SceneDocument {
	return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as SceneDocument;
}

export function makeDoc(
	nodes: SceneNode[],
	overrides: Partial<SceneDocument> = {}
): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '11111111-1111-4111-8111-111111111111',
		revision: 1,
		defaultLocale: 'en',
		meta: { title: 'Test scene' },
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes,
		simulations: [],
		animations: [],
		interactions: [],
		assets: [],
		...overrides
	} as SceneDocument;
}

export const widgetModule = defineModule({
	manifest: {
		id: 'widget',
		version: '0.1.0',
		title: 'Widget',
		summary: 'Test module for compile and evaluate contracts.',
		dependencies: { core: '^1.0.0' },
		namespace: 'widget'
	},
	nodes: [
		{
			id: 'widget.sizeBox',
			title: 'Size box',
			summary: 'Expands to a box whose width reads self.props.size.',
			tags: ['test'],
			schema: z.strictObject({ size: z.number().positive() }) as unknown as NodeTypeDef['schema'],
			expand: (node, ctx) => [
				{
					id: ctx.derivedId('box'),
					type: 'core.mesh',
					props: {
						geometry: { kind: 'box', params: { size: [ctx.expr('self.props.size'), 1, 1] } }
					}
				}
			]
		},
		{
			id: 'widget.pair',
			title: 'Pair',
			summary: 'Evaluator node that emits spheres.',
			tags: ['test'],
			schema: z.strictObject({ count: z.number().int().positive() }) as unknown as NodeTypeDef['schema'],
			evaluate: (node) => {
				const count = Number((node.props as { count?: number } | undefined)?.count ?? 1);
				const items = [];
				for (let i = 0; i < count; i++) {
					items.push({
						slot: `dot-${i}`,
						geometry: { kind: 'sphere' as const, params: { radius: 0.1 } },
						transform: { position: [i, 0, 0] as [number, number, number] },
						material: { color: '#00ff00' }
					});
				}
				return items;
			}
		}
	],
	expressions: [],
	animations: [],
	simulations: [
		{
			id: 'widget.osc',
			title: 'Oscillator',
			summary: 'Test simulation type.',
			tags: ['test'],
			paramsSchema: z.strictObject({
				amplitude: z.number().optional()
			}) as unknown as SimulationTypeDef['paramsSchema'],
			defaultDt: 1 / 60,
			create: () => ({ value: 0 }),
			step: (state: { value: number }) => ({ value: state.value }),
			outputs: [{ path: 'value', type: 'number', summary: 'Current value' }],
			read: (state: { value: number }) => state.value
		}
	],
	examples: []
});
