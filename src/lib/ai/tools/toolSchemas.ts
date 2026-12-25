// Tool schemas for the 8 AI tools (AI-002, docs section 16.3). Zod is the
// source; JSON Schema is exported for providers and checked by a golden test.

import { z } from 'zod';
import type { ToolDefinition } from '../provider.ts';

/** The one versioned AI tool schema golden (path relative to the repo root). */
export const TOOL_SCHEMA_VERSION = 1;
export const TOOL_SCHEMA_FILE = `ai-tools-v${TOOL_SCHEMA_VERSION}.schema.json`;
export const TOOL_SCHEMA_RELATIVE_PATH = `docs/architecture/schema/${TOOL_SCHEMA_FILE}`;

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

const CapabilityKindSchema = z.enum([
	'node',
	'animation',
	'simulation',
	'interaction',
	'operation'
]);

const ReadScenePartSchema = z.enum([
	'tree',
	'animations',
	'params',
	'interactions',
	'simulations',
	'issues',
	'settings'
]);

export const DiscoverCapabilitiesArgs = z.strictObject({
	modules: z.array(z.string().min(1)).max(32).optional(),
	kinds: z.array(CapabilityKindSchema).max(5).optional(),
	query: z.string().max(200).optional(),
	mvpOnly: z.boolean().optional()
});

export const DescribeArgs = z.strictObject({
	id: z.string().min(1).max(120),
	includeExamples: z.boolean().optional()
});

export const SearchExamplesArgs = z.strictObject({
	query: z.string().min(1).max(200),
	module: z.string().min(1).max(60).optional(),
	limit: z.number().int().min(1).max(20).optional()
});

export const ReadSceneArgs = z.strictObject({
	include: z.array(ReadScenePartSchema).max(7).optional()
});

/** One patch op. Fields are checked strictly by the patch engine and ToolServer. */
const PatchOpSchema = z.record(z.string(), z.unknown());

export const ApplyPatchArgs = z.strictObject({
	baseRevision: z.number().int().nonnegative(),
	ops: z.array(PatchOpSchema).min(1).max(64),
	minSeverity: z.enum(['error', 'warning']).optional()
});

export const ValidateSceneArgs = z.strictObject({});

export const EvaluateAtArgs = z.strictObject({
	time: z.number(),
	nodes: z.array(z.string().min(1)).max(200).optional()
});

export const RenderPreviewArgs = z.strictObject({
	time: z.number(),
	width: z.number().int().min(64).max(1920).optional(),
	height: z.number().int().min(64).max(1080).optional(),
	contentLocale: z.string().min(2).max(32).optional()
});

export const TOOL_ARG_SCHEMAS = {
	discover_capabilities: DiscoverCapabilitiesArgs,
	describe: DescribeArgs,
	search_examples: SearchExamplesArgs,
	read_scene: ReadSceneArgs,
	apply_patch: ApplyPatchArgs,
	validate_scene: ValidateSceneArgs,
	evaluate_at: EvaluateAtArgs,
	render_preview: RenderPreviewArgs
} as const;

const DESCRIPTIONS: Record<ToolName, string> = {
	discover_capabilities:
		'Search the capability index of the declared modules. Returns ids, titles, summaries and tags.',
	describe:
		'Return the schema, docs, animatable paths, constraints and one example for one capability id.',
	search_examples:
		'Search registered module examples by text. Returns summaries and full example documents.',
	read_scene: 'Read the current scene document in compact form (tree, animations, parameters).',
	apply_patch:
		'The only write tool. Send a list of patch ops with baseRevision. Atomic: a failed patch changes nothing.',
	validate_scene: 'Validate the current scene (schema, references, semantics, budgets) without rendering.',
	evaluate_at:
		'Evaluate the scene at time t and return rounded transforms, bounds and text sizes.',
	render_preview: 'Render the scene at time t through the real preview pipeline and return an image.'
};

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
	return z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>;
}

export const TOOL_DEFINITIONS: ToolDefinition[] = TOOL_NAMES.map((name) => ({
	name,
	description: DESCRIPTIONS[name],
	inputSchema: toJsonSchema(TOOL_ARG_SCHEMAS[name])
}));

/** Golden export: tool schemas as plain JSON (AI-002, AI-006). */
export function exportToolJsonSchema(): {
	schemaVersion: number;
	tools: ToolDefinition[];
} {
	return { schemaVersion: TOOL_SCHEMA_VERSION, tools: TOOL_DEFINITIONS };
}

export function isToolName(name: string): name is ToolName {
	return (TOOL_NAMES as readonly string[]).includes(name);
}

export type ArgsParseResult =
	| { ok: true; args: Record<string, unknown> }
	| { ok: false; message: string };

/** Parse and strictly validate tool arguments before a handler runs. */
export function parseToolArguments(name: ToolName, input: unknown): ArgsParseResult {
	const parsed = TOOL_ARG_SCHEMAS[name].safeParse(input ?? {});
	if (parsed.success) return { ok: true, args: parsed.data as Record<string, unknown> };
	const message = parsed.error.issues
		.map((issue) => {
			const path = issue.path.map((part) => String(part)).join('.');
			return `${path || '(arguments)'}: ${issue.message}`;
		})
		.join('; ');
	return { ok: false, message };
}
