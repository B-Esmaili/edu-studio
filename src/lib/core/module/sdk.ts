// Module SDK contracts (docs sections 6.14, 14.2-14.7). Frozen in Phase 1.
// Changing these contracts later needs an ADR.

import type { ZodType } from 'zod';
import type { Diagnostic } from '../ir/diagnostics.ts';
import type { LocaleCode, NodeTypeId, SceneId, Vec2, Vec3 } from '../ir/ids.ts';
import type {
	GeometrySpec,
	MaterialSpec,
	ModuleRequirement,
	SceneDocument,
	SceneNode
} from '../ir/types.ts';

export interface ModuleManifest {
	/** Lowercase module id, no dots, e.g. "math". */
	id: string;
	/** Semver version, e.g. "0.1.0". */
	version: string;
	title: string;
	titleFa?: string;
	summary: string;
	/** Module id -> range ("^1.0.0", ">=1.2.0", "1.2.3"). */
	dependencies: Record<string, string>;
	/** Must equal id. */
	namespace: string;
}

export interface ExpansionContext {
	/** Deterministic derived id: node.id + "/" + slot. */
	derivedId(slot: string): SceneId;
	/** Wrap an expression string in { $expr }. */
	expr(source: string): { $expr: string };
	/** Localized number formatting at compile time. */
	formatNumber(value: number, count?: number): string;
}

export interface NodeEvalInput {
	time: number;
	duration: number;
	props: Record<string, unknown>;
	params: Record<string, unknown>;
	sim(simId: string, path: string): SimValue | undefined;
}

export interface DerivedItem {
	slot: string;
	geometry?: GeometrySpec;
	instances?: number[][];
	material?: MaterialSpec;
	transform?: { position?: Vec3; rotation?: Vec3; scale?: Vec3 };
	opacity?: number;
	visible?: boolean;
}

export interface NodeTypeDef<P = Record<string, unknown>> {
	id: NodeTypeId;
	title: string;
	titleFa?: string;
	summary: string;
	tags: string[];
	container?: boolean;
	/** Extra animatable dot paths beyond the core paths. */
	animatable?: string[];
	/** Props schema. Unknown props must be rejected. */
	schema: ZodType<P>;
	expand?: (node: SceneNode, ctx: ExpansionContext) => SceneNode[];
	evaluate?: (node: SceneNode, input: NodeEvalInput) => DerivedItem[];
	bounds?: (node: SceneNode, input: NodeEvalInput) => { min: Vec3; max: Vec3 } | null;
	/** Preferred for first scenes (capability discovery). */
	mvp?: boolean;
}

export type SimValue = number | boolean | string | Vec3 | number[];

export interface SimulationOutputDef {
	path: string;
	type: 'number' | 'vec3' | 'boolean' | 'string';
	summary: string;
}

export interface SimulationTypeDef<S = unknown, P = Record<string, unknown>> {
	id: string;
	title: string;
	titleFa?: string;
	summary: string;
	tags: string[];
	paramsSchema: ZodType<P>;
	defaultDt: number;
	create(params: P, seed: number): S;
	/** Pure and deterministic; must not mutate state. */
	step(state: S, params: P, dt: number): S;
	outputs: SimulationOutputDef[];
	read(state: S, path: string): SimValue;
	bounds?(state: S): { min: Vec3; max: Vec3 };
	/** Closed-form state at time t, when the system has one. */
	atTime?(params: P, seed: number, t: number): S;
	mvp?: boolean;
}

export type FunctionArity = number | { min: number; max?: number };

export type ExpressionReturnType = 'number' | 'boolean' | 'string' | 'vec2' | 'vec3' | 'color';

export type ExpressionValue = number | boolean | string | Vec2 | Vec3;

export interface ExpressionFunctionDef {
	/** "cross" (called as math.cross or alias cross). */
	name: string;
	args: FunctionArity;
	returns: ExpressionReturnType;
	summary: string;
	title?: string;
	titleFa?: string;
	tags?: string[];
	mvp?: boolean;
	/** Pure and deterministic. Must not throw on valid typed input. */
	evaluate: (args: ExpressionValue[]) => ExpressionValue;
}

export interface AnimationOpDef {
	id: string;
	title: string;
	titleFa?: string;
	summary: string;
	tags?: string[];
	mvp?: boolean;
}

export interface ModuleExample {
	id: string;
	title: string;
	summary?: string;
	document: SceneDocument;
}

export interface ModuleDocs {
	/** Long-form markdown per capability id. */
	[key: string]: string;
}

export interface SceneValidatorContext {
	registry?: ModuleRegistry;
}

export type SceneValidator = (doc: SceneDocument, ctx: SceneValidatorContext) => Diagnostic[];

export interface DomainModule {
	manifest: ModuleManifest;
	nodes?: NodeTypeDef[];
	expressions?: ExpressionFunctionDef[];
	animations?: AnimationOpDef[];
	simulations?: SimulationTypeDef[];
	validators?: SceneValidator[];
	examples?: ModuleExample[];
	docs?: ModuleDocs;
}

/** Identity helper that keeps the module object literal type. */
export function defineModule<M extends DomainModule>(module: M): M {
	return module;
}

// ---------------------------------------------------------------------------
// Capability descriptor (section 6.14)
// ---------------------------------------------------------------------------

export type CapabilityKind = 'node' | 'animation' | 'simulation' | 'interaction' | 'operation';

export interface CapabilityEntry {
	id: string;
	title: string;
	titleFa?: string;
	summary: string;
	tags: string[];
	mvp?: boolean;
}

export interface ModuleSummary {
	id: string;
	version: string;
	title: string;
	titleFa?: string;
	summary: string;
	namespaces: string[];
	examples: string[];
}

export interface CapabilityDescriptor {
	schemaVersion: 1;
	engine: { name: 'edu-studio'; version: string; irVersion: number };
	locales: LocaleInfo[];
	fonts: FontInfo[];
	modules: ModuleSummary[];
	kinds: {
		node: CapabilityEntry[];
		animation: CapabilityEntry[];
		simulation: CapabilityEntry[];
		interaction: CapabilityEntry[];
		operation: CapabilityEntry[];
	};
	limits: { nodes: number; glyphs: number; triangles: number; patchOps: number };
}

export interface LocaleInfo {
	code: LocaleCode;
	name: string;
	direction: 'ltr' | 'rtl';
	digits: 'latin' | 'native';
}

export interface FontInfo {
	id: string;
	family: string;
	scripts: string[];
	weights: number[];
}

export interface CapabilityDetail {
	id: string;
	kind: CapabilityKind;
	title: string;
	titleFa?: string;
	summary: string;
	tags: string[];
	jsonSchema?: Record<string, unknown>;
	docs?: string;
	animatablePaths?: string[];
	constraints?: Record<string, unknown>;
	examples?: ModuleExample[];
}

export interface ExampleSummary {
	id: string;
	title: string;
	module: string;
	summary?: string;
}

export interface ModuleRegistry {
	/** Empty = success. Registration is atomic. */
	register(module: DomainModule): Diagnostic[];
	/** Removes the module and returns the removed capability ids. */
	unregister(id: string): string[];
	/** Topological order (dependencies first) with semver and cycle checks. */
	resolve(requirements: readonly ModuleRequirement[]): { order: string[]; issues: Diagnostic[] };
	getNodeType(id: NodeTypeId): NodeTypeDef | undefined;
	listNodeTypes(): NodeTypeId[];
	getExpressionFunction(name: string): ExpressionFunctionDef | undefined;
	listExpressionFunctions(): string[];
	getSimulationType(id: string): SimulationTypeDef | undefined;
	listSimulationTypes(): string[];
	capabilityDescriptor(): CapabilityDescriptor;
	describe(id: string): CapabilityDetail | undefined;
	listExamples(query?: string): ExampleSummary[];
	/** Full example document for an example id from listExamples (for example `core.intro`). */
	getExample(key: string): ModuleExample | undefined;
}

export interface RegistryEnv {
	engineVersion: string;
	irVersion: number;
	locales?: LocaleInfo[];
	fonts?: FontInfo[];
	limits?: Partial<CapabilityDescriptor['limits']>;
}
