// Core module (docs sections 7, 14, 15.3): groups, text, camera, light and the
// atomic geometry primitives. Phase 1-3 scope: the node types used by the
// first vertical slice. Math node types come with Phase 4.

import { z } from '../../core/ir/z.ts';
import {
	BindableColorSchema,
	BindableNumberSchema,
	BindableScaleSchema,
	BindableVec3Schema,
	ColorSchema,
	GeometrySpecSchema,
	LocalizedTextSchema,
	Vec3Schema
} from '../../core/ir/schema.ts';
import { defineModule, type ModuleRegistry, type RegistryEnv } from '../../core/module/sdk.ts';
import { createRegistry } from '../../core/module/registry.ts';
import { createDemoDocument, createOscillatorDemoDocument } from './example.ts';
import { presentationDocs, presentationNodes } from './presentation.ts';
import { coreOscillatorSimulation } from './simulations.ts';

const AnchorSchema = z.tuple([z.number(), z.number()]);

const TextBoxSchema = z.strictObject({
	anchor: AnchorSchema.optional(),
	anchorX: z.enum(['start', 'center', 'end']).optional(),
	anchorY: z.enum(['top', 'middle', 'bottom', 'baseline']).optional(),
	billboard: z.boolean().optional()
});

const CoreTypographySchema = z.strictObject({
	size: z.number().positive().optional(),
	weight: z.union([
		z.literal(300),
		z.literal(400),
		z.literal(500),
		z.literal(600),
		z.literal(700)
	]).optional(),
	fontFamily: z.string().min(1).optional(),
	lineHeight: z.number().positive().optional(),
	letterSpacing: z.number().optional(),
	align: z.enum(['start', 'center', 'end']).optional(),
	maxWidth: z.number().positive().optional(),
	wrap: z.boolean().optional(),
	lang: z.string().min(1).optional(),
	dir: z.enum(['auto', 'ltr', 'rtl']).optional()
});

const coreTextSchema = z.strictObject({
	text: LocalizedTextSchema,
	typography: CoreTypographySchema.optional(),
	box: TextBoxSchema.optional()
});

const coreGroupSchema = z.strictObject({});

const coreCameraSchema = z.strictObject({
	position: BindableVec3Schema.optional(),
	target: BindableVec3Schema.optional(),
	up: Vec3Schema.optional(),
	fov: BindableNumberSchema.optional(),
	zoom: z.number().positive().optional(),
	active: z.boolean().optional()
});

const coreLightSchema = z.strictObject({
	kind: z.enum(['ambient', 'directional', 'point']).optional(),
	color: BindableColorSchema.optional(),
	intensity: BindableNumberSchema.optional(),
	position: BindableVec3Schema.optional(),
	target: BindableVec3Schema.optional()
});

const sphereSchema = z.strictObject({
	radius: BindableNumberSchema.optional()
});

const boxSchema = z.strictObject({
	size: BindableVec3Schema.optional()
});

const planeSchema = z.strictObject({
	width: BindableNumberSchema.optional(),
	height: BindableNumberSchema.optional(),
	segments: z.tuple([z.number().int().min(1), z.number().int().min(1)]).optional()
});

const arrowSchema = z.strictObject({
	from: BindableVec3Schema.optional(),
	to: BindableVec3Schema.optional(),
	thickness: BindableNumberSchema.optional(),
	shaftRadius: BindableNumberSchema.optional(),
	headRadius: BindableNumberSchema.optional(),
	headLength: BindableNumberSchema.optional(),
	flat: z.boolean().optional()
});

const lineSchema = z.strictObject({
	from: BindableVec3Schema.optional(),
	to: BindableVec3Schema.optional()
});

const circleSchema = z.strictObject({
	radius: BindableNumberSchema.optional(),
	startAngle: BindableNumberSchema.optional(),
	endAngle: BindableNumberSchema.optional(),
	filled: z.boolean().optional()
});

const repeatTransformSchema = z.strictObject({
	position: BindableVec3Schema.optional(),
	rotation: BindableVec3Schema.optional(),
	scale: BindableScaleSchema.optional()
});

const meshSchema = z.strictObject({
	geometry: GeometrySpecSchema
});

const repeatSchema = z.strictObject({
	geometry: GeometrySpecSchema,
	count: BindableNumberSchema.optional(),
	layout: z.enum(['line', 'grid', 'circle']).optional(),
	step: BindableVec3Schema.optional(),
	columns: BindableNumberSchema.optional(),
	radius: BindableNumberSchema.optional(),
	transform: repeatTransformSchema.optional()
});

export function coreModule() {
	return defineModule({
		manifest: {
			id: 'core',
			version: '1.0.0',
			title: 'Core',
			titleFa: 'هسته',
			summary: 'Core groups, text, camera, light and atomic geometry primitives.',
			dependencies: {},
			namespace: 'core'
		},
		nodes: [
			{
				id: 'core.group',
				title: 'Group',
				titleFa: 'گروه',
				summary: 'Groups child nodes under one transform.',
				tags: ['group', 'container'],
				container: true,
				mvp: true,
				schema: coreGroupSchema
			},
			{
				id: 'core.text',
				title: 'Text',
				titleFa: 'متن',
				summary: 'Text label with typography, language, direction and box anchor.',
				tags: ['text', 'label', 'persian'],
				animatable: ['props.text'],
				mvp: true,
				schema: coreTextSchema
			},
			{
				id: 'core.camera',
				title: 'Camera',
				titleFa: 'دوربین',
				summary: 'Perspective camera. One camera can be active at a time.',
				tags: ['camera'],
				animatable: ['props.fov', 'props.target'],
				schema: coreCameraSchema
			},
			{
				id: 'core.light',
				title: 'Light',
				titleFa: 'نور',
				summary: 'Ambient, directional or point light.',
				tags: ['light'],
				schema: coreLightSchema
			},
			{
				id: 'primitive.sphere',
				title: 'Sphere',
				titleFa: 'کره',
				summary: 'Sphere primitive with an optional radius.',
				tags: ['sphere', 'shape', '3d'],
				animatable: ['props.radius'],
				mvp: true,
				schema: sphereSchema
			},
			{
				id: 'primitive.box',
				title: 'Box',
				titleFa: 'مکعب',
				summary: 'Box primitive with an optional size vector.',
				tags: ['box', 'cube', 'shape', '3d'],
				mvp: true,
				schema: boxSchema
			},
			{
				id: 'primitive.plane',
				title: 'Plane',
				titleFa: 'صفحه',
				summary: 'Flat rectangular plane in the XY plane.',
				tags: ['plane', 'shape'],
				schema: planeSchema
			},
			{
				id: 'primitive.arrow',
				title: 'Arrow',
				titleFa: 'پیکان',
				summary: 'Arrow from a start point to an end point, with shaft and head.',
				tags: ['arrow', 'vector', 'shape'],
				animatable: ['props.from', 'props.to'],
				mvp: true,
				schema: arrowSchema
			},
			{
				id: 'primitive.line',
				title: 'Line',
				titleFa: 'خط',
				summary: 'Straight line from a start point to an end point.',
				tags: ['line', 'shape'],
				animatable: ['props.from', 'props.to'],
				mvp: true,
				schema: lineSchema
			},
			{
				id: 'primitive.circle',
				title: 'Circle',
				titleFa: 'دایره',
				summary: 'Filled disc, sector or arc in the XY plane.',
				tags: ['circle', 'arc', 'shape'],
				animatable: ['props.radius', 'props.endAngle'],
				schema: circleSchema
			},
			{
				id: 'core.mesh',
				title: 'Mesh',
				titleFa: 'مش',
				summary: 'Any GeometrySpec: primitives, extrude, revolve, sweep, loft, tube, parametric surface or points.',
				tags: ['mesh', 'geometry', 'extrude', 'surface'],
				mvp: true,
				schema: meshSchema
			},
			{
				id: 'core.repeat',
				title: 'Repeat',
				titleFa: 'تکرار',
				summary: 'One geometry repeated as instances on a line, grid or circle. Transform expressions can use index.',
				tags: ['repeat', 'instances', 'grid'],
				mvp: true,
				schema: repeatSchema
			},
			...presentationNodes
		],
		expressions: [],
		animations: [],
		simulations: [coreOscillatorSimulation],
		examples: [
			{
				id: 'sphere-arrow-text',
				title: 'Sphere, arrow and text',
				summary: 'MVP-0 scene: sphere, arrow vector, box, English and Persian labels, simple animations.',
				document: createDemoDocument()
			},
			{
				id: 'oscillator-demo',
				title: 'Spring oscillator (interactive)',
				summary: 'Interactive phase 9 demo: sliders, a toggle, a drag target and buttons drive a core.oscillator simulation.',
				document: createOscillatorDemoDocument()
			}
		],
		docs: {
			'core.group': '# core.group\nContainer node. Children inherit its transform.',
			'core.text':
				'# core.text\nProps: text (string, text value or localized map), typography (size, weight, fontFamily, lineHeight, align, maxWidth, wrap, lang, dir), box (anchor, anchorX, anchorY, billboard).',
			'core.camera':
				'# core.camera\nProps: position, target, up, fov, zoom, active. Animation: `camera.focus` frames a target node subtree (geometry, instances, curves, text) with `padding` (default 1, larger = farther) and `instant: true` to skip interpolation.',
			'core.light': '# core.light\nProps: kind (ambient | directional | point), color, intensity, position, target.',
			'primitive.sphere':
				'# primitive.sphere\nProps: radius (default 1). Morph: compatible with another sphere with the same segments; `morph.to` can be a node id, geometry definition key or inline GeometrySpec.',
			'primitive.box':
				'# primitive.box\nProps: size [x, y, z] (default [1, 1, 1]). Morph: compatible with another box (same vertex count and indices); `morph.to` can be a node id, geometry definition key or inline GeometrySpec.',
			'primitive.plane': '# primitive.plane\nProps: width, height, segments.',
			'primitive.arrow':
				'# primitive.arrow\nProps: from, to, shaftRadius, headRadius, headLength, flat. Animatable: props.from, props.to.',
			'primitive.line': '# primitive.line\nProps: from, to. Animatable: props.from, props.to.',
			'primitive.circle': '# primitive.circle\nProps: radius, startAngle, endAngle, filled.',
			'core.mesh':
				'# core.mesh\nProps: geometry (GeometrySpec: primitive, curve, curve with as tube, tube, extrude with optional bevel, revolve, sweep, loft, merge, transform, instances, parametricSurface, parametric, points). Animation: `morph` changes to `to` (node id, geometry definition key or inline GeometrySpec) when both meshes have equal vertex counts, identical indices and matching kind (or equal segments for parametricSurface/curve); relative keys use `relative: true`.',
			'core.repeat':
				'# core.repeat\nProps: geometry, count (default 4), layout (line | grid | circle), step, columns (grid), radius (circle), transform { position, rotation, scale } with optional index in expressions.',
			'core.oscillator':
				'# core.oscillator\nBuilt-in simulation type. Params: k (spring constant, default 4), mass (default 1), damping (default 0), x0 (default 1), v0 (default 0). Any param may be a { \"$expr\": \"...\" } binding to document parameters; resolved values feed the parameter hash. Default dt 1/120. Fixed-step semi-implicit Euler. Outputs: x, v, t, position ([x, 0, 0]), energy (0.5 k x^2 + 0.5 m v^2). Demo example: core.oscillator-demo. Read outputs with $sim bindings or sim["id"].<output>.',
			...presentationDocs
		}
	});
}

export const CORE_REGISTRY_ENV: RegistryEnv = { engineVersion: '0.0.1', irVersion: 1 };

/** Registry with the core module registered. */
export function createCoreRegistry(env: RegistryEnv = CORE_REGISTRY_ENV): ModuleRegistry {
	return createRegistry([coreModule()], env);
}

export { createDemoDocument, createOscillatorDemoDocument };

let defaultRegistry: ModuleRegistry | null = null;

/** Shared app registry (core module). */
export function getAppRegistry(): ModuleRegistry {
	if (!defaultRegistry) defaultRegistry = createCoreRegistry();
	return defaultRegistry;
}
