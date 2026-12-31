// Scripted eval runner (docs section 16.6, AI-006).
//
// Fixtures live in ./fixtures/*.json. Each fixture has a prompt, a scripted
// provider response (MockTurn events) and deterministic assertions. The runner
// executes the fixture through the real session loop and tool server against
// the fixture registry and reports pass/fail per assertion.

import enSphereArrowRaw from './fixtures/en-sphere-arrow.json?raw';
import faSphereArrowRaw from './fixtures/fa-sphere-arrow.json?raw';
import repairInjectedErrorRaw from './fixtures/repair-injected-error.json?raw';
import enMathUnitCircleRaw from './fixtures/en-math-unit-circle.json?raw';
import faMathCurvesRaw from './fixtures/fa-math-curves.json?raw';
import enVectorProjectionRaw from './fixtures/en-vector-projection.json?raw';
import faVectorProjectionRaw from './fixtures/fa-vector-projection.json?raw';
import enMathGraphMatrixRaw from './fixtures/en-math-graph-matrix.json?raw';
import enOscillatorInteractiveRaw from './fixtures/en-oscillator-interactive.json?raw';
import enPhysicsPendulumRaw from './fixtures/en-physics-pendulum.json?raw';
import faPhysicsWavesRaw from './fixtures/fa-physics-waves.json?raw';
import type { ModuleRequirement, SceneDocument } from '../../core/ir/types.ts';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import type { AiProvider, ModelEvent } from '../providers/provider.ts';
import { MockProvider, type MockTurn } from '../providers/mockProvider.ts';
import { runAiTurn, type AiSessionResult } from '../session.ts';
import type { PreviewRenderer } from '../tools/toolServer.ts';
import { checkAssertion, type EvalAssertion } from './assertions.ts';
import {
	createBaseDocument,
	createFixtureRegistry,
	createMathFixtureRegistry,
	createPhysicsFixtureRegistry
} from './fixtureRegistry.ts';

export interface EvalFixture {
	id: string;
	title: string;
	locale: string;
	prompt: string;
	/** Required modules for the default blank document (default: core only). */
	modules?: ModuleRequirement[];
	/** Scripted provider events per turn (used with the mock provider). */
	script?: ModelEvent[][];
	assertions: EvalAssertion[];
}

function parseFixture(raw: string): EvalFixture {
	return JSON.parse(raw) as EvalFixture;
}

/** All built-in eval fixtures in stable order. */
export function loadEvalFixtures(): EvalFixture[] {
	return [
		parseFixture(enSphereArrowRaw),
		parseFixture(faSphereArrowRaw),
		parseFixture(repairInjectedErrorRaw),
		parseFixture(enMathUnitCircleRaw),
		parseFixture(faMathCurvesRaw),
		parseFixture(enVectorProjectionRaw),
		parseFixture(faVectorProjectionRaw),
		parseFixture(enMathGraphMatrixRaw),
		parseFixture(enOscillatorInteractiveRaw),
		parseFixture(enPhysicsPendulumRaw),
		parseFixture(faPhysicsWavesRaw)
	];
}

export interface EvalRunOptions {
	registry?: ModuleRegistry;
	/** Provider override (for example the real HTTP provider). Default: scripted mock. */
	provider?: AiProvider;
	preview?: PreviewRenderer;
	/** Initial document. Default: a blank fixture-registry scene. */
	document?: SceneDocument;
	maxToolCalls?: number;
	repairLimit?: number;
	onEvent?: (event: import('../session.ts').SessionEvent) => void;
}

export interface EvalResult {
	fixtureId: string;
	title: string;
	locale: string;
	ok: boolean;
	failures: string[];
	result: AiSessionResult;
}

export interface EvalReport {
	ok: boolean;
	total: number;
	passed: number;
	failed: number;
	results: EvalResult[];
}

/** Run one fixture through the session loop and check its assertions. */
export async function runEvalFixture(
	fixture: EvalFixture,
	options: EvalRunOptions = {}
): Promise<EvalResult> {
	const usesMath = fixture.modules?.some((requirement) => requirement.id === 'math') === true;
	const usesPhysics = fixture.modules?.some((requirement) => requirement.id === 'physics') === true;
	const registry =
		options.registry ??
		(usesPhysics ? createPhysicsFixtureRegistry() : usesMath ? createMathFixtureRegistry() : createFixtureRegistry());
	const baseDocument = createBaseDocument({ defaultLocale: fixture.locale });
	const document =
		options.document ??
		(fixture.modules
			? ({ ...baseDocument, modules: fixture.modules } as SceneDocument)
			: baseDocument);
	const provider =
		options.provider ??
		new MockProvider({ turns: (fixture.script ?? []) as MockTurn[] });
	const result = await runAiTurn(
		{
			provider,
			document,
			registry,
			contentLocale: fixture.locale,
			...(options.preview ? { preview: options.preview } : {}),
			...(options.maxToolCalls !== undefined ? { maxToolCalls: options.maxToolCalls } : {}),
			...(options.repairLimit !== undefined ? { repairLimit: options.repairLimit } : {}),
			...(options.onEvent ? { onEvent: options.onEvent } : {})
		},
		fixture.prompt
	);
	const failures: string[] = [];
	for (const assertion of fixture.assertions) {
		for (const failure of checkAssertion(assertion, { result })) failures.push(failure);
	}
	return {
		fixtureId: fixture.id,
		title: fixture.title,
		locale: fixture.locale,
		ok: failures.length === 0,
		failures,
		result
	};
}

/** Run a list of fixtures (default: all built-in fixtures). */
export async function runEvals(
	options: EvalRunOptions & { fixtures?: readonly EvalFixture[] } = {}
): Promise<EvalReport> {
	const fixtures = options.fixtures ?? loadEvalFixtures();
	const results: EvalResult[] = [];
	for (const fixture of fixtures) {
		results.push(await runEvalFixture(fixture, options));
	}
	const passed = results.filter((result) => result.ok).length;
	return {
		ok: passed === results.length,
		total: results.length,
		passed,
		failed: results.length - passed,
		results
	};
}
