// Expansion node types of the math module (Phase 7, MATH-003): axes, number
// line, vector, vector sum, projection, right angle and matrix. Derived nodes
// use `$expr` bindings that read the authored node, so animation tracks on the
// authored props update the expansion.

import { z } from '../../core/ir/z.ts';
import {
	BindableNumberSchema,
	BindableVec3Schema,
	ColorSchema,
	LocalizedTextSchema
} from '../../core/ir/schema.ts';
import type { ExpansionContext, NodeTypeDef } from '../../core/module/sdk.ts';
import type { SceneNode } from '../../core/ir/types.ts';
import {
	copyMaterial,
	expr,
	inherit,
	lineNode,
	num,
	propSource,
	record,
	textNode,
	tickValues,
	vec2
} from './shared.ts';

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

export const mathAxesSchema = z.strictObject({
	/** [xMin, xMax, yMin, yMax] in the XY plane. Default [-5, 5, -4, 4]. */
	span: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
	step: z.number().positive().optional(),
	labels: z.boolean().optional(),
	grid: z.boolean().optional(),
	origin: z.tuple([z.number(), z.number()]).optional(),
	labelSize: z.number().positive().optional(),
	tickSize: z.number().positive().optional()
});

export const mathNumberLineSchema = z.strictObject({
	/** [min, max] along the x axis. Default [-5, 5]. */
	span: z.tuple([z.number(), z.number()]).optional(),
	step: z.number().positive().optional(),
	labels: z.boolean().optional(),
	labelSize: z.number().positive().optional(),
	tickSize: z.number().positive().optional()
});

export const mathVectorSchema = z.strictObject({
	start: BindableVec3Schema.optional(),
	end: BindableVec3Schema,
	label: LocalizedTextSchema.optional(),
	labelOffset: BindableVec3Schema.optional(),
	labelSize: z.number().positive().optional(),
	shaftRadius: z.number().positive().optional(),
	headRadius: z.number().positive().optional(),
	headLength: z.number().positive().optional(),
	flat: z.boolean().optional()
});

export const mathVectorSumSchema = z.strictObject({
	a: BindableVec3Schema,
	b: BindableVec3Schema,
	start: BindableVec3Schema.optional(),
	labelA: LocalizedTextSchema.optional(),
	labelB: LocalizedTextSchema.optional(),
	labelSum: LocalizedTextSchema.optional(),
	labelOffset: BindableVec3Schema.optional(),
	labelSize: z.number().positive().optional(),
	bColor: ColorSchema.optional(),
	sumColor: ColorSchema.optional()
});

export const mathProjectionSchema = z.strictObject({
	vector: BindableVec3Schema,
	onto: BindableVec3Schema,
	color: ColorSchema.optional(),
	showDrop: z.boolean().optional(),
	/** Size of the right-angle mark at the foot. Default 0.22. */
	markSize: z.number().positive().optional()
});

export const mathRightAngleSchema = z.strictObject({
	at: BindableVec3Schema.optional(),
	dirA: BindableVec3Schema.optional(),
	dirB: BindableVec3Schema.optional(),
	size: BindableNumberSchema.optional()
});

export const mathMatrixSchema = z.strictObject({
	/** Matrix rows of numbers. Cells are formatted with the document digits. */
	values: z.array(z.array(z.number()).min(1)).min(1).max(8),
	decimals: z.number().int().min(0).max(6).optional(),
	cellWidth: z.number().positive().optional(),
	cellHeight: z.number().positive().optional(),
	fontSize: z.number().positive().optional(),
	bracketWidth: z.number().positive().optional()
});

// ---------------------------------------------------------------------------
// Axes and number line
// ---------------------------------------------------------------------------

function expandAxes(node: SceneNode, ctx: ExpansionContext): SceneNode[] {
	const props = record(node.props);
	const rawSpan = Array.isArray(props.span) && props.span.length === 4 ? props.span : null;
	const xMin = rawSpan ? num(rawSpan[0], -5) : -5;
	const xMax = rawSpan ? num(rawSpan[1], 5) : 5;
	const yMin = rawSpan ? num(rawSpan[2], -4) : -4;
	const yMax = rawSpan ? num(rawSpan[3], 4) : 4;
	const step = num(props.step, 1);
	const labels = props.labels !== false;
	const grid = props.grid === true;
	const [ox, oy] = vec2(props.origin, [0, 0]);
	const labelSize = num(props.labelSize, 0.22);
	const tick = Math.max(0.04, num(props.tickSize, 0.1));
	const xTicks = tickValues(xMin, xMax, step);
	const yTicks = tickValues(yMin, yMax, step);
	const out: SceneNode[] = [
		lineNode(node, ctx, 'axis-x', [xMin, oy, 0], [xMax, oy, 0]),
		lineNode(node, ctx, 'axis-y', [ox, yMin, 0], [ox, yMax, 0])
	];
	const gridMaterial = copyMaterial(node, { opacity: 0.3 });
	for (let i = 0; i < xTicks.length; i++) {
		const x = xTicks[i]!;
		if (grid && Math.abs(x - ox) > 1e-9) {
			out.push(
				lineNode(node, ctx, `grid-x-${i}`, [x, yMin, 0], [x, yMax, 0], gridMaterial)
			);
		}
		out.push(lineNode(node, ctx, `tick-x-${i}`, [x, oy - tick / 2, 0], [x, oy + tick / 2, 0]));
		if (labels && Math.abs(x - ox) > 1e-9) {
			out.push(textNode(node, ctx, `label-x-${i}`, ctx.formatNumber(x), [x, oy - tick - 0.18, 0], labelSize));
		}
	}
	for (let i = 0; i < yTicks.length; i++) {
		const y = yTicks[i]!;
		if (grid && Math.abs(y - oy) > 1e-9) {
			out.push(
				lineNode(node, ctx, `grid-y-${i}`, [xMin, y, 0], [xMax, y, 0], gridMaterial)
			);
		}
		out.push(lineNode(node, ctx, `tick-y-${i}`, [ox - tick / 2, y, 0], [ox + tick / 2, y, 0]));
		if (labels && Math.abs(y - oy) > 1e-9) {
			out.push(
				textNode(node, ctx, `label-y-${i}`, ctx.formatNumber(y), [ox - tick - 0.22, y, 0], labelSize)
			);
		}
	}
	if (labels) {
		out.push(textNode(node, ctx, 'label-origin', '0', [ox - tick - 0.14, oy - tick - 0.14, 0], labelSize));
	}
	return out;
}

function expandNumberLine(node: SceneNode, ctx: ExpansionContext): SceneNode[] {
	const props = record(node.props);
	const [min, max] = Array.isArray(props.span) && props.span.length === 2
		? vec2(props.span, [-5, 5])
		: ([-5, 5] as [number, number]);
	const step = num(props.step, 1);
	const labels = props.labels !== false;
	const labelSize = num(props.labelSize, 0.22);
	const tick = Math.max(0.04, num(props.tickSize, 0.16));
	const ticks = tickValues(min, max, step);
	const out: SceneNode[] = [lineNode(node, ctx, 'axis', [min, 0, 0], [max, 0, 0])];
	for (let i = 0; i < ticks.length; i++) {
		const x = ticks[i]!;
		out.push(lineNode(node, ctx, `tick-${i}`, [x, -tick / 2, 0], [x, tick / 2, 0]));
		if (labels) {
			out.push(textNode(node, ctx, `label-${i}`, ctx.formatNumber(x), [x, -tick - 0.18, 0], labelSize));
		}
	}
	return out;
}

// ---------------------------------------------------------------------------
// Vectors and angles
// ---------------------------------------------------------------------------

function expandVector(node: SceneNode, ctx: ExpansionContext): SceneNode[] {
	const props = record(node.props);
	const start = propSource(node, 'start', [0, 0, 0]);
	const end = propSource(node, 'end', [0, 0, 0]);
	const arrowProps: Record<string, unknown> = {
		from: expr(start),
		to: expr(end)
	};
	for (const key of ['shaftRadius', 'headRadius', 'headLength'] as const) {
		if (typeof props[key] === 'number') arrowProps[key] = props[key];
	}
	if (props.flat === true) arrowProps.flat = true;
	const out: SceneNode[] = [
		inherit(node, {
			id: ctx.derivedId('arrow'),
			type: 'primitive.arrow',
			props: arrowProps
		})
	];
	if (props.label !== undefined) {
		const offset = propSource(node, 'labelOffset', [0, 0.35, 0]);
		const mid = `scale(add(${start}, ${end}), 0.5)`;
		out.push(
			textNode(
				node,
				ctx,
				'label',
				props.label,
				expr(`add(${mid}, ${offset})`),
				num(props.labelSize, 0.34)
			)
		);
	}
	return out;
}

function expandVectorSum(node: SceneNode, ctx: ExpansionContext): SceneNode[] {
	const props = record(node.props);
	const start = propSource(node, 'start', [0, 0, 0]);
	const aSrc = propSource(node, 'a', [1, 0, 0]);
	const bSrc = propSource(node, 'b', [0, 1, 0]);
	const p = `add(${start}, ${aSrc})`;
	const q = `add(${p}, ${bSrc})`;
	const bColor = typeof props.bColor === 'string' ? props.bColor : undefined;
	const sumColor = typeof props.sumColor === 'string' ? props.sumColor : '#34d399';
	const labelSize = num(props.labelSize, 0.34);
	const out: SceneNode[] = [
		inherit(node, {
			id: ctx.derivedId('vector-a'),
			type: 'primitive.arrow',
			props: { from: expr(start), to: expr(p) }
		}),
		inherit(node, {
			id: ctx.derivedId('vector-b'),
			type: 'primitive.arrow',
			props: { from: expr(p), to: expr(q) },
			material: copyMaterial(node, bColor !== undefined ? { color: bColor } : undefined)
		}),
		inherit(node, {
			id: ctx.derivedId('vector-sum'),
			type: 'primitive.arrow',
			props: { from: expr(start), to: expr(q) },
			material: copyMaterial(node, { color: sumColor })
		})
	];
	if (props.labelOffset !== undefined || props.labelA !== undefined || props.labelB !== undefined || props.labelSum !== undefined) {
		const offset = propSource(node, 'labelOffset', [0, 0.35, 0]);
		const label = (slot: string, text: unknown, point: string): SceneNode =>
			textNode(node, ctx, slot, text, expr(`add(${point}, ${offset})`), labelSize);
		if (props.labelA !== undefined) out.push(label('label-a', props.labelA, `scale(add(${start}, ${p}), 0.5)`));
		if (props.labelB !== undefined) out.push(label('label-b', props.labelB, `scale(add(${p}, ${q}), 0.5)`));
		if (props.labelSum !== undefined) out.push(label('label-sum', props.labelSum, `scale(add(${start}, ${q}), 0.5)`));
	}
	return out;
}

function expandProjection(node: SceneNode, ctx: ExpansionContext): SceneNode[] {
	const props = record(node.props);
	const vector = propSource(node, 'vector', [1, 1, 0]);
	const onto = propSource(node, 'onto', [1, 0, 0]);
	const foot = `project(${vector}, ${onto})`;
	const diff = `sub(${vector}, ${foot})`;
	const color = typeof props.color === 'string' ? props.color : undefined;
	const mark = num(props.markSize, 0.22);
	const markFactor = `(length(${diff}) > 0.00001 ? ${mark} : 0)`;
	const uScaled = `scale(normalize(${onto}), ${markFactor})`;
	const vScaled = `scale(normalize(${diff}), ${markFactor})`;
	const p1 = `add(${foot}, ${uScaled})`;
	const corner = `add(${p1}, ${vScaled})`;
	const p2 = `add(${foot}, ${vScaled})`;
	const out: SceneNode[] = [
		inherit(node, {
			id: ctx.derivedId('projected'),
			type: 'primitive.arrow',
			props: { from: [0, 0, 0], to: expr(foot) },
			...(color !== undefined ? { material: copyMaterial(node, { color }) } : {})
		})
	];
	if (props.showDrop !== false) {
		out.push(
			lineNode(
				node,
				ctx,
				'drop',
				expr(vector),
				expr(foot),
				copyMaterial(node, { line: { dashed: true, width: 2 } })
			)
		);
	}
	out.push(lineNode(node, ctx, 'mark-a', expr(p1), expr(corner)));
	out.push(lineNode(node, ctx, 'mark-b', expr(corner), expr(p2)));
	return out;
}

function expandRightAngle(node: SceneNode, ctx: ExpansionContext): SceneNode[] {
	const at = propSource(node, 'at', [0, 0, 0]);
	const dirA = propSource(node, 'dirA', [1, 0, 0]);
	const dirB = propSource(node, 'dirB', [0, 1, 0]);
	const size = propSource(node, 'size', 0.3);
	const u = `scale(normalize(${dirA}), ${size})`;
	const v = `scale(normalize(${dirB}), ${size})`;
	const p1 = `add(${at}, ${u})`;
	const p2 = `add(${at}, ${v})`;
	const corner = `add(${p1}, ${v})`;
	return [
		lineNode(node, ctx, 'seg-a', expr(p1), expr(corner)),
		lineNode(node, ctx, 'seg-b', expr(corner), expr(p2))
	];
}

// ---------------------------------------------------------------------------
// Matrix
// ---------------------------------------------------------------------------

function expandMatrix(node: SceneNode, ctx: ExpansionContext): SceneNode[] {
	const props = record(node.props);
	const rawValues = Array.isArray(props.values) ? props.values : [];
	const rows = rawValues
		.filter((row): row is unknown[] => Array.isArray(row))
		.map((row) => row.map((cell) => num(cell, 0)));
	if (rows.length === 0) return [];
	const cols = Math.max(...rows.map((row) => row.length));
	if (cols === 0) return [];
	const decimals = typeof props.decimals === 'number' ? props.decimals : undefined;
	const cellWidth = num(props.cellWidth, 1);
	const cellHeight = num(props.cellHeight, 0.7);
	const fontSize = num(props.fontSize, 0.45);
	const bracketTick = num(props.bracketWidth, 0.14);
	const halfWidth = (cols * cellWidth) / 2;
	const halfHeight = (rows.length * cellHeight) / 2;
	const bracketX = halfWidth + 0.22;
	const out: SceneNode[] = [];
	rows.forEach((row, r) => {
		row.forEach((value, c) => {
			const x = (c - (cols - 1) / 2) * cellWidth;
			const y = ((rows.length - 1) / 2 - r) * cellHeight;
			out.push(
				inherit(node, {
					id: ctx.derivedId(`cell-${r}-${c}`),
					type: 'core.text',
					props: {
						text: ctx.formatNumber(value, decimals),
						typography: { size: fontSize, weight: 400, align: 'center' },
						box: { anchorX: 'center', anchorY: 'middle', billboard: true }
					},
					transform: { position: [x, y, 0] }
				})
			);
		});
	});
	const top = halfHeight + 0.12;
	const bottom = -halfHeight - 0.12;
	for (const side of ['left', 'right'] as const) {
		const sign = side === 'left' ? -1 : 1;
		const x = sign * bracketX;
		const inner = x - sign * bracketTick;
		out.push(lineNode(node, ctx, `bracket-${side}-vertical`, [x, bottom, 0], [x, top, 0]));
		out.push(lineNode(node, ctx, `bracket-${side}-top`, [x, top, 0], [inner, top, 0]));
		out.push(lineNode(node, ctx, `bracket-${side}-bottom`, [x, bottom, 0], [inner, bottom, 0]));
	}
	return out;
}

// ---------------------------------------------------------------------------
// Node definitions
// ---------------------------------------------------------------------------

export const mathExpansionNodes: NodeTypeDef[] = [
	{
		id: 'math.axes',
		title: 'Axes',
		titleFa: 'محورها',
		summary: '2D coordinate axes in the XY plane with ticks, localized labels and optional grid.',
		tags: ['math', 'axes', 'coordinates', 'graph'],
		mvp: true,
		schema: mathAxesSchema as unknown as NodeTypeDef['schema'],
		expand: expandAxes
	},
	{
		id: 'math.numberLine',
		title: 'Number line',
		titleFa: 'محور اعداد',
		summary: 'Single horizontal number line with ticks and localized labels.',
		tags: ['math', 'numberline', 'axis'],
		mvp: true,
		schema: mathNumberLineSchema as unknown as NodeTypeDef['schema'],
		expand: expandNumberLine
	},
	{
		id: 'math.vector',
		title: 'Vector',
		titleFa: 'بردار',
		summary: 'Arrow from start to end with an optional label at the midpoint.',
		tags: ['math', 'vector', 'arrow'],
		animatable: ['props.start', 'props.end', 'props.labelOffset'],
		mvp: true,
		schema: mathVectorSchema as unknown as NodeTypeDef['schema'],
		expand: expandVector
	},
	{
		id: 'math.vectorSum',
		title: 'Vector sum',
		titleFa: 'جمع بردارها',
		summary: 'Tip-to-tail sum of vectors a and b with a resultant arrow.',
		tags: ['math', 'vector', 'sum'],
		animatable: ['props.a', 'props.b', 'props.start', 'props.labelOffset'],
		mvp: true,
		schema: mathVectorSumSchema as unknown as NodeTypeDef['schema'],
		expand: expandVectorSum
	},
	{
		id: 'math.projection',
		title: 'Projection',
		titleFa: 'تصویر بردار',
		summary: 'Projection of a vector onto another vector with a dashed drop line and right-angle mark.',
		tags: ['math', 'vector', 'projection'],
		animatable: ['props.vector', 'props.onto', 'props.color'],
		mvp: true,
		schema: mathProjectionSchema as unknown as NodeTypeDef['schema'],
		expand: expandProjection
	},
	{
		id: 'math.rightAngle',
		title: 'Right angle',
		titleFa: 'زاویه راست',
		summary: 'Square right-angle mark at a point along two direction vectors.',
		tags: ['math', 'angle', 'geometry'],
		animatable: ['props.at', 'props.dirA', 'props.dirB', 'props.size'],
		mvp: true,
		schema: mathRightAngleSchema as unknown as NodeTypeDef['schema'],
		expand: expandRightAngle
	},
	{
		id: 'math.matrix',
		title: 'Matrix',
		titleFa: 'ماتریس',
		summary: 'Grid of numbers with brackets and localized digit formatting.',
		tags: ['math', 'matrix', 'linear-algebra'],
		animatable: ['props.values'],
		schema: mathMatrixSchema as unknown as NodeTypeDef['schema'],
		expand: expandMatrix
	}
];


