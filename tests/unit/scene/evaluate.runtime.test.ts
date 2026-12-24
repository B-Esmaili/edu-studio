// IR-006 evaluate and runtime tests: FrameState output, parameter overrides,
// derived node expansion, camera/light/text resolution, evaluator-backed nodes,
// simulation bindings, runtime.evaluate, and runtime.layoutText.

import { beforeAll, describe, expect, it } from 'vitest';
import { evaluateFrame } from '../../../src/lib/core/scene/evaluate.ts';
import {
	createSceneRuntime,
	type SceneRuntime
} from '../../../src/lib/core/scene/runtime.ts';
import { createFontProvider, type FontProvider } from '../../../src/lib/core/text/index.ts';
import { loadTestFonts } from '../text/helpers.ts';
import { fixture, makeDoc, widgetModule } from './helpers.ts';
import { createCoreRegistry, ENGINE_VERSION } from '../../../src/lib/modules/core/registry.ts';
import { createRegistry } from '../../../src/lib/core/module/registry.ts';
import type { DomainModule, NodeTypeDef, SimulationTypeDef } from '../../../src/lib/core/module/sdk.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

const REGISTRY = createCoreRegistry();
let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

function makeEnv(overrides: Partial<Parameters<typeof createSceneRuntime>[1]> = {}): Parameters<typeof createSceneRuntime>[1] {
	return {
		fonts,
		registry: REGISTRY,
		...overrides
	};
}

function runtime(doc: Parameters<typeof createSceneRuntime>[0], env?: Partial<Parameters<typeof createSceneRuntime>[1]>): SceneRuntime {
	return createSceneRuntime(doc, makeEnv(env));
}

describe('evaluateFrame (IR-006)', () => {
	it('returns a complete FrameState for the Phase 1 fixture', () => {
		const doc = fixture();
		const rt = runtime(doc);
		const frame = rt.evaluate(0);

		expect(frame.time).toBe(0);
		expect(frame.width).toBe(1280);
		expect(frame.height).toBe(720);
		expect(frame.background).toBe('#0f172a');
		expect(frame.params).toEqual({});
		expect(frame.camera).toEqual({
			projection: 'perspective',
			position: [0, 4, 10],
			target: [0, 0, 0],
			up: [0, 1, 0],
			fov: 45,
			near: 0.1,
			far: 1000,
			zoom: 1
		});
		expect(frame.lights).toEqual([
			{ key: 'default/ambient', lightType: 'ambient', color: '#ffffff', intensity: 1 },
			{
				key: 'default/directional',
				lightType: 'directional',
				color: '#ffffff',
				intensity: 1,
				position: [4, 6, 8],
				target: [0, 0, 0]
			}
		]);
		// The fixture carries text and expanded primitives, so stats reflect real output.
		expect(frame.stats.items).toBeGreaterThan(0);
		expect(frame.stats.glyphs).toBeGreaterThan(0);
		expect(frame.stats.instances).toBe(0);
		expect(frame.sim).toEqual({});

		// The fixture has expanded sphere/arrow meshes and four screen text items.
		const meshItems = frame.items.filter((item) => item.geometry !== undefined);
		expect(meshItems).toHaveLength(2);
		const sphereItem = meshItems.find((item) => item.nodeId === 'sphere-a/shape');
		const arrowItem = meshItems.find((item) => item.nodeId === 'arrow-a/shape');
		expect(sphereItem).toBeDefined();
		expect(arrowItem).toBeDefined();
		expect(sphereItem!.material?.color).toBe('#93c5fd');
		expect(arrowItem!.material?.color).toBe('#f59e0b');
		expect(sphereItem!.world).toBeDefined();
		expect(arrowItem!.world).toBeDefined();

		const textItems = frame.items.filter((item) => item.text !== undefined);
		expect(textItems).toHaveLength(4);
		const textNodeIds = textItems.map((item) => item.nodeId).sort();
		expect(textNodeIds).toEqual(['label-en', 'label-fa', 'title-en', 'title-fa']);
		expect(textItems.some((item) => item.nodeId === 'title-fa' && item.space === 'screen')).toBe(true);
	});

	it('uses the authored camera and light when present', () => {
		const doc = makeDoc([
			{
				id: 'scene',
				type: 'core.group',
				children: [
					{
						id: 'cam',
						type: 'core.camera',
						props: {
							projection: 'orthographic',
							position: [2, 3, 5],
							target: [1, 0, 0],
							up: [0, 0, 1],
							fov: 30,
							near: 0.5,
							far: 200,
							zoom: 2
						}
					},
					{
						id: 'light',
						type: 'core.light',
						props: { lightType: 'directional', color: '#ff8800', intensity: 0.5, position: [1, 2, 3] }
					}
				]
			}
		]);

		const result = compileResult(doc);
		expect(result.ok).toBe(true);
		const frame = evaluateFrame(result.compiled!, 1.5);

		expect(frame.camera).toEqual({
			projection: 'orthographic',
			position: [2, 3, 5],
			target: [1, 0, 0],
			up: [0, 0, 1],
			fov: 30,
			near: 0.5,
			far: 200,
			zoom: 2
		});
		expect(frame.lights).toEqual([
			{
				key: 'light',
				nodeId: 'light',
				lightType: 'directional',
				color: '#ff8800',
				intensity: 0.5,
				position: [1, 2, 3]
			}
		]);
	});

	it('applies parameter overrides to expression bindings', () => {
		const doc = makeDoc(
			[
				{
					id: 'scene',
					type: 'core.group',
					children: [
						{
							id: 'box',
							type: 'primitive.box',
							props: { size: { x: [{ $expr: 'parameter.w' }], y: 1, z: 1 } }
						}
					]
				}
			],
			{ parameters: [{ id: 'w', label: 'W', type: 'number', default: 1 }] }
		);

		const rt = runtime(doc);
		expect(rt).toBeDefined();

		const withParam = rt.evaluate(0, { params: { w: 3 } });
		const withoutParam = rt.evaluate(0);

		const withItem = withParam.items.find((item) => item.nodeId === 'box/shape');
		const withoutItem = withoutParam.items.find((item) => item.nodeId === 'box/shape');
		expect(withItem).toBeDefined();
		expect(withoutItem).toBeDefined();

		const withScale = worldScale(withItem!.world!);
		const withoutScale = worldScale(withoutItem!.world!);
		expect(withScale).toEqual([3, 3, 3]);
		expect(withoutScale).toEqual([1, 1, 1]);
	});

	it('evaluates derived nodes in the owner transform space', () => {
		const doc = makeDoc([
			{
				id: 'scene',
				type: 'core.group',
				transform: { position: [1, 2, 3] },
				children: [
					{
						id: 'child',
						type: 'core.text',
						space: 'world',
						props: {
							text: 'inside',
							typography: { size: 24, weight: 400 }
						}
					}
				]
			}
		]);

		const result = compileResult(doc);
		expect(result.ok).toBe(true);
		const frame = evaluateFrame(result.compiled!, 0);
		const item = frame.items.find((item) => item.nodeId === 'child' && item.text !== undefined);
		expect(item).toBeDefined();
		expect(item!.space).toBe('world');
		expect(item!.world).toEqual([
			1, 0, 0, 0,
			0, 1, 0, 0,
			0, 0, 1, 0,
			1, 2, 3, 1
		]);
	});

	it('evaluates an evaluator-backed node type every frame', () => {
		const doc = makeDoc(
			[
				{
					id: 'scene',
					type: 'core.group',
					children: [
						{
							id: 'pair',
							type: 'widget.pair',
							props: { count: 3 }
						}
					]
				}
			],
			{ modules: [{ id: 'widget', range: '^0.1.0' }] }
		);

		const env = makeEnv({ registry: createTestRegistry() });
		const rt = runtime(doc, env);
		const frame = rt.evaluate(0);

		const evaluatorItems = frame.items.filter((item) => item.nodeId === 'pair');
		expect(evaluatorItems).toHaveLength(3);
		expect(evaluatorItems[0]!.key).toBe('pair/dot-0');
		expect(evaluatorItems[1]!.key).toBe('pair/dot-1');
		expect(evaluatorItems[2]!.key).toBe('pair/dot-2');
		expect(evaluatorItems.every((item) => item.material?.color === '#00ff00')).toBe(true);
		expect(evaluatorItems[0]!.world).toEqual([
			1, 0, 0, 0,
			0, 1, 0, 0,
			0, 0, 1, 0,
			0, 0, 0, 1
		]);
		expect(evaluatorItems[1]!.world).toEqual([
			1, 0, 0, 0,
			0, 1, 0, 0,
			0, 0, 1, 0,
			1, 0, 0, 1
		]);
		expect(evaluatorItems[2]!.world).toEqual([
			1, 0, 0, 0,
			0, 1, 0, 0,
			0, 0, 1, 0,
			2, 0, 0, 1
		]);
	});

	it('forwards simulation outputs through $sim bindings', () => {
		const widgetSim = widgetModule.simulations[0]!;
		const doc = makeDoc(
			[
				{
					id: 'scene',
					type: 'core.group',
					children: [
						{
							id: 'osc',
							type: 'widget.osc',
							props: { amplitude: 2 }
						},
						{
							id: 'box',
							type: 'primitive.box',
							props: {
								size: { x: [{ $sim: { sim: 'widget.osc', path: 'value' } }], y: 1, z: 1 }
							}
						}
					]
				}
			],
			{
				modules: [{ id: 'widget', range: '^0.1.0' }]
			}
		);

		const env = makeEnv({ registry: createTestRegistry({ simulations: [widgetSim] }) });

		const rt = runtime(doc, env);
		const frame = rt.evaluate(0.1);

		const item = frame.items.find((item) => item.nodeId === 'box/shape');
		expect(item).toBeDefined();
		expect(worldScale(item!.world!)).toEqual([0.1, 0.1, 0.1]);
	});

	it('is deterministic for the same runtime, time and params', () => {
		const doc = fixture();
		const rt = runtime(doc);
		const first = rt.evaluate(0);
		const second = rt.evaluate(0);
		expect(first).toEqual(second);
		expect(rt.evaluate(1)).toEqual(rt.evaluate(1));
	});

	it('keeps item order stable across evaluations', () => {
		const doc = fixture();
		const rt = runtime(doc);
		const frame = rt.evaluate(0);
		const keys = frame.items.map((item) => item.key);
		expect(keys).toEqual([...new Set(keys)]);
	});
});

describe('SceneRuntime (IR-006)', () => {
	it('builds a runtime from the Phase 1 fixture', () => {
		const rt = runtime(fixture());
		expect(rt.document).toBeDefined();
		expect(rt.compiled).toBeDefined();
		expect(rt.revision).toBe(1);
		expect(rt.duration).toBe(0);
		expect(rt.evaluate(0).stats.items).toBeGreaterThan(0);
	});

	it('returns the same FrameState from evaluate and runtime.evaluate', () => {
		const doc = fixture();
		const rt = runtime(doc);
		const fromRuntime = rt.evaluate(0);
		const fromEvaluate = evaluateFrame(rt.compiled, 0);
		expect(fromRuntime).toEqual(fromEvaluate);
	});

	it('returns simulation snapshots once the simulation runtime lands', () => {
		const rt = runtime(fixture());
		expect(rt.inspectSimulations(0)).toEqual([]);
		expect(rt.inspectSimulations(1.5)).toEqual([]);
	});

	it('exposes compiled text through runtime.layoutText', () => {
		const rt = runtime(fixture());
		const titleEn = rt.layoutText('title-en', 0);
		expect(titleEn.nodeId).toBe('title-en');
		expect(titleEn.fontId).toBe('vazirmatn');
		expect(titleEn.weight).toBe(500);
		expect(titleEn.size).toBe(42);
		expect(titleEn.lang).toBe('en');
		expect(titleEn.dir).toBe('auto');
		expect(titleEn.align).toBe('start');
		expect(titleEn.color).toBe('#e2e8f0');
		expect(titleEn.opacity).toBe(1);
		expect(titleEn.layout.lines).toHaveLength(1);

		const titleFa = rt.layoutText('title-fa', 0);
		expect(titleFa.nodeId).toBe('title-fa');
		expect(titleFa.lang).toBe('fa');
		expect(titleFa.layout.lines[0]!.dir).toBe('rtl');
	});

	it('throws for a node without text layout', () => {
		const rt = runtime(fixture());
		expect(() => rt.layoutText('sphere-a', 0)).toThrow(/has no text layout/);
	});

	it('throws SceneCompileError for a document that does not compile', () => {
			const bad = makeDoc([{ id: 'bad', type: 'core.empty', props: { unknown: 1 } }]);
			expect(() => runtime(bad)).toThrow(/Scene compile failed/);
		});
});

function compileResult(doc: Parameters<typeof createSceneRuntime>[0]): { ok: true; compiled: ReturnType<typeof createSceneRuntime>['compiled'] } {
	const rt = runtime(doc);
	return { ok: true, compiled: rt.compiled };
}

function createTestRegistry(extra: { nodes?: NodeTypeDef[]; simulations?: SimulationTypeDef[] } = {}): Parameters<typeof createSceneRuntime>[1]['registry'] {
	const domain: DomainModule = {
		manifest: widgetModule.manifest,
		nodes: [...(widgetModule.nodes ?? []), ...(extra.nodes ?? [])],
		simulations: [...(widgetModule.simulations ?? []), ...(extra.simulations ?? [])]
	};
	return createRegistry([domain], {
		engineVersion: ENGINE_VERSION,
		irVersion: 1
	});
}

function worldScale(world: readonly number[]): [number, number, number] {
	return [world[10], world[11], world[12]] as [number, number, number];
}
