// AI-006 tests: eval fixtures, assertions and scripted runner.

import { describe, expect, it } from 'vitest';
import {
	loadEvalFixtures,
	runEvalFixture,
	runEvals
} from '../../../src/lib/ai/evals/runner.ts';
import { checkAssertion } from '../../../src/lib/ai/evals/assertions.ts';

describe('AI evals', () => {
	it('loads the 3 built-in fixtures', () => {
		const fixtures = loadEvalFixtures();
		expect(fixtures.map((fixture) => fixture.id)).toEqual([
			'en-sphere-arrow',
			'fa-sphere-arrow',
			'repair-injected-error'
		]);
		for (const fixture of fixtures) {
			expect(fixture.prompt.length).toBeGreaterThan(5);
			expect(fixture.assertions.length).toBeGreaterThan(0);
			expect(Array.isArray(fixture.script)).toBe(true);
		}
	});

	it('passes all scripted fixtures', async () => {
		const report = await runEvals();
		expect(report.total).toBe(3);
		expect(report.failed).toBe(0);
		expect(report.ok).toBe(true);
		expect(report.results.map((result) => result.fixtureId)).toEqual([
			'en-sphere-arrow',
			'fa-sphere-arrow',
			'repair-injected-error'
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
	});
});
