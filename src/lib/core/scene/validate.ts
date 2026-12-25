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
import { SCENE_ID_PATTERN, type NodeTypeId } from '../ir/ids.ts';
import { SceneDocumentSchema } from '../ir/schema.ts';
import type {
	AnimationSpec,
	AssetRef,
	CurveSpec,
	ExprString,
	GeometrySpec,
	InteractionAction,
	ModuleRequirement,
	ParameterDef,
	SceneDocument,
	SceneNode,
	SimulationSpec,
	TimelineGroup,
	Transform
} from '../ir/types.ts';
import { CURRENT_IR_VERSION, SCENE_FORMAT } from '../ir/version.ts';
import {
	collectExpressionReferences,
	compileExpression,
	parameterExprType
} from '../expr/index.ts';
import type { ExprType, FunctionSignature } from '../expr/types.ts';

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

export interface ValidationSimulationOutput {
	path: string;
	/** Value type of the output, e.g. "number" or "vec3". */
	type?: string;
}

export interface ValidationSimulationType {
	/** Output paths this simulation type provides, e.g. "body.position". */
	outputs?: readonly (string | ValidationSimulationOutput)[];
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

const SIM_OUTPUT_TYPES: Readonly<Record<string, ExprType>> = {
	number: 'number',
	vec3: 'vec3',
	boolean: 'boolean',
	string: 'string'
};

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

interface CheckContext {
	doc: SceneDocument;
	registry?: ValidationRegistry;
	issues: Diagnostic[];
	parameterTypes: Record<string, ExprType>;
	sims: Map<string, SimulationSpec>;
	nodeById: Map<string, { node: SceneNode; path: string }>;
	/** Node id whose binding is being checked; undefined outside nodes. */
	ownerNodeId?: string;
	/** Expression reference edges between nodes, for EXPR_CYCLE. */
	nodeDeps: Map<string, Set<string>>;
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

/** Readable paths of a node, used by self.<path> and node[id].<path> reads. */
function nodeRefPathType(path: string): ExprType | undefined {
	switch (path) {
		case 'id':
		case 'type':
		case 'space':
			return 'string';
		case 'opacity':
		case 'material.opacity':
			return 'number';
		case 'visible':
			return 'boolean';
		case 'transform.position':
		case 'transform.rotation':
			return 'vec3';
		case 'material.color':
			return 'color';
		case 'transform.scale':
		case 'transform':
		case 'material':
		case 'props':
			return 'unknown';
		default:
			return path.startsWith('props.') ? 'unknown' : undefined;
	}
}

/** Type of a simulation output path read through sim[id].<path>. */
function simOutputPathType(ctx: CheckContext, simId: string, outputPath: string): ExprType | undefined {
	const simulation = ctx.sims.get(simId);
	if (!simulation || !outputPath) return undefined;
	const simType = ctx.registry?.getSimulationType?.(simulation.type);
	if (simType?.outputs) {
		for (const output of simType.outputs) {
			const base = typeof output === 'string' ? output : output.path;
			if (outputPath === base) {
				if (typeof output === 'string' || output.type === undefined) return 'unknown';
				return SIM_OUTPUT_TYPES[output.type] ?? 'unknown';
			}
			if (outputPath.startsWith(`${base}.`) || outputPath.startsWith(`${base}[`)) return 'unknown';
		}
		return undefined;
	}
	return SIM_OUTPUT_PATH_RE.test(outputPath) ? 'unknown' : undefined;
}

function checkExpression(
	ctx: CheckContext,
	source: string,
	path: string,
	expected?: ExprType | readonly ExprType[],
	variables?: Record<string, ExprType>
): void {
	const owner = ctx.ownerNodeId;
	const compiled = compileExpression(source, {
		path,
		...(expected !== undefined ? { expected } : {}),
		parameters: ctx.parameterTypes,
		...(variables !== undefined ? { variables } : {}),
		functionLookup: (name) => ctx.registry?.getExpressionFunction?.(name),
		selfLookup: (refPath) => (owner === undefined ? undefined : nodeRefPathType(refPath)),
		nodeExists: (id) => ctx.nodeById.has(id),
		nodePathType: (_id, refPath) => nodeRefPathType(refPath),
		simExists: (id) => ctx.sims.has(id),
		simPathType: (id, refPath) => simOutputPathType(ctx, id, refPath)
	});
	ctx.issues.push(...compiled.issues);
	if (compiled.ast !== null && owner !== undefined) {
		const references = collectExpressionReferences(compiled.ast);
		if (references.nodes.length > 0) {
			let deps = ctx.nodeDeps.get(owner);
			if (!deps) {
				deps = new Set<string>();
				ctx.nodeDeps.set(owner, deps);
			}
			for (const id of references.nodes) deps.add(id);
		}
	}
}

function checkSimRef(ctx: CheckContext, simId: string, outputPath: string, path: string): void {
	const simulation = ctx.sims.get(simId);
	if (!simulation) {
		report(ctx, 'IR_REF_MISSING', { path: `${path}/$sim/sim`, params: { id: simId } });
		return;
	}
	const simType = ctx.registry?.getSimulationType?.(simulation.type);
	if (!outputPath) {
		report(ctx, 'SIM_OUTPUT_UNKNOWN', {
			path: `${path}/$sim/path`,
			params: { id: simId, path: '' }
		});
		return;
	}
	if (simType?.outputs) {
		const known = simType.outputs.some((output) => {
			const base = typeof output === 'string' ? output : output.path;
			return (
				outputPath === base ||
				outputPath.startsWith(`${base}.`) ||
				outputPath.startsWith(`${base}[`)
			);
		});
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
	depth = 0
): void {
	if (value === null || typeof value !== 'object' || depth > 32) return;
	if (Array.isArray(value)) {
		for (let i = 0; i < value.length; i++) {
			walkBindings(ctx, value[i], `${path}/${i}`, undefined, undefined, depth + 1);
		}
		return;
	}
	const record = value as Record<string, unknown>;
	if (typeof record.$expr === 'string') {
		checkExpression(ctx, record.$expr, path, expected, variables);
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
		walkBindings(ctx, child, `${path}/${key}`, undefined, undefined, depth + 1);
	}
}

function walkTransform(ctx: CheckContext, transform: Transform, path: string): void {
	walkBindings(ctx, transform.position, `${path}/position`, 'vec3');
	walkBindings(ctx, transform.rotation, `${path}/rotation`, 'vec3');
	walkBindings(ctx, transform.scale, `${path}/scale`, ['number', 'vec3']);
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

	const nodeById = new Map<string, { node: SceneNode; path: string }>();
	const ctx: CheckContext = {
		doc,
		registry,
		issues: [],
		parameterTypes,
		sims,
		nodeById,
		nodeDeps: new Map()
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

	// --- Nodes: bindings, node types and props -----------------------------
	for (const { node, path } of nodeEntries) {
		ctx.ownerNodeId = node.id;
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

		walkBindings(ctx, node.visible, `${path}/visible`, 'boolean');
		walkBindings(ctx, node.opacity, `${path}/opacity`, 'number');
		if (node.transform) walkTransform(ctx, node.transform, `${path}/transform`);
		if (node.material) {
			walkBindings(ctx, node.material.color, `${path}/material/color`, 'color');
			walkBindings(ctx, node.material.opacity, `${path}/material/opacity`, 'number');
		}
		walkBindings(ctx, node.props, `${path}/props`);
	}
	ctx.ownerNodeId = undefined;

	// --- Camera nodes: only one camera can be active (section 9.7) ----------
	let cameraCount = 0;
	for (const { node, path } of nodeEntries) {
		if (node.type !== 'core.camera') continue;
		cameraCount += 1;
		if (cameraCount > 1) {
			report(ctx, 'CAM_MULTIPLE_ACTIVE', {
				path,
				nodeId: node.id,
				params: { id: node.id },
				hint: 'Use animation targets or camera.focus instead of a second camera node.'
			});
		}
	}

	// --- Expression reference cycles (EXPR_CYCLE) --------------------------
	const nodeState = new Map<string, 0 | 1 | 2>();
	const visitStack: string[] = [];
	const reportedCycles = new Set<string>();
	const visitNodeDeps = (id: string): void => {
		nodeState.set(id, 1);
		visitStack.push(id);
		for (const dep of ctx.nodeDeps.get(id) ?? []) {
			if (!ctx.nodeById.has(dep)) continue;
			const state = nodeState.get(dep) ?? 0;
			if (state === 1) {
				const startIndex = visitStack.indexOf(dep);
				const cycleNodes = [...visitStack.slice(startIndex), dep];
				const cycle = cycleNodes.join(' -> ');
				if (!reportedCycles.has(cycle)) {
					reportedCycles.add(cycle);
					const firstId = cycleNodes[0]!;
					const firstEntry = ctx.nodeById.get(firstId);
					report(ctx, 'EXPR_CYCLE', {
						...(firstEntry ? { path: firstEntry.path } : {}),
						nodeId: firstId,
						params: { cycle },
						hint: `Node "${firstId}" depends on itself through expression references.`
					});
				}
			} else if (state === 0) {
				visitNodeDeps(dep);
			}
		}
		visitStack.pop();
		nodeState.set(id, 2);
	};
	for (const { node } of nodeEntries) {
		if ((nodeState.get(node.id) ?? 0) === 0) visitNodeDeps(node.id);
	}

	// --- Animations --------------------------------------------------------
	const checkAnimation = (animation: AnimationSpec, i: number): void => {
		const path = `animations/${i}`;
		const targetEntry = nodeById.get(animation.target);
		if (!targetEntry) {
			report(ctx, 'ANIM_TARGET_MISSING', {
				path: `${path}/target`,
				animationId: animation.id,
				params: { id: animation.id, target: animation.target }
			});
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
					report(ctx, 'ANIM_PROPERTY_UNKNOWN', {
						path: `${path}/property`,
						animationId: animation.id,
						params: { target: animation.target, property }
					});
				}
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
		walkBindings(ctx, animation.to, `${path}/to`);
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
	doc.interactions.forEach((interaction, i) => {
		const path = `interactions/${i}`;
		if (interaction.target !== undefined && !nodeById.has(interaction.target)) {
			report(ctx, 'INT_TARGET_MISSING', {
				path: `${path}/target`,
				params: { id: interaction.id, target: interaction.target }
			});
		}
		if (interaction.parameter !== undefined && !paramIds.has(interaction.parameter)) {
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
