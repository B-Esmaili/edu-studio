// Node type definitions of the core module (docs section 6.6, 7.2 and 14.3).
// Core node types: core.group, core.text, core.mesh, core.camera, core.light,
// core.empty and the atomic primitive nodes primitive.<kind>.

import {
	CameraPropsSchema,
	EmptyPropsSchema,
	GroupPropsSchema,
	LightPropsSchema,
	MeshPropsSchema,
	PRIMITIVE_PARAM_SCHEMAS,
	TextPropsSchema,
	type PrimitiveNodeKind
} from '../../core/ir/nodeProps.ts';
import type { NodeTypeDef } from '../../core/module/sdk.ts';

const PRIMITIVE_TITLES: Record<PrimitiveNodeKind, string> = {
	sphere: 'Sphere',
	box: 'Box',
	plane: 'Plane',
	cylinder: 'Cylinder',
	torus: 'Torus',
	circle: 'Circle',
	ring: 'Ring',
	polygon: 'Polygon',
	polyline: 'Polyline',
	line: 'Line',
	arrow: 'Arrow'
};

function primitiveNode(kind: PrimitiveNodeKind): NodeTypeDef {
	const paramsSchema = PRIMITIVE_PARAM_SCHEMAS[kind];
	return {
		id: `primitive.${kind}`,
		title: PRIMITIVE_TITLES[kind],
		summary: `Adds one ${kind} geometry primitive.`,
		tags: ['primitive', 'geometry'],
		mvp: true,
		schema: paramsSchema as unknown as NodeTypeDef['schema'],
		// Declarative expansion: one derived core.mesh in the owner's local space.
		expand: (node, ctx) => [
			{
				id: ctx.derivedId('shape'),
				type: 'core.mesh',
				props: {
					geometry: { kind, params: { ...(node.props ?? {}) } }
				}
			}
		]
	};
}

export const coreNodeTypes: NodeTypeDef[] = [
	{
		id: 'core.group',
		title: 'Group',
		summary: 'Container that passes transform, opacity and visibility to its children.',
		tags: ['core', 'container'],
		container: true,
		mvp: true,
		schema: GroupPropsSchema as unknown as NodeTypeDef['schema']
	},
	{
		id: 'core.text',
		title: 'Text',
		summary: 'Shaped single-line text in world or screen space.',
		tags: ['core', 'text'],
		mvp: true,
		schema: TextPropsSchema as unknown as NodeTypeDef['schema']
	},
	{
		id: 'core.mesh',
		title: 'Mesh',
		summary: 'Renderable node with an inline geometry spec.',
		tags: ['core', 'geometry'],
		mvp: true,
		schema: MeshPropsSchema as unknown as NodeTypeDef['schema']
	},
	{
		id: 'core.camera',
		title: 'Camera',
		summary: 'Scene camera. One active camera per scene; a default camera is added when absent.',
		tags: ['core', 'camera'],
		mvp: true,
		schema: CameraPropsSchema as unknown as NodeTypeDef['schema']
	},
	{
		id: 'core.light',
		title: 'Light',
		summary: 'Ambient, directional, hemisphere or point light.',
		tags: ['core', 'light'],
		mvp: true,
		schema: LightPropsSchema as unknown as NodeTypeDef['schema']
	},
	{
		id: 'core.empty',
		title: 'Empty',
		summary: 'Marker node with a transform, used as an anchor or reference.',
		tags: ['core', 'marker'],
		mvp: true,
		schema: EmptyPropsSchema as unknown as NodeTypeDef['schema']
	},
	...Object.keys(PRIMITIVE_PARAM_SCHEMAS).map((kind) => primitiveNode(kind as PrimitiveNodeKind))
];
