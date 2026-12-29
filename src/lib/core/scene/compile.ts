// Compile pipeline for scene documents (docs sections 6.10, 9.2, IR-006).
//
// compileScene(doc, env) is a pure function. It validates, normalizes defaults,
// resolves modules and node types, expands semantic nodes, compiles
// expressions, flattens timeline groups into sorted tracks, compiles
// simulations, collects resources and checks budgets. The input document is
// never changed. Geometry buffers and glyph meshes are not built here.

import {
	createDiagnostic,
	type Diagnostic,
	type ValidationStats
} from '../ir/diagnostics.ts';
import { SceneDocumentSchema } from '../ir/schema.ts';
import type {
	GeometrySpec,
	LocalizedText,
	ParameterDef,
	SceneDocument,
	SceneNode
} from '../ir/types.ts';
import { CURRENT_IR_VERSION } from '../ir/version.ts';
import {
	compileExpression,
	parameterExprType,
	type AstNode,
	type ExprType,
	type FunctionSignature
} from '../expr/index.ts';
import type { ExpansionContext, ModuleRegistry } from '../module/sdk.ts';
import {
	DEFAULT_BUDGET_LIMITS,
	checkBudgets,
	countGlyphs,
	estimateGeometryTriangles,
	type BudgetLimits,
	type BudgetReport,
	type BudgetUsage
} from './budgets.ts';
import {
	compileTimeline,
	type ResolvedTrack,
	type TimelineRegistry
} from '../animation/compile.ts';
import {
	DEFAULT_FONT_FAMILY,
	DEFAULT_SIMULATION_DT,
	normalizeDocument,
	resolveLocalizedText,
	type NormalizedDocument,
	type NormalizedNode,
	type NormalizedSettings
} from './normalize.ts';
import { sortDiagnostics, validateDocument, type ValidationRegistry } from './validate.ts';
import { resolveSimulationParams } from './simulate.ts';

// ---------------------------------------------------------------------------
// Public contract
// ---------------------------------------------------------------------------

export interface CompileEnv {
	registry?: ModuleRegistry;
	limits?: Partial<BudgetLimits>;
}

export type { ResolvedTrack } from '../animation/compile.ts';

export interface CompiledExpressionBinding {
	path: string;
	source: string;
	ast: AstNode | null;
	type: ExprType | null;
}

export interface CompiledSimulation {
	id: string;
	type: string;
	params: Record<string, unknown>;
	dt: number;
	seed: number;
	checkpointEvery: number;
	maxSteps: number;
	snapshotAtStart: boolean;
	outputs: string[];
	/** Steps to reach the scene duration, capped at maxSteps. */
	estimatedSteps: number;
}

export interface CompileResources {
	/** Definition keys and `node:<id>` entries that carry geometry. */
	geometrySpecs: string[];
	fonts: string[];
	textKeys: string[];
	mathKeys: string[];
}

export interface CompiledScene {
	irVersion: number;
	sceneId: string;
	revision: number;
	defaultLocale: string;
	contentLocale: string;
	settings: NormalizedSettings;
	/** Normalized node tree (defaults filled). */
	nodes: NormalizedNode[];
	/** Expanded derived nodes keyed by semantic node id. */
	derivedNodes: Record<string, SceneNode[]>;
	tracks: ResolvedTrack[];
	/** Explicit settings.timeline.duration, or the latest track end. */
	duration: number;
	parameters: ParameterDef[];
	simulations: CompiledSimulation[];
	expressions: Record<string, CompiledExpressionBinding>;
	resources: CompileResources;
	/** Normalized geometry definitions, keyed by scene id. */
	definitions: Record<string, GeometrySpec>;
	stats: ValidationStats;
	budget: BudgetReport;
}

export interface CompileResult {
	ok: boolean;
	compiled?: CompiledScene;
	issues: Diagnostic[];
}

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

function formatLocalizedNumber(
	value: number,
	count: number | undefined,
	digits: 'latin' | 'native',
	locale: string
): string {
	if (!Number.isFinite(value)) return String(value);
	const decimals = count === undefined ? 2 : Math.max(0, Math.min(10, Math.floor(count)));
	let text = value.toFixed(decimals);
	if (count === undefined) text = text.replace(/\.?0+$/, '');
	const base = locale.trim().toLowerCase().split('-')[0] ?? '';
	if (digits === 'native' && base === 'fa') {
		text = text.replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
	}
	return text;
}

interface MutableExpansionState {
	issues: Diagnostic[];
	derivedNodes: Record<string, SceneNode[]>;
	derivedCount: number;
	seenIds: Set<string>;
}

function collectAuthoredIds(nodes: readonly SceneNode[], into: Set<string>): void {
	for (const node of nodes) {
		into.add(node.id);
		if (node.children) collectAuthoredIds(node.children, into);
	}
}

function expandTree(
	nodes: readonly NormalizedNode[],
	registry: ModuleRegistry | undefined,
	settings: NormalizedSettings,
	state: MutableExpansionState
): void {
	const expandNode = (node: NormalizedNode, path: string): void => {
		const def = registry?.getNodeType(node.type);
		if (def?.expand) {
			const ctx: ExpansionContext = {
				derivedId: (slot) => `${node.id}/${slot}`,
				expr: (source) => ({ $expr: source }),
				formatNumber: (value, count) =>
					formatLocalizedNumber(value, count, settings.digits, settings.contentLocale)
			};
			try {
				const derived = def.expand(node, ctx);
				if (Array.isArray(derived) && derived.length > 0) {
					derived.forEach((derivedNode, index) => {
						const id = derivedNode?.id;
						if (typeof id === 'string') {
							if (state.seenIds.has(id)) {
								state.issues.push(
									createDiagnostic('IR_ID_DUPLICATE', {
										path: `${path}/derived/${index}/id`,
										nodeId: node.id,
										params: { id },
										hint: `The expanded node id "${id}" is not unique.`
									})
								);
							} else {
								state.seenIds.add(id);
							}
						}
						state.derivedCount += 1;
					});
					const list = state.derivedNodes[node.id];
					if (list) list.push(...derived);
					else state.derivedNodes[node.id] = [...derived];
				}
			} catch (error) {
				const detail = error instanceof Error ? error.message : String(error);
				state.issues.push(
					createDiagnostic('RENDER_ITEM_FAILED', {
						severity: 'error',
						path,
						nodeId: node.id,
						params: { id: node.id, detail },
						hint: 'The node type expand function failed.'
					})
				);
			}
		}
		node.children?.forEach((child, index) => expandNode(child, `${path}/children/${index}`));
	};
	nodes.forEach((node, index) => expandNode(node, `nodes/${index}`));
}

// ---------------------------------------------------------------------------
// Expression compilation
// ---------------------------------------------------------------------------

function compileExpressions(
	doc: NormalizedDocument,
	registry: ModuleRegistry | undefined,
	issues: Diagnostic[]
): Record<string, CompiledExpressionBinding> {
	const parameters: Record<string, ExprType> = {};
	for (const parameter of doc.parameters) {
		parameters[parameter.id] = parameterExprType(parameter);
	}
	const functionLookup = (name: string): FunctionSignature | undefined =>
		registry?.getExpressionFunction(name);
	const bindings: Record<string, CompiledExpressionBinding> = {};

	const walk = (value: unknown, path: string, depth: number): void => {
		if (value === null || typeof value !== 'object' || depth > 64) return;
		if (Array.isArray(value)) {
			value.forEach((item, index) => walk(item, `${path}/${index}`, depth + 1));
			return;
		}
		const record = value as Record<string, unknown>;
		if (typeof record.$expr === 'string') {
			const source = record.$expr;
			const compiled = compileExpression(source, {
				path,
				parameters,
				functionLookup
			});
			issues.push(...compiled.issues);
			bindings[path] = { path, source, ast: compiled.ast, type: compiled.type };
			return;
		}
		if (record.$sim !== undefined) return;
		for (const [key, child] of Object.entries(record)) {
			// Geometry specs use their own evaluators (u/v, function curves) and
			// are checked by validate.walkGeometry, not compiled as prop bindings.
			if (key === 'geometry' && path.endsWith('/props')) continue;
			if (key === 'geometries' && path === 'definitions') continue;
			walk(child, path ? `${path}/${key}` : key, depth + 1);
		}
	};
	walk(doc, '', 0);

	const sorted: Record<string, CompiledExpressionBinding> = {};
	for (const key of Object.keys(bindings).sort()) {
		sorted[key] = bindings[key]!;
	}
	return sorted;
}

// ---------------------------------------------------------------------------
// Timeline flattening (owned by core/animation, ANIM-001)
// ---------------------------------------------------------------------------

function flattenTimeline(doc: NormalizedDocument, registry: ModuleRegistry | undefined) {
	return compileTimeline(doc, {
		...(registry ? { registry: registry as unknown as TimelineRegistry } : {})
	});
}

// ---------------------------------------------------------------------------
// Simulations
// ---------------------------------------------------------------------------

function compileSimulations(
	doc: NormalizedDocument,
	original: SceneDocument,
	registry: ModuleRegistry | undefined,
	duration: number,
	issues: Diagnostic[]
): CompiledSimulation[] {
	const result: CompiledSimulation[] = [];
	const defaultParams: Record<string, unknown> = {};
	for (const parameter of doc.parameters) {
		defaultParams[parameter.id] = parameter.type === 'vec3' ? [...parameter.default] : parameter.default;
	}
	const functionLookup = registry
		? (name: string) => registry.getExpressionFunction(name)
		: undefined;
	doc.simulations.forEach((simulation, index) => {
		const simType = registry?.getSimulationType(simulation.type);
		if (registry && !simType) {
			issues.push(
				createDiagnostic('SIM_TYPE_UNKNOWN', {
					path: `simulations/${index}/type`,
					params: { type: simulation.type }
				})
			);
		}
		let outputs: string[] = [];
		if (simType) {
			outputs = simType.outputs.map((output) => output.path);
			// Validate the params with default parameter values; runtime resolves
			// the same `$expr` values with the current overrides.
			const resolvedParams = resolveSimulationParams(
				simulation.params,
				defaultParams,
				duration,
				functionLookup
			);
			const parsed = simType.paramsSchema.safeParse(resolvedParams);
			if (!parsed.success) {
				for (const issue of parsed.error.issues) {
					const local = issue.path.map((part) => String(part)).join('/');
					issues.push(
						createDiagnostic('SIM_PARAM_INVALID', {
							path: local ? `simulations/${index}/params/${local}` : `simulations/${index}/params`,
							params: { id: simulation.id, name: local || '(params)' },
							hint: issue.message
						})
					);
				}
			}
		}

		const explicitDt = original.simulations[index]?.dt;
		const dt = explicitDt ?? simType?.defaultDt ?? simulation.dt ?? DEFAULT_SIMULATION_DT;
		const maxSteps = simulation.maxSteps;
		const desiredSteps = dt > 0 ? Math.max(0, Math.ceil(duration / dt)) : 0;
		const estimatedSteps = Math.min(maxSteps, desiredSteps);
		if (desiredSteps > maxSteps) {
			issues.push(
				createDiagnostic('SIM_BUDGET_EXCEEDED', {
					path: `simulations/${index}`,
					params: { id: simulation.id, limit: maxSteps },
					hint: 'Increase maxSteps or shorten the timeline.'
				})
			);
		}

		result.push({
			id: simulation.id,
			type: simulation.type,
			params: simulation.params,
			dt,
			seed: simulation.seed,
			checkpointEvery: simulation.checkpointEvery,
			maxSteps,
			snapshotAtStart: simulation.snapshotAtStart,
			outputs,
			estimatedSteps
		});
	});
	return result;
}

// ---------------------------------------------------------------------------
// Resources and budgets
// ---------------------------------------------------------------------------

function looksLikeLocalizedText(value: unknown): value is LocalizedText {
	if (typeof value === 'string') return true;
	if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
	const record = value as Record<string, unknown>;
	if (record.localized !== undefined) return typeof record.localized === 'object' && record.localized !== null;
	return typeof record.text === 'string';
}

function collectRefs(spec: GeometrySpec, into: Set<string>, depth = 0): void {
	if (depth > 16) return;
	switch (spec.kind) {
		case 'ref':
			into.add(spec.ref);
			return;
		case 'extrude':
		case 'revolve':
		case 'instances':
		case 'transform':
			collectRefs(spec.of, into, depth + 1);
			return;
		case 'sweep':
			collectRefs(spec.profile, into, depth + 1);
			return;
		case 'loft':
			for (const section of spec.sections) collectRefs(section, into, depth + 1);
			return;
		case 'merge':
			for (const item of spec.of) collectRefs(item, into, depth + 1);
			return;
		default:
			return;
	}
}

interface ResourceState {
	geometrySpecs: Set<string>;
	fonts: Set<string>;
	textKeys: Set<string>;
	mathKeys: Set<string>;
	glyphs: number;
	estTriangles: number;
	usedDefinitions: Set<string>;
	usedFontFamily: boolean;
	issues: Diagnostic[];
}

function collectResources(
	doc: NormalizedDocument,
	settings: NormalizedSettings
): ResourceState {
	const state: ResourceState = {
		geometrySpecs: new Set(),
		fonts: new Set(),
		textKeys: new Set(),
		mathKeys: new Set(),
		glyphs: 0,
		estTriangles: 0,
		usedDefinitions: new Set(),
		usedFontFamily: false,
		issues: []
	};
	const definitions = doc.definitions.geometries ?? {};

	const visit = (node: NormalizedNode, path: string): void => {
		const props = node.props ?? {};
		if (looksLikeLocalizedText(props.text)) {
			const resolved = resolveLocalizedText(
				props.text,
				settings.contentLocale,
				doc.defaultLocale
			);
			if (resolved.missing) {
				state.issues.push(
					createDiagnostic('TEXT_LOCALE_FALLBACK', {
						path: `${path}/props/text`,
						nodeId: node.id,
						params: { locale: settings.contentLocale, fallback: doc.defaultLocale }
					})
				);
			}
			state.glyphs += countGlyphs(resolved.text);
			state.textKeys.add(node.id);
			const typography = props.typography;
			if (typography !== null && typeof typography === 'object' && !Array.isArray(typography)) {
				const typo = typography as Record<string, unknown>;
				if (typeof typo.fontFamily === 'string' && typo.fontFamily.length > 0) {
					state.fonts.add(typo.fontFamily);
					state.usedFontFamily = true;
				}
				if (Array.isArray(typo.segments)) {
					for (const segment of typo.segments) {
						if (
							segment !== null &&
							typeof segment === 'object' &&
							(segment as Record<string, unknown>).kind === 'text' &&
							typeof (segment as Record<string, unknown>).text === 'string'
						) {
							state.glyphs += countGlyphs((segment as Record<string, unknown>).text as string);
						}
					}
				}
			}
		}
		if (node.type === 'core.math') state.mathKeys.add(node.id);
		if (props.geometry !== null && typeof props.geometry === 'object') {
			const spec = props.geometry as GeometrySpec;
			state.geometrySpecs.add(`node:${node.id}`);
			state.estTriangles += estimateGeometryTriangles(spec, definitions);
			collectRefs(spec, state.usedDefinitions);
		}
		node.children?.forEach((child, index) => visit(child, `${path}/children/${index}`));
	};
	doc.nodes.forEach((node, index) => visit(node, `nodes/${index}`));

	const geometryEntries = Object.entries(definitions).sort(([a], [b]) =>
		a < b ? -1 : a > b ? 1 : 0
	);
	for (const [key, spec] of geometryEntries) {
		state.geometrySpecs.add(`definitions/geometries/${key}`);
		if (!state.usedDefinitions.has(key)) {
			state.estTriangles += estimateGeometryTriangles(spec, definitions);
		}
	}
	if (state.textKeys.size > 0 && !state.usedFontFamily) {
		state.fonts.add(DEFAULT_FONT_FAMILY);
	}
	return state;
}

function countNodes(nodes: readonly SceneNode[]): number {
	let total = 0;
	for (const node of nodes) {
		total += 1;
		if (node.children) total += countNodes(node.children);
	}
	return total;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export function compileScene(input: unknown, env: CompileEnv = {}): CompileResult {
	const registry = env.registry;
	const validationEnv = registry
		? { registry: registry as unknown as ValidationRegistry }
		: {};
	const validation = validateDocument(input, validationEnv);
	const issues: Diagnostic[] = [...validation.issues];
	if (!validation.ok) {
		return { ok: false, issues: sortDiagnostics(issues) };
	}

	const parsed = SceneDocumentSchema.safeParse(input);
	if (!parsed.success) {
		for (const issue of parsed.error.issues) {
			const path = issue.path.map((part) => String(part)).join('/');
			issues.push(
				createDiagnostic('IR_SCHEMA', {
					...(path ? { path } : {}),
					params: { path: path || '(document)' },
					hint: issue.message
				})
			);
		}
		return { ok: false, issues: sortDiagnostics(issues) };
	}

	const original = parsed.data;
	const doc = normalizeDocument(original);

	// Step 2: module order (validation already reported missing/version issues).
	if (registry) registry.resolve(original.modules);

	// Step 4: expand semantic nodes.
	const expansionState: MutableExpansionState = {
		issues,
		derivedNodes: {},
		derivedCount: 0,
		seenIds: new Set()
	};
	collectAuthoredIds(original.nodes, expansionState.seenIds);
	expandTree(doc.nodes, registry, doc.settings, expansionState);

	// Step 5: compile expressions.
	const expressions = compileExpressions(doc, registry, issues);

	// Step 6: flatten timeline groups.
	const timeline = flattenTimeline(doc, registry);
	issues.push(...timeline.issues);

	// Step 7: compile simulations.
	const simulations = compileSimulations(doc, original, registry, timeline.duration, issues);

	// Step 8/10: resources (text and math preflight comes with those services).
	const resources = collectResources(doc, doc.settings);
	issues.push(...resources.issues);

	// Step 9: budgets.
	const limits: BudgetLimits = { ...DEFAULT_BUDGET_LIMITS, ...(env.limits ?? {}) };
	const usage: BudgetUsage = {
		nodes: countNodes(doc.nodes),
		derivedNodes: expansionState.derivedCount,
		glyphs: resources.glyphs,
		estTriangles: resources.estTriangles,
		animations: doc.animations.length,
		simulationSteps: simulations.reduce((sum, sim) => sum + sim.estimatedSteps, 0)
	};
	issues.push(...checkBudgets(usage, limits));

	const sortedIssues = sortDiagnostics(issues);
	const ok = !sortedIssues.some((issue) => issue.severity === 'error');
	if (!ok) return { ok: false, issues: sortedIssues };

	const stats: ValidationStats = {
		nodes: usage.nodes,
		derivedNodes: usage.derivedNodes,
		glyphs: usage.glyphs,
		animations: usage.animations,
		estTriangles: usage.estTriangles
	};
	const compiled: CompiledScene = {
		irVersion: CURRENT_IR_VERSION,
		sceneId: doc.id,
		revision: doc.revision,
		defaultLocale: doc.defaultLocale,
		contentLocale: doc.settings.contentLocale,
		settings: doc.settings,
		nodes: doc.nodes,
		derivedNodes: expansionState.derivedNodes,
		tracks: timeline.tracks,
		duration: timeline.duration,
		parameters: doc.parameters,
		simulations,
		expressions,
		definitions: doc.definitions.geometries ?? {},
		resources: {
			geometrySpecs: [...resources.geometrySpecs].sort(),
			fonts: [...resources.fonts].sort(),
			textKeys: [...resources.textKeys].sort(),
			mathKeys: [...resources.mathKeys].sort()
		},
		stats,
		budget: { limits, usage }
	};
	return { ok: true, compiled, issues: sortedIssues };
}
