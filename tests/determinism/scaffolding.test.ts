// TEST-003 tests: determinism test suite scaffolding.
// Checks the helpers themselves and applies them to real core pipelines
// (compile, canonical serialization + load round trip, expression evaluation).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateExpression, parseExpression } from '../../src/lib/core/expr/index.ts';
import { serializeDocument } from '../../src/lib/core/ir/serialize.ts';
import type { SceneDocument } from '../../src/lib/core/ir/types.ts';
import { compileScene } from '../../src/lib/core/scene/compile.ts';
import { loadDocument } from '../../src/lib/core/scene/load.ts';
import {
	assertDeterministic,
	checkFreshInstance,
	checkInputUnchanged,
	checkOrderIndependence,
	checkRepeatable,
	checkRoundTrip,
	checkSeekVsStep,
	compareValues,
	determinismReport,
	formatDiffs,
	stableHash,
	stableStringify,
	type Codec
} from '../helpers/determinism.ts';

const FIXTURE_PATH = join(process.cwd(), 'tests', 'fixtures', 'ir', 'rotation-scene.json');

function loadFixture(): SceneDocument {
	return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as SceneDocument;
}

// ---------------------------------------------------------------------------
// Value text, hash and comparison
// ---------------------------------------------------------------------------

describe('determinism helpers - values', () => {
	it('canonicalizes key order, undefined values and special numbers', () => {
		expect(stableStringify({ b: 1, a: { y: 2, x: 3 } })).toBe('{"a":{"x":3,"y":2},"b":1}');
		expect(stableStringify({ a: 1, b: undefined })).toBe(stableStringify({ a: 1 }));
		expect(stableStringify(0)).toBe(stableStringify(-0));
		expect(stableStringify(Number.NaN)).toBe('NaN');
		expect(stableStringify(Number.POSITIVE_INFINITY)).toBe('Infinity');
		expect(stableStringify([1, undefined, 2])).toBe('[1,undefined,2]');
		expect(stableStringify(new Float32Array([1, 0.5]))).not.toBe(stableStringify([1, 0.5]));
		expect(stableStringify(new Date(0))).toContain('"$type":"Date"');
	});

	it('hashes equal values to the same id and different values to different ids', () => {
		const first = stableHash({ a: [1, 2], b: { c: 3, d: 4 } });
		const second = stableHash({ b: { d: 4, c: 3 }, a: [1, 2] });
		expect(first).toBe(second);
		expect(first).toMatch(/^[0-9a-f]{8}$/);
		expect(stableHash({ a: 1, b: undefined })).toBe(stableHash({ a: 1 }));
		expect(stableHash({ a: 1 })).not.toBe(stableHash({ a: 2 }));
	});

	it('compares nested values with tolerance and reports paths', () => {
		const exact = compareValues({ a: [1, 2] }, { a: [1, 2.001] });
		expect(exact.equal).toBe(false);
		expect(exact.diffs).toEqual([{ path: 'a[1]', a: 2, b: 2.001 }]);

		const tolerant = compareValues({ a: [1, 2] }, { a: [1, 2.001] }, { tolerance: 0.01 });
		expect(tolerant.equal).toBe(true);
		expect(tolerant.diffs).toEqual([]);

		const nested = compareValues(
			{ a: { b: 1 }, c: [1, 2], d: 3 },
			{ a: { b: 2 }, c: [1, 9], d: 3 }
		);
		expect(nested.diffs.map((diff) => diff.path)).toEqual(['a.b', 'c[1]']);

		expect(compareValues(Number.NaN, Number.NaN).equal).toBe(true);
		expect(compareValues(0, -0).equal).toBe(true);
		expect(compareValues({ a: undefined }, {}).equal).toBe(true);
		expect(compareValues({ a: undefined }, { a: 1 }).equal).toBe(false);
		expect(compareValues([1, 2], [1, 2, 3]).diffs[0]!.path).toBe('length');
		expect(compareValues({ a: 1 }, [1]).equal).toBe(false);
		expect(compareValues([1, 2, 3], [4, 5, 6], { maxDiffs: 1 }).diffs).toHaveLength(1);
	});

	it('compares typed arrays, buffers and dates', () => {
		expect(compareValues(new Uint8Array([1, 2]), new Uint8Array([1, 2])).equal).toBe(true);
		const typed = compareValues(new Float32Array([1, 2]), new Float32Array([1, 2.5]));
		expect(typed.equal).toBe(false);
		expect(typed.diffs[0]).toEqual({ path: '[1]', a: 2, b: 2.5 });
		expect(
			compareValues(new Float32Array([1, 2]), new Float32Array([1, 2.5]), { tolerance: 0.75 })
				.equal
		).toBe(true);
		expect(compareValues(new Float32Array([1]), [1]).equal).toBe(false);
		expect(compareValues(new Float32Array([1]), new Int32Array([1])).equal).toBe(false);
		expect(compareValues(new Uint8Array([1, 2]).buffer, new Uint8Array([1, 2])).equal).toBe(false);
		expect(
			compareValues(new Uint8Array([1, 2]).buffer, new Uint8Array([1, 2]).buffer).equal
		).toBe(true);
		expect(compareValues(new Date(0), new Date(0)).equal).toBe(true);
		expect(compareValues(new Date(0), new Date(1)).equal).toBe(false);
	});
});

// ---------------------------------------------------------------------------
// Checks on good and bad inputs
// ---------------------------------------------------------------------------

describe('determinism helpers - checks', () => {
	it('detects repeated calls with different output', () => {
		const stable = checkRepeatable(() => ({ a: [1, 2] }));
		expect(stable.ok).toBe(true);
		expect(stable.diffs).toEqual([]);

		let counter = 0;
		const flaky = checkRepeatable(() => ({ frame: ++counter }));
		expect(flaky.ok).toBe(false);
		expect(flaky.diffs[0]).toEqual({ path: 'frame', a: 1, b: 2 });
	});

	it('detects call order dependence', () => {
		const cases = [0, 1, 2].map((value) => ({
			label: `case-${value}`,
			run: () => ({ value })
		}));
		expect(checkOrderIndependence(cases).ok).toBe(true);

		let calls = 0;
		const leaky = [0, 1, 2].map((value) => ({
			label: `case-${value}`,
			run: () => ({ value: value + ++calls })
		}));
		const result = checkOrderIndependence(leaky);
		expect(result.ok).toBe(false);
		expect(result.diffs.some((diff) => diff.path.startsWith('reverse:'))).toBe(true);
		expect(result.diffs.some((diff) => diff.path.startsWith('rotated:'))).toBe(true);
	});

	it('reports duplicate case labels', () => {
		const duplicate = checkOrderIndependence([
			{ label: 'same', run: () => 1 },
			{ label: 'same', run: () => 2 }
		]);
		expect(duplicate.ok).toBe(false);
		expect(duplicate.diffs[0]!.path).toBe('labels');
	});

	it('compares stepping with seeking and detects state drift', () => {
		const pure = checkSeekVsStep((time) => ({ x: time * 2 }), [2, 0, 1, 0.5]);
		expect(pure.ok).toBe(true);

		let accumulated = 0;
		const drifting = checkSeekVsStep(
			(time) => {
				accumulated += time;
				return { x: accumulated };
			},
			[0, 1, 2]
		);
		expect(drifting.ok).toBe(false);
		expect(drifting.diffs[0]!.path.startsWith('t=2:')).toBe(true);

		const nonFinite = checkSeekVsStep((time) => time, [0, Number.NaN]);
		expect(nonFinite.ok).toBe(false);
		expect(nonFinite.diffs[0]!.path).toBe('times');
	});

	it('checks serialization stability, idempotence and reloaded output', () => {
		const codec: Codec<{ a: number }> = {
			serialize: (value) => JSON.stringify(value),
			parse: (text) => JSON.parse(text) as { a: number }
		};
		const good = checkRoundTrip({ a: 2 }, (value) => ({ doubled: value.a * 2 }), codec);
		expect(good.ok).toBe(true);

		const mutating: Codec<{ a: number }> = {
			serialize: (value) => {
				value.a += 1;
				return JSON.stringify(value);
			},
			parse: (text) => JSON.parse(text) as { a: number }
		};
		const bad = checkRoundTrip({ a: 1 }, (value) => value.a, mutating);
		expect(bad.ok).toBe(false);
		expect(bad.diffs.map((diff) => diff.path)).toEqual([
			'serialize:unstable',
			'serialize:idempotent',
			'output:'
		]);
	});

	it('checks replay after a fresh instance and detects shared state', () => {
		const create = () => ({ cache: new Map<number, number>() });
		const run = (instance: { cache: Map<number, number> }): number => {
			let value = instance.cache.get(1);
			if (value === undefined) {
				value = 42;
				instance.cache.set(1, value);
			}
			return value;
		};
		expect(checkFreshInstance(create, run).ok).toBe(true);

		let shared = 0;
		const leaky = checkFreshInstance(
			() => ({}),
			() => {
				shared += 1;
				return { value: shared };
			}
		);
		expect(leaky.ok).toBe(false);
		expect(leaky.diffs.map((diff) => diff.path)).toContain('warm:value');
		expect(leaky.diffs.map((diff) => diff.path)).toContain('fresh:value');
	});

	it('detects an input changed by the run', () => {
		expect(checkInputUnchanged({ a: [1, 2] }, () => 42).ok).toBe(true);
		const changed = checkInputUnchanged({ a: [1, 2] }, (doc: { a: number[] }) => {
			doc.a.push(3);
		});
		expect(changed.ok).toBe(false);
		expect(changed.diffs[0]!.path).toBe('input');
	});

	it('reports and asserts failure with readable differences', () => {
		let counter = 0;
		const flaky = checkRepeatable(() => ({ value: ++counter }));
		const report = determinismReport([checkRepeatable(() => 1), flaky]);
		expect(report.ok).toBe(false);
		expect(report.checks).toHaveLength(2);
		expect(formatDiffs(flaky.diffs)).toContain('- value: 1 != 2');
		expect(formatDiffs([], 5)).toBe('');

		expect(() => assertDeterministic(report)).toThrow(/\[repeatable\]/);
		expect(() => assertDeterministic(checkRepeatable(() => 1))).not.toThrow();
		expect(() =>
			assertDeterministic(determinismReport([checkRepeatable(() => 1)]))
		).not.toThrow();
	});
});

// ---------------------------------------------------------------------------
// Real core pipelines
// ---------------------------------------------------------------------------

describe('determinism scaffolding on core pipelines', () => {
	it('compiles the fixture the same way on repeat, fresh state and reloaded JSON', () => {
		const doc = loadFixture();
		assertDeterministic(
			checkRepeatable(() => compileScene(doc)),
			checkFreshInstance(
				() => null,
				() => compileScene(doc)
			),
			checkInputUnchanged(doc, (value) => compileScene(value))
		);

		const codec: Codec<SceneDocument> = {
			serialize: (value) => serializeDocument(value),
			parse: (text) => {
				const loaded = loadDocument(JSON.parse(text));
				expect(loaded.ok).toBe(true);
				return loaded.document!;
			}
		};
		const roundTrip = checkRoundTrip(doc, (value) => compileScene(value), codec);
		assertDeterministic(roundTrip);

		const compiled = compileScene(doc);
		expect(compiled.ok).toBe(true);
		expect(stableHash(compiled)).toBe(stableHash(compileScene(loadFixture())));
	});

	it('evaluates expressions the same way in repeat, order and seek checks', () => {
		const parsed = parseExpression('noise(7, time) * 2 + sin(time)');
		expect(parsed.issues).toEqual([]);
		const ast = parsed.ast!;

		assertDeterministic(
			checkRepeatable(() => evaluateExpression(ast, { time: 0.5 })),
			checkOrderIndependence(
				[0, 0.25, 0.5, 1].map((time) => ({
					label: `t=${time}`,
					run: () => evaluateExpression(ast, { time })
				}))
			),
			checkSeekVsStep((time) => evaluateExpression(ast, { time }), [0, 0.1, 0.5, 1], {
				tolerance: 1e-12
			})
		);
	});
});
