// TEST-003 determinism suite: repeated compile/evaluate, key-order
// independence, time-order independence, save/load round trip and timeline
// stability. Reusable helpers live in tests/support/determinism.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { compileTimeline } from '../../../src/lib/core/animation/compile.ts';
import { serializeDocument } from '../../../src/lib/core/ir/serialize.ts';
import type { AnimationSpec, SceneDocument, TimelineGroup } from '../../../src/lib/core/ir/types.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { evaluateFrame } from '../../../src/lib/core/scene/evaluate.ts';
import { loadSceneDocument } from '../../../src/lib/core/scene/load.ts';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import type { FontProvider } from '../../../src/lib/core/text/index.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import {
	canonicalJson,
	expectKeyOrderInvariant,
	expectStable,
	expectTimeOrderIndependent
} from '../../support/determinism.ts';
import { loadTestFonts } from '../text/helpers.ts';
import { fixture, makeDoc } from './helpers.ts';

const REGISTRY = createCoreRegistry();
let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

function compile(input: SceneDocument) {
	const result = compileScene(input, { fonts, registry: REGISTRY });
	expect(result.ok).toBe(true);
	return result.compiled!;
}

function compileSummary(doc: SceneDocument): unknown {
	const compiled = compile(doc);
	return {
		roots: compiled.roots,
		nodes: compiled.nodes.map((node) => ({ id: node.id, type: node.type, space: node.space })),
		evalOrder: compiled.evalOrder,
		tracks: compiled.tracks,
		duration: compiled.duration,
		resources: compiled.resources,
		stats: compiled.stats
	};
}

function animatedDoc(): SceneDocument {
	const animations: AnimationSpec[] = [
		{
			id: 'one',
			target: 'box',
			kind: 'keys',
			property: 'opacity',
			keys: [
				{ at: 0, to: 0 },
				{ at: 1, to: 1 }
			],
			start: 0.5,
			duration: 1,
			delay: 0.25,
			ease: { name: 'easeInOutQuad' },
			priority: 1
		},
		{
			id: 'two',
			target: 'box',
			kind: 'keys',
			property: 'transform.position',
			keys: [
				{ at: 0, to: [0, 0, 0] },
				{ at: 1, to: [1, 0, 0] }
			],
			start: 0,
			duration: 2,
			loop: { count: 3, mode: 'reverse' }
		},
		{
			id: 'three',
			target: 'box',
			kind: 'set',
			property: 'visible',
			to: true,
			start: 0,
			duration: 0
		}
	] as AnimationSpec[];
	const timelineGroups: TimelineGroup[] = [
		{ id: 'seq', mode: 'sequence', start: 1, children: ['one', 'two'] },
		{ id: 'par', mode: 'parallel', start: 0, children: ['three'] }
	];
	return makeDoc([{ id: 'box', type: 'core.mesh', props: { geometry: { kind: 'box', params: {} } } }], {
		animations,
		timelineGroups
	} as Partial<SceneDocument>);
}

describe('determinism suite (TEST-003)', () => {
	it('compiles the same document to the same output on every run', () => {
		const doc = fixture();
		const summary = expectStable(() => compileSummary(doc), { runs: 3 });
		// A fresh parsed copy must give the same summary too.
		const copy = JSON.parse(JSON.stringify(doc)) as SceneDocument;
		expect(canonicalJson(compileSummary(copy))).toBe(canonicalJson(summary));
	});

	it('evaluates frames the same way on repeats and in any time order', () => {
		const runtime = createSceneRuntime(fixture(), { fonts, registry: REGISTRY });
		expectTimeOrderIndependent([0, 0.25, 0.5, 1, 2.5], (time) => runtime.evaluate(time));
	});

	it('evaluates the same frame for a reused and a fresh runtime', () => {
		const doc = fixture();
		const reused = createSceneRuntime(doc, { fonts, registry: REGISTRY });
		reused.evaluate(3);
		reused.evaluate(0.75);
		const first = reused.evaluate(0.5);
		const fresh = createSceneRuntime(doc, { fonts, registry: REGISTRY }).evaluate(0.5);
		expect(canonicalJson(first)).toBe(canonicalJson(fresh));
		expect(first).toEqual(fresh);
	});

	it('matches evaluateFrame and runtime.evaluate for every time', () => {
		const doc = fixture();
		const compiled = compile(doc);
		const runtime = createSceneRuntime(doc, { fonts, registry: REGISTRY });
		for (const time of [0, 0.5, 1.75]) {
			expect(canonicalJson(runtime.evaluate(time))).toBe(
				canonicalJson(evaluateFrame(compiled, time))
			);
		}
	});

	it('does not depend on document key order', () => {
		const doc = fixture();
		const summary = expectKeyOrderInvariant(doc, (input) => compileSummary(input));
		expect(summary).toBeDefined();
		const frame = expectKeyOrderInvariant(doc, (input) => {
			const compiled = compile(input);
			return evaluateFrame(compiled, 0);
		});
		expect(frame.items.length).toBeGreaterThan(0);
	});

	it('round-trips save/load with identical frames and bytes', () => {
		const doc = fixture();
		const text = serializeDocument(doc);
		const loaded = loadSceneDocument(text, { registry: REGISTRY });
		expect(loaded.ok).toBe(true);
		expect(loaded.issues).toEqual([]);
		const reloaded = loaded.document!;
		expect(serializeDocument(reloaded)).toBe(text);

		const original = compile(doc);
		const restored = compile(reloaded);
		expect(canonicalJson(compileSummary(reloaded))).toBe(canonicalJson(compileSummary(doc)));
		for (const time of [0, 0.5, 1.75]) {
			expect(canonicalJson(evaluateFrame(restored, time))).toBe(
				canonicalJson(evaluateFrame(original, time))
			);
		}
	});

	it('compiles the timeline to the same tracks on every run and key order', () => {
		const doc = animatedDoc();
		const baseline = expectStable(() => compileTimeline(doc), { runs: 3 });
		expect(baseline.issues).toEqual([]);
		expect(baseline.tracks.length).toBe(3);
		const reversed = expectKeyOrderInvariant(doc, (input) => compileTimeline(input));
		expect(canonicalJson(reversed)).toBe(canonicalJson(baseline));
	});

	it('gives identical results from a fresh compile after serialization', () => {
		const doc = animatedDoc();
		const loaded = loadSceneDocument(serializeDocument(doc), { registry: REGISTRY });
		expect(loaded.ok).toBe(true);
		const first = compileTimeline(doc);
		const second = compileTimeline(loaded.document!);
		expect(canonicalJson(second)).toBe(canonicalJson(first));

		// The golden-lines fixture (camera, lines, animation groups) also compiles
		// and evaluates identically on repeat.
		const goldenDoc = JSON.parse(
			serializeDocument(fixture())
		) as SceneDocument;
		expect(canonicalJson(compileSummary(goldenDoc))).toBe(
			canonicalJson(compileSummary(fixture()))
		);
	});
});
