// Presentation node types (docs section 7.6, Phase 6): core.math, core.label,
// core.caption, core.callout, core.measure and core.legend. Presentation is
// bilingual: text direction and alignment come from content, numbers use the
// localized formatter in expand.

import { z } from '../../core/ir/z.ts';
import {
	ColorSchema,
	LocalizedTextSchema,
	Vec3Schema
} from '../../core/ir/schema.ts';
import type { ExpansionContext, NodeTypeDef } from '../../core/module/sdk.ts';
import type { SceneNode } from '../../core/ir/types.ts';

const AnchorSchema = z.tuple([z.number(), z.number()]);

const BoxSchema = z.strictObject({
	anchor: AnchorSchema.optional(),
	anchorX: z.enum(['start', 'center', 'end']).optional(),
	anchorY: z.enum(['top', 'middle', 'bottom', 'baseline']).optional(),
	billboard: z.boolean().optional()
});

const TypographySchema = z.strictObject({
	size: z.number().positive().optional(),
	weight: z
		.union([z.literal(300), z.literal(400), z.literal(500), z.literal(600), z.literal(700)])
		.optional(),
	fontFamily: z.string().min(1).optional(),
	lineHeight: z.number().positive().optional(),
	letterSpacing: z.number().optional(),
	align: z.enum(['start', 'center', 'end']).optional(),
	maxWidth: z.number().positive().optional(),
	wrap: z.boolean().optional(),
	lang: z.string().min(1).optional(),
	dir: z.enum(['auto', 'ltr', 'rtl']).optional()
});

const coreMathSchema = z.strictObject({
	tex: z.string(),
	display: z.boolean().optional(),
	fallback: z.string().optional(),
	typography: TypographySchema.optional(),
	box: BoxSchema.optional()
});

const coreLabelSchema = z.strictObject({
	text: LocalizedTextSchema,
	typography: TypographySchema.optional(),
	/** Point in node space that the label is attached to (default node position). */
	point: Vec3Schema.optional(),
	/** Screen offset in px (logical start/end by text direction). Default [0, -24]. */
	offset: AnchorSchema.optional(),
	leader: z.boolean().optional(),
	/** Optional node whose world position is the anchor point. */
	target: z.string().min(1).optional()
});

const coreCaptionSchema = z.strictObject({
	text: LocalizedTextSchema,
	typography: TypographySchema.optional(),
	box: BoxSchema.optional()
});

const coreCalloutSchema = z.strictObject({
	text: LocalizedTextSchema,
	typography: TypographySchema.optional(),
	/** Screen anchor in normalized stage coordinates. Default [0.78, 0.28]. */
	anchor: AnchorSchema.optional(),
	padding: z.number().min(0).optional(),
	/** Optional target node for the connector line. */
	target: z.string().min(1).optional(),
	/** Optional world point (node space) for the connector line. */
	targetPoint: Vec3Schema.optional(),
	leader: z.boolean().optional()
});

const coreMeasureSchema = z.strictObject({
	from: z.tuple([z.number(), z.number()]).optional(),
	to: z.tuple([z.number(), z.number()]).optional(),
	value: z.number().optional(),
	unit: z.string().optional(),
	label: LocalizedTextSchema.optional(),
	decimals: z.number().int().min(0).max(6).optional(),
	tick: z.number().positive().optional(),
	offset: z.number().optional(),
	typography: TypographySchema.optional()
});

const coreLegendSchema = z.strictObject({
	items: z
		.array(z.strictObject({ label: LocalizedTextSchema, color: ColorSchema }))
		.min(1)
		.max(12),
	typography: TypographySchema.optional(),
	anchor: AnchorSchema.optional(),
	rowGap: z.number().min(0).optional()
});

function inherit(node: SceneNode, extra: Record<string, unknown>): SceneNode {
	const out: Record<string, unknown> = { ...extra };
	if (node.material !== undefined) out.material = node.material;
	if (node.opacity !== undefined) out.opacity = node.opacity;
	if (node.visible !== undefined) out.visible = node.visible;
	return out as unknown as SceneNode;
}

function record(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function vec2(value: unknown, fallback: [number, number]): [number, number] {
	return Array.isArray(value) &&
		value.length === 2 &&
		typeof value[0] === 'number' &&
		typeof value[1] === 'number'
		? [value[0], value[1]]
		: fallback;
}

function expandCaption(node: SceneNode, ctx: ExpansionContext): SceneNode[] {
	const props = record(node.props);
	const typography = { size: 24, weight: 400, align: 'center', wrap: true, ...record(props.typography) };
	const box = { anchor: [0.5, 0.93], anchorX: 'center', anchorY: 'bottom', ...record(props.box) };
	return [
		inherit(node, {
			id: ctx.derivedId('text'),
			type: 'core.text',
			space: 'screen',
			props: { text: props.text, typography, box }
		})
	];
}

function expandMeasure(node: SceneNode, ctx: ExpansionContext): SceneNode[] {
	const props = record(node.props);
	const from = vec2(props.from, [0, 0]);
	const to = vec2(props.to, [1, 0]);
	const dx = to[0] - from[0];
	const dy = to[1] - from[1];
	const length = Math.hypot(dx, dy) || 1;
	const value = typeof props.value === 'number' ? props.value : length;
	const decimals = typeof props.decimals === 'number' ? props.decimals : 2;
	const unit = typeof props.unit === 'string' ? props.unit : '';
	const formatted = ctx.formatNumber(value, decimals);
	const text = props.label !== undefined ? props.label : unit.length > 0 ? `${formatted} ${unit}` : formatted;
	const tick = typeof props.tick === 'number' && props.tick > 0 ? props.tick : 0.14;
	const offset = typeof props.offset === 'number' ? props.offset : 0.22;
	const nx = (-dy / length) * (tick / 2);
	const ny = (dx / length) * (tick / 2);
	const ux = -dy / length;
	const uy = dx / length;
	const midX = (from[0] + to[0]) / 2 + ux * offset;
	const midY = (from[1] + to[1]) / 2 + uy * offset;
	const typography = { size: 0.34, weight: 500, align: 'center', ...record(props.typography) };
	const line = (id: string, a: [number, number], b: [number, number]): SceneNode =>
		inherit(node, {
			id: ctx.derivedId(id),
			type: 'primitive.line',
			props: { from: [a[0], a[1], 0], to: [b[0], b[1], 0] }
		});
	return [
		line('line', from, to),
		line('tick-a', [from[0] - nx, from[1] - ny], [from[0] + nx, from[1] + ny]),
		line('tick-b', [to[0] - nx, to[1] - ny], [to[0] + nx, to[1] + ny]),
		inherit(node, {
			id: ctx.derivedId('value'),
			type: 'core.text',
			props: {
				text,
				typography,
				box: { anchorX: 'center', anchorY: 'middle' }
			},
			transform: { position: [midX, midY, 0] }
		})
	];
}

export const presentationNodes: NodeTypeDef[] = [
	{
		id: 'core.math',
		title: 'Math',
		titleFa: 'ریاضی',
		summary: 'TeX formula laid out as MathLayout: screen overlay or 3D mesh.',
		tags: ['math', 'formula', 'equation', 'tex'],
		animatable: ['props.tex'],
		mvp: true,
		schema: coreMathSchema as unknown as NodeTypeDef['schema'],

	} as NodeTypeDef,
	{
		id: 'core.label',
		title: 'Label',
		titleFa: 'برچسب',
		summary: 'Screen label anchored to a world point or node, with an optional leader line.',
		tags: ['label', 'annotation', 'presentation'],
		mvp: true,
		schema: coreLabelSchema as unknown as NodeTypeDef['schema'],

	} as NodeTypeDef,
	{
		id: 'core.caption',
		title: 'Caption',
		titleFa: 'زیرنویس',
		summary: 'Screen-space narration line with wrapping and localized alignment.',
		tags: ['caption', 'subtitle', 'presentation'],
		mvp: true,
		schema: coreCaptionSchema as unknown as NodeTypeDef['schema'],
		expand: expandCaption,

	} as NodeTypeDef,
	{
		id: 'core.callout',
		title: 'Callout',
		titleFa: 'کادر توضیح',
		summary: 'Boxed screen note with optional connector to a target node.',
		tags: ['callout', 'note', 'presentation'],
		mvp: true,
		schema: coreCalloutSchema as unknown as NodeTypeDef['schema'],

	} as NodeTypeDef,
	{
		id: 'core.measure',
		title: 'Measure',
		titleFa: 'اندازه‌گذاری',
		summary: 'Dimension line with ticks and a localized value label.',
		tags: ['measure', 'dimension', 'presentation'],
		mvp: true,
		schema: coreMeasureSchema as unknown as NodeTypeDef['schema'],
		expand: expandMeasure,

	} as NodeTypeDef,
	{
		id: 'core.legend',
		title: 'Legend',
		titleFa: 'راهنما',
		summary: 'Screen legend rows with color swatches and localized labels.',
		tags: ['legend', 'series', 'presentation'],
		mvp: true,
		schema: coreLegendSchema as unknown as NodeTypeDef['schema'],

	} as NodeTypeDef
];

export const presentationDocs: Record<string, string> = {
	'core.math':
		'# core.math\nProps: tex (TeX subset: letters, digits, operators, ^, _, \\frac, \\sqrt, \\text, Greek and common symbols), display, fallback (linear plain text), typography (size, weight, fontFamily, lang, align), box. Screen space draws on the overlay; world space builds a 3D mesh. Animation: reveal/highlight with optional part selector (for example part: "frac:numerator"; a prefix like "frac" selects all matching parts) animates MathLayout parts (parts: frac:numerator, frac:denominator, frac:bar, sqrt:radical, sqrt:radicand, sqrt:bar, sup:base, sub:base, text). Whole-node reveal fades the equation.',
	'core.label':
		'# core.label\nProps: text (string or localized), typography, point (node-space anchor, default node position), offset [x, y] px (x follows text direction), leader (boolean), target (node id). The world point is projected to the overlay every frame; labels behind the camera are hidden.',
	'core.caption':
		'# core.caption\nExpands to a screen core.text. Props: text (string or localized), typography (size default 24, align default center, wrapping on), box (anchor default [0.5, 0.93]).',
	'core.callout':
		'# core.callout\nProps: text, typography (size default 18), anchor [u, v] normalized (default [0.78, 0.28]), padding px, target (node id) and/or targetPoint for the connector, leader (boolean). Draws a rounded panel behind the text and a leader line from the projected target.',
	'core.measure':
		'# core.measure\nExpands to line, ticks and core.text in the node plane. Props: from [x, y], to [x, y], value (default distance), unit, label (localized override), decimals (default 2), tick, offset, typography. The value uses the document locale and digits (Persian digits in fa).',
	'core.legend':
		'# core.legend\nProps: items [{ label, color }], typography (size default 16), anchor [u, v] (default [0.92, 0.1]), rowGap. Swatches sit at the logical start of each row; RTL rows align to the right.'
};
