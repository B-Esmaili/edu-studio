// SDK-002 and SDK-003 gates: every registered capability has describe output,
// docs and a JSON schema, and every module example passes validate + compile +
// evaluate (the smoke render gate) in English and Persian.

import { describe, expect, it } from 'vitest';
import { createAppRegistry, appModules, findExampleDocument } from '../../src/lib/modules/index.ts';
import { validateDocument } from '../../src/lib/core/scene/validate.ts';
import { compileScene } from '../../src/lib/core/scene/compile.ts';
import { createSceneRuntime } from '../../src/lib/core/scene/runtime.ts';

const REGISTRY = createAppRegistry();

describe('module capability gates (SDK-002)', () => {
	it('describes every capability with title, summary, tags, docs and schema', () => {
		const descriptor = REGISTRY.capabilityDescriptor();
		const groups = ['node', 'simulation', 'animation', 'operation'] as const;
		const ids = new Set<string>();
		for (const group of groups) {
			const entries = descriptor.kinds[group];
			if (group === 'animation') {
				expect(Array.isArray(entries)).toBe(true);
			} else {
				expect(entries.length, group).toBeGreaterThan(0);
			}
			for (const entry of entries) {
				ids.add(entry.id);
				expect(entry.title.trim().length, `${entry.id} title`).toBeGreaterThan(0);
				expect(entry.summary.trim().length, `${entry.id} summary`).toBeGreaterThan(0);
				expect(Array.isArray(entry.tags), `${entry.id} tags`).toBe(true);
				const detail = REGISTRY.describe(entry.id);
				expect(detail, `${entry.id} describe`).toBeDefined();
				expect(detail?.id, `${entry.id} describe id`).toBe(entry.id);
				expect(detail?.summary, `${entry.id} describe summary`).toBe(entry.summary);
				expect(detail?.docs?.trim().startsWith('# '), `${entry.id} docs`).toBe(true);
				expect((detail?.docs ?? '').length, `${entry.id} docs length`).toBeGreaterThan(20);
				if (group === 'node' || group === 'simulation') {
					expect(detail?.jsonSchema, `${entry.id} jsonSchema`).toMatchObject({ type: 'object' });
				}
			}
		}
		expect(ids.has('core.text')).toBe(true);
		expect(ids.has('math.projection')).toBe(true);
		expect(ids.has('math.ode')).toBe(true);
		expect(ids.has('math.matMul')).toBe(true);
		expect(ids.has('sample.marker')).toBe(true);
		expect(ids.has('sample.twice')).toBe(true);
		expect(ids.has('physics.kinematics')).toBe(true);
		expect(ids.has('physics.spring')).toBe(true);
		expect(ids.has('physics.pendulum')).toBe(true);
		expect(ids.has('physics.collisions')).toBe(true);
		expect(ids.has('physics.snell')).toBe(true);
	});

	it('has no docs entries for unknown capabilities', () => {
		const descriptor = REGISTRY.capabilityDescriptor();
		const ids = new Set<string>();
		for (const group of ['node', 'simulation', 'animation', 'operation'] as const) {
			for (const entry of descriptor.kinds[group]) ids.add(entry.id);
		}
		for (const module of appModules()) {
			const moduleId = module.manifest.id;
			for (const key of Object.keys(module.docs ?? {})) {
				expect(ids.has(key), `${moduleId} docs key ${key}`).toBe(true);
			}
		}
	});

	it('returns undefined from describe for unknown capability ids', () => {
		expect(REGISTRY.describe('math.missing')).toBeUndefined();
		expect(REGISTRY.describe('sample.unknown')).toBeUndefined();
		expect(REGISTRY.describe('')).toBeUndefined();
	});

	it('resolves all app module requirements in dependency order', () => {
		const descriptor = REGISTRY.capabilityDescriptor();
		const requirements = descriptor.modules.map((module) => ({
			id: module.id,
			range: `^${module.version}`
		}));
		const resolved = REGISTRY.resolve(requirements);
		expect(resolved.issues).toEqual([]);
		expect(resolved.order).toEqual(['core', 'math', 'physics', 'sample']);
	});

	it('lists every module capability in the descriptor and registry lookups', () => {
		const descriptor = REGISTRY.capabilityDescriptor();
		const nodeIds = new Set(descriptor.kinds.node.map((entry) => entry.id));
		const operationIds = new Set(descriptor.kinds.operation.map((entry) => entry.id));
		const simulationIds = new Set(descriptor.kinds.simulation.map((entry) => entry.id));
		for (const id of REGISTRY.listNodeTypes()) expect(nodeIds.has(id), id).toBe(true);
		for (const id of REGISTRY.listExpressionFunctions()) expect(operationIds.has(id), id).toBe(true);
		for (const id of REGISTRY.listSimulationTypes()) expect(simulationIds.has(id), id).toBe(true);
		for (const module of descriptor.modules) {
			expect(module.version.trim().length > 0, `${module.id} version`).toBe(true);
			expect(module.summary.trim().length > 0, `${module.id} summary`).toBe(true);
			expect(module.namespaces.length, `${module.id} namespaces`).toBeGreaterThan(0);
		}
	});
});

describe('module example gate (SDK-003)', () => {
	it('validates, compiles and evaluates every example without errors', () => {
		const listed = new Map(REGISTRY.listExamples().map((example) => [example.id, example]));
		const descriptor = REGISTRY.capabilityDescriptor();
		const declared = appModules().reduce((count, module) => count + (module.examples?.length ?? 0), 0);
		let checked = 0;
		for (const module of appModules()) {
			const moduleId = module.manifest.id;
			for (const example of module.examples ?? []) {
				const key = example.id.includes('.') ? example.id : `${moduleId}.${example.id}`;
				expect(listed.has(key), `${key} listed`).toBe(true);
				expect(listed.get(key)?.module, `${key} module`).toBe(moduleId);
				expect(findExampleDocument(key), `${key} example picker lookup`).toEqual(example.document);
				expect(
					descriptor.modules.find((item) => item.id === moduleId)?.examples,
					`${key} in descriptor`
				).toContain(example.id);
				const validation = validateDocument(example.document, { registry: REGISTRY });
				expect(
					validation.issues.filter((issue) => issue.severity === 'error'),
					`${key} validation`
				).toEqual([]);
				const compiled = compileScene(example.document, { registry: REGISTRY });
				expect(compiled.ok, `${key} compile`).toBe(true);
				const runtime = createSceneRuntime(example.document, { registry: REGISTRY });
				for (const time of [0, 1.4]) {
					const state = runtime.evaluate(time);
					expect(state.items.length, `${key} items at ${time}`).toBeGreaterThan(0);
					for (const item of state.items) {
						expect([...item.world].every(Number.isFinite), `${key} ${item.key} world`).toBe(true);
						expect(Number.isFinite(item.opacity), `${key} ${item.key} opacity`).toBe(true);
						if (item.type === 'core.text') {
							expect(item.text?.text.trim().length, `${key} ${item.key} text`).toBeGreaterThan(0);
						}
					}
				}
				const fa = runtime.evaluate(1, undefined, { contentLocale: 'fa' });
				expect(fa.items.length, `${key} fa items`).toBeGreaterThan(0);
				checked += 1;
			}
		}
		expect(checked).toBe(declared);
		expect(checked).toBe(16);
		expect(listed.size).toBe(declared);
		expect(findExampleDocument('core.unknown-example')).toBeUndefined();
	});
});
