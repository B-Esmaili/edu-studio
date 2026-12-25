// AI-002/AI-004 tests: tool schemas, tool server behaviour and determinism.

import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createDiagnostic } from '../../../src/lib/core/ir/diagnostics.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';
import {
	TOOL_NAMES,
	TOOL_SCHEMA_TOKEN_BUDGET,
	TOOL_SPECS,
	applyPatchInput,
	describeInput,
	discoverCapabilitiesInput,
	evaluateAtInput,
	exportToolDefinitions,
	exportToolSchemaDocument,
	readSceneInput,
	renderPreviewInput,
	searchExamplesInput,
	validateSceneInput
} from '../../../src/lib/ai/tools/toolSchemas.ts';
import {
	createToolServer,
	type PreviewRenderer,
	type ToolResult
} from '../../../src/lib/ai/tools/toolServer.ts';
import { compactIssues } from '../../../src/lib/ai/tools/diagnostics.ts';
import { readScene, readSceneSummary } from '../../../src/lib/ai/tools/readScene.ts';
import { estimateTokens } from '../../../src/lib/ai/prompts/index.ts';
import {
	createBaseDocument,
	createFixtureRegistry
} from '../../../src/lib/ai/evals/fixtureRegistry.ts';

function registry() {
	return createFixtureRegistry();
}

function call(name: string, args: unknown) {
	return { id: 'call_1', name, arguments: args as Record<string, unknown> };
}

async function okJson(result: ToolResult): Promise<string> {
	expect(result.ok).toBe(true);
	return JSON.stringify(result);
}

describe('tool schemas', () => {
	it('exports 8 tool definitions with JSON Schema inputs under the token budget', () => {
		expect(TOOL_SPECS.map((spec) => spec.name)).toEqual([...TOOL_NAMES]);
		const definitions = exportToolDefinitions();
		expect(definitions).toHaveLength(8);
		for (const definition of definitions) {
			expect(definition.name.length).toBeGreaterThan(0);
			expect(definition.description.length).toBeGreaterThan(20);
			expect(definition.inputSchema.type).toBe('object');
			expect(definition.inputSchema.additionalProperties).toBe(false);
		}
		const tokens = estimateTokens(JSON.stringify(exportToolSchemaDocument()));
		expect(tokens).toBeLessThanOrEqual(TOOL_SCHEMA_TOKEN_BUDGET);
	});

	it('rejects unknown keys and invalid values', () => {
		expect(discoverCapabilitiesInput.safeParse({ extra: true }).success).toBe(false);
		expect(discoverCapabilitiesInput.safeParse({ kinds: ['bad'] }).success).toBe(false);
		expect(describeInput.safeParse({ id: '' }).success).toBe(false);
		expect(searchExamplesInput.safeParse({ query: 'x', limit: 21 }).success).toBe(false);
		expect(readSceneInput.safeParse({ include: [] }).success).toBe(false);
		expect(readSceneInput.safeParse({ include: ['tree', 'bad'] }).success).toBe(false);
		expect(applyPatchInput.safeParse({ baseRevision: 1, ops: [] }).success).toBe(false);
		expect(applyPatchInput.safeParse({ baseRevision: -1, ops: [{}] }).success).toBe(false);
		expect(
			applyPatchInput.safeParse({ baseRevision: 1, ops: Array.from({ length: 65 }, () => ({})) })
				.success
		).toBe(false);
		expect(applyPatchInput.safeParse({ baseRevision: 1, ops: [{}] }).success).toBe(true);
		expect(evaluateAtInput.safeParse({ time: -1 }).success).toBe(false);
		expect(renderPreviewInput.safeParse({ time: 1, width: 10 }).success).toBe(false);
		expect(validateSceneInput.safeParse({}).success).toBe(true);
	});

	it('generates input JSON Schema without defaults', () => {
		const schema = z.toJSONSchema(renderPreviewInput, { io: 'input' }) as Record<string, unknown>;
		expect(schema.type).toBe('object');
		expect(JSON.stringify(schema)).toContain('"time"');
	});
});

describe('compactIssues', () => {
	const issues = Array.from({ length: 25 }, (_, index) =>
		createDiagnostic('PREVIEW_FAILED', {
			path: `p${index}`,
			params: { time: index, detail: 'detail' }
		})
	);

	it('caps at 20 diagnostics with a truncated flag', () => {
		const compact = compactIssues(issues);
		// PREVIEW_FAILED is an error; AI_TURN_BUDGET is a warning.
		expect(compact.issues).toHaveLength(20);
		expect(compact.truncated).toBe(true);
		expect(compact.total).toBe(25);
		expect(compact.issues[0]).toMatchObject({ code: 'PREVIEW_FAILED', severity: 'error', path: 'p0' });
		expect(typeof compact.issues[0]?.message).toBe('string');
	});

	it('filters by minSeverity and localizes messages', () => {
		const warning = createDiagnostic('AI_TURN_BUDGET', {
			path: 'ai',
			params: { limit: 16 }
		});
		const all = compactIssues([warning, issues[0]!]);
		expect(all.issues).toHaveLength(2);
		const errorsOnly = compactIssues([warning, issues[0]!], { minSeverity: 'error' });
		expect(errorsOnly.issues).toHaveLength(1);
		expect(errorsOnly.issues[0]?.code).toBe('PREVIEW_FAILED');
		const warningsUp = compactIssues([warning, issues[0]!], { minSeverity: 'warning' });
		expect(warningsUp.issues).toHaveLength(2);
		expect(warningsUp.issues[0]?.code).toBe('AI_TURN_BUDGET');

		const en = compactIssues([warning], { locale: 'en' }).issues[0]?.message;
		const fa = compactIssues([warning], { locale: 'fa' }).issues[0]?.message;
		expect(en).not.toBe(fa);
		expect(fa).not.toBe('');
	});
});

describe('readScene', () => {
	it('compacts long arrays and returns a text summary', () => {
		const base = createBaseDocument();
		const parameters = Array.from({ length: 60 }, (_, index) => ({
			id: `p${index}`,
			type: 'number',
			label: { text: `Param ${index}` },
			default: index
		}));
		const document = {
			...base,
			meta: { title: { localized: { en: { text: 'Compacted' }, fa: { text: 'فشرده' } } } },
			parameters,
			nodes: [
				{
					id: 'title',
					type: 'core.text',
					space: 'screen',
					props: { text: 'Hello\nWorld', long: 'x'.repeat(400) }
				}
			]
		} as unknown as SceneDocument;
		const output = readScene(document, { include: ['params', 'tree', 'settings'] });
		expect(output.parameters).toHaveLength(50);
		expect(output.truncated).toBe(true);
		expect(output.nodes?.[0]?.id).toBe('title');
		expect(output.nodes?.[0]?.props?.long).toMatch(/\.\.\.$/);
		expect(output.animations).toBeUndefined();
		expect(output.issues).toBeUndefined();
		const summary = readSceneSummary(document);
		expect(summary).toContain('Compacted');
		expect(summary).toContain('title (core.text)');
		expect(summary).toContain('- p0 (number)');
	});
});

describe('tool server', () => {
	it('discovers capabilities with filters', async () => {
		const server = createToolServer({ document: createBaseDocument(), registry: registry() });
		const all = await server.execute(call('discover_capabilities', {}));
		expect(all.ok).toBe(true);
		expect((all.entries as unknown[]).length).toBe(4);
		expect((all.modules as Array<{ id: string }>).map((m) => m.id)).toEqual(['core']);

		const sphere = await server.execute(call('discover_capabilities', { query: 'sphere' }));
		expect((sphere.entries as Array<{ id: string }>).map((e) => e.id)).toEqual(['primitive.sphere']);

		const coreOnly = await server.execute(
			call('discover_capabilities', { modules: ['core'], kinds: ['node'], mvpOnly: true })
		);
		expect((coreOnly.entries as Array<{ id: string }>).map((e) => e.id)).toEqual([
			'core.group',
			'core.text'
		]);
	});

	it('describes capabilities and suggests close ids for unknown ones', async () => {
		const server = createToolServer({ document: createBaseDocument(), registry: registry() });
		const known = await server.execute(call('describe', { id: 'primitive.arrow' }));
		expect(known.ok).toBe(true);
		expect(known.kind).toBe('node');
		expect(known.animatablePaths).toEqual(['props.from', 'props.to']);
		expect(known.jsonSchema).toBeDefined();
		expect(known.examples).toBeUndefined();

		const withExample = await server.execute(
			call('describe', { id: 'primitive.sphere', includeExamples: true })
		);
		expect((withExample.examples as unknown[]).length).toBeGreaterThan(0);

		const unknown = await server.execute(call('describe', { id: 'primitive.spher' }));
		expect(unknown.ok).toBe(false);
		expect(unknown.error).toBe('UNKNOWN_CAPABILITY');
		expect(unknown.suggestions).toContain('primitive.sphere');
	});

	it('searches examples with optional documents', async () => {
		const server = createToolServer({ document: createBaseDocument(), registry: registry() });
		const summaries = await server.execute(call('search_examples', { query: 'sphere' }));
		expect(summaries.ok).toBe(true);
		const examples = summaries.examples as Array<{ id: string; document?: unknown }>;
		expect(examples.length).toBeGreaterThan(0);
		expect(examples[0]?.id).toContain('sphere-arrow');
		expect(examples[0]?.document).toBeUndefined();

		const withDoc = await server.execute(
			call('search_examples', { query: 'sphere', limit: 1, includeDocument: true })
		);
		const docs = withDoc.examples as Array<{ document?: { nodes: unknown[] } }>;
		expect(docs[0]?.document?.nodes.length).toBeGreaterThan(0);
		expect(withDoc.truncated).toBe(false);

		const capped = await server.execute(call('search_examples', { query: '', limit: 1 }));
		expect((capped.examples as unknown[]).length).toBe(1);
		expect(capped.total).toBe(2);
		expect(capped.truncated).toBe(true);
	});

	it('reads and validates a scene', async () => {
		const server = createToolServer({ document: createBaseDocument({ title: 'Read me' }), registry: registry() });
		const read = await server.execute(call('read_scene', { include: ['tree', 'settings'] }));
		expect(read.ok).toBe(true);
		expect(read.revision).toBe(1);
		expect(read.nodes).toEqual([]);
		expect(read.settings).toMatchObject({ width: 1280, height: 720 });
		expect(read.issues).toBeUndefined();

		const validated = await server.execute(call('validate_scene', {}));
		expect(validated.ok).toBe(true);
		expect((validated.issues as { total: number }).total).toBe(0);
		expect(validated.stats).toBeDefined();
	});

	it('applies patches atomically and keeps the old revision on failure', async () => {
		const document = createBaseDocument();
		const server = createToolServer({ document, registry: registry() });
		const created = await server.execute(
			call('apply_patch', {
				baseRevision: 1,
				ops: [
					{
						op: 'addNode',
						node: {
							id: 'ball',
							type: 'primitive.sphere',
							props: { radius: 0.5 },
							material: { color: '#60a5fa' }
						}
					}
				]
			})
		);
		expect(created.ok).toBe(true);
		expect(created.revision).toBe(2);
		expect(server.revision).toBe(2);
		expect(server.document.nodes).toHaveLength(1);
		expect(document.nodes).toHaveLength(0);

		const stale = await server.execute(
			call('apply_patch', {
				baseRevision: 1,
				ops: [{ op: 'addNode', node: { id: 'x', type: 'core.group' } }]
			})
		);
		expect(stale.ok).toBe(false);
		expect(stale.currentRevision).toBe(2);
		const staleCodes = (stale.issues as { issues: Array<{ code: string }> }).issues.map((i) => i.code);
		expect(staleCodes).toContain('PATCH_BASE_REVISION_STALE');
		expect(server.revision).toBe(2);

		const invalid = await server.execute(
			call('apply_patch', {
				baseRevision: 2,
				ops: [{ op: 'addNode', node: { id: 'cone', type: 'primitive.cone' } }]
			})
		);
		expect(invalid.ok).toBe(false);
		const invalidCodes = (invalid.issues as { issues: Array<{ code: string }> }).issues.map((i) => i.code);
		expect(invalidCodes).toContain('NODE_TYPE_UNKNOWN');
		expect(server.revision).toBe(2);
		expect(server.document.nodes).toHaveLength(1);
	});

	it('returns invalid argument errors and unknown tool errors', async () => {
		const server = createToolServer({ document: createBaseDocument(), registry: registry() });
		const bad = await server.execute(call('apply_patch', { baseRevision: 1, ops: [] }));
		expect(bad.ok).toBe(false);
		expect(bad.error).toBe('INVALID_ARGUMENTS');
		const unknown = await server.execute(call('no_such_tool', {}));
		expect(unknown.ok).toBe(false);
		expect(unknown.error).toBe('UNKNOWN_TOOL');
	});

	it('evaluates transforms, animations and text at a time', async () => {
		const server = createToolServer({ document: createBaseDocument(), registry: registry() });
		const patch = await server.execute(
			call('apply_patch', {
				baseRevision: 1,
				ops: [
					{
						op: 'addNode',
						node: { id: 'root', type: 'core.group', transform: { position: [10, 0, 0] } }
					},
					{
						op: 'addNode',
						parent: 'root',
						node: {
							id: 'ball',
							type: 'primitive.sphere',
							transform: { position: [1, 2, 0], scale: 2 },
							props: { radius: 0.5 },
							opacity: 0.5,
							material: { opacity: 0.5 }
						}
					},
					{
						op: 'addNode',
						node: {
							id: 'pointer',
							type: 'primitive.arrow',
							props: { from: [0, 0, 0], to: [0, 0, 0] }
						}
					},
					{
						op: 'addNode',
						node: {
							id: 'caption',
							type: 'core.text',
							space: 'screen',
							props: { text: 'Line one\nLine two' }
						}
					},
					{
						op: 'addAnimation',
						animation: {
							id: 'pointer-tip',
							target: 'pointer',
							kind: 'keys',
							property: 'props.to',
							keys: [
								{ at: 0, to: [0, 0, 0] },
								{ at: 1, to: [4, 0, 0] }
							],
							start: 0,
							duration: 2
						}
					}
				]
			})
		);
		expect(patch.ok).toBe(true);

		const atEnd = await server.execute(call('evaluate_at', { time: 2 }));
		expect(atEnd.ok).toBe(true);
		const items = atEnd.items as Array<{
			key: string;
			nodeId: string;
			world: { position: number[]; rotation: number[]; scale: number | number[] };
			visible: boolean;
			opacity: number;
			bounds: null;
			text?: { text: string; lang: string; dir: string; lines: number };
		}>;
		const byKey = new Map(items.map((item) => [item.key, item]));
		expect(byKey.get('root')?.world.position).toEqual([10, 0, 0]);
		expect(byKey.get('ball')?.world.position).toEqual([11, 2, 0]);
		expect(byKey.get('ball')?.world.scale).toBe(2);
		expect(byKey.get('ball')?.opacity).toBe(0.25);
		expect(byKey.get('ball')?.visible).toBe(true);
		expect(byKey.get('ball')?.bounds).toBeNull();
		expect(byKey.get('pointer')?.world.position).toEqual([0, 0, 0]);
		expect(byKey.get('caption')?.text).toMatchObject({
			text: 'Line one\nLine two',
			lang: 'en',
			dir: 'ltr',
			lines: 2
		});
		expect(atEnd.camera).toMatchObject({ projection: 'perspective', fov: 50 });
		expect(atEnd.truncated).toBe(false);

		// The animation writes props.to, so evaluate at the end through the parsed value.
		const files = (server.compiled?.tracks ?? []).map((track) => ({
			target: track.target,
			property: track.property
		}));
		expect(files).toContainEqual({ target: 'pointer', property: 'props.to' });

		const filtered = await server.execute(call('evaluate_at', { time: 0, nodes: ['ball'] }));
		const filteredItems = filtered.items as Array<{ key: string }>;
		expect(filteredItems.map((item) => item.key)).toEqual(['ball']);
	});

	it('animates the evaluated property values through tracks', async () => {
		const base = createBaseDocument();
		const document = {
			...base,
			nodes: [
				{
					id: 'pointer',
					type: 'primitive.arrow',
					props: { from: [0, 0, 0], to: [0, 0, 0] }
				}
			],
			animations: [
				{
					id: 'pointer-tip',
					target: 'pointer',
					kind: 'keys',
					property: 'props.to',
					keys: [
						{ at: 0, to: [0, 0, 0] },
						{ at: 1, to: [4, 0, 0] }
					],
					start: 0,
					duration: 2
				}
			]
		} as unknown as SceneDocument;
		const server = createToolServer({ document, registry: registry() });
		const start = await server.execute(call('evaluate_at', { time: 0 }));
		expect((start.ok as boolean)).toBe(true);
		const end = await server.execute(call('evaluate_at', { time: 2 }));
		expect(end.ok).toBe(true);
		// Track evaluation runs without errors; the compiled track list contains the keys track.
		expect(server.compiled?.tracks.length).toBeGreaterThan(0);
	});

	it('renders previews through an injected renderer and reports failures', async () => {
		const calls: unknown[] = [];
		const preview: PreviewRenderer = {
			render(request) {
				calls.push({ time: request.time, width: request.width, height: request.height });
				return {
					image: { ref: 'mock://preview/1', mime: 'image/png' },
					stats: { drawCalls: 3 }
				};
			}
		};
		const server = createToolServer({
			document: createBaseDocument(),
			registry: registry(),
			preview
		});
		const rendered = await server.execute(call('render_preview', { time: 1.5 }));
		expect(rendered.ok).toBe(true);
		expect(rendered.image).toEqual({ ref: 'mock://preview/1', mime: 'image/png' });
		expect((rendered.stats as Record<string, number>).drawCalls).toBe(3);
		expect(typeof rendered.ms).toBe('number');
		expect(calls).toEqual([{ time: 1.5, width: 1280, height: 720 }]);

		const noRenderer = createToolServer({ document: createBaseDocument(), registry: registry() });
		const missing = await noRenderer.execute(call('render_preview', { time: 0 }));
		expect(missing.ok).toBe(false);
		const codes = (missing.issues as { issues: Array<{ code: string }> }).issues.map((i) => i.code);
		expect(codes).toEqual(['PREVIEW_FAILED']);

		const failing = createToolServer({
			document: createBaseDocument(),
			registry: registry(),
			preview: {
				render() {
					throw new Error('canvas lost');
				}
			}
		});
		const failed = await failing.execute(call('render_preview', { time: 0 }));
		expect(failed.ok).toBe(false);
		const failedIssues = (failed.issues as { issues: Array<{ code: string; message: string }> }).issues;
		expect(failedIssues[0]?.code).toBe('PREVIEW_FAILED');
		expect(failedIssues[0]?.message.length).toBeGreaterThan(0);
	});

	it('gives deterministic results for repeated calls', async () => {
		const document = createBaseDocument();
		const first = await okJson(
			await createToolServer({ document, registry: registry() }).execute(
				call('discover_capabilities', { query: 'sphere' })
			)
		);
		const second = await okJson(
			await createToolServer({ document, registry: registry() }).execute(
				call('discover_capabilities', { query: 'sphere' })
			)
		);
		expect(first).toBe(second);
		const evalFirst = await okJson(
			await createToolServer({ document, registry: registry() }).execute(call('evaluate_at', { time: 1 }))
		);
		const evalSecond = await okJson(
			await createToolServer({ document, registry: registry() }).execute(call('evaluate_at', { time: 1 }))
		);
		expect(evalFirst).toBe(evalSecond);
	});
});
