// SDK-004 tests: the sample module proves the SDK end to end (registration,
// expand and evaluator nodes, expression function, docs, example, dependency
// and conflict errors) without changes to the core module.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRegistry } from '../../../src/lib/core/module/registry.ts';
import { createDefaultRegistry } from '../../../src/lib/modules/registry.ts';
import sampleModule from '../../../src/lib/modules/sample/index.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import type { FontProvider } from '../../../src/lib/core/text/index.ts';
import { loadTestFonts } from '../text/helpers.ts';

const ENV = { engineVersion: '0.1.0', irVersion: 1 };
const REGISTRY = createDefaultRegistry();
let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

function exampleDocument() {
	const example = REGISTRY.getExample('sample.markers');
	expect(example).toBeDefined();
	return example!.document;
}

describe('sample module (SDK-004)', () => {
	it('registers in the default registry with descriptor entries and docs', () => {
		const descriptor = REGISTRY.capabilityDescriptor();
		const summary = descriptor.modules.find((module) => module.id === 'sample');
		expect(summary).toMatchObject({
			id: 'sample',
			version: '0.1.0',
			title: 'Sample',
			titleFa: 'نمونه',
			namespaces: ['sample'],
			examples: ['markers']
		});
		expect(descriptor.kinds.node.map((entry) => entry.id)).toEqual(
			expect.arrayContaining(['sample.marker', 'sample.dots'])
		);
		expect(descriptor.kinds.operation.map((entry) => entry.id)).toContain('sample.distance');

		const marker = REGISTRY.describe('sample.marker');
		expect(marker).toMatchObject({
			id: 'sample.marker',
			kind: 'node',
			title: 'Marker',
			titleFa: 'نشانگر'
		});
		expect(marker?.docs).toContain('# Marker');
		expect(marker?.jsonSchema).toMatchObject({ type: 'object' });
		expect(REGISTRY.describe('sample.dots')?.docs).toContain('# Dots');

		const distance = REGISTRY.describe('sample.distance');
		expect(distance).toMatchObject({
			id: 'sample.distance',
			kind: 'operation',
			constraints: { args: 2, returns: 'number' }
		});
		expect(distance?.docs).toContain('# sample.distance');
		expect(REGISTRY.listExamples('sample distance').map((entry) => entry.id)).toEqual([
			'sample.markers'
		]);
	});

	it('evaluates the distance expression function and its alias safely', () => {
		const fn = REGISTRY.getExpressionFunction('sample.distance');
		expect(fn).toBeDefined();
		expect(REGISTRY.getExpressionFunction('distance')).toBe(fn);
		expect(fn!.evaluate([[0, 0, 0], [3, 4, 0]])).toBe(5);
		expect(fn!.evaluate([[1, 2, 3], [1, 2, 3]])).toBe(0);
		expect(Number.isNaN(fn!.evaluate([[0, 0], [1, 1, 1]]) as number)).toBe(true);
		expect(Number.isNaN(fn!.evaluate(['x', [1, 1, 1]]) as number)).toBe(true);
	});

	it('compiles and evaluates the example through expand, evaluator and expression paths', () => {
		const doc = exampleDocument();
		const validation = validateDocument(doc, { registry: REGISTRY });
		expect(validation.issues).toEqual([]);

		const compiled = compileScene(doc, { fonts, registry: REGISTRY });
		expect(compiled.issues).toEqual([]);
		expect(compiled.ok).toBe(true);

		const runtime = createSceneRuntime(doc, { fonts, registry: REGISTRY });
		expect(runtime.duration).toBe(1);
		const frame = runtime.evaluate(0);
		const byKey = new Map(frame.items.map((item) => [item.key, item]));

		// Declarative expansion: sample.marker -> one derived sphere.
		const sphere = byKey.get('marker-a/sphere');
		expect(sphere?.geometry).toEqual({ kind: 'sphere', params: { radius: 0.35 } });
		expect(sphere?.material?.color).toBe('#93c5fd');

		// Pure evaluator: sample.dots -> three spheres centered in a row.
		const dots = [0, 1, 2].map((index) => byKey.get(`dots-a/dot-${index}`));
		expect(dots.every((item) => item !== undefined)).toBe(true);
		expect(dots[0]?.geometry).toEqual({ kind: 'sphere', params: { radius: 0.12 } });
		expect(dots[0]?.world?.[12]).toBeCloseTo(-0.6, 6);
		expect(dots[1]?.world?.[12]).toBeCloseTo(0, 6);
		expect(dots[2]?.world?.[12]).toBeCloseTo(0.6, 6);

		// Expression function: distance / 5 evaluates to 1 on dots-a opacity.
		expect(dots[0]?.opacity).toBeCloseTo(1, 6);
		expect(byKey.get('label-a')?.text).toBeDefined();
	});

	it('rejects unknown props and reports missing core dependency', () => {
		const doc = exampleDocument();
		const marker = doc.nodes.find((node) => node.id === 'marker-a')!;
		(marker.props as Record<string, unknown>).extra = 1;
		const validation = validateDocument(doc, { registry: REGISTRY });
		expect(validation.ok).toBe(false);
		expect(
			validation.issues.some(
				(issue) => issue.code === 'NODE_TYPE_UNKNOWN_PROP' && issue.nodeId === 'marker-a'
			)
		).toBe(true);

		// Without core, sample cannot resolve its dependency.
		const alone = createRegistry([sampleModule], ENV);
		const resolved = alone.resolve([{ id: 'sample', range: '^0.1.0' }]);
		expect(resolved.issues.map((issue) => issue.code)).toEqual(['MODULE_MISSING']);
		expect(resolved.issues[0]?.params?.module).toBe('core');
	});

	it('unregisters cleanly and refuses duplicate capability ids from another module', () => {
		const registry = createDefaultRegistry();
		const removed = registry.unregister('sample');
		expect(removed).toEqual([
			'sample.distance',
			'sample.dots',
			'sample.marker',
			'sample.markers'
		]);
		expect(registry.getNodeType('sample.marker')).toBeUndefined();
		expect(registry.getExpressionFunction('distance')).toBeUndefined();
		expect(registry.getExample('sample.markers')).toBeUndefined();

		// Another module cannot claim a sample capability id.
		const conflict = registry.register({
			manifest: {
				id: 'other',
				version: '0.1.0',
				title: 'Other',
				summary: 'Other module',
				dependencies: {},
				namespace: 'other'
			},
			nodes: [
				{
					...sampleModule.nodes![0]!,
					id: 'sample.marker'
				}
			]
		});
		expect(conflict[0]?.code).toBe('MODULE_CONFLICT');
		expect(registry.getNodeType('sample.marker')).toBeUndefined();
	});
});
