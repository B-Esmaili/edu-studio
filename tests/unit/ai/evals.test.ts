// AI-006 tests: eval fixtures, assertions and scripted runner.

import { describe, expect, it } from 'vitest';
import {
	loadEvalFixtures,
	runEvalFixture,
	runEvals
} from '../../../src/lib/ai/evals/runner.ts';
import { checkAssertion } from '../../../src/lib/ai/evals/assertions.ts';
import { createBaseDocument } from '../../../src/lib/ai/evals/fixtureRegistry.ts';
import { createAppRegistry } from '../../../src/lib/modules/index.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import {
	buildControls,
	pointerControlFor,
	pointerTargetIds
} from '../../../src/lib/core/scene/interactions.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

describe('AI evals', () => {
	it('loads the 11 built-in fixtures', () => {
		const fixtures = loadEvalFixtures();
		expect(fixtures.map((fixture) => fixture.id)).toEqual([
			'en-sphere-arrow',
			'fa-sphere-arrow',
			'repair-injected-error',
			'en-math-unit-circle',
			'fa-math-curves',
			'en-vector-projection',
			'fa-vector-projection',
			'en-math-graph-matrix',
			'en-oscillator-interactive',
			'en-physics-pendulum',
			'fa-physics-waves'
		]);
		for (const fixture of fixtures) {
			expect(fixture.prompt.length).toBeGreaterThan(5);
			expect(fixture.assertions.length).toBeGreaterThan(0);
			expect(Array.isArray(fixture.script)).toBe(true);
		}
	});

	it('passes all scripted fixtures', async () => {
		const report = await runEvals();
		expect(report.total).toBe(11);
		expect(report.failed).toBe(0);
		expect(report.ok).toBe(true);
		expect(report.results.map((result) => result.fixtureId)).toEqual([
			'en-sphere-arrow',
			'fa-sphere-arrow',
			'repair-injected-error',
			'en-math-unit-circle',
			'fa-math-curves',
			'en-vector-projection',
			'fa-vector-projection',
			'en-math-graph-matrix',
			'en-oscillator-interactive',
			'en-physics-pendulum',
			'fa-physics-waves'
		]);
		for (const result of report.results) {
			expect(result.failures).toEqual([]);
			expect(result.result.stopReason).toBe('final');
		}
	});

	it('runs the English fixture with sphere, arrow and animation', async () => {
		const fixtures = loadEvalFixtures();
		const fixture = fixtures.find((item) => item.id === 'en-sphere-arrow')!;
		const result = await runEvalFixture(fixture);
		expect(result.ok).toBe(true);
		expect(result.result.revision).toBe(2);
		expect(result.result.text).toContain('sphere');
		expect(result.result.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		const types = result.result.document.nodes.map((node) => node.type);
		expect(types).toEqual(['primitive.sphere', 'primitive.arrow']);
	});

	it('runs the Persian fixture with localized text', async () => {
		const fixtures = loadEvalFixtures();
		const fixture = fixtures.find((item) => item.id === 'fa-sphere-arrow')!;
		const result = await runEvalFixture(fixture);
		expect(result.ok).toBe(true);
		expect(result.result.text).toContain('کره');
		expect(result.result.document.defaultLocale).toBe('fa');
		const caption = result.result.document.nodes.find((node) => node.id === 'caption');
		expect(JSON.stringify(caption?.props)).toContain('کره و بردار');
	});

	it('recovers from the injected patch error in the repair fixture', async () => {
		const fixtures = loadEvalFixtures();
		const fixture = fixtures.find((item) => item.id === 'repair-injected-error')!;
		const result = await runEvalFixture(fixture);
		expect(result.ok).toBe(true);
		expect(result.result.toolCalls).toEqual([
			{ name: 'apply_patch', ok: false },
			{ name: 'apply_patch', ok: true }
		]);
		expect(result.result.revision).toBe(2);
		expect(result.result.document.nodes.map((node) => node.id)).toEqual(['ball']);
	});

	it('runs the math fixtures against the real app registry', async () => {
		const registry = createAppRegistry();
		const modules = [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'math', range: '^0.1.0' }
		];
		const mathIds = [
			'en-math-unit-circle',
			'fa-math-curves',
			'en-vector-projection',
			'fa-vector-projection',
			'en-math-graph-matrix'
		];
		const fixtures = loadEvalFixtures().filter((fixture) => mathIds.includes(fixture.id));
		expect(fixtures).toHaveLength(5);
		for (const fixture of fixtures) {
			const document = {
				...createBaseDocument({ defaultLocale: fixture.locale }),
				modules
			} as unknown as SceneDocument;
			const result = await runEvalFixture(fixture, { registry, document });
			expect(result.failures).toEqual([]);
			const validation = validateDocument(result.result.document, { registry });
			expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		}
		const unitCircle = await runEvalFixture(fixtures.find((item) => item.id === 'en-math-unit-circle')!, {
			registry,
			document: {
				...createBaseDocument({ defaultLocale: 'en' }),
				modules
			} as unknown as SceneDocument
		});
		const circle = unitCircle.result.document.nodes.find((node) => node.id === 'circle');
		expect(circle?.type).toBe('math.unitCircle');
		expect(unitCircle.result.document.animations.map((item) => item.id)).toEqual(['angle-sweep']);
		const curves = await runEvalFixture(fixtures.find((item) => item.id === 'fa-math-curves')!, {
			registry,
			document: {
				...createBaseDocument({ defaultLocale: 'fa' }),
				modules
			} as unknown as SceneDocument
		});
		expect(curves.result.document.defaultLocale).toBe('fa');
		expect(curves.result.document.nodes.map((node) => node.type)).toEqual(
			expect.arrayContaining(['math.axes', 'math.polarCurve', 'math.vectorField', 'core.text'])
		);
	});

	it('runs the vector projection fixtures and keeps the bound projection', async () => {
		const registry = createAppRegistry();
		const modules = [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'math', range: '^0.1.0' }
		];
		const fixtures = loadEvalFixtures();
		const en = await runEvalFixture(fixtures.find((item) => item.id === 'en-vector-projection')!, {
			registry,
			document: {
				...createBaseDocument({ defaultLocale: 'en' }),
				modules
			} as unknown as SceneDocument
		});
		expect(en.failures).toEqual([]);
		const document = en.result.document;
		const projection = document.nodes.find((node) => node.id === 'proj');
		expect(projection?.type).toBe('math.projection');
		const props = projection?.props as Record<string, unknown>;
		expect(props.vector).toEqual({ $expr: 'node["vec-a"].props.end' });
		expect(props.onto).toEqual({ $expr: 'node["vec-b"].props.end' });
		expect(document.animations.map((animation) => animation.id)).toEqual(['proj-draw']);

		const rt = createSceneRuntime(document, { registry });
		const items = rt.evaluate(1).items;
		const projected = items.find((item) => item.key === 'proj/projected');
		const params = (projected?.geometry as { params?: Record<string, any> } | undefined)?.params ?? {};
		expect(params.to[0]).toBeCloseTo(76 / 17, 5);
		expect(params.to[1]).toBeCloseTo(19 / 17, 5);
		expect(items.some((item) => item.key === 'proj/drop')).toBe(true);
		expect(items.some((item) => item.key === 'proj/mark-a')).toBe(true);

		const fa = await runEvalFixture(fixtures.find((item) => item.id === 'fa-vector-projection')!, {
			registry,
			document: {
				...createBaseDocument({ defaultLocale: 'fa' }),
				modules
			} as unknown as SceneDocument
		});
		expect(fa.failures).toEqual([]);
		expect(fa.result.document.defaultLocale).toBe('fa');
		const faRt = createSceneRuntime(fa.result.document, { registry });
		const faTexts = faRt
			.evaluate(1, undefined, { contentLocale: 'fa' })
			.items.filter((item) => item.type === 'core.text');
		const label = faTexts.find((item) => item.text?.text === 'تصویر a روی b');
		expect(label?.text?.lang).toBe('fa');
		expect(label?.text?.dir).toBe('rtl');
	});

	it('runs the graph and matrix fixture with the real app registry', async () => {
		const registry = createAppRegistry();
		const fixture = loadEvalFixtures().find((item) => item.id === 'en-math-graph-matrix')!;
		const result = await runEvalFixture(fixture, {
			registry,
			document: {
				...createBaseDocument({ defaultLocale: 'en' }),
				modules: [
					{ id: 'core', range: '^1.0.0' },
					{ id: 'math', range: '^0.1.0' }
				]
			} as unknown as SceneDocument
		});
		expect(result.failures).toEqual([]);
		const validation = validateDocument(result.result.document, { registry });
		expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		const rt = createSceneRuntime(result.result.document, { registry });
		const keys = rt.evaluate(0.5).items.map((item) => item.key);
		expect(keys).toEqual(
			expect.arrayContaining([
				'graph/curve-0',
				'tangent/line',
				'tangent/point',
				'matrix/cell-0-0',
				'transform/basis-x',
				'transform/point-0'
			])
		);
	});

	it('runs the interactive oscillator fixture with parameters and interactions', async () => {
		const registry = createAppRegistry();
		const fixture = loadEvalFixtures().find((item) => item.id === 'en-oscillator-interactive')!;
		const result = await runEvalFixture(fixture, {
			registry,
			document: {
				...createBaseDocument({ defaultLocale: 'en' }),
				modules: [{ id: 'core', range: '^1.0.0' }]
			} as unknown as SceneDocument
		});
		expect(result.failures).toEqual([]);
		expect(result.result.text).toContain('interactive spring oscillator');
		const document = result.result.document;
		const validation = validateDocument(document, { registry });
		expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		expect(document.parameters.map((parameter) => `${parameter.id}:${parameter.type}`)).toEqual([
			'start:number',
			'damping:boolean'
		]);
		expect(buildControls(document).map((control) => `${control.kind}:${control.id}`)).toEqual([
			'slider:start',
			'toggle:damping',
			'button:reset-button'
		]);
		expect(pointerControlFor(document, 'ball')).toBe('drag');
		expect(pointerTargetIds(document)).toEqual(['ball']);

		// The simulation parses the $expr bindings and moves the ball along x.
		const rt = createSceneRuntime(document, { registry });
		const ballX = (frame: ReturnType<typeof rt.evaluate>) =>
			frame.items.find((item) => item.key === 'ball')!.world[12];
		expect(ballX(rt.evaluate(0))).toBeCloseTo(1, 5);
		expect(ballX(rt.evaluate(1))).toBeCloseTo(Math.cos(2), 1);
		// A document parameter override drives x0 and invalidates the cache.
		expect(ballX(rt.evaluate(1, { start: 0 }))).toBeCloseTo(0, 5);
		// Damping drains energy at late time.
		const damped = rt.evaluate(2, { damping: true });
		const undamped = rt.evaluate(2);
		expect(damped.sim.osc!.outputs.energy as number).toBeLessThan(
			undamped.sim.osc!.outputs.energy as number
		);

		// The default fixture-registry path also validates and compiles it.
		const defaults = await runEvalFixture(fixture);
		expect(defaults.failures).toEqual([]);
	});

	it('runs the physics fixtures against the real app registry', async () => {
		const registry = createAppRegistry();
		const modules = [
			{ id: 'core', range: '^1.0.0' },
			{ id: 'physics', range: '^0.1.0' }
		];
		const fixtures = loadEvalFixtures().filter((fixture) =>
			['en-physics-pendulum', 'fa-physics-waves'].includes(fixture.id)
		);
		expect(fixtures).toHaveLength(2);
		for (const fixture of fixtures) {
			const document = {
				...createBaseDocument({ defaultLocale: fixture.locale }),
				modules
			} as unknown as SceneDocument;
			const result = await runEvalFixture(fixture, { registry, document });
			expect(result.failures).toEqual([]);
			const validation = validateDocument(result.result.document, { registry });
			expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		}

		const pendulum = await runEvalFixture(
			fixtures.find((item) => item.id === 'en-physics-pendulum')!,
			{
				registry,
				document: {
					...createBaseDocument({ defaultLocale: 'en' }),
					modules
				} as unknown as SceneDocument
			}
		);
		const rt = createSceneRuntime(pendulum.result.document, { registry });
		const bobAt0 = rt.evaluate(0).items.find((item) => item.key === 'pendulum-view/bob')!;
		const bobAt1 = rt.evaluate(1).items.find((item) => item.key === 'pendulum-view/bob')!;
		expect(bobAt0.world[12]).toBeCloseTo(2 * Math.sin(0.9), 5);
		expect(bobAt1.world[12]).not.toBeCloseTo(bobAt0.world[12], 3);
		expect(rt.evaluate(0).sim.pendulum!.outputs.theta as number).toBeCloseTo(0.9, 6);
		// The fixture registry path gives the same pendulum motion.
		const defaults = await runEvalFixture(fixtures.find((item) => item.id === 'en-physics-pendulum')!);
		expect(defaults.failures).toEqual([]);

		const waves = await runEvalFixture(fixtures.find((item) => item.id === 'fa-physics-waves')!, {
			registry,
			document: {
				...createBaseDocument({ defaultLocale: 'fa' }),
				modules
			} as unknown as SceneDocument
		});
		expect(waves.result.document.defaultLocale).toBe('fa');
		const waveRt = createSceneRuntime(waves.result.document, { registry });
		const faTexts = waveRt
			.evaluate(1, undefined, { contentLocale: 'fa' })
			.items.filter((item) => item.type === 'core.text');
		const caption = faTexts.find((item) => item.text?.text === 'موج عبوری با دامنه فزاینده.');
		expect(caption?.text?.lang).toBe('fa');
		expect(caption?.text?.dir).toBe('rtl');
	});

	it('reports failed assertions with clear messages', async () => {
		const fixtures = loadEvalFixtures();
		const fixture = fixtures.find((item) => item.id === 'en-sphere-arrow')!;
		const result = await runEvalFixture(fixture);
		const failures = checkAssertion(
			{ type: 'nodeCount', nodeType: 'primitive.arrow', min: 2 },
			{ result: result.result }
		);
		expect(failures).toEqual(['expected at least 2 primitive.arrow node(s), got 1']);
		const missingTool = checkAssertion(
			{ type: 'toolUsed', name: 'render_preview' },
			{ result: result.result }
		);
		expect(missingTool.length).toBe(1);
		const stop = checkAssertion({ type: 'stopReason', value: 'budget' }, { result: result.result });
		expect(stop).toEqual(['expected stopReason budget, got final']);
		const missingParameter = checkAssertion(
			{ type: 'hasParameter', id: 'start', parameterType: 'number' },
			{ result: result.result }
		);
		expect(missingParameter).toEqual(['expected parameter start']);
		const missingSimulation = checkAssertion(
			{ type: 'hasSimulation', id: 'osc', simulationType: 'core.oscillator' },
			{ result: result.result }
		);
		expect(missingSimulation).toEqual(['expected simulation osc']);
		const missingInteraction = checkAssertion(
			{ type: 'hasInteraction', id: 'drag-ball', control: 'drag' },
			{ result: result.result }
		);
		expect(missingInteraction).toEqual(['expected interaction drag-ball']);
	});
});
