// SDK-002 docs completeness contract: every built-in module capability has
// complete metadata (title, summary, tags) and markdown docs, the capability
// descriptor lists every capability, and describe() returns schema and docs.

import { describe, expect, it } from 'vitest';
import { MODULE_ID_PATTERN, NODE_TYPE_ID_PATTERN } from '../../src/lib/core/ir/ids.ts';
import { parseSemVer } from '../../src/lib/core/module/semver.ts';
import type { CapabilityKind, DomainModule } from '../../src/lib/core/module/sdk.ts';
import { BUILTIN_MODULES } from '../../src/lib/modules/index.ts';
import { createDefaultRegistry } from '../../src/lib/modules/registry.ts';

const REGISTRY = createDefaultRegistry();

function qualifiedName(module: DomainModule, name: string): string {
	return name.includes('.') ? name : `${module.manifest.namespace}.${name}`;
}

/** Capability ids in the module that need descriptor entries and docs. */
function capabilityIds(module: DomainModule): string[] {
	const ids: string[] = [];
	for (const node of module.nodes ?? []) ids.push(node.id);
	for (const expression of module.expressions ?? []) ids.push(qualifiedName(module, expression.name));
	for (const simulation of module.simulations ?? []) ids.push(simulation.id);
	for (const animation of module.animations ?? []) ids.push(animation.id);
	return ids;
}

const KIND_BY_SOURCE: Record<string, CapabilityKind> = {
	node: 'node',
	expression: 'operation',
	simulation: 'simulation',
	animation: 'animation'
};

describe('module docs completeness (SDK-002)', () => {
	it('registers at least two modules including core and sample', () => {
		const ids = BUILTIN_MODULES.map((module) => module.manifest.id);
		expect(ids).toContain('core');
		expect(ids).toContain('sample');
		const descriptor = REGISTRY.capabilityDescriptor();
		expect(descriptor.modules.map((module) => module.id)).toEqual([...ids].sort());
	});

	it('has complete manifests, metadata and docs for every capability', () => {
		for (const module of BUILTIN_MODULES) {
			const manifest = module.manifest;
			const label = manifest.id;
			expect(MODULE_ID_PATTERN.test(manifest.id), `${label} id`).toBe(true);
			expect(parseSemVer(manifest.version), `${label} version`).toBeDefined();
			expect(manifest.namespace, `${label} namespace`).toBe(manifest.id);
			expect(manifest.title.trim().length, `${label} title`).toBeGreaterThan(0);
			expect(manifest.summary.trim().length, `${label} summary`).toBeGreaterThan(0);
			expect(typeof module.docs, `${label} docs table`).toBe('object');

			const ids = capabilityIds(module);
			expect(ids.length, `${label} has capabilities`).toBeGreaterThan(0);
			for (const id of ids) {
				const docs = module.docs?.[id];
				expect(docs, `${label} docs for ${id}`).toBeTypeOf('string');
				expect(docs!.trim().length, `${label} docs for ${id} not empty`).toBeGreaterThan(0);
				expect(docs!.trimStart().startsWith('#'), `${label} docs for ${id} has a heading`).toBe(
					true
				);
			}
			const docKeys = Object.keys(module.docs ?? {});
			expect(docKeys.sort(), `${label} docs keys match capabilities`).toEqual([...ids].sort());

			for (const node of module.nodes ?? []) {
				expect(NODE_TYPE_ID_PATTERN.test(node.id), `${node.id} id pattern`).toBe(true);
				expect(node.title.trim().length, `${node.id} title`).toBeGreaterThan(0);
				expect(node.summary.trim().length, `${node.id} summary`).toBeGreaterThan(0);
				expect(node.tags.length > 0, `${node.id} tags`).toBe(true);
				expect(typeof node.schema?.safeParse, `${node.id} schema`).toBe('function');
			}
			for (const expression of module.expressions ?? []) {
				expect(expression.summary.trim().length, `${expression.name} summary`).toBeGreaterThan(0);
				expect((expression.tags ?? []).length > 0, `${expression.name} tags`).toBe(true);
				expect(typeof expression.evaluate, `${expression.name} evaluate`).toBe('function');
			}
			for (const simulation of module.simulations ?? []) {
				expect(simulation.tags.length > 0, `${simulation.id} tags`).toBe(true);
				expect(typeof simulation.paramsSchema?.safeParse, `${simulation.id} schema`).toBe('function');
			}
			for (const animation of module.animations ?? []) {
				expect((animation.tags ?? []).length > 0, `${animation.id} tags`).toBe(true);
			}
			for (const example of module.examples ?? []) {
				expect(example.id.length, `${label} example id`).toBeGreaterThan(0);
				expect(example.title.trim().length, `${label}.${example.id} title`).toBeGreaterThan(0);
				expect(example.summary?.trim().length ?? 0, `${label}.${example.id} summary`).toBeGreaterThan(
					0
				);
				expect(example.document, `${label}.${example.id} document`).toBeDefined();
			}
		}
	});

	it('exposes every capability in the descriptor and through describe()', () => {
		const descriptor = REGISTRY.capabilityDescriptor();
		expect(descriptor.schemaVersion).toBe(1);
		expect(descriptor.locales.map((locale) => locale.code)).toEqual(['en', 'fa']);
		expect(descriptor.fonts.length).toBeGreaterThan(0);

		const entries = Object.entries(descriptor.kinds).flatMap(([kind, list]) =>
			list.map((entry) => ({ kind, entry }))
		);
		const ids = new Set(entries.map(({ entry }) => entry.id));
		for (const module of BUILTIN_MODULES) {
			for (const id of capabilityIds(module)) {
				expect(ids.has(id), `${module.manifest.id} capability ${id} in descriptor`).toBe(true);
			}
		}

		for (const { kind, entry } of entries) {
			expect(entry.title.trim().length, `${kind} ${entry.id} title`).toBeGreaterThan(0);
			expect(entry.summary.trim().length, `${kind} ${entry.id} summary`).toBeGreaterThan(0);
			expect(Array.isArray(entry.tags), `${kind} ${entry.id} tags array`).toBe(true);
			expect(entry.tags.length, `${kind} ${entry.id} has tags`).toBeGreaterThan(0);

			const detail = REGISTRY.describe(entry.id);
			expect(detail, `describe(${entry.id})`).toBeDefined();
			expect(detail!.id).toBe(entry.id);
			expect(detail!.kind).toBe(kind);
			expect(detail!.title.trim().length, `describe ${entry.id} title`).toBeGreaterThan(0);
			expect(detail!.summary.trim().length, `describe ${entry.id} summary`).toBeGreaterThan(0);
			expect(detail!.docs?.trim().length ?? 0, `describe ${entry.id} docs`).toBeGreaterThan(0);
			if (kind === 'node' || kind === 'simulation') {
				expect(detail!.jsonSchema, `describe ${entry.id} jsonSchema`).toMatchObject({
					type: 'object'
				});
			}
			if (kind === 'operation') {
				expect(detail!.constraints, `describe ${entry.id} constraints`).toMatchObject({
					returns: expect.any(String)
				});
			}
		}
	});

	it('lists module examples in the descriptor and through listExamples()', () => {
		const descriptor = REGISTRY.capabilityDescriptor();
		for (const module of BUILTIN_MODULES) {
			const summary = descriptor.modules.find((entry) => entry.id === module.manifest.id)!;
			expect(summary.namespaces).toContain(module.manifest.namespace);
			expect(summary.examples).toEqual((module.examples ?? []).map((example) => example.id));
			for (const example of module.examples ?? []) {
				const key = `${module.manifest.id}.${example.id}`;
				const listed = REGISTRY.listExamples().find((entry) => entry.id === key);
				expect(listed, `listExamples has ${key}`).toBeDefined();
				expect(listed!.module).toBe(module.manifest.id);
				expect(REGISTRY.getExample(key)?.document).toEqual(example.document);
			}
		}
	});

	it('maps every capability kind to the expected describe kind', () => {
		for (const module of BUILTIN_MODULES) {
			for (const node of module.nodes ?? []) {
				expect(REGISTRY.describe(node.id)?.kind).toBe(KIND_BY_SOURCE.node);
			}
			for (const expression of module.expressions ?? []) {
				expect(REGISTRY.describe(qualifiedName(module, expression.name))?.kind).toBe(
					KIND_BY_SOURCE.expression
				);
			}
			for (const simulation of module.simulations ?? []) {
				expect(REGISTRY.describe(simulation.id)?.kind).toBe(KIND_BY_SOURCE.simulation);
			}
			for (const animation of module.animations ?? []) {
				expect(REGISTRY.describe(animation.id)?.kind).toBe(KIND_BY_SOURCE.animation);
			}
		}
	});
});
