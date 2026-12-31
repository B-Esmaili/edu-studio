// Phase 9 tests (INTERACT-001..005): parameters and overrides, control models,
// interaction session and actions, drag planes, runtime hidden nodes and
// simulation reset, hidden-node evaluation, and the core.oscillator simulation.

import { describe, expect, it } from 'vitest';
import {
	createCoreRegistry,
	coreModule,
	createDemoDocument,
	createOscillatorDemoDocument
} from '../../../src/lib/modules/core/index.ts';
import { advancePlayback, createPlaybackState } from '../../../src/lib/core/animation/playback.ts';
import { createRegistry } from '../../../src/lib/core/module/registry.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import {
	dragParameterValue,
	sanitizeParameterOverrides,
	sanitizeParameterValue,
	snapParameterNumber
} from '../../../src/lib/core/scene/parameters.ts';
import {
	applyInteractionAction,
	applyInteractionActions,
	buildControls,
	createInteractionSession,
	dragSessionParameter,
	findPointerInteraction,
	pointerControlFor,
	pointerInteractions,
	pointerTargetIds,
	sessionParameters,
	setSessionParameter,
	toggleSessionVisibility
} from '../../../src/lib/core/scene/interactions.ts';
import {
	dragPlaneDelta,
	planeAxis,
	planeNormal,
	rayPlaneIntersection,
	scalarDragDelta
} from '../../../src/lib/core/scene/picking.ts';
import type { InteractionSpec, ParameterDef, SceneDocument } from '../../../src/lib/core/ir/types.ts';
import type { SimSnapshot } from '../../../src/lib/core/scene/frame.ts';

const REGISTRY = createCoreRegistry();

const heightParam: ParameterDef = {
	id: 'h',
	type: 'number',
	label: { localized: { en: { text: 'Height' }, fa: { text: 'ارتفاع' } } },
	default: 1,
	min: 0,
	max: 4,
	step: 0.5
};
const onParam: ParameterDef = {
	id: 'on',
	type: 'boolean',
	label: 'Visible',
	default: true
};
const modeParam: ParameterDef = {
	id: 'mode',
	type: 'enum',
	label: 'Mode',
	default: 'a',
	options: [
		{ value: 'a', label: 'A' },
		{ value: 'b', label: 'B' }
	]
};
const pointParam: ParameterDef = {
	id: 'pt',
	type: 'vec3',
	label: 'Point',
	default: [0, 0, 0]
};
const colorParam: ParameterDef = {
	id: 'tint',
	type: 'color',
	label: 'Tint',
	default: '#112233'
};

function phase9Document(overrides: Partial<SceneDocument> = {}): SceneDocument {
	return {
		...createDemoDocument(),
		parameters: [heightParam, onParam, modeParam, pointParam, colorParam],
		nodes: [
			{
				id: 'ball',
				type: 'primitive.sphere',
				props: { radius: { $expr: 'parameter.h' } },
				transform: { position: { $expr: 'vec(0, parameter.h, 0)' } }
			},
			{
				id: 'box',
				type: 'primitive.box',
				props: { size: [0.4, 0.4, 0.4] },
				transform: { position: [2, 0, 0] }
			}
		],
		simulations: [],
		animations: [],
		interactions: [
			{
				id: 'height-slider',
				control: 'slider',
				parameter: 'h',
				label: { localized: { en: { text: 'Ball height' }, fa: { text: 'بلندی توپ' } } }
			},
			{ id: 'visibility-toggle', control: 'toggle', parameter: 'on' },
			{ id: 'mode-select', control: 'select', parameter: 'mode' },
			{ id: 'drag-ball', control: 'drag', target: 'ball', parameter: 'h', plane: 'xy' },
			{
				id: 'hide-box',
				control: 'button',
				label: 'Toggle box',
				actions: [{ action: 'toggleVisibility', node: 'box' }]
			},
			{
				id: 'reset',
				control: 'button',
				label: 'Reset',
				actions: [{ action: 'resetSimulation' }]
			}
		],
		...overrides
	} as unknown as SceneDocument;
}

describe('parameter helpers (INTERACT-001)', () => {
	it('clamps numbers, snaps steps and rejects wrong types', () => {
		expect(sanitizeParameterValue(heightParam, 9)).toBe(4);
		expect(sanitizeParameterValue(heightParam, -2)).toBe(0);
		expect(sanitizeParameterValue(heightParam, Number.NaN)).toBe(1);
		expect(sanitizeParameterValue(heightParam, 'x')).toBe(1);
		expect(sanitizeParameterValue(onParam, false)).toBe(false);
		expect(sanitizeParameterValue(onParam, 'no')).toBe(true);
		expect(sanitizeParameterValue(modeParam, 'b')).toBe('b');
		expect(sanitizeParameterValue(modeParam, 'zzz')).toBe('a');
		expect(sanitizeParameterValue(pointParam, [1, 2, 3])).toEqual([1, 2, 3]);
		expect(sanitizeParameterValue(pointParam, [1, 2])).toEqual([0, 0, 0]);
		expect(sanitizeParameterValue(colorParam, '#aabbcc')).toBe('#aabbcc');
		expect(sanitizeParameterValue(colorParam, 'red')).toBe('#112233');
		expect(snapParameterNumber(heightParam, 1.26)).toBe(1.5);
		expect(snapParameterNumber(heightParam, 1.24)).toBe(1);
		expect(snapParameterNumber(heightParam, 10)).toBe(4);
	});

	it('drops unknown override keys and clamps known values', () => {
		const params = [heightParam, onParam, modeParam, pointParam, colorParam];
		expect(
			sanitizeParameterOverrides(params, {
				h: 99,
				on: false,
				mode: 'b',
				pt: [1, 2, 3],
				tint: '#aabbcc',
				extra: 5
			})
		).toEqual({ h: 4, on: false, mode: 'b', pt: [1, 2, 3], tint: '#aabbcc' });
	});

	it('applies clamped overrides in runtime evaluation and expressions', () => {
		const document = phase9Document();
		const rt = createSceneRuntime(document, { registry: REGISTRY });
		const base = rt.evaluate(0);
		expect(base.params.h).toBe(1);
		expect(base.items.find((item) => item.key === 'ball')!.geometry).toMatchObject({
			params: { radius: 1 }
		});
		const high = rt.evaluate(0, { h: 3.5 });
		expect(high.params.h).toBe(3.5);
		expect(high.items.find((item) => item.key === 'ball')!.geometry).toMatchObject({
			params: { radius: 3.5 }
		});
		expect(high.items.find((item) => item.key === 'ball')!.world[13]).toBeCloseTo(3.5, 5);
		const clamped = rt.evaluate(0, { h: 50 });
		expect(clamped.params.h).toBe(4);
		expect(rt.evaluate(0, { on: 'bad' }).params.on).toBe(true);
	});

	it('computes drag parameter deltas with step snapping and vec3 addition', () => {
		expect(dragParameterValue(heightParam, 1, [0.7, 0, 0])).toBe(1.5);
		expect(dragParameterValue(heightParam, 1, [10, 0, 0])).toBe(4);
		expect(dragParameterValue(pointParam, [1, 2, 3], [0.5, -1, 2])).toEqual([1.5, 1, 5]);
		expect(dragParameterValue(modeParam, 'a', [1, 0, 0])).toBe('a');
	});
});

describe('control models and validation (INTERACT-002)', () => {
	it('builds controls from parameters and interactions', () => {
		const controls = buildControls(phase9Document());
		expect(controls.map((control) => `${control.kind}:${control.id}`)).toEqual([
			'slider:h',
			'toggle:on',
			'select:mode',
			'vec3:pt',
			'color:tint',
			'button:hide-box',
			'button:reset'
		]);
		const slider = controls[0]!;
		expect(slider.label).toEqual({
			localized: { en: { text: 'Ball height' }, fa: { text: 'بلندی توپ' } }
		});
		expect(slider.parameter).toBe(heightParam);
		expect(slider.interaction?.id).toBe('height-slider');
		expect([slider.min, slider.max, slider.step]).toEqual([0, 4, 0.5]);
		expect(controls[1]!.label).toEqual(onParam.label);
	});

	it('uses a number control for a number parameter without min and max', () => {
		const controls = buildControls({
			parameters: [{ id: 'free', type: 'number', label: 'Free', default: 1 }],
			interactions: []
		});
		expect(controls).toHaveLength(1);
		expect(controls[0]!.kind).toBe('number');
	});

	it('finds pointer interactions and target ids', () => {
		const document = phase9Document();
		expect(findPointerInteraction(document, 'ball')?.id).toBe('drag-ball');
		expect(findPointerInteraction(document, 'box')).toBeUndefined();
		expect(pointerTargetIds(document)).toEqual(['ball']);
	});

	it('validates control parameter types and required targets', () => {
		const document = phase9Document({
			interactions: [
				{ id: 'bad-toggle', control: 'toggle', parameter: 'h' },
				{ id: 'missing-param', control: 'slider' },
				{ id: 'bad-drag', control: 'drag', target: 'ball', parameter: 'on' },
				{ id: 'no-target', control: 'click' }
			] as InteractionSpec[]
		});
		const result = validateDocument(document, { registry: REGISTRY });
		const typeIssues = result.issues.filter((issue) => issue.code === 'INT_PARAM_TYPE');
		expect(typeIssues).toHaveLength(3);
		expect(typeIssues[0]?.params).toMatchObject({
			id: 'bad-toggle',
			control: 'toggle',
			name: 'h',
			type: 'boolean',
			actual: 'number'
		});
		expect(typeIssues[1]?.params).toMatchObject({ name: '(missing)', actual: 'none' });
		expect(typeIssues[2]?.params).toMatchObject({
			id: 'bad-drag',
			type: 'number or vec3',
			actual: 'boolean'
		});
		expect(result.issues.some((issue) => issue.code === 'INT_TARGET_MISSING')).toBe(true);
		// The valid document has no errors.
		const ok = validateDocument(phase9Document(), { registry: REGISTRY });
		expect(ok.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
	});
});

describe('interaction session and actions (INTERACT-003)', () => {
	it('sanitizes setParameter actions and ignores unknown parameters', () => {
		const document = phase9Document();
		const session = createInteractionSession();
		const next = applyInteractionAction(document, session, {
			action: 'setParameter',
			parameter: 'h',
			value: 10
		});
		expect(next.state.overrides).toEqual({ h: 4 });
		expect(session.overrides).toEqual({});
		const unknown = applyInteractionAction(document, next.state, {
			action: 'setParameter',
			parameter: 'nope',
			value: 1
		});
		expect(unknown.state).toBe(next.state);
	});

	it('toggles visibility and hides items in runtime evaluation', () => {
		const document = phase9Document();
		const session = toggleSessionVisibility(createInteractionSession(), 'box');
		expect(session.hiddenNodes).toEqual(['box']);
		const rt = createSceneRuntime(document, { registry: REGISTRY });
		const frame = rt.evaluate(0, undefined, { hidden: session.hiddenNodes });
		expect(frame.items.find((item) => item.key === 'ball')!.visible).toBe(true);
		expect(frame.items.find((item) => item.key === 'box')!.visible).toBe(false);
		const toggledBack = toggleSessionVisibility(session, 'box');
		expect(toggledBack.hiddenNodes).toEqual([]);
	});

	it('returns effects for play, pause, reset and seek actions', () => {
		const document = phase9Document();
		const session = createInteractionSession();
		const actions = [
			{ action: 'play' as const },
			{ action: 'pause' as const },
			{ action: 'resetSimulation' as const, sim: 'osc' },
			{ action: 'seek' as const, time: 2.5 }
		];
		const result = applyInteractionActions(document, session, actions);
		expect(result.state).toBe(session);
		expect(result.effects).toEqual([
			{ kind: 'play' },
			{ kind: 'pause' },
			{ kind: 'resetSimulation', sim: 'osc' },
			{ kind: 'seek', time: 2.5 }
		]);
	});

	it('evaluates seek expressions from the current parameters', () => {
		const document = phase9Document();
		const session = setSessionParameter(document, createInteractionSession(), 'h', 2);
		const seek = applyInteractionAction(
			document,
			session,
			{ action: 'seek', time: { $expr: 'parameter.h * 2' } },
			{ duration: 3 }
		);
		expect(seek.effect).toEqual({ kind: 'seek', time: 3 });
		const bad = applyInteractionAction(
			document,
			session,
			{ action: 'seek', time: { $expr: 'parameter.unknown' } },
			{ duration: 3 }
		);
		expect(bad.effect).toEqual({ kind: 'seek', time: 0 });
	});

	it('produces full sanitized parameters and drags session parameters', () => {
		const document = phase9Document();
		const session = setSessionParameter(document, createInteractionSession(), 'h', 2);
		expect(sessionParameters(document, session)).toMatchObject({
			h: 2,
			on: true,
			mode: 'a',
			pt: [0, 0, 0],
			tint: '#112233'
		});
		const dragged = dragSessionParameter(document, session, 'h', [1.25, 0, 0]);
		expect(dragged.overrides.h).toBe(3.5);
		const unknown = dragSessionParameter(document, session, 'nope', [1, 0, 0]);
		expect(unknown).toBe(session);
	});
});

describe('ray and drag-plane helpers (INTERACT-003)', () => {
	it('intersects rays with drag planes and rejects misses', () => {
		expect(rayPlaneIntersection([0, 0, 5], [0, 0, -1], 'xy', [0, 0, 0])).toEqual([0, 0, 0]);
		expect(rayPlaneIntersection([1, 2, 5], [0, -1, -1], 'xz', [0, 0, 0])).toEqual([1, 0, 3]);
		expect(rayPlaneIntersection([0, 0, 1], [0, 0, -1], 'xy', [0, 0, 5])).toBeNull();
		expect(rayPlaneIntersection([0, 0, 1], [0, 0, -1], 'yz', [0, 0, 0])).toBeNull();
		expect(rayPlaneIntersection([0, 0, 1], [0, 1, 0], 'xy', [0, 0, 0])).toBeNull();
	});

	it('projects drag deltas onto the scalar axis and returns plane normals', () => {
		expect(planeNormal('xy')).toEqual([0, 0, 1]);
		expect(planeNormal('xz')).toEqual([0, 1, 0]);
		expect(planeNormal('yz')).toEqual([1, 0, 0]);
		expect(planeAxis('xy')).toBe(0);
		expect(planeAxis('xz')).toBe(0);
		expect(planeAxis('yz')).toBe(1);
		expect(dragPlaneDelta([1, 2, 0], [3, 1, 0])).toEqual([2, -1, 0]);
		expect(scalarDragDelta('xy', [2, -1, 0])).toEqual([2, 0, 0]);
		expect(scalarDragDelta('yz', [2, -1, 0])).toEqual([-1, 0, 0]);
	});
});

describe('core oscillator simulation (INTERACT-004/005)', () => {
	function simScene() {
		const base = createDemoDocument();
		return {
			...base,
			nodes: [
				{
					id: 'ball',
					type: 'primitive.sphere',
					props: { radius: 0.2 },
					transform: { position: { $sim: { sim: 'osc', path: 'position' } } }
				}
			],
			simulations: [
				{
					id: 'osc',
					type: 'core.oscillator',
					params: { k: 4, mass: 1, damping: 0, x0: 1, v0: 0 },
					dt: 1 / 60,
					checkpointEvery: 5,
					maxSteps: 600
				}
			],
			animations: [],
			interactions: []
		} as unknown as SceneDocument;
	}

	it('registers core.oscillator with docs and outputs', () => {
		const registry = createRegistry([coreModule()], { engineVersion: '0.0.1', irVersion: 1 });
		expect(registry.listSimulationTypes()).toEqual(['core.oscillator']);
		const def = registry.getSimulationType('core.oscillator')!;
		expect(def.defaultDt).toBe(1 / 120);
		expect(def.outputs.map((output) => output.path)).toEqual(['x', 'v', 't', 'position', 'energy']);
		const detail = registry.describe('core.oscillator');
		expect(detail?.kind).toBe('simulation');
		expect(detail?.docs).toContain('# core.oscillator');
		const entry = registry.capabilityDescriptor().kinds.simulation.find((item) => item.id === 'core.oscillator');
		expect(entry).toMatchObject({ title: 'Spring oscillator' });
	});

	it('steps the oscillator deterministically and binds outputs', () => {
		const document = simScene();
		const validation = validateDocument(document, { registry: REGISTRY });
		expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		const compiled = compileScene(document, { registry: REGISTRY });
		expect(compiled.ok).toBe(true);
		const rt = createSceneRuntime(document, { registry: REGISTRY });
		const start = rt.evaluate(0);
		const snap0 = start.sim.osc as SimSnapshot;
		expect(snap0.step).toBe(0);
		expect(snap0.outputs.x).toBe(1);
		expect(snap0.outputs.v).toBe(0);
		expect(snap0.outputs.position).toEqual([1, 0, 0]);
		expect(snap0.outputs.energy).toBeCloseTo(2, 6);
		const ball0 = start.items.find((item) => item.key === 'ball')!;
		expect(ball0.world[12]).toBeCloseTo(1, 5);

		const half = rt.evaluate(0.5);
		const snapHalf = half.sim.osc as SimSnapshot;
		expect(snapHalf.step).toBe(30);
		expect(snapHalf.time).toBeCloseTo(0.5, 6);
		expect(snapHalf.outputs.x).toBeLessThan(1);
		expect(Math.abs(snapHalf.outputs.x as number)).toBeLessThan(1);
		const halfBall = half.items.find((item) => item.key === 'ball')!;
		expect(halfBall.world[12]).toBeCloseTo(snapHalf.outputs.x as number, 5);
		// Total energy is conserved to within the semi-implicit Euler error.
		expect(snapHalf.outputs.energy as number).toBeGreaterThan(1.95);
		expect(snapHalf.outputs.energy as number).toBeLessThan(2.05);

		// Same time after seeking forward and back gives identical outputs.
		rt.evaluate(2);
		expect(rt.evaluate(0.5).sim.osc).toEqual(snapHalf);
		// Checkpoints are reused across seeks, and resetting recomputes the same state.
		rt.evaluate(5);
		const beforeReset = rt.evaluate(0.5).sim.osc;
		rt.resetSimulations('osc');
		expect(rt.evaluate(0.5).sim.osc).toEqual(beforeReset);
	});

	it('drops checkpoints when simulation parameters change', () => {
		const document = simScene();
		const rt = createSceneRuntime(document, { registry: REGISTRY });
		const stiff = rt.evaluate(0.5);
		const softDocument = simScene();
		(softDocument.simulations[0] as { params?: Record<string, unknown> }).params = {
			k: 1,
			mass: 1,
			damping: 0,
			x0: 1,
			v0: 0
		};
		const soft = createSceneRuntime(softDocument, { registry: REGISTRY }).evaluate(0.5);
		const stiffX = stiff.sim.osc!.outputs.x as number;
		const softX = soft.sim.osc!.outputs.x as number;
		// A stiffer spring with the same start moves back toward zero faster.
		expect(stiffX).toBeLessThan(softX);
		expect(stiff.sim.osc!.paramsHash).not.toBe(soft.sim.osc!.paramsHash);
	});

	it('triggers a visible re-evaluation after a reset effect', () => {
		const document = simScene();
		const rt = createSceneRuntime(document, { registry: REGISTRY });
		const t = rt.evaluate(1).sim.osc!;
		const result = applyInteractionActions(
			document,
			createInteractionSession(),
			[{ action: 'play' }, { action: 'resetSimulation', sim: 'osc' }]
		);
		expect(result.state).toBeDefined();
		const reset = result.effects.find((effect) => effect.kind === 'resetSimulation');
		expect(reset).toEqual({ kind: 'resetSimulation', sim: 'osc' });
		rt.resetSimulations(reset?.sim);
		expect(rt.evaluate(1).sim.osc).toEqual(t);
	});

	it('clamps damping and keeps the oscillator stable', () => {
		const def = REGISTRY.getSimulationType('core.oscillator')!;
		let state = def.create({ k: 4, mass: 1, damping: 2, x0: 1, v0: 0 }, 1);
		for (let i = 0; i < 600; i++) state = def.step(state, { k: 4, mass: 1, damping: 2, x0: 1, v0: 0 }, 1 / 60);
		expect(Number.isFinite(def.read(state, 'x') as number)).toBe(true);
		expect(Math.abs(def.read(state, 'x') as number)).toBeLessThan(0.2);
		const bad = def.step({ broken: true }, {}, 1 / 60);
		expect(Number.isFinite(def.read(bad, 'x') as number)).toBe(true);
	});
});

describe('parameter-driven simulation and interactive demo (P9 exit criteria)', () => {
	it('lets document parameters drive simulation params and invalidates checkpoints', () => {
		const rt = createSceneRuntime(createOscillatorDemoDocument(), { registry: REGISTRY });
		const base = rt.evaluate(0.5);
		expect(base.sim.osc!.step).toBe(30);
		const baseX = base.sim.osc!.outputs.x as number;
		const ball = base.items.find((item) => item.key === 'ball')!;
		expect(ball.world[12]).toBeCloseTo(baseX, 5);

		const stiff = rt.evaluate(0.5, { stiffness: 9 });
		expect(stiff.sim.osc!.paramsHash).not.toBe(base.sim.osc!.paramsHash);
		expect(stiff.sim.osc!.outputs.x as number).not.toBeCloseTo(baseX, 4);

		const dampedLate = rt.evaluate(2, { damped: true });
		const undampedLate = rt.evaluate(2);
		expect(dampedLate.sim.osc!.paramsHash).not.toBe(undampedLate.sim.osc!.paramsHash);
		expect(Math.abs(dampedLate.sim.osc!.outputs.x as number)).toBeLessThan(
			Math.abs(undampedLate.sim.osc!.outputs.x as number)
		);
		expect(dampedLate.sim.osc!.outputs.energy as number).toBeLessThan(
			undampedLate.sim.osc!.outputs.energy as number
		);

		// Returning to the default parameters recomputes the same snapshot as at first.
		expect(rt.evaluate(0.5).sim.osc).toEqual(base.sim.osc);
		// A fresh runtime with the same override gives the same snapshot as the cached one.
		const fresh = createSceneRuntime(createOscillatorDemoDocument(), { registry: REGISTRY });
		expect(fresh.evaluate(0.5, { stiffness: 9 }).sim.osc).toEqual(stiff.sim.osc);
		// Invalid override values fall back to the sanitized default.
		expect(rt.evaluate(0.5, { start: 99 }).params.start).toBe(2);
		expect(rt.evaluate(0.5, { start: 99 }).sim.osc!.paramsHash).not.toBe(base.sim.osc!.paramsHash);
	});

	it('registers the oscillator demo example with controls and pointer targets', () => {
		expect(REGISTRY.listExamples().map((example) => example.id)).toContain('core.oscillator-demo');
		const demo = createOscillatorDemoDocument();
		const controls = buildControls(demo);
		expect(controls.map((control) => `${control.kind}:${control.id}`)).toEqual([
			'slider:start',
			'slider:stiffness',
			'toggle:damped',
			'button:play-button',
			'button:pause-button',
			'button:reset-button',
			'button:hide-spring'
		]);
		expect(pointerTargetIds(demo)).toEqual(['ball']);
		expect(findPointerInteraction(demo, 'ball')?.id).toBe('drag-ball');
		const reset = demo.interactions.find((interaction) => interaction.id === 'reset-button');
		const result = applyInteractionActions(demo, createInteractionSession(), reset?.actions);
		expect(result.effects).toEqual([{ kind: 'resetSimulation', sim: 'osc' }]);
		const hide = demo.interactions.find((interaction) => interaction.id === 'hide-spring');
		const hidden = applyInteractionActions(demo, createInteractionSession(), hide?.actions);
		expect(hidden.state.hiddenNodes).toEqual(['spring']);
		const rt = createSceneRuntime(demo, { registry: REGISTRY });
		const frame = rt.evaluate(0, undefined, { hidden: hidden.state.hiddenNodes });
		expect(frame.items.find((item) => item.key === 'spring')!.visible).toBe(false);
		expect(frame.items.find((item) => item.key === 'ball')!.visible).toBe(true);
	});

	it('highlights hovered target items and keeps their siblings unchanged', () => {
		const rt = createSceneRuntime(phase9Document(), { registry: REGISTRY });
		const frame = rt.evaluate(0, undefined, { highlight: ['ball'] });
		expect(frame.items.find((item) => item.key === 'ball')!.highlight).toBe(1);
		expect(frame.items.find((item) => item.key === 'box')!.highlight).toBeUndefined();
		const both = rt.evaluate(0, undefined, { highlight: ['ball'], hidden: ['box'] });
		expect(both.items.find((item) => item.key === 'ball')!.highlight).toBe(1);
		expect(both.items.find((item) => item.key === 'box')!.visible).toBe(false);
	});

	it('matches live playback frames with a fresh runtime evaluated at the same time', () => {
		const live = createSceneRuntime(createOscillatorDemoDocument(), { registry: REGISTRY });
		const fresh = createSceneRuntime(createOscillatorDemoDocument(), { registry: REGISTRY });
		let play = createPlaybackState({
			duration: live.duration,
			time: 0,
			playing: true,
			speed: 1,
			direction: 1,
			loop: 'none'
		});
		let lastTime = 0;
		for (let i = 0; i < 90; i++) {
			play = advancePlayback(play, 1 / 60);
			const t = play.time;
			lastTime = t;
			const liveFrame = live.evaluate(t);
			const freshFrame = fresh.evaluate(t);
			expect(freshFrame.sim.osc!.step).toBe(liveFrame.sim.osc!.step);
			expect(freshFrame.sim.osc!.outputs).toEqual(liveFrame.sim.osc!.outputs);
			expect(freshFrame.items.find((item) => item.key === 'ball')!.world).toEqual(
				liveFrame.items.find((item) => item.key === 'ball')!.world
			);
		}
		expect(lastTime).toBeGreaterThan(1);
		// Seeking back after the live run gives the same snapshot as a fresh seek.
		expect(live.evaluate(0.5).sim.osc).toEqual(fresh.evaluate(0.5).sim.osc);
		live.resetSimulations('osc');
		expect(live.evaluate(0.5).sim.osc).toEqual(fresh.evaluate(0.5).sim.osc);
	});
});

describe('pointer hover feedback helpers', () => {
	it('lists node-targeted pointer interactions and picks a control by priority', () => {
		const doc = {
			interactions: [
				{ id: 'height', control: 'slider', parameter: 'h' },
				{ id: 'play', control: 'button', actions: [{ action: 'play' }] },
				{ id: 'drag-ball', control: 'drag', target: 'ball', parameter: 'h' },
				{ id: 'click-ball', control: 'click', target: 'ball', actions: [{ action: 'pause' }] },
				{ id: 'hover-box', control: 'hover', target: 'box' }
			]
		} as unknown as Pick<SceneDocument, 'interactions'>;
		expect(pointerInteractions(doc).map((item) => item.id)).toEqual([
			'drag-ball',
			'click-ball',
			'hover-box'
		]);
		// A node with both drag and click reports drag first; hover is the fallback.
		expect(pointerControlFor(doc, 'ball')).toBe('drag');
		expect(pointerControlFor(doc, 'box')).toBe('hover');
		expect(pointerControlFor(doc, 'missing')).toBeNull();
		const clickOnly = {
			interactions: [{ id: 'click-ball', control: 'click', target: 'ball' }]
		} as unknown as Pick<SceneDocument, 'interactions'>;
		expect(pointerControlFor(clickOnly, 'ball')).toBe('click');
		// The registered oscillator demo exposes its ball as a drag target only.
		const oscillator = createOscillatorDemoDocument();
		expect(pointerInteractions(oscillator).map((item) => item.control)).toEqual(['drag']);
		expect(pointerControlFor(oscillator, 'ball')).toBe('drag');
	});
});
