// Zod schemas for the scene IR v1 (docs/architecture/README.md section 6).
// This file is the single source of truth for the document shape, the TypeScript
// types (types.ts) and the generated JSON Schema for AI tools.

import { z } from 'zod';
import {
	ASSET_URL_PATTERN,
	COLOR_PATTERN,
	LOCALE_CODE_PATTERN,
	MODULE_ID_PATTERN,
	NODE_TYPE_ID_PATTERN,
	SCENE_ID_PATTERN
} from './ids.ts';
import { CURRENT_IR_VERSION, SCENE_FORMAT } from './version.ts';

// ---------------------------------------------------------------------------
// Base value schemas
// ---------------------------------------------------------------------------

export const SceneIdSchema = z.string().regex(SCENE_ID_PATTERN);
export const NodeTypeIdSchema = z.string().regex(NODE_TYPE_ID_PATTERN);
export const ModuleIdSchema = z.string().regex(MODULE_ID_PATTERN);
export const LocaleCodeSchema = z.string().regex(LOCALE_CODE_PATTERN);
export const ColorSchema = z.string().regex(COLOR_PATTERN);
export const AssetUrlSchema = z.string().regex(ASSET_URL_PATTERN);

export const Vec2Schema = z.tuple([z.number(), z.number()]);
export const Vec3Schema = z.tuple([z.number(), z.number(), z.number()]);
export const Mat4Schema = z.array(z.number()).length(16);

export const SpaceSchema = z.enum(['world', 'screen']);
export const TextDirectionSchema = z.enum(['auto', 'ltr', 'rtl']);

/** Computed value expression, e.g. { "$expr": "dot(parameter.a, parameter.b)" }. */
export const ExprStringSchema = z.strictObject({ $expr: z.string().min(1) });

/** Read-only reference to a simulation output. */
export const SimRefSchema = z.strictObject({
	$sim: z.strictObject({ sim: SceneIdSchema, path: z.string().min(1) })
});

export const BindableBooleanSchema = z.union([z.boolean(), ExprStringSchema, SimRefSchema]);
export const BindableNumberSchema = z.union([z.number(), ExprStringSchema, SimRefSchema]);
export const BindableColorSchema = z.union([ColorSchema, ExprStringSchema, SimRefSchema]);
export const BindableVec3Schema = z.union([Vec3Schema, ExprStringSchema, SimRefSchema]);
export const BindableScaleSchema = z.union([
	Vec3Schema,
	z.number(),
	ExprStringSchema,
	SimRefSchema
]);

// ---------------------------------------------------------------------------
// Text and math
// ---------------------------------------------------------------------------

export const MathSourceSchema = z.strictObject({
	tex: z.string(),
	display: z.boolean().optional(),
	fallback: z.string().optional()
});

export const TextValueSchema = z.strictObject({
	text: z.string(),
	lang: LocaleCodeSchema.optional(),
	dir: TextDirectionSchema.optional()
});

/** A plain string (shorthand), one text value, or per-locale values. */
export const LocalizedTextSchema = z.union([
	z.string(),
	TextValueSchema,
	z.strictObject({ localized: z.record(z.string(), TextValueSchema) })
]);

export const TextSegmentSchema = z.discriminatedUnion('kind', [
	z.strictObject({ kind: z.literal('text'), text: z.string() }),
	z.strictObject({ kind: z.literal('math'), source: MathSourceSchema })
]);

export const TypographySchema = z.strictObject({
	size: z.number().positive(),
	weight: z.union([
		z.literal(300),
		z.literal(400),
		z.literal(500),
		z.literal(600),
		z.literal(700)
	]),
	fontFamily: z.string().min(1).optional(),
	lineHeight: z.number().positive().optional(),
	letterSpacing: z.number().optional(),
	align: z.enum(['start', 'center', 'end']).optional(),
	maxWidth: z.number().positive().optional(),
	wrap: z.boolean().optional(),
	lang: LocaleCodeSchema.optional(),
	dir: TextDirectionSchema.optional(),
	segments: z.array(TextSegmentSchema).optional()
});

export const MathStyleSchema = z.strictObject({
	size: z.number().positive().optional(),
	color: ColorSchema.optional(),
	align: z.enum(['start', 'center', 'end']).optional()
});

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

const PlaneSchema = z.enum(['xy', 'xz', 'yz']);
const AxisSchema = z.enum(['x', 'y', 'z']);

export const CurveSpecSchema = z.discriminatedUnion('kind', [
	z.strictObject({
		kind: z.literal('polyline'),
		points: z.array(Vec3Schema).min(2),
		closed: z.boolean().optional()
	}),
	z.strictObject({
		kind: z.literal('arc'),
		center: Vec3Schema,
		radius: z.number().positive(),
		startAngle: z.number(),
		endAngle: z.number(),
		plane: PlaneSchema.optional()
	}),
	z.strictObject({
		kind: z.literal('bezier'),
		points: z.array(Vec3Schema).min(3).max(4)
	}),
	z.strictObject({
		kind: z.literal('catmullRom'),
		points: z.array(Vec3Schema).min(2),
		closed: z.boolean().optional(),
		tension: z.number().optional()
	}),
	z.strictObject({
		kind: z.literal('function'),
		of: z.string().min(1),
		range: Vec2Schema,
		component: z.enum(['x', 'y']),
		axis: z.enum(['xy', 'xz']).optional()
	}),
	z.strictObject({
		kind: z.literal('helix'),
		radius: z.number().positive(),
		pitch: z.number(),
		turns: z.number().positive(),
		axis: AxisSchema.optional()
	})
]);

// Parameter defaults are documented in section 7.2 and applied by the geometry
// engine, not by the schema (so parse() never rewrites a document).

const SphereParamsSchema = z.strictObject({
	radius: z.number().positive().optional(),
	widthSegments: z.number().int().min(3).optional(),
	heightSegments: z.number().int().min(2).optional()
});

const BoxParamsSchema = z.strictObject({ size: Vec3Schema.optional() });

const PlaneParamsSchema = z.strictObject({
	width: z.number().positive().optional(),
	height: z.number().positive().optional(),
	segments: z.tuple([z.number().int().min(1), z.number().int().min(1)]).optional()
});

const CylinderParamsSchema = z.strictObject({
	radiusTop: z.number().nonnegative().optional(),
	radiusBottom: z.number().nonnegative().optional(),
	height: z.number().positive().optional(),
	radialSegments: z.number().int().min(3).optional(),
	openEnded: z.boolean().optional()
});

const TorusParamsSchema = z.strictObject({
	radius: z.number().positive().optional(),
	tube: z.number().positive().optional(),
	radialSegments: z.number().int().min(3).optional(),
	tubularSegments: z.number().int().min(3).optional()
});

const CircleParamsSchema = z.strictObject({
	radius: z.number().positive().optional(),
	startAngle: z.number().optional(),
	endAngle: z.number().optional(),
	segments: z.number().int().min(3).optional(),
	filled: z.boolean().optional()
});

const RingParamsSchema = z.strictObject({
	innerRadius: z.number().nonnegative().optional(),
	outerRadius: z.number().positive().optional(),
	segments: z.number().int().min(3).optional(),
	filled: z.boolean().optional()
});

const PolygonParamsSchema = z.strictObject({
	points: z.array(Vec2Schema).min(3),
	filled: z.boolean().optional(),
	triangulate: z.literal('earcut').optional()
});

const PolylineParamsSchema = z.strictObject({
	points: z.array(Vec3Schema).min(2),
	closed: z.boolean().optional()
});

const LineParamsSchema = z.strictObject({
	from: Vec3Schema.optional(),
	to: Vec3Schema.optional()
});

const ArrowParamsSchema = z.strictObject({
	from: Vec3Schema.optional(),
	to: Vec3Schema.optional(),
	shaftRadius: z.number().positive().optional(),
	headRadius: z.number().positive().optional(),
	headLength: z.number().positive().optional(),
	flat: z.boolean().optional()
});

const CurveParamsSchema = z.strictObject({
	curve: CurveSpecSchema,
	segments: z.number().int().min(2).optional(),
	as: z.enum(['line', 'tube']).optional()
});

const TubeParamsSchema = z.strictObject({
	curve: CurveSpecSchema,
	radius: z.number().positive().optional(),
	radialSegments: z.number().int().min(3).optional(),
	closed: z.boolean().optional()
});

const ParametricSurfaceParamsSchema = z.strictObject({
	/** Expression in u and v that returns a vec3. */
	position: ExprStringSchema,
	uRange: Vec2Schema.optional(),
	vRange: Vec2Schema.optional(),
	segments: z.tuple([z.number().int().min(2), z.number().int().min(2)]).optional()
});

const PointsParamsSchema = z.strictObject({
	points: z.array(Vec3Schema).min(1),
	size: z.number().positive().optional()
});

export const PrimitiveGeometrySchema = z.discriminatedUnion('kind', [
	z.strictObject({ kind: z.literal('sphere'), params: SphereParamsSchema.optional() }),
	z.strictObject({ kind: z.literal('box'), params: BoxParamsSchema.optional() }),
	z.strictObject({ kind: z.literal('plane'), params: PlaneParamsSchema.optional() }),
	z.strictObject({ kind: z.literal('cylinder'), params: CylinderParamsSchema.optional() }),
	z.strictObject({ kind: z.literal('torus'), params: TorusParamsSchema.optional() }),
	z.strictObject({ kind: z.literal('circle'), params: CircleParamsSchema.optional() }),
	z.strictObject({ kind: z.literal('ring'), params: RingParamsSchema.optional() }),
	z.strictObject({ kind: z.literal('polygon'), params: PolygonParamsSchema }),
	z.strictObject({ kind: z.literal('polyline'), params: PolylineParamsSchema }),
	z.strictObject({ kind: z.literal('line'), params: LineParamsSchema.optional() }),
	z.strictObject({ kind: z.literal('arrow'), params: ArrowParamsSchema.optional() }),
	z.strictObject({ kind: z.literal('curve'), params: CurveParamsSchema }),
	z.strictObject({ kind: z.literal('tube'), params: TubeParamsSchema }),
	z.strictObject({
		kind: z.literal('parametricSurface'),
		params: ParametricSurfaceParamsSchema
	}),
	z.strictObject({ kind: z.literal('points'), params: PointsParamsSchema })
]);

export const RefGeometrySchema = z.strictObject({
	kind: z.literal('ref'),
	ref: SceneIdSchema
});

// Recursive via getters (Zod 4 pattern). GeometryData is renderer-neutral.
export const ComposeGeometrySchema = z.discriminatedUnion('kind', [
	z.strictObject({
		kind: z.literal('extrude'),
		get of() {
			return GeometrySpecSchema;
		},
		depth: z.number().positive(),
		bevel: z.number().nonnegative().optional()
	}),
	z.strictObject({
		kind: z.literal('revolve'),
		get of() {
			return GeometrySpecSchema;
		},
		axis: z.tuple([Vec3Schema, Vec3Schema]),
		angle: z.number().positive().optional(),
		segments: z.number().int().min(3).optional()
	}),
	z.strictObject({
		kind: z.literal('sweep'),
		get profile() {
			return GeometrySpecSchema;
		},
		path: CurveSpecSchema,
		twist: z.number().optional()
	}),
	z.strictObject({
		kind: z.literal('loft'),
		get sections() {
			return z.array(GeometrySpecSchema).min(2);
		}
	}),
	z.strictObject({
		kind: z.literal('merge'),
		get of() {
			return z.array(GeometrySpecSchema).min(1);
		}
	}),
	z.strictObject({
		kind: z.literal('instances'),
		get of() {
			return GeometrySpecSchema;
		},
		// Getter because TransformSchema is declared after this recursive group.
		get transforms() {
			return z.array(TransformSchema);
		}
	}),
	z.strictObject({
		kind: z.literal('transform'),
		get of() {
			return GeometrySpecSchema;
		},
		matrix: Mat4Schema
	}),
	z.strictObject({
		kind: z.literal('parametric'),
		position: ExprStringSchema,
		u: Vec2Schema,
		v: Vec2Schema.optional(),
		segments: z.tuple([z.number().int().min(2), z.number().int().min(2)])
	})
]);

export const GeometrySpecSchema = z.union([
	PrimitiveGeometrySchema,
	RefGeometrySchema,
	ComposeGeometrySchema
]);

// ---------------------------------------------------------------------------
// Transform, material, nodes
// ---------------------------------------------------------------------------

export const TransformSchema = z.strictObject({
	position: BindableVec3Schema.optional(),
	rotation: BindableVec3Schema.optional(),
	scale: BindableScaleSchema.optional()
});

export const LineMaterialSchema = z.strictObject({
	width: z.number().positive().optional(),
	dashed: z.boolean().optional(),
	dashSize: z.number().positive().optional(),
	gapSize: z.number().positive().optional()
});

export const MaterialSpecSchema = z.strictObject({
	color: BindableColorSchema.optional(),
	opacity: BindableNumberSchema.optional(),
	unlit: z.boolean().optional(),
	metalness: z.number().min(0).max(1).optional(),
	roughness: z.number().min(0).max(1).optional(),
	emissive: ColorSchema.optional(),
	side: z.enum(['front', 'back', 'double']).optional(),
	line: LineMaterialSchema.optional(),
	depthTest: z.boolean().optional()
});

export const NodeMetaSchema = z.strictObject({
	label: LocalizedTextSchema.optional(),
	note: z.string().optional()
});

/**
 * A scene node. `type` selects a registered node type (core, primitive.* or a
 * module). `props` is validated by that node type's schema during compile.
 */
export const SceneNodeSchema = z.strictObject({
	id: SceneIdSchema,
	type: NodeTypeIdSchema,
	props: z.record(z.string(), z.unknown()).optional(),
	transform: TransformSchema.optional(),
	material: MaterialSpecSchema.optional(),
	visible: BindableBooleanSchema.optional(),
	opacity: BindableNumberSchema.optional(),
	space: SpaceSchema.optional(),
	get children() {
		return z.array(SceneNodeSchema).optional();
	},
	meta: NodeMetaSchema.optional()
});

// ---------------------------------------------------------------------------
// Document parts: parameters, simulations, animations, interactions
// ---------------------------------------------------------------------------

export const ModuleRequirementSchema = z.strictObject({
	id: ModuleIdSchema,
	range: z.string().min(1)
});

export const SceneSettingsSchema = z.strictObject({
	width: z.number().int().positive().optional(),
	height: z.number().int().positive().optional(),
	fps: z.number().positive().optional(),
	background: ColorSchema.optional(),
	contentLocale: LocaleCodeSchema.optional(),
	digits: z.enum(['latin', 'native']).optional(),
	pixelRatio: z.number().min(0.5).max(3).optional(),
	timeline: z
		.strictObject({ duration: z.number().nonnegative().optional() })
		.optional()
});

export const GeneratorSchema = z.strictObject({
	kind: z.enum(['ai', 'human', 'import']),
	prompt: z.string().optional()
});

export const SceneMetaSchema = z.strictObject({
	title: LocalizedTextSchema,
	description: LocalizedTextSchema.optional(),
	tags: z.array(z.string()).optional(),
	createdAt: z.iso.datetime().optional(),
	generator: GeneratorSchema.optional()
});

const ParameterBase = {
	id: SceneIdSchema,
	label: LocalizedTextSchema,
	unit: LocalizedTextSchema.optional()
};

export const ParameterDefSchema = z.discriminatedUnion('type', [
	z.strictObject({
		...ParameterBase,
		type: z.literal('number'),
		default: z.number(),
		min: z.number().optional(),
		max: z.number().optional(),
		step: z.number().positive().optional()
	}),
	z.strictObject({ ...ParameterBase, type: z.literal('boolean'), default: z.boolean() }),
	z.strictObject({ ...ParameterBase, type: z.literal('vec3'), default: Vec3Schema }),
	z.strictObject({ ...ParameterBase, type: z.literal('color'), default: ColorSchema }),
	z.strictObject({
		...ParameterBase,
		type: z.literal('enum'),
		default: z.string(),
		options: z
			.array(z.strictObject({ value: z.string(), label: LocalizedTextSchema }))
			.min(1)
	})
]);

export const SimulationSpecSchema = z.strictObject({
	id: SceneIdSchema,
	type: NodeTypeIdSchema,
	params: z.record(z.string(), z.unknown()).optional(),
	dt: z.number().positive().optional(),
	seed: z.number().int().optional(),
	checkpointEvery: z.number().int().positive().optional(),
	maxSteps: z.number().int().positive().optional(),
	snapshotAtStart: z.boolean().optional()
});

export const NamedEaseSchema = z.enum([
	'linear',
	'easeInQuad',
	'easeOutQuad',
	'easeInOutQuad',
	'easeInCubic',
	'easeOutCubic',
	'easeInOutCubic',
	'easeInOutSine',
	'easeOutBack',
	'easeOutExpo',
	'easeInExpo',
	'smoothstep'
]);

export const EaseSpecSchema = z.union([
	z.strictObject({ name: NamedEaseSchema }),
	z.strictObject({ cubicBezier: z.tuple([z.number(), z.number(), z.number(), z.number()]) })
]);

export const KeyframeSchema = z.strictObject({
	at: z.number().min(0).max(1),
	to: z.unknown(),
	ease: EaseSpecSchema.optional()
});

export const AnimationKindSchema = z.enum([
	'keys',
	'set',
	'create',
	'destroy',
	'draw',
	'reveal',
	'morph',
	'highlight',
	'camera.focus'
]);

export const LoopSchema = z.strictObject({
	count: z.union([z.number().int().positive(), z.literal('infinite')]),
	mode: z.enum(['restart', 'reverse'])
});

export const AnimationSpecSchema = z.strictObject({
	id: SceneIdSchema,
	target: SceneIdSchema,
	kind: AnimationKindSchema,
	property: z.string().min(1).optional(),
	keys: z.array(KeyframeSchema).optional(),
	to: z.unknown().optional(),
	from: z.unknown().optional(),
	start: z.number(),
	duration: z.number().nonnegative(),
	delay: z.number().optional(),
	ease: EaseSpecSchema.optional(),
	fill: z.enum(['hold', 'none']).optional(),
	/** keys/set only: `to` values are offsets added to the base value */
	relative: z.boolean().optional(),
	priority: z.number().optional(),
	group: SceneIdSchema.optional(),
	loop: LoopSchema.optional(),
	/** reveal only: unit of reveal (default "word") */
	unit: z.enum(['word', 'grapheme']).optional(),
	/** reveal/highlight only: MathLayout part selector (for example "frac:numerator"); a prefix selects all matching parts */
	part: z.string().min(1).optional(),
	/** camera.focus only: framing padding */
	padding: z.number().nonnegative().optional(),
	/** camera.focus only: skip interpolation */
	instant: z.boolean().optional()
});

export const TimelineGroupSchema = z.strictObject({
	id: SceneIdSchema,
	mode: z.enum(['parallel', 'sequence']),
	start: z.number(),
	children: z.array(SceneIdSchema).min(1)
});

export const InteractionActionSchema = z.discriminatedUnion('action', [
	z.strictObject({
		action: z.literal('setParameter'),
		parameter: SceneIdSchema,
		value: z.unknown()
	}),
	z.strictObject({
		action: z.literal('resetSimulation'),
		sim: SceneIdSchema.optional()
	}),
	z.strictObject({ action: z.literal('play') }),
	z.strictObject({ action: z.literal('pause') }),
	z.strictObject({ action: z.literal('seek'), time: z.union([z.number(), ExprStringSchema]) }),
	z.strictObject({ action: z.literal('toggleVisibility'), node: SceneIdSchema })
]);

export const InteractionSpecSchema = z.strictObject({
	id: SceneIdSchema,
	control: z.enum(['slider', 'toggle', 'select', 'button', 'drag', 'click', 'hover']),
	label: LocalizedTextSchema.optional(),
	target: SceneIdSchema.optional(),
	parameter: SceneIdSchema.optional(),
	plane: PlaneSchema.optional(),
	actions: z.array(InteractionActionSchema).optional(),
	showInVideo: z.boolean().optional()
});

export const AssetRefSchema = z.strictObject({
	id: SceneIdSchema,
	kind: z.enum(['texture', 'model', 'audio']),
	url: AssetUrlSchema
});

export const TextureRefSchema = z.strictObject({ asset: SceneIdSchema });

export const DefinitionsSchema = z.strictObject({
	geometries: z.record(z.string(), GeometrySpecSchema).optional(),
	textures: z.record(z.string(), TextureRefSchema).optional()
});

// ---------------------------------------------------------------------------
// Scene document
// ---------------------------------------------------------------------------

export const SceneDocumentSchema = z.strictObject({
	format: z.literal(SCENE_FORMAT),
	irVersion: z.literal(CURRENT_IR_VERSION),
	id: z.uuid(),
	revision: z.number().int().nonnegative(),
	defaultLocale: LocaleCodeSchema,
	meta: SceneMetaSchema,
	modules: z.array(ModuleRequirementSchema),
	settings: SceneSettingsSchema,
	parameters: z.array(ParameterDefSchema),
	definitions: DefinitionsSchema,
	nodes: z.array(SceneNodeSchema),
	simulations: z.array(SimulationSpecSchema),
	animations: z.array(AnimationSpecSchema),
	timelineGroups: z.array(TimelineGroupSchema).optional(),
	interactions: z.array(InteractionSpecSchema),
	assets: z.array(AssetRefSchema)
});

// ---------------------------------------------------------------------------
// Parsing and JSON Schema export
// ---------------------------------------------------------------------------

export type JsonSchema = Record<string, unknown>;

/** Parse a document (throws a ZodError on failure). Use for trusted or validated input. */
export function parseSceneDocument(input: unknown): z.infer<typeof SceneDocumentSchema> {
	return SceneDocumentSchema.parse(input);
}

/**
 * Renderer- and tool-facing JSON Schema for the authored (input) form of the
 * document. Deterministic for a given engine version.
 */
export function exportJsonSchema(version: number = CURRENT_IR_VERSION): JsonSchema {
	if (version !== CURRENT_IR_VERSION) {
		throw new Error(`Unsupported IR version for JSON Schema export: ${version}`);
	}
	return z.toJSONSchema(SceneDocumentSchema, { io: 'input' }) as JsonSchema;
}
