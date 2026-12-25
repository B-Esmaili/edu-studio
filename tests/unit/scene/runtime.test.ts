// Runtime tests (P2 exit: compile/evaluate, transforms, save/load round trip)
// and core module validation.

import { describe, expect, it } from 'vitest';
import { createSceneRuntime, SceneCompileError } from '../../../src/lib/core/scene/runtime.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { createCoreRegistry, createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import { serializeDocument } from '../../../src/lib/core/ir/serialize.ts';
import { loadDocument } from '../../../src/lib/core/scene/load.ts';
import { evaluateFrame } from '../../../src/lib/core/scene/evaluate.ts';
import { loadNodeFonts } from '../../helpers/fonts.ts';
import { createSceneRegistry } from '../../helpers/registry.ts';

const REGISTRY = createCoreRegistry();

function runtime() {
	return createSceneRuntime(createDemoDocument(), { registry: REGISTRY });
}

describe('core module and demo scene', () => {
	it('compiles the demo scene without errors', () => {
		const result = compileScene(createDemoDocument(), { registry: REGISTRY });
		expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		expect(result.ok).toBe(true);
		const compiled = result.compiled!;
		expect(compiled.nodes.length).toBe(7);
		expect(compiled.resources.textKeys).toEqual(['caption', 'title', 'vec-label']);
		expect(compiled.resources.fonts).toContain('Vazirmatn');
		expect(compiled.duration).toBeCloseTo(2.6, 5);
	});

	it('rejects unknown props and unknown node types', () => {
		const doc = createDemoDocument() as unknown as Record<string, unknown>;
		const nodes = [
			{ id: 'bad', type: 'primitive.sphere', props: { radius: 1, nope: true } },
			{ id: 'ghost', type: 'math.vector', props: {} }
		];
		const result = compileScene({ ...doc, nodes }, { registry: REGISTRY });
		expect(result.ok).toBe(false);
		const codes = result.issues.map((issue) => issue.code);
		expect(codes).toContain('NODE_TYPE_UNKNOWN');
		expect(codes).toContain('NODE_TYPE_UNKNOWN_PROP');
	});

	it('throws SceneCompileError with issues for an invalid scene', () => {
		const doc = createDemoDocument() as unknown as Record<string, unknown>;
		expect(() =>
			createSceneRuntime({ ...doc, nodes: [{ id: 'x', type: 'core.nope' }] } as never, {
				registry: REGISTRY
			})
		).toThrow(SceneCompileError);
	});
});

describe('evaluate(t) -> FrameState', () => {
	it('resolves render items for the demo scene', () => {
		const rt = runtime();
		const frame = rt.evaluate(1.5);
		expect(frame.time).toBe(1.5);
		expect(frame.width).toBe(1280);
		expect(frame.height).toBe(720);
		expect(frame.background).toBe('#0f172a');
		const keys = frame.items.map((item) => item.key);
		expect(keys).toEqual(['title', 'caption', 'ball', 'vec-a', 'cube', 'ground', 'vec-label']);
		expect(frame.stats.items).toBe(7);
		expect(frame.camera.position).toEqual([0, 4, 10]);
		expect(frame.lights.length).toBe(2);
	});

	it('resolves localized text with language and direction', () => {
		const rt = runtime();
		const en = rt.evaluate(1.5);
		const titleEn = en.items.find((item) => item.key === 'title')!;
		expect(titleEn.text?.text).toBe('Vectors on the plane');
		expect(titleEn.text?.dir).toBe('ltr');
		expect(titleEn.space).toBe('screen');

		const faTitle = evaluateFrame(rt.compiled, 1.5, {
			contentLocale: 'fa',
			registry: REGISTRY
		}).items.find((item) => item.key === 'title')!;
		expect(faTitle.text?.text).toBe('بردارها روی صفحه');
		expect(faTitle.text?.dir).toBe('rtl');
		expect(faTitle.text?.typography.dir).toBe('rtl');
	});

	it('applies keyframe tracks and create/draw operations', () => {
		const rt = runtime();
		const before = rt.evaluate(0.05);
		// create: ball is hidden before its start time (0.1 s).
		expect(before.items.find((item) => item.key === 'ball')!.visible).toBe(false);
		// create: title started at 0 and is fading in.
		const title = before.items.find((item) => item.key === 'title')!;
		expect(title.visible).toBe(true);
		expect(title.opacity).toBeGreaterThan(0);
		expect(title.opacity).toBeLessThan(1);

		const middle = rt.evaluate(1.6);
		const cube = middle.items.find((item) => item.key === 'cube')!;
		// cube-spin starts at 0.6 for 2s; at 1.6 it is half way from 0.5 to 2.5 rad.
		expect(cube.world[0]).toBeCloseTo(Math.cos(1.5), 4);
		const arrow = middle.items.find((item) => item.key === 'vec-a')!;
		expect(arrow.drawProgress).toBeGreaterThan(0);
		expect(arrow.drawProgress).toBeLessThan(1);
		expect(arrow.geometry?.kind).toBe('arrow');

		const end = rt.evaluate(3);
		expect(end.items.find((item) => item.key === 'vec-a')!.drawProgress).toBe(1);
		expect(end.items.find((item) => item.key === 'title')!.opacity).toBe(1);
	});

	it('hides a node before create start and fades it in', () => {
		const rt = runtime();
		const atStart = rt.evaluate(0);
		expect(atStart.items.find((item) => item.key === 'ball')!.visible).toBe(false);
		const half = rt.evaluate(0.35);
		const ball = half.items.find((item) => item.key === 'ball')!;
		expect(ball.visible).toBe(true);
		expect(ball.opacity).toBeGreaterThan(0);
		expect(ball.opacity).toBeLessThan(1);
	});

	it('is deterministic and order independent', () => {
		const rt = runtime();
		const a = rt.evaluate(1);
		const b = rt.evaluate(1);
		expect(Array.from(a.items.find((i) => i.key === 'cube')!.world)).toEqual(
			Array.from(b.items.find((i) => i.key === 'cube')!.world)
		);
		const forward = [0.2, 0.9, 1.7, 2.6].map((t) => rt.evaluate(t).items.map((i) => Array.from(i.world)));
		const backward = [2.6, 1.7, 0.9, 0.2].map((t) => rt.evaluate(t).items.map((i) => Array.from(i.world)));
		expect(backward.reverse()).toEqual(forward);
	});

	it('composes parent and child transforms through groups', () => {
		const doc = createDemoDocument() as unknown as {
			nodes: unknown[];
			animations: unknown[];
		};
		const scene = {
			...doc,
			nodes: [
				{
					id: 'grp',
					type: 'core.group',
					transform: { position: [1, 2, 3] },
					children: [
						{
							id: 'child',
							type: 'primitive.box',
							transform: { position: [0, 1, 0], scale: 2 }
						}
					]
				}
			],
			animations: []
		};
		const rt = createSceneRuntime(scene as never, { registry: REGISTRY });
		const frame = rt.evaluate(0);
		expect(frame.items.map((i) => i.key)).toEqual(['child']);
		const world = frame.items[0]!.world;
		expect(world[12]).toBeCloseTo(1, 5);
		expect(world[13]).toBeCloseTo(3, 5);
		expect(world[14]).toBeCloseTo(3, 5);
		expect(world[0]).toBeCloseTo(2, 5);
	});

	it('uses node cameras and lights when present', () => {
		const doc = createDemoDocument() as unknown as { nodes: unknown[]; animations: unknown[] };
		const scene = {
			...doc,
			nodes: [
				{ id: 'cam', type: 'core.camera', props: { position: [0, 2, 5], target: [1, 0, 0], fov: 35 } },
				{ id: 'key', type: 'core.light', props: { kind: 'point', intensity: 2, color: '#ffffff' } }
			],
			animations: []
		};
		const rt = createSceneRuntime(scene as never, { registry: REGISTRY });
		const frame = rt.evaluate(0);
		expect(frame.camera.position).toEqual([0, 2, 5]);
		expect(frame.camera.fov).toBe(35);
		expect(frame.lights).toHaveLength(1);
		expect(frame.lights[0]!.kind).toBe('point');
		expect(frame.items).toHaveLength(0);
	});

	it('supports parameter overrides and expressions', () => {
		const doc = createDemoDocument() as unknown as Record<string, unknown>;
		const scene = {
			...doc,
			parameters: [{ id: 'r', type: 'number', label: 'Radius', default: 0.5, min: 0, max: 2 }],
			nodes: [
				{ id: 'ball', type: 'primitive.sphere', props: { radius: { $expr: 'parameter.r * 2' } } }
			],
			animations: []
		};
		const rt = createSceneRuntime(scene as never, { registry: REGISTRY });
		expect(rt.evaluate(0).params.r).toBe(0.5);
		const custom = rt.evaluate(0, { r: 1 });
		expect(custom.params.r).toBe(1);
		expect(custom.items[0]!.geometry).toEqual({ kind: 'sphere', params: { radius: 2 } });
	});
});

describe('runtime text layout and save/load', () => {
	it('lays out node text through the text service', async () => {
		const fonts = await loadNodeFonts();
		const rt = createSceneRuntime(createDemoDocument(), { registry: REGISTRY, fonts });
		const en = rt.layoutText('title', 0)!;
		expect(en.layout).not.toBeNull();
		expect(en.layout!.lines.length).toBe(1);
		expect(en.layout!.missing).toEqual([]);
		expect(en.dir).toBe('ltr');

		const faRuntime = createSceneRuntime(
			{ ...createDemoDocument(), defaultLocale: 'fa' } as never,
			{ registry: REGISTRY, fonts }
		);
		const fa = faRuntime.layoutText('title', 0)!;
		expect(fa.text).toBe('بردارها روی صفحه');
		expect(fa.layout!.missing).toEqual([]);
		expect(fa.layout!.lines[0]!.dir).toBe('rtl');
	});

	it('saves and reloads the document with identical frames', async () => {
		const doc = createDemoDocument();
		const text = serializeDocument(doc);
		const loaded = loadDocument(JSON.parse(text), {
			registry: REGISTRY as never
		});
		expect(loaded.ok).toBe(true);
		const rt1 = createSceneRuntime(doc, { registry: REGISTRY });
		const rt2 = createSceneRuntime(loaded.document!, { registry: REGISTRY });
		for (const t of [0, 1, 2]) {
			const a = rt1.evaluate(t);
			const b = rt2.evaluate(t);
			expect(b.items.map((i) => i.key)).toEqual(a.items.map((i) => i.key));
			expect(b.items.map((i) => Array.from(i.world))).toEqual(a.items.map((i) => Array.from(i.world)));
			expect(b.items.map((i) => i.opacity)).toEqual(a.items.map((i) => i.opacity));
		}
	});

	it('uses the shared test registry helper for extra node types', () => {
		const extra = createSceneRegistry();
		expect(extra.listNodeTypes()).toContain('core.text');
		expect(extra.listNodeTypes()).toContain('math.vector');
	});
});

describe('review fixes (P2)', () => {
	it('lets expressions see animated values of other nodes', () => {
		const doc = createDemoDocument() as unknown as Record<string, unknown>;
		const scene = {
			...doc,
			nodes: [
				{ id: 'cube', type: 'primitive.box', props: { size: [1, 1, 1] } },
				{
					id: 'follower',
					type: 'primitive.sphere',
					props: { radius: 0.2 },
					transform: { position: { $expr: 'node["cube"].transform.position' } }
				}
			],
			animations: [
				{
					id: 'move',
					target: 'cube',
					kind: 'keys',
					property: 'transform.position',
					start: 0,
					duration: 1,
					keys: [
						{ at: 0, to: [0, 0, 0] },
						{ at: 1, to: [5, 0, 0] }
					]
				}
			]
		};
		const rt = createSceneRuntime(scene as never, { registry: REGISTRY });
		const mid = rt.evaluate(0.5);
		const cube = mid.items.find((item) => item.key === 'cube')!;
		const follower = mid.items.find((item) => item.key === 'follower')!;
		expect(cube.world[12]).toBeCloseTo(2.5, 4);
		expect(follower.world[12]).toBeCloseTo(2.5, 4);
	});

	it('reports missing glyphs and overflow as text diagnostics', async () => {
		const fonts = await loadNodeFonts();
		const doc = createDemoDocument() as unknown as Record<string, unknown>;
		const scene = {
			...doc,
			animations: [],
			nodes: [
				{
					id: 'missing',
					type: 'core.text',
					space: 'screen',
					props: { text: 'Hello 中', typography: { size: 24 } },
					material: { color: '#ffffff' }
				},
				{
					id: 'wide',
					type: 'core.text',
					space: 'screen',
					props: {
						text: 'Supercalifragilisticexpialidocious',
						typography: { size: 24, maxWidth: 40 }
					},
					material: { color: '#ffffff' }
				}
			]
		};
		const rt = createSceneRuntime(scene as never, { registry: REGISTRY, fonts });
		const issues = rt.textDiagnostics(0);
		const codes = issues.map((issue) => issue.code);
		expect(codes).toContain('TEXT_GLYPH_MISSING');
		expect(codes).toContain('TEXT_OVERFLOW');
		const missing = issues.find((issue) => issue.code === 'TEXT_GLYPH_MISSING')!;
		expect(missing.params?.char).toBe('中');
		expect(missing.nodeId).toBe('missing');
		expect(missing.path).toBe('nodes/0/props/text');
		const overflow = issues.find((issue) => issue.code === 'TEXT_OVERFLOW')!;
		expect(overflow.nodeId).toBe('wide');
		expect(overflow.path).toBe('nodes/1/props/text');
		expect(createSceneRuntime(scene as never, { registry: REGISTRY }).textDiagnostics(0)).toEqual(
			[]
		);
	});

	it('carries the real missing-glyph count in FrameState', async () => {
		const fonts = await loadNodeFonts();
		const doc = createDemoDocument() as unknown as Record<string, unknown>;
		const scene = {
			...doc,
			animations: [],
			nodes: [
				{
					id: 'label',
					type: 'core.text',
					props: { text: 'Hello 中', typography: { size: 0.5 } },
					material: { color: '#ffffff' }
				}
			]
		};
		const withFonts = createSceneRuntime(scene as never, { registry: REGISTRY, fonts });
		const frame = withFonts.evaluate(0);
		expect(frame.missingGlyphs).toBe(1);
		expect(frame.stats.missingGlyphs).toBe(1);
		const noFonts = createSceneRuntime(scene as never, { registry: REGISTRY }).evaluate(0);
		expect(noFonts.missingGlyphs).toBe(0);
		const demo = createSceneRuntime(createDemoDocument(), { registry: REGISTRY, fonts });
		expect(demo.evaluate(1).missingGlyphs).toBe(0);
		expect(demo.evaluate(1).stats.missingGlyphs).toBe(0);
	});

	it('reports more than one active camera', () => {
		const doc = createDemoDocument() as unknown as Record<string, unknown>;
		const scene = {
			...doc,
			animations: [],
			nodes: [
				{ id: 'cam-a', type: 'core.camera', props: {} },
				{ id: 'cam-b', type: 'core.camera', props: {} },
				{ id: 'cam-c', type: 'core.camera', props: { active: false } }
			]
		};
		const result = compileScene(scene as never, { registry: REGISTRY });
		expect(result.ok).toBe(false);
		const cameraIssues = result.issues.filter((issue) => issue.code === 'CAM_MULTIPLE_ACTIVE');
		expect(cameraIssues).toHaveLength(1);
		expect(cameraIssues[0]!.nodeId).toBe('cam-b');
		expect(cameraIssues[0]!.params).toEqual({ id: 'cam-b' });
	});
});
