// AI-005 prompt tests: prompt files, capability index, token budget, system prompt.

import { describe, expect, it } from 'vitest';
import {
	CAPABILITY_INDEX_TOKEN_BUDGET,
	PROMPTS,
	PROMPT_VERSION,
	buildCapabilityIndex,
	buildSystemPrompt,
	estimateTokens
} from '../../../src/lib/ai/prompts/index.ts';
import {
	createBaseDocument,
	createFixtureRegistry
} from '../../../src/lib/ai/evals/fixtureRegistry.ts';

describe('prompts', () => {
	it('has versioned prompt files', () => {
		expect(PROMPT_VERSION).toBe(5);
		expect(PROMPTS.version).toBe(5);
		for (const text of [PROMPTS.system, PROMPTS.sceneGuide, PROMPTS.persianGuide]) {
			expect(text).toContain('Version: 5');
		}
		expect(PROMPTS.sceneGuide).toContain('core.math');
		expect(PROMPTS.sceneGuide).toContain('core.label');
		expect(PROMPTS.system.length).toBeGreaterThan(100);
		expect(PROMPTS.sceneGuide.length).toBeGreaterThan(100);
		expect(PROMPTS.persianGuide.length).toBeGreaterThan(50);
	});

	it('estimates tokens as characters / 4 rounded up', () => {
		expect(estimateTokens('')).toBe(0);
		expect(estimateTokens('abcd')).toBe(1);
		expect(estimateTokens('abcde')).toBe(2);
	});

	it('builds a grouped capability index under the token budget', () => {
		const registry = createFixtureRegistry();
		const index = buildCapabilityIndex(registry);
		expect(index.entryCount).toBe(5);
		expect(index.truncated).toBe(false);
		expect(index.text).toContain('### core');
		expect(index.text).toContain('### primitive');
		expect(index.text).toContain('primitive.sphere - Sphere');
		expect(index.text).toContain('primitive.arrow - Arrow');
		expect(index.text).toContain('[sphere, shape, 3d]');
		expect(index.tokens).toBe(estimateTokens(index.text));
		expect(index.tokens).toBeLessThanOrEqual(CAPABILITY_INDEX_TOKEN_BUDGET);
	});

	it('filters the index by module and caps entries', () => {
		const registry = createFixtureRegistry();
		const onlyCore = buildCapabilityIndex(registry, { modules: ['core'] });
		expect(onlyCore.entryCount).toBe(3);
		expect(onlyCore.text).not.toContain('primitive.');
		expect(onlyCore.text).not.toContain('### primitive');

		const capped = buildCapabilityIndex(registry, { maxEntries: 1 });
		expect(capped.entryCount).toBe(1);
		expect(capped.truncated).toBe(true);
		expect(capped.text).toContain('more capabilities omitted');
	});

	it('returns an empty index without a registry', () => {
		expect(buildCapabilityIndex(undefined)).toEqual({
			text: '',
			entryCount: 0,
			truncated: false,
			tokens: 0
		});
	});

	it('assembles the system prompt with scene summary and locale guide', () => {
		const registry = createFixtureRegistry();
		const document = createBaseDocument({ defaultLocale: 'en', title: 'My scene' });
		const en = buildSystemPrompt({ registry, document });
		expect(en).toContain('My scene');
		expect(en).toContain('revision 1');
		expect(en).toContain('primitive.sphere');
		expect(en).toContain('## Capabilities');
		expect(en).toContain('## Current scene');
		expect(en).not.toContain(PROMPTS.persianGuide.trim());

		const fa = buildSystemPrompt({ registry, document, contentLocale: 'fa' });
		expect(fa).toContain(PROMPTS.persianGuide.trim());

		const noRegistry = buildSystemPrompt({ document });
		expect(noRegistry).toContain('(no capabilities registered)');
	});

	it('uses the document content locale when no locale is passed', () => {
		const document = createBaseDocument({ defaultLocale: 'fa' });
		const prompt = buildSystemPrompt({ document });
		expect(prompt).toContain(PROMPTS.persianGuide.trim());
	});
});
