// Tool schemas for the 8 AI tools (docs section 16.3, AI-002).
//
// Inputs are Zod schemas; JSON Schema is generated for provider tool
// definitions and checked by a golden test. `apply_patch` ops are validated
// strictly by the patch engine, so its schema carries the op count limits and
// the JSON Schema points at the ScenePatchOp format.

import { z } from 'zod';
import type { ToolDefinition } from '../providers/provider.ts';

export const TOOL_NAMES = [
	'discover_capabilities',
	'describe',
	'search_examples',
	'read_scene',
	'apply_patch',
	'validate_scene',
	'evaluate_at',
	'render_preview'
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

export const capabilityKinds = ['node', 'animation', 'simulation', 'interaction', 'operation'] as const;
export const readSections = [
	'tree',
	'animations',
	'params',
	'interactions',
	'simulations',
	'issues',
	'settings'
] as const;

export const discoverCapabilitiesInput = z.strictObject({
	modules: z.array(z.string().min(1).max(48)).max(16).optional(),
	kinds: z.array(z.enum(capabilityKinds)).max(5).optional(),
	query: z.string().max(200).optional(),
	mvpOnly: z.boolean().optional()
});

export const describeInput = z.strictObject({
	id: z.string().min(1).max(128),
	includeExamples: z.boolean().optional()
});

export const searchExamplesInput = z.strictObject({
	query: z.string().max(200),
	module: z.string().min(1).max(48).optional(),
	limit: z.number().int().min(1).max(20).optional(),
	includeDocument: z.boolean().optional()
});

export const readSceneInput = z.strictObject({
	include: z.array(z.enum(readSections)).min(1).max(7).optional()
});

export const applyPatchInput = z.strictObject({
	baseRevision: z.number().int().nonnegative(),
	ops: z
		.array(z.record(z.string(), z.unknown()))
		.min(1)
		.max(64)
		.describe('ScenePatchOp list (see the patch engine docs).'),
	minSeverity: z.enum(['error', 'warning']).optional()
});

export const validateSceneInput = z.strictObject({});

export const evaluateAtInput = z.strictObject({
	time: z.number().min(0).max(36000),
	nodes: z.array(z.string().min(1).max(48)).max(100).optional()
});

export const renderPreviewInput = z.strictObject({
	time: z.number().min(0).max(36000),
	width: z.number().int().min(64).max(1920).optional(),
	height: z.number().int().min(64).max(1080).optional(),
	contentLocale: z.string().min(1).max(16).optional()
});

export interface ToolSpec {
	name: ToolName;
	description: string;
	schema: z.ZodType;
}

export const TOOL_SPECS: readonly ToolSpec[] = [
	{
		name: 'discover_capabilities',
		description:
			'Search registered nodes, animations, simulations, interactions and operations. Returns compact entries: id, kind, title, summary, tags, mvp.',
		schema: discoverCapabilitiesInput
	},
	{
		name: 'describe',
		description:
			'Get the input schema, docs, animatable paths, constraints and optional examples for one capability id. Unknown ids return close suggestions.',
		schema: describeInput
	},
	{
		name: 'search_examples',
		description:
			'Find registered module examples by query and optional module. Set includeDocument to get the example scene document.',
		schema: searchExamplesInput
	},
	{
		name: 'read_scene',
		description:
			'Read a compact summary of the current scene: revision, settings, node tree, animations, parameters, interactions, simulations, and optionally issues and duration.',
		schema: readSceneInput
	},
	{
		name: 'apply_patch',
		description:
			'The only write tool. Apply atomic ScenePatchOp operations to the current revision. Returns ok, the new revision, generated ids and compact diagnostics. A rejected patch changes nothing.',
		schema: applyPatchInput
	},
	{
		name: 'validate_scene',
		description:
			'Validate the current scene (schema, references, semantics, budgets) without rendering. Returns ok, compact issues and stats.',
		schema: validateSceneInput
	},
	{
		name: 'evaluate_at',
		description:
			'Evaluate node transforms, visibility, opacity and text info at scene time t. Optional nodes list limits the output to node ids.',
		schema: evaluateAtInput
	},
	{
		name: 'render_preview',
		description:
			'Render the current scene at time t through the preview renderer. Returns a downscaled image reference, compact issues and stats. Preview after a coherent step, not after every patch.',
		schema: renderPreviewInput
	}
];

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
	return z.toJSONSchema(schema, { io: 'input' }) as Record<string, unknown>;
}

/** Provider-neutral tool definitions with JSON Schema inputs. */
export function exportToolDefinitions(): ToolDefinition[] {
	return TOOL_SPECS.map((spec) => ({
		name: spec.name,
		description: spec.description,
		inputSchema: toJsonSchema(spec.schema)
	}));
}

/** Golden document for the tool schema stability test. */
export function exportToolSchemaDocument(): { schemaVersion: 1; tools: ToolDefinition[] } {
	return { schemaVersion: 1, tools: exportToolDefinitions() };
}

/** Estimated token budget (chars / 4) for the full tool definition JSON. */
export const TOOL_SCHEMA_TOKEN_BUDGET = 4000;
