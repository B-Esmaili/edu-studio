// Validation pipeline for scene documents (docs section 6.11 and 16.5, IR-003).
// This lives in core/scene because it needs core/ir (schema, diagnostics),
// core/expr (expression checks) and a registry interface. core/ir itself must
// not import other core services (section 5.1).
//
// Validation never throws for bad document content. It returns diagnostics.
// Semantic/domain passes (text shaping, geometry, conflicts, simulation
// outputs) are added with their owning services.

import {
	createDiagnostic,
	type Diagnostic,
	type DiagnosticCode,
	type ValidationResult,
	type ValidationStats
} from '../ir/diagnostics.ts';
import { COLOR_PATTERN, SCENE_ID_PATTERN, type NodeTypeId } from '../ir/ids.ts';
import { SceneDocumentSchema } from '../ir/schema.ts';
import type {
	AnimationSpec,
	AssetRef,
	CurveSpec,
	ExprString,
	GeometrySpec,
	InteractionAction,
	InteractionSpec,
	ModuleRequirement,
	ParameterDef,
	SceneDocument,
	SceneNode,
	SimulationSpec,
	TimelineGroup,
	Transform
} from '../ir/types.ts';
import { CURRENT_IR_VERSION, SCENE_FORMAT } from '../ir/version.ts';
import { collectReferences, compileExpression, parameterExprType } from '../expr/index.ts';
import type { ExprType, FunctionSignature, PathSegment, ReferenceContext } from '../expr/types.ts';
import { createGeometryBuildOptions } from './geometryEval.ts';
import { checkMorphCompatibility, nodeGeometrySpec, resolveMorphTarget } from './nodeGeometry.ts';
import type { ModuleRegistry } from '../module/sdk.ts';

// ---------------------------------------------------------------------------
// Registry contract used by validation (SDK-001 implements this)
// ---------------------------------------------------------------------------

export interface ValidationZodIssue {
	code?: string;
	keys?: readonly string[];
	path: readonly PropertyKey[];
	message: string;
}

/** Structural subset of z.ZodType used for node props. */
export interface ValidationSchema {
	safeParse(input: unknown): {
		success: boolean;
		error?: { issues: readonly ValidationZodIssue[] };
	};
}

export interface ValidationNodeType {
	container?: boolean;
	animatable?: readonly string[];
	schema: ValidationSchema;
}

export interface ValidationSimulationType {
	/**
	 * Output paths this simulation type provides. Accepts string paths or SDK
	 * output definitions (`{ path }`), e.g. "body.position".
	 */
	outputs?: readonly unknown[];
}

export interface ValidationRegistry {
	resolve(requirements: readonly ModuleRequirement[]): { issues: Diagnostic[] };
	getNodeType(id: NodeTypeId): ValidationNodeType | undefined;
	listNodeTypes?(): readonly NodeTypeId[];
	getExpressionFunction?(name: string): FunctionSignature | undefined;
	getSimulationType?(id: NodeTypeId): ValidationSimulationType | undefined;
}

export interface ValidationEnv {
	registry?: ValidationRegistry;
}

// ---------------------------------------------------------------------------
// Constants from the blueprint
// ---------------------------------------------------------------------------

export const MAX_SCENE_NODES = 2000;
export const MAX_SCENE_ANIMATIONS = 200;

/** Properties every node may animate (section 9.1). */
export const CORE_ANIMATABLE_PATHS: readonly string[] = [
	'transform.position',
	'transform.rotation',
	'transform.scale',
	'opacity',
	'visible',
	'material.color',
	'material.opacity'
];

const CORE_ANIMATABLE = new Set(CORE_ANIMATABLE_PATHS);

const SIM_OUTPUT_PATH_RE = /^[A-Za-z_][A-Za-z0-9_]*(\[\d+\])?(\.[A-Za-z_][A-Za-z0-9_]*(\[\d+\])?)*$/;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

interface FieldOptions {
	path?: string;
	nodeId?: string;
	animationId?: string;
	params?: Record<string, string | number>;
	hint?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function emptyStats(): ValidationStats {
	return { nodes: 0, derivedNodes: 0, glyphs: 0, animations: 0, estTriangles: 0 };
}

function formatIssuePath(path: readonly PropertyKey[]): string {
	return path.map((part) => String(part)).join('/');
}

function editDistance(a: string, b: string): number {
	const rows = a.length + 1;
	const cols = b.length + 1;
	const table: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
	for (let i = 0; i < rows; i++) table[i]![0] = i;
	for (let j = 0; j < cols; j++) table[0]![j] = j;
	for (let i = 1; i < rows; i++) {
		for (let j = 1; j < cols; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			table[i]![j] = Math.min(
				table[i - 1]![j]! + 1,
				table[i]![j - 1]! + 1,
				table[i - 1]![j - 1]! + cost
			);
		}
	}
	return table[a.length]![b.length]!;
}

function findSuggestion(input: string, candidates: readonly string[]): string | undefined {
	let best: string | undefined;
	let bestDistance = Number.POSITIVE_INFINITY;
	for (const candidate of candidates) {
		const distance = editDistance(input, candidate);
		if (distance < bestDistance) {
			bestDistance = distance;
			best = candidate;
		}
	}
	const threshold = Math.max(2, Math.floor(input.length / 3));
	return best !== undefined && bestDistance <= threshold ? best : undefined;
}

/** Deterministic diagnostic order: path, then code (stable for equal keys). */
export function sortDiagnostics(issues: readonly Diagnostic[]): Diagnostic[] {
	return [...issues].sort((a, b) => {
		const pathA = a.path ?? '';
		const pathB = b.path ?? '';
		if (pathA !== pathB) return pathA < pathB ? -1 : 1;
		if (a.code !== b.code) return a.code < b.code ? -1 : 1;
		return 0;
	});
}

// ---------------------------------------------------------------------------
// Validation context
// ---------------------------------------------------------------------------

interface NodeRefEdge {
	from: string;
	to: string;
	path: string;
}

interface CheckContext {
	doc: SceneDocument;
	registry?: ValidationRegistry;
	issues: Diagnostic[];
	parameterTypes: Record<string, ExprType>;
	sims: Map<string, SimulationSpec>;
	/** Simulation ids -> normalized output paths, when the type is known. */
	simOutputs: Map<string, { outputs?: readonly string[] }>;
	nodeById: Map<string, { node: SceneNode; path: string }>;
	nodeOrder: string[];
	nodeEdges: NodeRefEdge[];
}

function report(ctx: CheckContext, code: DiagnosticCode, fields: FieldOptions = {}): void {
	const params = { ...(fields.params ?? {}) };
	const diagnostic = createDiagnostic(code, {
		...(fields.path !== undefined ? { path: fields.path } : {}),
		...(fields.nodeId !== undefined ? { nodeId: fields.nodeId } : {}),
		...(fields.animationId !== undefined ? { animationId: fields.animationId } : {}),
		...(fields.hint !== undefined ? { hint: fields.hint } : {}),
		params
	});
	ctx.issues.push(diagnostic);
}

/** Simulation outputs may be strings or SDK output definitions with a path. */
function normalizeSimOutputs(outputs: readonly unknown[] | undefined): readonly string[] | undefined {
	if (!outputs) return undefined;
	const paths: string[] = [];
	for (const output of outputs) {
		if (typeof output === 'string') paths.push(output);
		else if (isRecord(output) && typeof output.path === 'string') paths.push(output.path);
	}
	return paths;
}

/** Infer an expression type from a plain JSON value (props, defaults). */
function inferStaticType(value: unknown): ExprType {
	if (typeof value === 'number') return 'number';
	if (typeof value === 'boolean') return 'boolean';
	if (typeof value === 'string') return COLOR_PATTERN.test(value) ? 'color' : 'string';
	if (Array.isArray(value)) {
		if (value.length === 2 && value.every((part) => typeof part === 'number')) return 'vec2';
		if (value.length === 3 && value.every((part) => typeof part === 'number')) return 'vec3';
	}
	return 'unknown';
}

/**
 * Resolve the expression type of a path inside a node (`node[id].<path>` or
 * `self.<path>`). Returns undefined when the path is not valid.
 */
function resolveNodePathType(node: SceneNode, path: readonly PathSegment[]): ExprType | undefined {
	if (path.length === 0) return 'unknown';
	const [head, ...tail] = path;
	if (typeof head !== 'string') return undefined;
	let base: ExprType | undefined;
	let rest: readonly PathSegment[] = [];

	switch (head) {
		case 'props': {
			if (tail.length === 0) return 'unknown';
			let current: unknown = node.props ?? {};
			let walked = 0;
			for (const segment of tail) {
				if (current === null || typeof current !== 'object') break;
				if (typeof segment === 'number') {
					if (!Array.isArray(current)) break;
					current = current[segment];
				} else {
					current = (current as Record<string, unknown>)[segment];
				}
				walked++;
			}
			rest = tail.slice(walked);
			// Missing optional props are accepted with an unknown type.
			base = current === undefined ? 'unknown' : inferStaticType(current);
			break;
		}
		case 'transform': {
			const property = tail[0];
			if (property === 'position' || property === 'rotation') {
				base = 'vec3';
				rest = tail.slice(1);
			} else if (property === 'scale') {
				// Scale is a number or a vec3.
				base = 'unknown';
				rest = tail.slice(1);
			} else {
				return undefined;
			}
			break;
		}
		case 'opacity':
			base = 'number';
			rest = tail;
			break;
		case 'visible':
			base = 'boolean';
			rest = tail;
			break;
		case 'material': {
			const property = tail[0];
			if (property === 'color') {
				base = 'color';
				rest = tail.slice(1);
			} else if (property === 'opacity') {
				base = 'number';
				rest = tail.slice(1);
			} else {
				return undefined;
			}
			break;
		}
		case 'id':
		case 'type':
		case 'space':
			base = 'string';
			rest = tail;
			break;
		case 'children':
		case 'meta':
			return 'unknown';
		default:
			return undefined;
	}

	for (const segment of rest) {
		if (base === 'vec2' || base === 'vec3') {
			if (typeof segment !== 'number') return undefined;
			base = 'number';
		} else if (base === 'string') {
			if (typeof segment !== 'number') return undefined;
			base = 'string';
		} else {
			return 'unknown';
		}
	}
	return base;
}

function makeReferenceContext(ctx: CheckContext, owner?: SceneNode): ReferenceContext {
	return {
		nodeIds: new Set(ctx.nodeById.keys()),
		nodePathType: (nodeId, path) => {
			const entry = ctx.nodeById.get(nodeId);
			return entry ? resolveNodePathType(entry.node, path) : undefined;
		},
		selfPathType: (path) => (owner ? resolveNodePathType(owner, path) : undefined),
		sims: ctx.simOutputs
	};
}

function checkExpression(
	ctx: CheckContext,
	source: string,
	path: string,
	expected?: ExprType | readonly ExprType[],
	variables?: Record<string, ExprType>,
	owner?: SceneNode
): void {
	const compiled = compileExpression(source, {
		path,
		...(expected !== undefined ? { expected } : {}),
		parameters: ctx.parameterTypes,
		...(variables !== undefined ? { variables } : {}),
		functionLookup: (name) => ctx.registry?.getExpressionFunction?.(name),
		references: makeReferenceContext(ctx, owner)
	});
	ctx.issues.push(...compiled.issues);
	if (compiled.ast && owner) {
		for (const reference of collectReferences(compiled.ast).nodeRefs) {
			ctx.nodeEdges.push({ from: owner.id, to: reference.nodeId, path });
		}
	}
}

function checkSimRef(ctx: CheckContext, simId: string, outputPath: string, path: string): void {
	const simulation = ctx.sims.get(simId);
	if (!simulation) {
		report(ctx, 'IR_REF_MISSING', { path: `${path}/$sim/sim`, params: { id: simId } });
		return;
	}
	const outputs = ctx.simOutputs.get(simId)?.outputs;
	if (!outputPath) {
		report(ctx, 'SIM_OUTPUT_UNKNOWN', {
			path: `${path}/$sim/path`,
			params: { id: simId, path: '' }
		});
		return;
	}
	if (outputs) {
		const known = outputs.some(
			(output) =>
				outputPath === output ||
				outputPath.startsWith(`${output}.`) ||
				outputPath.startsWith(`${output}[`)
		);
		if (!known) {
			report(ctx, 'SIM_OUTPUT_UNKNOWN', {
				path: `${path}/$sim/path`,
				params: { id: simId, path: outputPath }
			});
		}
	} else if (!SIM_OUTPUT_PATH_RE.test(outputPath)) {
		report(ctx, 'SIM_OUTPUT_UNKNOWN', {
			path: `${path}/$sim/path`,
			params: { id: simId, path: outputPath }
		});
	}
}

/**
 * Deep-walk a value and check every `$expr` or `$sim` binding inside it.
 * `expected` applies only to a binding at this level.
 */
function walkBindings(
	ctx: CheckContext,
	value: unknown,
	path: string,
	expected?: ExprType | readonly ExprType[],
	variables?: Record<string, ExprType>,
	owner?: SceneNode,
	depth = 0
): void {
	if (value === null || typeof value !== 'object' || depth > 32) return;
	if (Array.isArray(value)) {
		for (let i = 0; i < value.length; i++) {
			walkBindings(ctx, value[i], `${path}/${i}`, undefined, undefined, owner, depth + 1);
		}
		return;
	}
	const record = value as Record<string, unknown>;
	if (typeof record.$expr === 'string') {
		checkExpression(ctx, record.$expr, path, expected, variables, owner);
		return;
	}
	if (isRecord(record.$sim)) {
		const simId = record.$sim.sim;
		const outputPath = record.$sim.path;
		if (typeof simId === 'string') {
			checkSimRef(ctx, simId, typeof outputPath === 'string' ? outputPath : '', path);
		}
		return;
	}
	for (const [key, child] of Object.entries(record)) {
		walkBindings(ctx, child, `${path}/${key}`, undefined, undefined, owner, depth + 1);
	}
}

function walkTransform(ctx: CheckContext, transform: Transform, path: string, owner?: SceneNode): void {
	walkBindings(ctx, transform.position, `${path}/position`, 'vec3', undefined, owner);
	walkBindings(ctx, transform.rotation, `${path}/rotation`, 'vec3', undefined, owner);
	walkBindings(ctx, transform.scale, `${path}/scale`, ['number', 'vec3'], undefined, owner);
}

function walkCurve(ctx: CheckContext, curve: CurveSpec, path: string): void {
	if (curve.kind === 'function') {
		checkExpression(ctx, curve.of, `${path}/of`, 'number', { x: 'number' });
	}
}

function walkGeometry(ctx: CheckContext, geometry: GeometrySpec, path: string): void {
	const geometries = ctx.doc.definitions.geometries ?? {};
	switch (geometry.kind) {
		case 'ref':
			if (!(geometry.ref in geometries)) {
				report(ctx, 'GEOM_REF_MISSING', { path: `${path}/ref`, params: { id: geometry.ref } });
			}
			return;
		case 'extrude':
		case 'revolve':
		case 'transform':
			walkGeometry(ctx, geometry.of, `${path}/of`);
			return;
		case 'sweep':
			walkGeometry(ctx, geometry.profile, `${path}/profile`);
			walkCurve(ctx, geometry.path, `${path}/path`);
			return;
		case 'loft':
			geometry.sections.forEach((section, i) => walkGeometry(ctx, section, `${path}/sections/${i}`));
			return;
		case 'merge':
			geometry.of.forEach((item, i) => walkGeometry(ctx, item, `${path}/of/${i}`));
			return;
		case 'instances':
			walkGeometry(ctx, geometry.of, `${path}/of`);
			geometry.transforms.forEach((transform, i) =>
				walkTransform(ctx, transform, `${path}/transforms/${i}`)
			);
			return;
		case 'parametric':
			checkExpression(ctx, geometry.position.$expr, `${path}/position`, 'vec3', {
				u: 'number',
				v: 'number'
			});
			return;
		case 'curve':
		case 'tube':
			walkCurve(ctx, geometry.params.curve, `${path}/params/curve`);
			return;
		case 'parametricSurface': {
			const position = geometry.params.position as ExprString;
			checkExpression(ctx, position.$expr, `${path}/params/position`, 'vec3', {
				u: 'number',
				v: 'number'
			});
			return;
		}
		default:
			if (geometry.params !== undefined) {
				walkBindings(ctx, geometry.params, `${path}/params`);
			}
	}
}

function animatablePathsFor(node: SceneNode, registry?: ValidationRegistry): Set<string> | null {
	const nodeType = registry?.getNodeType(node.type);
	if (!nodeType) return null;
	return new Set([...CORE_ANIMATABLE, ...(nodeType.animatable ?? [])]);
}

/**
 * Report cycles in the node expression graph (EXPR_CYCLE). An edge from A to B
 * means a binding on A reads node["B"]. Deterministic: nodes are visited in
 * document order and edges in collection order.
 */
function checkExpressionCycles(ctx: CheckContext): void {
	const adjacency = new Map<string, NodeRefEdge[]>();
	for (const edge of ctx.nodeEdges) {
		if (!ctx.nodeById.has(edge.to)) continue;
		const list = adjacency.get(edge.from);
		if (list) list.push(edge);
		else adjacency.set(edge.from, [edge]);
	}

	const state = new Map<string, 0 | 1 | 2>();
	const stack: string[] = [];
	const reported = new Set<string>();

	const visit = (id: string): void => {
		state.set(id, 1);
		stack.push(id);
		for (const edge of adjacency.get(id) ?? []) {
			const targetState = state.get(edge.to) ?? 0;
			if (targetState === 1) {
				const start = stack.indexOf(edge.to);
				const cycle = [...stack.slice(start), edge.to].join(' -> ');
				if (!reported.has(cycle)) {
					reported.add(cycle);
					report(ctx, 'EXPR_CYCLE', {
						path: edge.path,
						nodeId: id,
						params: { cycle },
						hint: `Remove one reference in the cycle: ${cycle}.`
					});
				}
			} else if (targetState === 0) {
				visit(edge.to);
			}
		}
		stack.pop();
		state.set(id, 2);
	};

	for (const id of ctx.nodeOrder) {
		if ((state.get(id) ?? 0) === 0) visit(id);
	}
}

// ---------------------------------------------------------------------------
// Validation entry point
// ---------------------------------------------------------------------------

export function validateDocument(input: unknown, env: ValidationEnv = {}): ValidationResult {
	// Unknown/newer IR versions fail with a clear code before schema errors pile up.
	if (
		isRecord(input) &&
		input.format === SCENE_FORMAT &&
		typeof input.irVersion === 'number' &&
		input.irVersion !== CURRENT_IR_VERSION
	) {
		return {
			ok: false,
			issues: [
				createDiagnostic('IR_VERSION_UNSUPPORTED', {
					path: 'irVersion',
					params: { version: input.irVersion, max: CURRENT_IR_VERSION }
				})
			],
			stats: emptyStats()
		};
	}

	const parsed = SceneDocumentSchema.safeParse(input);
	if (!parsed.success) {
		const issues = parsed.error.issues.map((issue) => {
			const path = formatIssuePath(issue.path);
			return createDiagnostic('IR_SCHEMA', {
				...(path ? { path } : {}),
				params: { path: path || '(document)' },
				hint: issue.message
			});
		});
		return { ok: false, issues: sortDiagnostics(issues), stats: emptyStats() };
	}

	const doc = parsed.data;
	const registry = env.registry;
	const parameterTypes: Record<string, ExprType> = {};
	for (const parameter of doc.parameters) {
		parameterTypes[parameter.id] = parameterExprType(parameter);
	}
	const sims = new Map<string, SimulationSpec>();
	doc.simulations.forEach((simulation) => {
		if (!sims.has(simulation.id)) sims.set(simulation.id, simulation);
	});
	const simOutputs = new Map<string, { outputs?: readonly string[] }>();
	doc.simulations.forEach((simulation) => {
		if (simOutputs.has(simulation.id)) return;
		const simType = registry?.getSimulationType?.(simulation.type);
		const outputs = normalizeSimOutputs(simType?.outputs);
		simOutputs.set(simulation.id, outputs ? { outputs } : {});
	});

	const ctx: CheckContext = {
		doc,
		registry,
		issues: [],
		parameterTypes,
		sims,
		simOutputs,
		nodeById: new Map(),
		nodeOrder: [],
		nodeEdges: []
	};

	// --- IDs and node tree ------------------------------------------------
	const firstIdPath = new Map<string, string>();
	const registerId = (id: string, path: string): void => {
		const first = firstIdPath.get(id);
		if (first !== undefined) {
			report(ctx, 'IR_ID_DUPLICATE', {
				path,
				params: { id },
				hint: `The first use of "${id}" is at ${first}.`
			});
			return;
		}
		firstIdPath.set(id, path);
	};

	const nodeEntries: { node: SceneNode; path: string }[] = [];
	const nodeById = ctx.nodeById;
	const paramIds = new Set<string>();
	const animationIds = new Set<string>();
	const timelineGroupIds = new Set<string>();
	const assetIds = new Set<string>();

	doc.parameters.forEach((parameter, i) => {
		registerId(parameter.id, `parameters/${i}/id`);
		paramIds.add(parameter.id);
	});

	const geometries = doc.definitions.geometries ?? {};
	for (const key of Object.keys(geometries)) {
		const path = `definitions/geometries/${key}`;
		if (!SCENE_ID_PATTERN.test(key)) {
			report(ctx, 'IR_ID_INVALID', { path, params: { id: key } });
		} else {
			registerId(key, path);
		}
	}
	const textures = doc.definitions.textures ?? {};
	for (const key of Object.keys(textures)) {
		const path = `definitions/textures/${key}`;
		if (!SCENE_ID_PATTERN.test(key)) {
			report(ctx, 'IR_ID_INVALID', { path, params: { id: key } });
		} else {
			registerId(key, path);
		}
	}

	const visitNode = (node: SceneNode, path: string, ancestors: Set<string>): void => {
		if (ancestors.has(node.id)) {
			report(ctx, 'IR_TREE_CYCLE', {
				path,
				nodeId: node.id,
				params: { id: node.id }
			});
		}
		registerId(node.id, `${path}/id`);
		const entry = { node, path };
		nodeEntries.push(entry);
		ctx.nodeOrder.push(node.id);
		if (!nodeById.has(node.id)) nodeById.set(node.id, entry);
		if (node.children) {
			const nextAncestors = new Set(ancestors);
			nextAncestors.add(node.id);
			node.children.forEach((child, i) => visitNode(child, `${path}/children/${i}`, nextAncestors));
		}
	};
	doc.nodes.forEach((node, i) => visitNode(node, `nodes/${i}`, new Set()));

	doc.simulations.forEach((simulation, i) => registerId(simulation.id, `simulations/${i}/id`));
	doc.animations.forEach((animation, i) => {
		registerId(animation.id, `animations/${i}/id`);
		animationIds.add(animation.id);
	});
	const groups: TimelineGroup[] = doc.timelineGroups ?? [];
	const groupIndexById = new Map<string, number>();
	groups.forEach((group, i) => {
		registerId(group.id, `timelineGroups/${i}/id`);
		timelineGroupIds.add(group.id);
		if (!groupIndexById.has(group.id)) groupIndexById.set(group.id, i);
	});
	doc.interactions.forEach((interaction, i) => registerId(interaction.id, `interactions/${i}/id`));
	doc.assets.forEach((asset: AssetRef, i) => {
		registerId(asset.id, `assets/${i}/id`);
		assetIds.add(asset.id);
	});

	// --- Definitions: geometry and texture references ----------------------
	for (const [key, geometry] of Object.entries(geometries)) {
		walkGeometry(ctx, geometry, `definitions/geometries/${key}`);
	}
	for (const [key, texture] of Object.entries(textures)) {
		if (!assetIds.has(texture.asset)) {
			report(ctx, 'IR_REF_MISSING', {
				path: `definitions/textures/${key}/asset`,
				params: { id: texture.asset }
			});
		}
	}

	// --- Parameters --------------------------------------------------------
	doc.parameters.forEach((parameter: ParameterDef, i) => {
		const path = `parameters/${i}`;
		if (parameter.type === 'number') {
			const outOfRange =
				(parameter.min !== undefined && parameter.max !== undefined && parameter.min > parameter.max) ||
				(parameter.min !== undefined && parameter.default < parameter.min) ||
				(parameter.max !== undefined && parameter.default > parameter.max);
			if (outOfRange) {
				report(ctx, 'INT_PARAM_RANGE', {
					path: `${path}/default`,
					params: { name: parameter.id },
					hint: 'The default must be between min and max.'
				});
			}
		}
		if (parameter.type === 'enum' && !parameter.options.some((option) => option.value === parameter.default)) {
			report(ctx, 'INT_PARAM_RANGE', {
				path: `${path}/default`,
				params: { name: parameter.id },
				hint: 'The default must be one of the option values.'
			});
		}
	});

	// --- Simulations -------------------------------------------------------
	doc.simulations.forEach((simulation, i) => {
		const path = `simulations/${i}`;
		if (registry?.getSimulationType && !registry.getSimulationType(simulation.type)) {
			report(ctx, 'SIM_TYPE_UNKNOWN', {
				path: `${path}/type`,
				params: { type: simulation.type }
			});
		}
		walkBindings(ctx, simulation.params, `${path}/params`);
	});

	// --- Camera: only one camera can be active -----------------------------
	const activeCameras = nodeEntries.filter(
		({ node }) =>
			node.type === 'core.camera' &&
			(node.props as Record<string, unknown> | undefined)?.active !== false
	);
	for (const { node, path } of activeCameras.slice(1)) {
		report(ctx, 'CAM_MULTIPLE_ACTIVE', {
			path: `${path}/props/active`,
			nodeId: node.id,
			params: { id: node.id },
			hint: 'Set active: false on all cameras except one.'
		});
	}

	// --- Nodes: bindings, node types and props -----------------------------
	for (const { node, path } of nodeEntries) {
		const nodeType = registry?.getNodeType(node.type);
		if (registry && !nodeType) {
			const suggestion =
				findSuggestion(node.type, registry.listNodeTypes?.() ?? []) ?? '';
			report(ctx, 'NODE_TYPE_UNKNOWN', {
				path: `${path}/type`,
				nodeId: node.id,
				params: { type: node.type, suggestion },
				hint: 'Check doc.modules and the capability catalog.'
			});
		}
		if (nodeType) {
			const result = nodeType.schema.safeParse(node.props ?? {});
			if (!result.success) {
				for (const issue of result.error?.issues ?? []) {
					const local = formatIssuePath(issue.path);
					if (issue.code === 'unrecognized_keys') {
						for (const key of issue.keys ?? []) {
							const propertyPath = local ? `${local}/${key}` : key;
							const fullPath = `${path}/props/${propertyPath}`;
							report(ctx, 'NODE_TYPE_UNKNOWN_PROP', {
								path: fullPath,
								nodeId: node.id,
								params: { id: node.id, type: node.type, path: fullPath }
							});
						}
					} else {
						const fullPath = local ? `${path}/props/${local}` : `${path}/props`;
						report(ctx, 'IR_SCHEMA', {
							path: fullPath,
							nodeId: node.id,
							params: { path: fullPath },
							hint: issue.message
						});
					}
				}
			}
			if (node.children && node.children.length > 0 && !nodeType.container) {
				report(ctx, 'NODE_CONTAINER_INVALID', {
					path: `${path}/children`,
					nodeId: node.id,
					params: { id: node.id, type: node.type }
				});
			}
		}

		walkBindings(ctx, node.visible, `${path}/visible`, 'boolean', undefined, node);
		walkBindings(ctx, node.opacity, `${path}/opacity`, 'number', undefined, node);
		if (node.transform) walkTransform(ctx, node.transform, `${path}/transform`, node);
		if (node.material) {
			walkBindings(ctx, node.material.color, `${path}/material/color`, 'color', undefined, node);
			walkBindings(ctx, node.material.opacity, `${path}/material/opacity`, 'number', undefined, node);
		}
		if (node.props && typeof node.props === 'object' && !Array.isArray(node.props)) {
			for (const [key, child] of Object.entries(node.props)) {
				// Geometry props are walked by walkGeometry, which knows u/v and function variables.
				if (key === 'geometry') continue;
				walkBindings(ctx, child, `${path}/props/${key}`, undefined, undefined, node);
			}
		} else {
			walkBindings(ctx, node.props, `${path}/props`, undefined, undefined, node);
		}
		const rawGeometry = (node.props as Record<string, unknown> | undefined)?.geometry;
		if (
			rawGeometry &&
			typeof rawGeometry === 'object' &&
			!Array.isArray(rawGeometry) &&
			typeof (rawGeometry as { kind?: unknown }).kind === 'string'
		) {
			walkGeometry(ctx, rawGeometry as GeometrySpec, `${path}/props/geometry`);
		}
	}

	// --- Animations --------------------------------------------------------
	const checkAnimation = (animation: AnimationSpec, i: number): void => {
		const path = `animations/${i}`;
		const targetEntry = nodeById.get(animation.target);
		if (!targetEntry) {
			const isSim = ctx.sims.has(animation.target);
			const isParameter = Object.hasOwn(ctx.parameterTypes, animation.target);
			if (isSim || isParameter) {
				report(ctx, 'ANIM_TARGET_INVALID', {
					path: `${path}/target`,
					animationId: animation.id,
					params: {
						id: animation.id,
						target: animation.target,
						type: isSim ? 'simulation' : 'parameter'
					},
					hint: 'Animations can target only scene nodes.'
				});
			} else {
				report(ctx, 'ANIM_TARGET_MISSING', {
					path: `${path}/target`,
					animationId: animation.id,
					params: { id: animation.id, target: animation.target }
				});
			}
		}

		if (animation.kind === 'keys' || animation.kind === 'set') {
			const property = animation.property;
			if (!property) {
				report(ctx, 'ANIM_PROPERTY_UNKNOWN', {
					path: `${path}/property`,
					animationId: animation.id,
					params: { target: animation.target, property: '(missing)' },
					hint: 'This animation kind needs "property".'
				});
			} else if (targetEntry) {
				const allowed = animatablePathsFor(targetEntry.node, registry);
				const ok = allowed
					? allowed.has(property)
					: CORE_ANIMATABLE.has(property) || property.startsWith('props.');
				if (!ok) {
					const suggestion = findSuggestion(
						property,
						allowed ? [...allowed].sort() : [...CORE_ANIMATABLE_PATHS]
					);
					report(ctx, 'ANIM_PROPERTY_UNKNOWN', {
						path: `${path}/property`,
						animationId: animation.id,
						params: {
							target: animation.target,
							property,
							...(suggestion !== undefined ? { suggestion } : {})
						},
						...(suggestion !== undefined
							? { hint: `Use "${suggestion}" or another animatable path in the capability catalog.` }
							: {})
					});
				}
			}
		}

		if (animation.kind === 'morph' && targetEntry) {
			const props = (targetEntry.node.props ?? {}) as Record<string, unknown>;
			const fromSpec = nodeGeometrySpec(targetEntry.node.type, props);
			const nodes = [...nodeById.values()].map((entry) => ({ node: entry.node }));
			const toSpec = resolveMorphTarget(animation.to, nodes, doc.definitions.geometries);
			const options = createGeometryBuildOptions(registry as unknown as ModuleRegistry | undefined);
			const compatibility =
				fromSpec && toSpec
					? checkMorphCompatibility(fromSpec, toSpec, doc.definitions.geometries, options)
					: { ok: false, reason: 'missing' };
			if (!compatibility.ok) {
				report(ctx, 'ANIM_MORPH_INCOMPATIBLE', {
					path: `${path}/to`,
					animationId: animation.id,
					params: { id: animation.id },
					hint: `Morph needs the same mesh topology (${compatibility.reason ?? 'incompatible'}). Use create/destroy crossfade or a shared parametric surface.`
				});
			}
		}

		const badRange =
			animation.start < 0 ||
			(animation.delay ?? 0) < 0 ||
			(animation.kind === 'set' ? animation.duration < 0 : animation.duration <= 0);
		if (badRange) {
			report(ctx, 'ANIM_BAD_RANGE', {
				path,
				animationId: animation.id,
				params: {
					id: animation.id,
					start: animation.start,
					duration: animation.duration
				}
			});
		}

		if (animation.kind === 'keys' && (!animation.keys || animation.keys.length === 0)) {
			report(ctx, 'ANIM_BAD_RANGE', {
				path,
				animationId: animation.id,
				params: {
					id: animation.id,
					start: animation.start,
					duration: animation.duration
				},
				hint: 'An animation of kind "keys" needs at least one keyframe.'
			});
		}
		animation.keys?.forEach((key, k) => {
			const previous = animation.keys?.[k - 1];
			if (previous && key.at <= previous.at) {
				report(ctx, 'ANIM_BAD_RANGE', {
					path: `${path}/keys/${k}/at`,
					animationId: animation.id,
					params: {
						id: animation.id,
						start: animation.start,
						duration: animation.duration
					},
					hint: 'Keyframe "at" values must increase.'
				});
			}
			walkBindings(ctx, key.to, `${path}/keys/${k}/to`);
		});
		if (
			animation.kind === 'morph' &&
			isRecord(animation.to) &&
			typeof animation.to.kind === 'string'
		) {
			// Morph targets are geometry specs: walk them with geometry variables (u/v, curve x).
			walkGeometry(ctx, animation.to as unknown as GeometrySpec, `${path}/to`);
		} else {
			walkBindings(ctx, animation.to, `${path}/to`);
		}
		walkBindings(ctx, animation.from, `${path}/from`);

		if (animation.group !== undefined && !timelineGroupIds.has(animation.group)) {
			report(ctx, 'IR_REF_MISSING', {
				path: `${path}/group`,
				animationId: animation.id,
				params: { id: animation.group }
			});
		}
	};
	doc.animations.forEach(checkAnimation);

	// Timeline groups: child references and cycles.
	groups.forEach((group, i) => {
		group.children.forEach((child, j) => {
			if (!animationIds.has(child) && !timelineGroupIds.has(child)) {
				report(ctx, 'IR_REF_MISSING', {
					path: `timelineGroups/${i}/children/${j}`,
					params: { id: child }
				});
			}
		});
	});
	const groupState = new Map<string, 0 | 1 | 2>();
	const groupChildren = new Map<string, string[]>();
	for (const group of groups) {
		if (!groupChildren.has(group.id)) {
			groupChildren.set(
				group.id,
				group.children.filter((child) => timelineGroupIds.has(child))
			);
		}
	}
	const visitGroup = (id: string): void => {
		groupState.set(id, 1);
		for (const child of groupChildren.get(id) ?? []) {
			const state = groupState.get(child) ?? 0;
			if (state === 1) {
				report(ctx, 'ANIM_GROUP_CYCLE', {
					path: `timelineGroups/${groupIndexById.get(child) ?? 0}/id`,
					params: { id: child },
					hint: `Group "${id}" contains "${child}" which contains it again.`
				});
			} else if (state === 0) {
				visitGroup(child);
			}
		}
		groupState.set(id, 2);
	};
	for (const group of groups) {
		if ((groupState.get(group.id) ?? 0) === 0) visitGroup(group.id);
	}

	// --- Interactions ------------------------------------------------------
	const checkAction = (interactionId: string, action: InteractionAction, path: string): void => {
		switch (action.action) {
			case 'setParameter':
				if (!paramIds.has(action.parameter)) {
					report(ctx, 'INT_PARAM_UNKNOWN', {
						path: `${path}/parameter`,
						params: { id: interactionId, name: action.parameter }
					});
				}
				walkBindings(ctx, action.value, `${path}/value`);
				return;
			case 'resetSimulation':
				if (action.sim !== undefined && !sims.has(action.sim)) {
					report(ctx, 'IR_REF_MISSING', {
						path: `${path}/sim`,
						params: { id: action.sim }
					});
				}
				return;
			case 'toggleVisibility':
				if (!nodeById.has(action.node)) {
					report(ctx, 'INT_TARGET_MISSING', {
						path: `${path}/node`,
						params: { id: interactionId, target: action.node }
					});
				}
				return;
			case 'seek':
				walkBindings(ctx, action.time, `${path}/time`, 'number');
				return;
			case 'play':
			case 'pause':
				return;
		}
	};
	const parameterById = new Map(doc.parameters.map((parameter) => [parameter.id, parameter]));
	const requiredParamType: Partial<Record<InteractionSpec['control'], string>> = {
		slider: 'number',
		toggle: 'boolean',
		select: 'enum',
		drag: 'number or vec3'
	};
	doc.interactions.forEach((interaction, i) => {
		const path = `interactions/${i}`;
		const needsTarget =
			interaction.control === 'drag' ||
			interaction.control === 'click' ||
			interaction.control === 'hover';
		if (needsTarget && interaction.target === undefined) {
			report(ctx, 'INT_TARGET_MISSING', {
				path: `${path}/target`,
				params: { id: interaction.id, target: '(missing)' }
			});
		} else if (interaction.target !== undefined && !nodeById.has(interaction.target)) {
			report(ctx, 'INT_TARGET_MISSING', {
				path: `${path}/target`,
				params: { id: interaction.id, target: interaction.target }
			});
		}
		const expectedType = requiredParamType[interaction.control];
		if (expectedType !== undefined) {
			if (interaction.parameter === undefined) {
				report(ctx, 'INT_PARAM_TYPE', {
					path: `${path}/parameter`,
					params: {
						id: interaction.id,
						control: interaction.control,
						name: '(missing)',
						type: expectedType,
						actual: 'none'
					}
				});
			} else {
				const parameter = parameterById.get(interaction.parameter);
				if (!parameter) {
					report(ctx, 'INT_PARAM_UNKNOWN', {
						path: `${path}/parameter`,
						params: { id: interaction.id, name: interaction.parameter }
					});
				} else {
					const allowed = expectedType.split(' or ');
					if (!allowed.includes(parameter.type)) {
						report(ctx, 'INT_PARAM_TYPE', {
							path: `${path}/parameter`,
							params: {
								id: interaction.id,
								control: interaction.control,
								name: interaction.parameter,
								type: expectedType,
								actual: parameter.type
							}
						});
					}
				}
			}
		} else if (interaction.parameter !== undefined && !paramIds.has(interaction.parameter)) {
			report(ctx, 'INT_PARAM_UNKNOWN', {
				path: `${path}/parameter`,
				params: { id: interaction.id, name: interaction.parameter }
			});
		}
		interaction.actions?.forEach((action, j) =>
			checkAction(interaction.id, action, `${path}/actions/${j}`)
		);
	});

	// --- Modules and capabilities -----------------------------------------
	if (registry) {
		ctx.issues.push(...registry.resolve(doc.modules).issues);
	}

	// --- Expression cycles between nodes ----------------------------------
	checkExpressionCycles(ctx);

	// --- Budgets -----------------------------------------------------------
	const nodeCount = nodeEntries.length;
	if (nodeCount > MAX_SCENE_NODES) {
		report(ctx, 'LIMIT_NODES', {
			path: 'nodes',
			params: { count: nodeCount, limit: MAX_SCENE_NODES }
		});
	}
	if (doc.animations.length > MAX_SCENE_ANIMATIONS) {
		report(ctx, 'LIMIT_ANIMATIONS', {
			path: 'animations',
			params: { count: doc.animations.length, limit: MAX_SCENE_ANIMATIONS }
		});
	}

	const issues = sortDiagnostics(ctx.issues);
	const stats: ValidationStats = {
		nodes: nodeCount,
		derivedNodes: 0,
		glyphs: 0,
		animations: doc.animations.length,
		estTriangles: 0
	};
	return {
		ok: !issues.some((diagnostic) => diagnostic.severity === 'error'),
		issues,
		stats
	};
}
