// AI eval suite (AI-006): English, Persian and repair fixtures run through the
// session loop with MockProvider and must pass all assertions.

import { beforeAll, describe, expect, it } from 'vitest';
import type { FontProvider } from '../../../src/lib/core/text/index.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import { EVAL_SCENARIOS } from '../../../src/lib/ai/evals/fixtures.ts';
import { runEvalScenario } from '../../../src/lib/ai/evals/run.ts';
import { loadTestFonts } from '../text/helpers.ts';

const REGISTRY = createCoreRegistry();
let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

describe('AI eval fixtures (AI-006)', () => {
	for (const scenario of EVAL_SCENARIOS) {
		it(`${scenario.id}: ${scenario.title}`, async () => {
			const result = await runEvalScenario(scenario, { fonts, registry: REGISTRY });
			expect(result.failures).toEqual([]);
			expect(result.passed).toBe(true);
			expect(result.toolCalls).toBeLessThanOrEqual(16);
		});
	}

	it('covers English, Persian and repair scenarios', () => {
		const ids = EVAL_SCENARIOS.map((scenario) => scenario.id);
		expect(ids).toContain('en-intro-scene');
		expect(ids).toContain('fa-label-scene');
		expect(ids).toContain('repair-injected-error');
	});
});
