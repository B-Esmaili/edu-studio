// Module registry: registration, namespace and conflict checks, dependency
// resolution and the capability descriptor (SDK-001, IR-007).

import { z } from 'zod';
import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import { MODULE_ID_PATTERN, NODE_TYPE_ID_PATTERN, SCENE_ID_PATTERN } from '../ir/ids.ts';
import type { ModuleRequirement } from '../ir/types.ts';
import { parseRange, parseSemVer, satisfiesRange } from './semver.ts';
import type {
	AnimationOpDef,
	CapabilityDescriptor,
	CapabilityDetail,
	CapabilityEntry,
	CapabilityKind,
	DomainModule,
	ExampleSummary,
	ExpressionFunctionDef,
	ModuleExample,
	ModuleRegistry,
	NodeTypeDef,
	RegistryEnv,
	SimulationTypeDef
} from './sdk.ts';

const DEFAULT_LIMITS = { nodes: 2000, glyphs: 8000, triangles: 200000, patchOps: 64 };

type ManifestCheck = (name: string, other: string) => boolean;

interface StoredNodeType {
	def: NodeTypeDef;
	moduleId: string;
}

interface StoredExpression {
	def: ExpressionFunctionDef;
	moduleId: string;
	qualifiedName: string;
	keys: string[];
}

interface StoredSimulation {
	def: SimulationTypeDef;
	moduleId: string;
	exposedOutputs: string[];
}

interface StoredAnimation {
	def: AnimationOpDef;
	moduleId: string;
}

interface StoredExample {
	def: ModuleExample;
	moduleId: string;
	key: string;
}

function conflict(module: string, other: string, name: string, hint?: string): Diagnostic {
	return createDiagnostic('MODULE_CONFLICT', {
		params: { module, other, name },
		...(hint !== undefined ? { hint } : {})
	});
}

function isNonEmptyString(value: unknown): value is string {
	return typeof value === 'string' && value.trim().length > 0;
}

function hasFunction(value: unknown): boolean {
	return typeof value === 'function';
}

function hasSchema(value: unknown): boolean {
	return (
		value !== null &&
		typeof value === 'object' &&
		typeof (value as { safeParse?: unknown }).safeParse === 'function'
	);
}

function prefixOf(id: string): string {
	const dot = id.indexOf('.');
	return dot === -1 ? id : id.slice(0, dot);
}

function toJsonSchema(schema: unknown): Record<string, unknown> | undefined {
	try {
		return z.toJSONSchema(schema as z.ZodType, { io: 'input' }) as Record<string, unknown>;
	} catch {
		return undefined;
	}
}

class Registry implements ModuleRegistry {
	private readonly modules = new Map<string, DomainModule>();
	private readonly nodes = new Map<string, StoredNodeType>();
	private readonly expressionsByKey = new Map<string, StoredExpression>();
	private readonly simulations = new Map<string, StoredSimulation>();
	private readonly animations = new Map<string, StoredAnimation>();
	private readonly examples: StoredExample[] = [];
	/** All capability ids (nodes, qualified expressions, simulations, animations, examples). */
	private readonly owners = new Map<string, string>();
	private readonly env: Required<Pick<RegistryEnv, 'engineVersion' | 'irVersion'>> & RegistryEnv;

	constructor(env: RegistryEnv) {
		this.env = { ...env };
	}

	register(module: DomainModule): Diagnostic[] {
		const issues: Diagnostic[] = [];
		const manifest = module?.manifest;
		if (!manifest || typeof manifest !== 'object') {
			return [conflict('?', '(manifest)', 'manifest', 'Module has no manifest.')];
		}
		const id = typeof manifest.id === 'string' ? manifest.id : '?';
		const flag: ManifestCheck = (name, other) => {
			issues.push(conflict(id, other, name));
			return false;
		};

		if (!MODULE_ID_PATTERN.test(id)) {
			flag('manifest id', '(manifest)');
		}
		if (!parseSemVer(manifest.version)) {
			flag('manifest version', '(manifest)');
		}
		if (manifest.namespace !== id) {
			flag('manifest namespace', id);
		}
		if (!isNonEmptyString(manifest.title)) flag('manifest title', id);
		if (!isNonEmptyString(manifest.summary)) flag('manifest summary', id);
		if (this.modules.has(id)) flag('module id', id);

		for (const [depId, range] of Object.entries(manifest.dependencies ?? {})) {
			if (!MODULE_ID_PATTERN.test(depId)) {
				issues.push(conflict(id, id, `dependency ${depId}`));
				continue;
			}
			if (!parseRange(range)) {
				const installed = this.modules.get(depId)?.manifest.version ?? '(not installed)';
				issues.push(
					createDiagnostic('MODULE_VERSION', {
						params: { module: depId, required: range, installed },
						hint: `Unsupported version range "${range}". Use ^x.y.z, >=x.y.z or x.y.z.`
					})
				);
			}
		}

		// ---- Local collections with duplicate checks -----------------------
		const localIds = new Set<string>();
		const claim = (capabilityId: string, other: string): boolean => {
			if (localIds.has(capabilityId)) {
				issues.push(conflict(id, other, capabilityId));
				return false;
			}
			const owner = this.owners.get(capabilityId);
			if (owner !== undefined) {
				issues.push(conflict(id, owner, capabilityId));
				return false;
			}
			localIds.add(capabilityId);
			return true;
		};

		const namespace = manifest.namespace;
		const checkNamespace = (capabilityId: string, label: string): boolean => {
			if (!NODE_TYPE_ID_PATTERN.test(capabilityId)) {
				issues.push(conflict(id, id, label, `"${capabilityId}" is not a namespaced id.`));
				return false;
			}
			const prefix = prefixOf(capabilityId);
			if (prefix === 'core' || prefix === 'primitive') {
				if (id !== 'core') {
					issues.push(
						conflict(id, 'core', label, `"${prefix}.*" is reserved for the core module.`)
					);
					return false;
				}
			} else if (prefix !== namespace) {
				issues.push(
					conflict(id, id, label, `"${capabilityId}" must start with "${namespace}.".`)
				);
				return false;
			}
			return true;
		};

		const nodes = module.nodes ?? [];
		const nodeIds: string[] = [];
		for (const def of nodes) {
			const label = `node ${def?.id ?? '(missing)'}`;
			if (!def || !isNonEmptyString(def.id)) {
				issues.push(conflict(id, id, label));
				continue;
			}
			if (!checkNamespace(def.id, label)) continue;
			if (!hasSchema(def.schema)) {
				issues.push(conflict(id, id, label, 'Node type needs a Zod schema.'));
				continue;
			}
			if (!isNonEmptyString(def.title) || !isNonEmptyString(def.summary) || !Array.isArray(def.tags)) {
				issues.push(conflict(id, id, label, 'Node type needs title, summary and tags.'));
				continue;
			}
			if (claim(def.id, id)) nodeIds.push(def.id);
		}

		const expressionKeys: Array<{ def: ExpressionFunctionDef; keys: string[]; qualifiedName: string }> = [];
		for (const def of module.expressions ?? []) {
			const rawName = typeof def?.name === 'string' ? def.name : '(missing)';
			const qualifiedName = rawName.includes('.') ? rawName : `${namespace}.${rawName}`;
			const label = `expression ${qualifiedName}`;
			if (!isNonEmptyString(def?.name)) {
				issues.push(conflict(id, id, label));
				continue;
			}
			const plainName = rawName.includes('.') ? null : rawName;
			if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(plainName ?? rawName) && !NODE_TYPE_ID_PATTERN.test(rawName)) {
				issues.push(conflict(id, id, label, 'Expression name is not valid.'));
				continue;
			}
			if (rawName.includes('.')) {
				const prefix = prefixOf(rawName);
				if (prefix === 'core' || prefix === 'primitive') {
					if (id !== 'core') {
						issues.push(conflict(id, 'core', label, 'Reserved expression prefix.'));
						continue;
					}
				} else if (prefix !== namespace) {
					issues.push(conflict(id, id, label, `Name must start with "${namespace}.".`));
					continue;
				}
			}
			const arity = def.args;
			const validArity =
				(typeof arity === 'number' && Number.isInteger(arity) && arity >= 0) ||
				(arity !== null &&
					typeof arity === 'object' &&
					Number.isInteger(arity.min) &&
					arity.min >= 0 &&
					(arity.max === undefined || (Number.isInteger(arity.max) && arity.max >= arity.min)));
			if (!validArity || !hasFunction(def.evaluate) || !isNonEmptyString(def.summary)) {
				issues.push(conflict(id, id, label, 'Expression needs a valid arity, summary and evaluate.'));
				continue;
			}
			const keys = plainName === null ? [qualifiedName] : [qualifiedName, plainName];
			let keysOk = true;
			for (const key of keys) {
				if (!claim(key, id)) keysOk = false;
			}
			if (keysOk) expressionKeys.push({ def, keys, qualifiedName });
		}

		const simulationIds: string[] = [];
		for (const def of module.simulations ?? []) {
			const label = `simulation ${def?.id ?? '(missing)'}`;
			if (!def || !isNonEmptyString(def.id)) {
				issues.push(conflict(id, id, label));
				continue;
			}
			if (!checkNamespace(def.id, label)) continue;
			if (
				!hasSchema(def.paramsSchema) ||
				!hasFunction(def.create) ||
				!hasFunction(def.step) ||
				!hasFunction(def.read) ||
				!Array.isArray(def.outputs) ||
				!isNonEmptyString(def.title) ||
				!isNonEmptyString(def.summary)
			) {
				issues.push(conflict(id, id, label, 'Simulation type is missing required fields.'));
				continue;
			}
			if (claim(def.id, id)) simulationIds.push(def.id);
		}

		const animationIds: string[] = [];
		for (const def of module.animations ?? []) {
			const label = `animation ${def?.id ?? '(missing)'}`;
			if (!def || !isNonEmptyString(def.id)) {
				issues.push(conflict(id, id, label));
				continue;
			}
			if (!checkNamespace(def.id, label)) continue;
			if (!isNonEmptyString(def.title) || !isNonEmptyString(def.summary)) {
				issues.push(conflict(id, id, label, 'Animation op needs title and summary.'));
				continue;
			}
			if (claim(def.id, id)) animationIds.push(def.id);
		}

		const examples: Array<{ def: ModuleExample; key: string }> = [];
		for (const example of module.examples ?? []) {
			const rawId = typeof example?.id === 'string' ? example.id : '';
			const key = rawId.includes('.') ? rawId : `${id}.${rawId}`;
			if (!SCENE_ID_PATTERN.test(rawId) || !isNonEmptyString(example.title) || !example.document) {
				issues.push(conflict(id, id, `example ${rawId || '(missing)'}`, 'Example needs id, title and document.'));
				continue;
			}
			if (claim(key, id)) examples.push({ def: example, key });
		}

		if (issues.length > 0) return issues;

		// ---- Commit (atomic) ----------------------------------------------
		this.modules.set(id, module);
		for (const def of nodes) {
			this.nodes.set(def.id, { def, moduleId: id });
			this.owners.set(def.id, id);
		}
		for (const entry of expressionKeys) {
			const stored: StoredExpression = {
				def: entry.def,
				moduleId: id,
				qualifiedName: entry.qualifiedName,
				keys: entry.keys
			};
			for (const key of entry.keys) {
				this.expressionsByKey.set(key, stored);
				this.owners.set(key, id);
			}
		}
		for (const def of module.simulations ?? []) {
			this.simulations.set(def.id, {
				def,
				moduleId: id,
				exposedOutputs: def.outputs.map((o) => o.path)
			});
			this.owners.set(def.id, id);
		}
		for (const def of module.animations ?? []) {
			this.animations.set(def.id, { def, moduleId: id });
			this.owners.set(def.id, id);
		}
		for (const entry of examples) {
			this.examples.push({ def: entry.def, moduleId: id, key: entry.key });
			this.owners.set(entry.key, id);
		}
		return [];
	}

	unregister(id: string): string[] {
		const module = this.modules.get(id);
		if (!module) return [];
		const removed: string[] = [];

		for (const [nodeId, stored] of [...this.nodes]) {
			if (stored.moduleId === id) {
				this.nodes.delete(nodeId);
				this.owners.delete(nodeId);
				removed.push(nodeId);
			}
		}

		const removedExpressionIds = new Set<string>();
		for (const [key, stored] of [...this.expressionsByKey]) {
			if (stored.moduleId === id) {
				this.expressionsByKey.delete(key);
				this.owners.delete(key);
				removedExpressionIds.add(stored.qualifiedName);
			}
		}
		removed.push(...removedExpressionIds);

		for (const [simId, stored] of [...this.simulations]) {
			if (stored.moduleId === id) {
				this.simulations.delete(simId);
				this.owners.delete(simId);
				removed.push(simId);
			}
		}
		for (const [animationId, stored] of [...this.animations]) {
			if (stored.moduleId === id) {
				this.animations.delete(animationId);
				this.owners.delete(animationId);
				removed.push(animationId);
			}
		}
		for (let i = this.examples.length - 1; i >= 0; i--) {
			const stored = this.examples[i]!;
			if (stored.moduleId === id) {
				this.examples.splice(i, 1);
				this.owners.delete(stored.key);
				removed.push(stored.key);
			}
		}

		this.modules.delete(id);
		return removed.sort();
	}

	resolve(requirements: readonly ModuleRequirement[]): { order: string[]; issues: Diagnostic[] } {
		const order: string[] = [];
		const issues: Diagnostic[] = [];
		const reported = new Set<string>();
		const state = new Map<string, 'visiting' | 'done'>();

		const pushIssue = (diagnostic: Diagnostic): void => {
			const key = `${diagnostic.code}:${JSON.stringify(diagnostic.params ?? {})}`;
			if (reported.has(key)) return;
			reported.add(key);
			issues.push(diagnostic);
		};

		const visit = (requirement: ModuleRequirement, stack: string[]): void => {
			const module = this.modules.get(requirement.id);
			if (!module) {
				pushIssue(
					createDiagnostic('MODULE_MISSING', {
						params: { module: requirement.id },
						hint: `Required range: ${requirement.range}`
					})
				);
				return;
			}

			const installed = module.manifest.version;
			const range = parseRange(requirement.range);
			if (!range) {
				pushIssue(
					createDiagnostic('MODULE_VERSION', {
						params: { module: requirement.id, required: requirement.range, installed },
						hint: `Unsupported version range "${requirement.range}". Use ^x.y.z, >=x.y.z or x.y.z.`
					})
				);
			} else {
				const parsedInstalled = parseSemVer(installed);
				if (!parsedInstalled || !satisfiesRange(parsedInstalled, range)) {
					pushIssue(
						createDiagnostic('MODULE_VERSION', {
							params: { module: requirement.id, required: requirement.range, installed }
						})
					);
				}
			}

			const current = state.get(requirement.id);
			if (current === 'done') return;
			if (current === 'visiting') {
				const cycleStart = stack.indexOf(requirement.id);
				const cycle = [...stack.slice(cycleStart), requirement.id].join(' -> ');
				pushIssue(createDiagnostic('MODULE_CYCLE', { params: { cycle } }));
				return;
			}

			state.set(requirement.id, 'visiting');
			const nextStack = [...stack, requirement.id];
			for (const [depId, depRange] of Object.entries(module.manifest.dependencies ?? {})) {
				visit({ id: depId, range: depRange }, nextStack);
			}
			state.set(requirement.id, 'done');
			order.push(requirement.id);
		};

		for (const requirement of requirements) visit(requirement, []);
		return { order, issues };
	}

	getNodeType(id: string): NodeTypeDef | undefined {
		return this.nodes.get(id)?.def;
	}

	listNodeTypes(): string[] {
		return [...this.nodes.keys()].sort();
	}

	getExpressionFunction(name: string): ExpressionFunctionDef | undefined {
		return this.expressionsByKey.get(name)?.def;
	}

	listExpressionFunctions(): string[] {
		const names = new Set<string>();
		for (const stored of this.expressionsByKey.values()) names.add(stored.qualifiedName);
		return [...names].sort();
	}

	getSimulationType(id: string): SimulationTypeDef | undefined {
		return this.simulations.get(id)?.def;
	}

	listSimulationTypes(): string[] {
		return [...this.simulations.keys()].sort();
	}

	capabilityDescriptor(): CapabilityDescriptor {
		const modules = [...this.modules.values()]
			.map((module) => {
				const manifest = module.manifest;
				const namespaces = new Set<string>([manifest.namespace]);
				for (const prefix of this.namespacesOfModule(manifest.id)) namespaces.add(prefix);
				return {
					id: manifest.id,
					version: manifest.version,
					title: manifest.title,
					...(manifest.titleFa !== undefined ? { titleFa: manifest.titleFa } : {}),
					summary: manifest.summary,
					namespaces: [...namespaces].sort(),
					examples: this.examples
						.filter((entry) => entry.moduleId === manifest.id)
						.map((entry) => entry.def.id)
				};
			})
			.sort((a, b) => a.id.localeCompare(b.id));

		const entry = (
			id: string,
			source: {
				title?: string;
				titleFa?: string;
				summary: string;
				tags?: string[];
				mvp?: boolean;
			},
			fallbackTitle?: string
		): CapabilityEntry => ({
			id,
			title: source.title ?? fallbackTitle ?? id,
			...(source.titleFa !== undefined ? { titleFa: source.titleFa } : {}),
			summary: source.summary,
			tags: source.tags ?? [],
			...(source.mvp !== undefined ? { mvp: source.mvp } : {})
		});

		const nodes = [...this.nodes.entries()]
			.map(([id, stored]) => entry(id, stored.def))
			.sort((a, b) => a.id.localeCompare(b.id));
		const seenExpressions = new Set<string>();
		const operations: CapabilityEntry[] = [];
		for (const stored of this.expressionsByKey.values()) {
			if (seenExpressions.has(stored.qualifiedName)) continue;
			seenExpressions.add(stored.qualifiedName);
			operations.push(entry(stored.qualifiedName, stored.def, stored.def.name));
		}
		operations.sort((a, b) => a.id.localeCompare(b.id));
		const simulations = [...this.simulations.entries()]
			.map(([id, stored]) => entry(id, stored.def))
			.sort((a, b) => a.id.localeCompare(b.id));
		const animations = [...this.animations.entries()]
			.map(([id, stored]) => entry(id, stored.def))
			.sort((a, b) => a.id.localeCompare(b.id));

		return {
			schemaVersion: 1,
			engine: {
				name: 'edu-studio',
				version: this.env.engineVersion,
				irVersion: this.env.irVersion
			},
			locales: this.env.locales ?? [],
			fonts: this.env.fonts ?? [],
			modules,
			kinds: {
				node: nodes,
				animation: animations,
				simulation: simulations,
				interaction: [],
				operation: operations
			},
			limits: { ...DEFAULT_LIMITS, ...(this.env.limits ?? {}) }
		};
	}

	private namespacesOfModule(moduleId: string): string[] {
		const prefixes = new Set<string>();
		for (const stored of this.nodes.values()) {
			if (stored.moduleId === moduleId) prefixes.add(prefixOf(stored.def.id));
		}
		for (const stored of this.simulations.values()) {
			if (stored.moduleId === moduleId) prefixes.add(prefixOf(stored.def.id));
		}
		for (const stored of this.animations.values()) {
			if (stored.moduleId === moduleId) prefixes.add(prefixOf(stored.def.id));
		}
		return [...prefixes];
	}

	describe(id: string): CapabilityDetail | undefined {
		const node = this.nodes.get(id);
		if (node) {
			const module = this.modules.get(node.moduleId);
			return {
				id,
				kind: 'node',
				title: node.def.title,
				...(node.def.titleFa !== undefined ? { titleFa: node.def.titleFa } : {}),
				summary: node.def.summary,
				tags: node.def.tags,
				jsonSchema: toJsonSchema(node.def.schema),
				...(module?.docs?.[id] !== undefined ? { docs: module.docs[id] } : {}),
				...(node.def.animatable !== undefined ? { animatablePaths: node.def.animatable } : {}),
				constraints: {
					container: node.def.container === true,
					...(node.def.mvp !== undefined ? { mvp: node.def.mvp } : {})
				},
				examples: this.examplesFor(node.moduleId)
			};
		}

		const stored = [...new Set(this.expressionsByKey.values())].find(
			(entry) => entry.qualifiedName === id || entry.keys.includes(id)
		);
		if (stored) {
			const module = this.modules.get(stored.moduleId);
			return {
				id: stored.qualifiedName,
				kind: 'operation',
				title: stored.def.title ?? stored.def.name,
				...(stored.def.titleFa !== undefined ? { titleFa: stored.def.titleFa } : {}),
				summary: stored.def.summary,
				tags: stored.def.tags ?? [],
				...(module?.docs?.[stored.qualifiedName] !== undefined
					? { docs: module.docs[stored.qualifiedName] }
					: {}),
				constraints: { args: stored.def.args, returns: stored.def.returns }
			};
		}

		const simulation = this.simulations.get(id);
		if (simulation) {
			const module = this.modules.get(simulation.moduleId);
			return {
				id,
				kind: 'simulation',
				title: simulation.def.title,
				...(simulation.def.titleFa !== undefined ? { titleFa: simulation.def.titleFa } : {}),
				summary: simulation.def.summary,
				tags: simulation.def.tags,
				jsonSchema: toJsonSchema(simulation.def.paramsSchema),
				...(module?.docs?.[id] !== undefined ? { docs: module.docs[id] } : {}),
				constraints: {
					defaultDt: simulation.def.defaultDt,
					outputs: simulation.def.outputs
				}
			};
		}

		const animation = this.animations.get(id);
		if (animation) {
			const module = this.modules.get(animation.moduleId);
			return {
				id,
				kind: 'animation',
				title: animation.def.title,
				...(animation.def.titleFa !== undefined ? { titleFa: animation.def.titleFa } : {}),
				summary: animation.def.summary,
				tags: animation.def.tags ?? [],
				...(module?.docs?.[id] !== undefined ? { docs: module.docs[id] } : {})
			};
		}
		return undefined;
	}

	listExamples(query?: string): ExampleSummary[] {
		const needle = query?.trim().toLowerCase();
		return this.examples
			.filter((entry) => {
				if (!needle) return true;
				const text = `${entry.key} ${entry.def.title} ${entry.def.summary ?? ''}`.toLowerCase();
				return needle.split(/\s+/).every((word) => text.includes(word));
			})
			.map((entry) => ({
				id: entry.key,
				title: entry.def.title,
				module: entry.moduleId,
				...(entry.def.summary !== undefined ? { summary: entry.def.summary } : {})
			}))
			.sort((a, b) => a.id.localeCompare(b.id));
	}

	getExample(key: string): ModuleExample | undefined {
		const entry = this.examples.find((stored) => stored.key === key);
		return entry?.def;
	}

	private examplesFor(moduleId: string): ModuleExample[] {
		return this.examples.filter((entry) => entry.moduleId === moduleId).map((entry) => entry.def);
	}
}

export function createRegistry(modules: readonly DomainModule[], env: RegistryEnv): ModuleRegistry {
	const registry = new Registry(env);
	for (const module of modules) {
		const issues = registry.register(module);
		if (issues.length > 0) {
			const summary = issues.map((issue) => `${issue.code}:${JSON.stringify(issue.params)}`).join('; ');
			throw new Error(`Module registration failed: ${summary}`);
		}
	}
	return registry;
}

export function describe(id: string, registry: ModuleRegistry): CapabilityDetail | undefined {
	return registry.describe(id);
}

// Helper used by tests and future tooling to list all capability kinds.
export const CAPABILITY_KINDS: readonly CapabilityKind[] = [
	'node',
	'animation',
	'simulation',
	'interaction',
	'operation'
];

// Registration capture is wired through stored simulation outputs during commit.
