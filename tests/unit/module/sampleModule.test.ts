// SDK-004 tests: the sample module registers through the SDK, resolves
// dependencies, adds capabilities and docs, and its example renders by
// evaluation without any core change.

import { describe, expect, it } from 'vitest';
import { createRegistry } from '../../../src/lib/core/module/registry.ts';
import type { DomainModule } from '../../../src/lib/core/module/sdk.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { coreModule, CORE_REGISTRY_ENV, createCoreRegistry } from '../../../src/lib/modules/core/index.ts';
import { mathModule } from '../../../src/lib/modules/math/index.ts';
import {
	sampleDocs,
	sampleModule,
	createSampleDocument
} from '../../../src/lib/modules/sample/index.ts';
import { createAppRegistry, appModules } from '../../../src/lib/modules/index.ts';

function registryWithSample() {
	return createRegistry([coreModule(), sampleModule()], CORE_REGISTRY_ENV);
}

describe('sample module (SDK-004)', () => {
	it('registers with the core module without touching core', () => {
		const registry = registryWithSample();
		expect(registry.listNodeTypes()).toContain('sample.marker');
		expect(registry.listExpressionFunctions()).toEqual(['sample.twice']);
		expect(registry.getExpressionFunction('twice')?.name).toBe('twice');
		expect(registry.getExpressionFunction('sample.twice')?.name).toBe('twice');
		const descriptor = registry.capabilityDescriptor();
		const module = descriptor.modules.find((item) => item.id === 'sample');
		expect(module).toMatchObject({
			version: '0.1.0',
			namespaces: ['sample'],
			examples: ['marker-demo']
		});
		expect(descriptor.kinds.node.map((entry) => entry.id)).toContain('sample.marker');
		expect(descriptor.kinds.operation.map((entry) => entry.id)).toContain('sample.twice');
		expect(registry.listExamples('sample').map((example) => example.id)).toEqual([
			'sample.marker-demo'
		]);
	});

	it('resolves core before sample and reports a missing dependency', () => {
		const registry = registryWithSample();
		const resolved = registry.resolve([{ id: 'sample', range: '^0.1.0' }]);
		expect(resolved.issues).toEqual([]);
		expect(resolved.order).toEqual(['core', 'sample']);

		const lone = createRegistry([sampleModule()], CORE_REGISTRY_ENV);
		const missing = lone.resolve([{ id: 'sample', range: '^0.1.0' }]);
		expect(missing.issues.map((issue) => issue.code)).toEqual(['MODULE_MISSING']);
		expect(missing.issues[0]?.params?.module).toBe('core');
	});

	it('rejects a colliding expression alias with both module names', () => {
		const registry = registryWithSample();
		const rival: DomainModule = {
			manifest: {
				id: 'rival',
				version: '0.1.0',
				title: 'Rival',
				summary: 'Claims the twice alias.',
				dependencies: {},
				namespace: 'rival'
			},
			expressions: [
				{
					name: 'twice',
					args: 1,
					returns: 'number',
					summary: 'Duplicate alias.',
					evaluate: ([x]) => (typeof x === 'number' ? x : Number.NaN)
				}
			]
		};
		const issues = registry.register(rival);
		expect(issues.some((issue) => issue.code === 'MODULE_CONFLICT')).toBe(true);
		const conflict = issues.find((issue) => issue.code === 'MODULE_CONFLICT');
		expect(conflict?.params).toMatchObject({ module: 'rival', other: 'sample', name: 'twice' });
		expect(registry.getExpressionFunction('rival.twice')).toBeUndefined();
		expect(registry.getExpressionFunction('twice')).toBe(sampleModule().expressions![0]);
		expect(registry.capabilityDescriptor().modules.map((module) => module.id)).not.toContain('rival');
	});

	it('describes capabilities with docs and JSON schema', () => {
		const registry = registryWithSample();
		const marker = registry.describe('sample.marker');
		expect(marker).toMatchObject({ id: 'sample.marker', kind: 'node', title: 'Pulse marker' });
		expect(marker?.titleFa).toBe('نشانگر');
		expect(marker?.docs).toBe(sampleDocs['sample.marker']);
		expect(marker?.jsonSchema).toMatchObject({ type: 'object' });
		expect(marker?.animatablePaths).toEqual(['props.at', 'props.radius', 'props.color']);
		const twice = registry.describe('sample.twice');
		expect(twice).toMatchObject({ id: 'sample.twice', kind: 'operation', docs: sampleDocs['sample.twice'] });
		expect(twice?.constraints).toEqual({ args: 1, returns: 'number' });
		expect(registry.describe('sample.twice')?.jsonSchema).toBeUndefined();
	});

	it('evaluates the expression function and returns NaN for invalid input', () => {
		const registry = createAppRegistry();
		const fn = registry.getExpressionFunction('twice')!;
		expect(fn.evaluate([3])).toBe(6);
		expect(Number.isNaN(fn.evaluate([Number.NaN]) as number)).toBe(true);
		expect(Number.isNaN(fn.evaluate(['x']) as number)).toBe(true);
	});

	it('uses safe defaults for missing or invalid marker props', () => {
		const registry = registryWithSample();
		const document = {
			...createSampleDocument(),
			nodes: [
				{ id: 'defaults', type: 'sample.marker', props: {} },
				{
					id: 'fallback',
					type: 'sample.marker',
					props: { at: [1, 2, 0], radius: -3, shape: 'box', color: '#22d3ee' }
				}
			],
			animations: []
		};
		const validation = validateDocument(document, { registry });
		expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		const runtime = createSceneRuntime(document, { registry });
		const items = runtime.evaluate(0).items;
		const defaults = items.find((item) => item.key === 'defaults/marker')!;
		expect(defaults.geometry?.kind).toBe('sphere');
		expect(defaults.world[0]).toBeCloseTo(0.5, 5);
		expect([defaults.world[12], defaults.world[13], defaults.world[14]]).toEqual([0, 0, 0]);
		expect(defaults.material.color).toBe('#f472b6');
		const fallback = items.find((item) => item.key === 'fallback/marker')!;
		expect(fallback.geometry?.kind).toBe('box');
		expect(fallback.world[0]).toBeCloseTo(0.5, 5);
		expect([fallback.world[12], fallback.world[13], fallback.world[14]]).toEqual([1, 2, 0]);
		expect(fallback.material.color).toBe('#22d3ee');
	});

	it('validates, compiles and evaluates the example in English and Persian', () => {
		const document = createSampleDocument();
		const registry = registryWithSample();
		const validation = validateDocument(document, { registry });
		expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		const compiled = compileScene(document, { registry });
		expect(compiled.ok).toBe(true);
		const runtime = createSceneRuntime(document, { registry });
		const start = runtime.evaluate(0);
		const markerStart = start.items.find((item) => item.key === 'marker/marker')!;
		expect(markerStart.geometry?.kind).toBe('sphere');
		expect(markerStart.world[0]).toBeCloseTo(0.4, 5);
		expect(markerStart.world[5]).toBeCloseTo(0.4, 5);
		expect(markerStart.material.color).toBe('#f472b6');
		const later = runtime.evaluate(1);
		const markerLater = later.items.find((item) => item.key === 'marker/marker')!;
		expect(markerLater.world[0]).toBeCloseTo(1, 5);
		const fa = runtime.evaluate(1, undefined, { contentLocale: 'fa' });
		const caption = fa.items.find((item) => item.key === 'caption/text')!;
		expect(caption.text?.dir).toBe('rtl');
		expect(caption.text?.text).toContain('ماژول نمونه');
	});

	it('uses sample.twice and sample.marker in a scene made with the app registry', () => {
		const registry = createAppRegistry();
		expect(appModules().map((module) => module.manifest.id)).toEqual(['core', 'math', 'physics', 'sample']);
		const document = {
			...createSampleDocument(),
			nodes: [
				{
					id: 'marker',
					type: 'sample.marker',
					props: { radius: { $expr: 'twice(0.25)' }, shape: 'box', color: '#22d3ee' }
				}
			],
			animations: []
		};
		const validation = validateDocument(document, { registry });
		expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
		const runtime = createSceneRuntime(document, { registry });
		const item = runtime.evaluate(0).items.find((entry) => entry.key === 'marker/marker')!;
		expect(item.geometry?.kind).toBe('box');
		expect(item.world[0]).toBeCloseTo(0.5, 5);
		expect(item.material.color).toBe('#22d3ee');
	});

	it('keeps math and core registries free of sample capabilities', () => {
		const mathRegistry = createRegistry([coreModule(), mathModule()], CORE_REGISTRY_ENV);
		expect(mathRegistry.listNodeTypes().some((id) => id.startsWith('sample.'))).toBe(false);
		expect(mathRegistry.capabilityDescriptor().modules.map((module) => module.id)).toEqual([
			'core',
			'math'
		]);
		const coreRegistry = createCoreRegistry();
		expect(coreRegistry.listNodeTypes().some((id) => id.startsWith('sample.'))).toBe(false);
	});
});
