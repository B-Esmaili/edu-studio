// SDK-003 example gate: every registered module example validates, compiles,
// evaluates deterministic smoke frames and passes basic render checks. Runs
// in CI as the module examples gate.

import { beforeAll, describe, expect, it } from 'vitest';
import { compileScene } from '../../src/lib/core/scene/compile.ts';
import { createSceneRuntime } from '../../src/lib/core/scene/runtime.ts';
import { validateDocument } from '../../src/lib/core/scene/validate.ts';
import type { FontProvider } from '../../src/lib/core/text/index.ts';
import { BUILTIN_MODULES } from '../../src/lib/modules/index.ts';
import { createDefaultRegistry } from '../../src/lib/modules/registry.ts';
import { loadTestFonts } from '../unit/text/helpers.ts';

const REGISTRY = createDefaultRegistry();
let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

const EXAMPLES = BUILTIN_MODULES.flatMap((module) =>
	(module.examples ?? []).map((example) => ({
		moduleId: module.manifest.id,
		key: `${module.manifest.id}.${example.id}`,
		example
	}))
);

describe('module example gate (SDK-003)', () => {
	it('registers at least one example for every built-in module', () => {
		for (const module of BUILTIN_MODULES) {
			expect(
				(module.examples ?? []).length,
				`module ${module.manifest.id} needs an example`
			).toBeGreaterThan(0);
		}
		expect(EXAMPLES.length).toBeGreaterThanOrEqual(3);
	});

	for (const { moduleId, key, example } of EXAMPLES) {
		it(`${key} validates, compiles and evaluates smoke frames`, () => {
			const doc = example.document;

			// The example must declare the modules it uses.
			expect(doc.modules.some((requirement) => requirement.id === moduleId)).toBe(true);
			const resolved = REGISTRY.resolve(doc.modules);
			expect(resolved.issues, `${key} module resolution`).toEqual([]);

			const validation = validateDocument(doc, { registry: REGISTRY });
			expect(validation.issues, `${key} validation`).toEqual([]);
			expect(validation.ok).toBe(true);

			const first = compileScene(doc, { fonts, registry: REGISTRY });
			expect(first.issues, `${key} compile`).toEqual([]);
			expect(first.ok).toBe(true);
			expect(first.compiled, `${key} compiled scene`).toBeDefined();

			// Compile is deterministic.
			const second = compileScene(doc, { fonts, registry: REGISTRY });
			expect(second.ok).toBe(true);
			expect(second.stats).toEqual(first.stats);
			expect(second.compiled!.resources).toEqual(first.compiled!.resources);

			const runtime = createSceneRuntime(doc, { fonts, registry: REGISTRY });
			const duration = runtime.duration;
			const times = [0, duration > 0 ? duration / 2 : 0, duration];

			for (const time of times) {
				const frame = runtime.evaluate(time);
				expect(frame.stats.items, `${key} frame items at ${time}`).toBe(frame.items.length);
				expect(frame.stats.items, `${key} renders something at ${time}`).toBeGreaterThan(0);
				expect(frame.camera.position.every(Number.isFinite)).toBe(true);

				const keys = frame.items.map((item) => item.key);
				expect(new Set(keys).size, `${key} unique item keys at ${time}`).toBe(keys.length);

				for (const item of frame.items) {
					expect(Number.isFinite(item.opacity), `${key} item ${item.key} opacity`).toBe(true);
					if (item.world) {
						expect(item.world.length).toBe(16);
						expect(
							item.world.every((value) => Number.isFinite(value)),
							`${key} item ${item.key} world matrix`
						).toBe(true);
					}
					if (item.text) {
						expect(item.text.layout.lines.length, `${key} item ${item.key} text lines`).toBeGreaterThan(
							0
						);
						expect(Number.isFinite(item.text.layout.width)).toBe(true);
						expect(item.text.layout.width).toBeGreaterThan(0);
					}
				}

				// Evaluation is pure: same time gives the same frame.
				expect(runtime.evaluate(time), `${key} determinism at ${time}`).toEqual(frame);
			}
		});
	}
});
