// Node types of the sample module (SDK-004). Two small nodes prove the two
// SDK authoring paths: `sample.marker` expands declaratively and
// `sample.dots` evaluates its geometry per frame.

import { z } from 'zod';
import { ColorSchema } from '../../core/ir/schema.ts';
import type { DerivedItem, NodeTypeDef } from '../../core/module/sdk.ts';

const MarkerPropsSchema = z.strictObject({
	radius: z.number().positive(),
	color: ColorSchema.optional()
});
type MarkerProps = z.infer<typeof MarkerPropsSchema>;

const DotsPropsSchema = z.strictObject({
	count: z.number().int().min(1).max(12),
	spacing: z.number().positive(),
	radius: z.number().positive(),
	color: ColorSchema.optional()
});
type DotsProps = z.infer<typeof DotsPropsSchema>;

export const sampleMarkerDef: NodeTypeDef<MarkerProps> = {
	id: 'sample.marker',
	title: 'Marker',
	titleFa: 'نشانگر',
	summary: 'Sphere marker whose radius and color come from its props.',
	tags: ['sample', 'marker', 'sphere'],
	schema: MarkerPropsSchema,
	expand(node, ctx) {
		const props = node.props as MarkerProps | undefined;
		const color = props?.color;
		return [
			{
				id: ctx.derivedId('sphere'),
				type: 'core.mesh',
				props: {
					geometry: {
						kind: 'sphere',
						params: { radius: ctx.expr('self.props.radius') }
					}
				},
				material: {
					color: color !== undefined ? ctx.expr('self.props.color') : '#60a5fa',
					unlit: true
				}
			}
		];
	}
};

export const sampleDotsDef: NodeTypeDef<DotsProps> = {
	id: 'sample.dots',
	title: 'Dots',
	titleFa: 'نقطه‌ها',
	summary: 'Row of evenly spaced spheres built by a pure evaluator.',
	tags: ['sample', 'dots', 'evaluator', 'row'],
	schema: DotsPropsSchema,
	evaluate(node) {
		const props = node.props as DotsProps;
		const count = Math.max(1, Math.floor(props.count));
		const spacing = props.spacing;
		const radius = props.radius;
		const color = props.color ?? '#f472b6';
		const items: DerivedItem[] = [];
		for (let i = 0; i < count; i++) {
			items.push({
				slot: `dot-${i}`,
				geometry: { kind: 'sphere', params: { radius } },
				transform: { position: [(i - (count - 1) / 2) * spacing, 0, 0] },
				material: { color, unlit: true }
			});
		}
		return items;
	}
};

export const sampleNodes: NodeTypeDef[] = [
	sampleMarkerDef as unknown as NodeTypeDef,
	sampleDotsDef as unknown as NodeTypeDef
];
