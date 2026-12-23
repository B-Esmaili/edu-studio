// TypeScript types for the scene IR, inferred from the Zod schemas so the
// schema and the types can never drift apart (docs section 6).

import type { z } from 'zod';
import type {
	AnimationKindSchema,
	AnimationSpecSchema,
	AssetRefSchema,
	ComposeGeometrySchema,
	CurveSpecSchema,
	DefinitionsSchema,
	EaseSpecSchema,
	ExprStringSchema,
	GeneratorSchema,
	GeometrySpecSchema,
	InteractionActionSchema,
	InteractionSpecSchema,
	KeyframeSchema,
	LineMaterialSchema,
	LocalizedTextSchema,
	LoopSchema,
	MaterialSpecSchema,
	MathSourceSchema,
	MathStyleSchema,
	ModuleRequirementSchema,
	NodeMetaSchema,
	ParameterDefSchema,
	PrimitiveGeometrySchema,
	RefGeometrySchema,
	SceneDocumentSchema,
	SceneMetaSchema,
	SceneNodeSchema,
	SceneSettingsSchema,
	SimRefSchema,
	SimulationSpecSchema,
	TextSegmentSchema,
	TextValueSchema,
	TextureRefSchema,
	TimelineGroupSchema,
	TransformSchema,
	TypographySchema
} from './schema.ts';

// Base aliases
export type {
	Color,
	LocaleCode,
	NodeTypeId,
	SceneId,
	Space,
	TextDirection,
	Vec2,
	Vec3
} from './ids.ts';

// Document
export type SceneDocument = z.infer<typeof SceneDocumentSchema>;
export type SceneSettings = z.infer<typeof SceneSettingsSchema>;
export type SceneMeta = z.infer<typeof SceneMetaSchema>;
export type Generator = z.infer<typeof GeneratorSchema>;
export type ModuleRequirement = z.infer<typeof ModuleRequirementSchema>;
export type Definitions = z.infer<typeof DefinitionsSchema>;
export type AssetRef = z.infer<typeof AssetRefSchema>;
export type TextureRef = z.infer<typeof TextureRefSchema>;

// Nodes
export type SceneNode = z.infer<typeof SceneNodeSchema>;
export type NodeMeta = z.infer<typeof NodeMetaSchema>;
export type Transform = z.infer<typeof TransformSchema>;
export type MaterialSpec = z.infer<typeof MaterialSpecSchema>;
export type LineMaterial = z.infer<typeof LineMaterialSchema>;

// Geometry
export type GeometrySpec = z.infer<typeof GeometrySpecSchema>;
export type PrimitiveGeometry = z.infer<typeof PrimitiveGeometrySchema>;
export type RefGeometry = z.infer<typeof RefGeometrySchema>;
export type ComposeGeometry = z.infer<typeof ComposeGeometrySchema>;
export type CurveSpec = z.infer<typeof CurveSpecSchema>;

// Text and math
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;
export type TextValue = z.infer<typeof TextValueSchema>;
export type TextSegment = z.infer<typeof TextSegmentSchema>;
export type Typography = z.infer<typeof TypographySchema>;
export type MathSource = z.infer<typeof MathSourceSchema>;
export type MathStyle = z.infer<typeof MathStyleSchema>;

// Bindings
export type ExprString = z.infer<typeof ExprStringSchema>;
export type SimRef = z.infer<typeof SimRefSchema>;

// Parameters, simulations, animations, interactions
export type ParameterDef = z.infer<typeof ParameterDefSchema>;
export type SimulationSpec = z.infer<typeof SimulationSpecSchema>;
export type AnimationSpec = z.infer<typeof AnimationSpecSchema>;
export type AnimationKind = z.infer<typeof AnimationKindSchema>;
export type Keyframe = z.infer<typeof KeyframeSchema>;
export type EaseSpec = z.infer<typeof EaseSpecSchema>;
export type Loop = z.infer<typeof LoopSchema>;
export type TimelineGroup = z.infer<typeof TimelineGroupSchema>;
export type InteractionSpec = z.infer<typeof InteractionSpecSchema>;
export type InteractionAction = z.infer<typeof InteractionActionSchema>;
