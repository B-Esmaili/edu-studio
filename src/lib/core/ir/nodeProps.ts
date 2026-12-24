// Props (authored data) schemas for the core node types (docs section 6.6 and
// section 7). They live in core/ir because the IR package is the only core
// layer that may use Zod; modules/core binds them to NodeTypeDef entries.
// Defaults are applied by compile, not by parse.

import { z } from 'zod';
import {
	ArrowParamsSchema,
	BoxParamsSchema,
	CircleParamsSchema,
	ColorSchema,
	CylinderParamsSchema,
	GeometrySpecSchema,
	LineParamsSchema,
	LocalizedTextSchema,
	PlaneParamsSchema,
	PolygonParamsSchema,
	PolylineParamsSchema,
	RingParamsSchema,
	SphereParamsSchema,
	TorusParamsSchema,
	TypographySchema,
	Vec2Schema,
	Vec3Schema
} from './schema.ts';

export const GroupPropsSchema = z.strictObject({});
export type GroupProps = z.infer<typeof GroupPropsSchema>;

export const EmptyPropsSchema = z.strictObject({});
export type EmptyProps = z.infer<typeof EmptyPropsSchema>;

export const TextBoxSchema = z.strictObject({
	anchorX: z.enum(['start', 'center', 'end']).optional(),
	anchorY: z.enum(['top', 'middle', 'bottom', 'baseline']).optional(),
	anchor: Vec2Schema.optional(),
	billboard: z.boolean().optional()
});
export type TextBox = z.infer<typeof TextBoxSchema>;

export const TextPropsSchema = z.strictObject({
	text: LocalizedTextSchema,
	typography: TypographySchema,
	box: TextBoxSchema.optional(),
	/** Set false to turn missing glyphs into warnings (preview only). */
	strictGlyphs: z.boolean().optional()
});
export type TextProps = z.infer<typeof TextPropsSchema>;

export const MeshPropsSchema = z.strictObject({ geometry: GeometrySpecSchema });
export type MeshProps = z.infer<typeof MeshPropsSchema>;

export const CameraPropsSchema = z.strictObject({
	projection: z.enum(['perspective', 'orthographic']).optional(),
	position: Vec3Schema.optional(),
	target: Vec3Schema.optional(),
	up: Vec3Schema.optional(),
	fov: z.number().positive().max(179).optional(),
	near: z.number().positive().optional(),
	far: z.number().positive().optional(),
	zoom: z.number().positive().optional()
});
export type CameraProps = z.infer<typeof CameraPropsSchema>;

export const LightPropsSchema = z.strictObject({
	lightType: z.enum(['ambient', 'directional', 'hemisphere', 'point']),
	color: ColorSchema.optional(),
	intensity: z.number().nonnegative().optional(),
	position: Vec3Schema.optional(),
	target: Vec3Schema.optional()
});
export type LightProps = z.infer<typeof LightPropsSchema>;

/** Params schemas for the atomic primitive node types `primitive.<kind>`. */
export const PRIMITIVE_PARAM_SCHEMAS = {
	sphere: SphereParamsSchema,
	box: BoxParamsSchema,
	plane: PlaneParamsSchema,
	cylinder: CylinderParamsSchema,
	torus: TorusParamsSchema,
	circle: CircleParamsSchema,
	ring: RingParamsSchema,
	polygon: PolygonParamsSchema,
	polyline: PolylineParamsSchema,
	line: LineParamsSchema,
	arrow: ArrowParamsSchema
} as const;

export type PrimitiveNodeKind = keyof typeof PRIMITIVE_PARAM_SCHEMAS;
