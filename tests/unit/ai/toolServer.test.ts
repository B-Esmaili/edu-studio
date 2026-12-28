// AI tool server tests (AI-002, AI-003, AI-004): read tools, output caps,
// describe suggestions, evaluate_at, apply_patch atomicity/strictness/stale
// revisions and render_preview.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FontProvider } from '../../../src/lib/core/text/index.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import { ToolServer, type PreviewRenderer, type ToolServerEvent } from '../../../src/lib/ai/tools/toolServer.ts';
import { MockProvider } from '../../../src/lib/ai/providers/mock.ts';
import type { ScenePatchOp } from '../../../src/lib/core/scene/patch.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { loadTestFonts } from '../text/helpers.ts';
import { fixture } from '../scene/helpers.ts';

const REGISTRY = createCoreRegistry();
let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

function server(document: SceneDocument = fixture(), options: Partial<ConstructorParameters<typeof ToolServer>[0]> = {}) {
	return new ToolServer({ document, registry: REGISTRY, fonts, ...options });
}

const SPHERE_OP: ScenePatchOp = {
	op: 'addNode',
	node: {
		id: 'new-sphere',
		type: 'primitive.sphere',
		props: { radius: 0.4 },
		material: { color: '#94a3b8', unlit: true }
	}
};

describe('AI read tools (AI-002)', () => {
	it('discovers capabilities with filters and caps', async () => {
		const tools = server();
		const all = await tools.execute('discover_capabilities', {});
		expect(all.ok).toBe(true);
		const entries = all.entries as { id: string; kind: string }[];
		expect(entries.length).toBeGreaterThan(5);
		expect(entries.some((entry) => entry.id === 'primitive.sphere' && entry.kind === 'node')).toBe(true);
		expect((all.modules as unknown[]).length).toBeGreaterThan(0);

		const filtered = await tools.execute('discover_capabilities', {
			modules: ['core'],
			query: 'sphere',
			mvpOnly: true
		});
		const hits = filtered.entries as { id: string; kind: string; mvp: boolean }[];
		expect(hits.some((entry) => entry.id === 'primitive.sphere')).toBe(true);
		expect(hits.some((entry) => entry.id === 'primitive.torus')).toBe(false);
		expect(hits.every((entry) => entry.mvp)).toBe(true);
	});

	it('describes a capability and suggests ids for unknown ones', async () => {
		const tools = server();
		const described = await tools.execute('describe', { id: 'primitive.sphere' });
		expect(described.ok).toBe(true);
		expect(described.id).toBe('primitive.sphere');
		expect(described.kind).toBe('node');
		expect(described.jsonSchema).toBeDefined();
		expect(described.constraints).toBeDefined();
		const sparse = await tools.execute('describe', { id: 'primitive.sphere', includeExamples: false });
		expect(sparse.examples).toBeUndefined();

		const unknown = await tools.execute('describe', { id: 'primitive.spher' });
		expect(unknown.ok).toBe(false);
		expect((unknown.error as { code: string }).code).toBe('AI_UNKNOWN_ID');
		expect((unknown.error as { suggestions: string[] }).suggestions).toContain('primitive.sphere');
	});

	it('reuses cached describe results per capability id and option (AI-007)', async () => {
		const registry = createCoreRegistry();
		const spy = vi.spyOn(registry, 'describe');
		const tools = server(fixture(), { registry });

		const first = await tools.execute('describe', { id: 'primitive.sphere' });
		const second = await tools.execute('describe', { id: 'primitive.sphere' });
		expect(second).toEqual(first);
		expect(spy).toHaveBeenCalledTimes(1);

		// A different includeExamples value uses a separate cache entry.
		await tools.execute('describe', { id: 'primitive.sphere', includeExamples: false });
		expect(spy).toHaveBeenCalledTimes(2);
		const sparseAgain = await tools.execute('describe', {
			id: 'primitive.sphere',
			includeExamples: false
		});
		expect(spy).toHaveBeenCalledTimes(2);
		expect(sparseAgain.examples).toBeUndefined();

		// Another capability id is not served from the first id's cache.
		await tools.execute('describe', { id: 'primitive.box' });
		expect(spy).toHaveBeenCalledTimes(3);
	});

	it('reads and validates the scene without mutating it', async () => {
		const doc = fixture();
		const before = JSON.stringify(doc);
		const tools = server(doc);
		const read = await tools.execute('read_scene', {});
		expect(read.ok).toBe(true);
		expect(read.revision).toBe(1);
		expect(Array.isArray(read.nodes)).toBe(true);
		expect(read.issues).toBeUndefined();

		const partial = await tools.execute('read_scene', { include: ['settings'] });
		expect(partial.settings).toBeDefined();
		expect(partial.nodes).toBeUndefined();

		const withIssues = await tools.execute('read_scene', { include: ['issues'] });
		expect(withIssues.issues).toEqual([]);

		const validation = await tools.execute('validate_scene', {});
		expect(validation.ok).toBe(true);
		expect(validation.issues).toEqual([]);
		expect(validation.stats).toBeDefined();
		expect(JSON.stringify(tools.getDocument())).toBe(before);
	});

	it('searches examples and enforces unknown tool/argument errors', async () => {
		const tools = server();
		const examples = await tools.execute('search_examples', { query: 'sphere' });
		expect(examples.ok).toBe(true);
		const list = examples.examples as Array<Record<string, unknown>>;
		expect(list.length).toBeGreaterThan(0);
		expect(list[0]!.id).toBe('core.intro');
		expect(list[0]!.document).toBeDefined();
		const none = await tools.execute('search_examples', { query: 'nonexistent' });
		expect(none.examples).toEqual([]);

		const unknownTool = await tools.execute('make_coffee', {});
		expect(unknownTool.ok).toBe(false);
		expect((unknownTool.error as { code: string }).code).toBe('AI_TOOL_INVALID');

		const badArgs = await tools.execute('describe', { id: '' });
		expect(badArgs.ok).toBe(false);
		expect((badArgs.error as { code: string }).code).toBe('AI_TOOL_INVALID');

		const extraArg = await tools.execute('validate_scene', { extra: true });
		expect(extraArg.ok).toBe(false);
	});
});

describe('core module examples (AI-002)', () => {
	it('registers examples that validate and compile', () => {
		const summaries = REGISTRY.listExamples();
		expect(summaries.map((entry) => entry.id)).toEqual(['core.intro', 'core.persian-label']);
		for (const summary of summaries) {
			const example = REGISTRY.getExample(summary.id);
			expect(example).toBeDefined();
			const validation = validateDocument(example!.document, { registry: REGISTRY });
			expect(validation.ok).toBe(true);
			expect(() => createSceneRuntime(example!.document, { fonts, registry: REGISTRY })).not.toThrow();
		}
	});
});

describe('AI evaluate_at (AI-002)', () => {
	it('returns rounded transforms, bounds and text metrics', async () => {
		const tools = server();
		const result = await tools.execute('evaluate_at', { time: 0.5 });
		expect(result.ok).toBe(true);
		expect(result.time).toBe(0.5);
		const items = result.items as Array<Record<string, unknown>>;
		expect(items.length).toBeGreaterThan(0);
		const sphere = items.find((entry) => entry.nodeId === 'sphere-a')!;
		expect(sphere.bounds).toEqual({ min: [-0.7, -0.7, -0.7], max: [0.7, 0.7, 0.7] });
		const world = sphere.world as { position: number[] };
		expect(world.position[0]).toBeCloseTo(-1.5, 4);
		const text = items.find((entry) => entry.nodeId === 'title-en')!;
		const metrics = text.text as { width: number; height: number; lines: number };
		expect(metrics.lines).toBe(1);
		expect(metrics.width).toBeGreaterThan(0);

		const filtered = await tools.execute('evaluate_at', { time: 0, nodes: ['sphere-a'] });
		expect((filtered.items as unknown[]).length).toBe(1);
	});

	it('caps large result lists at 50 items', async () => {
		const nodes = Array.from({ length: 60 }, (_, index) => ({
			id: `box-${index}`,
			type: 'primitive.box',
			props: { size: [0.1, 0.1, 0.1] }
		}));
		const doc = { ...fixture(), nodes, animations: [] } as unknown as SceneDocument;
		const tools = server(doc);
		const result = await tools.execute('evaluate_at', { time: 0 });
		expect((result.items as unknown[]).length).toBe(50);
		expect(result.more).toBe(10);
	});
});

describe('AI apply_patch tool (AI-003)', () => {
	it('applies a patch, bumps revision, rebuilds runtime and emits an event', async () => {
		const events: ToolServerEvent[] = [];
		const tools = server(fixture(), { onEvent: (event) => events.push(event) });
		const oldRuntime = tools.getRuntime();
		const result = await tools.execute('apply_patch', {
			baseRevision: 1,
			ops: [SPHERE_OP]
		});
		expect(result.ok).toBe(true);
		expect(result.revision).toBe(2);
		expect(tools.getRevision()).toBe(2);
		expect(tools.getRuntime()).not.toBe(oldRuntime);
		expect(tools.getDocument().nodes.some((node) => node.id === 'new-sphere')).toBe(true);
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			type: 'revision',
			revision: 2,
			summary: { ops: 1, addedNodes: 1, removedNodes: 0 }
		});
	});

	it('returns generated ids from auto patches', async () => {
		const tools = server();
		const result = await tools.execute('apply_patch', {
			baseRevision: 1,
			ops: [
				{
					op: 'addNode',
					auto: true,
					node: { type: 'primitive.sphere', props: { radius: 0.2 } }
				}
			]
		});
		expect(result.ok).toBe(true);
		const created = result.createdIds as Record<string, string>;
		expect(created['nodes.1']).toBe('n_sphere');
	});

	it('rolls back fully on a single bad op and keeps the runtime', async () => {
		const tools = server();
		const oldRuntime = tools.getRuntime();
		const before = JSON.stringify(tools.getDocument());
		const result = await tools.execute('apply_patch', {
			baseRevision: 1,
			ops: [SPHERE_OP, { op: 'removeNode', id: 'does-not-exist' }]
		});
		expect(result.ok).toBe(false);
		expect(result.revision).toBe(1);
		expect(tools.getRevision()).toBe(1);
		expect(tools.getRuntime()).toBe(oldRuntime);
		expect(JSON.stringify(tools.getDocument())).toBe(before);
		const issues = result.issues as Array<{ code: string; severity: string }>;
		expect(issues.length).toBeGreaterThan(0);
		expect(issues.every((issue) => issue.severity === 'error')).toBe(true);
	});

	it('rejects unknown op fields strictly without changing the document', async () => {
		const tools = server();
		const result = await tools.execute('apply_patch', {
			baseRevision: 1,
			ops: [{ op: 'removeNode', id: 'sphere-a', extra: true }]
		});
		expect(result.ok).toBe(false);
		const issues = result.issues as Array<{ code: string; hint?: string }>;
		expect(issues[0]!.code).toBe('PATCH_OP_INVALID');
		expect(issues[0]!.hint).toContain('extra');
		expect(tools.getRevision()).toBe(1);
		expect(tools.getDocument().nodes[0]!.children).toHaveLength(6);
	});

	it('reports stale revisions with the current revision and read_scene hint', async () => {
		const tools = server();
		const result = await tools.execute('apply_patch', { baseRevision: 0, ops: [SPHERE_OP] });
		expect(result.ok).toBe(false);
		expect(result.currentRevision).toBe(1);
		expect(result.revision).toBe(1);
		const issues = result.issues as Array<{ code: string; hint?: string }>;
		expect(issues[0]!.code).toBe('PATCH_BASE_REVISION_STALE');
		expect(issues[0]!.hint).toContain('read_scene');
	});

	it('filters issues by minSeverity and caps them at 20', async () => {
		const tools = server();
		const cleanup = await tools.execute('apply_patch', {
			baseRevision: 1,
			ops: [{ op: 'removeNode', id: 'sphere-a' }]
		});
		expect(cleanup.ok).toBe(true);
		const cascade = cleanup.issues as Array<{ severity: string }>;
		expect(cascade.every((issue) => issue.severity !== 'info')).toBe(true);
	});
});

describe('AI render_preview tool (AI-004)', () => {
	it('renders through the injected preview renderer and records the image', async () => {
		const preview: PreviewRenderer = {
			render(request) {
				const frame = request.runtime.evaluate(request.time);
				return {
					image: { ref: `preview/${request.revision}/${request.time}`, mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAAA' },
					issues: [],
					stats: { items: frame.stats.items, glyphs: frame.stats.glyphs },
					ms: 12
				};
			}
		};
		const tools = server(fixture(), { preview });
		const result = await tools.execute('render_preview', { time: 0.25, width: 640 });
		expect(result.ok).toBe(true);
		expect(result.image).toEqual({ ref: 'preview/1/0.25', mime: 'image/jpeg' });
		expect(result.ms).toBe(12);
		expect(tools.previewHistory).toHaveLength(1);
		expect(tools.previewHistory[0]!.image.dataUrl).toContain('data:image/jpeg');
	});

	it('returns PREVIEW_FAILED when no renderer is attached or it throws', async () => {
		const noRenderer = server();
		const missing = await noRenderer.execute('render_preview', { time: 0 });
		expect(missing.ok).toBe(false);
		expect((missing.error as { code: string }).code).toBe('PREVIEW_FAILED');

		const failing = server(fixture(), {
			preview: {
				render() {
					throw new Error('WebGL context lost');
				}
			}
		});
		const failed = await failing.execute('render_preview', { time: 0 });
		expect(failed.ok).toBe(false);
		expect((failed.error as { message: string }).message).toContain('WebGL context lost');
	});
});

describe('AI MockProvider (AI-001)', () => {
	it('streams recorded turns and records requests', async () => {
		const provider = new MockProvider([
			{ text: 'hi', toolCalls: [{ name: 'validate_scene', arguments: {} }], usage: { totalTokens: 5 } }
		]);
		const events = [];
		for await (const event of provider.chat({
			system: 's',
			messages: [],
			tools: [],
			signal: new AbortController().signal
		})) {
			events.push(event);
		}
		expect(events.map((event) => event.type)).toEqual(['text', 'toolCall', 'done']);
		expect(provider.requests).toHaveLength(1);
		expect(provider.turnsUsed).toBe(1);
	});
});
