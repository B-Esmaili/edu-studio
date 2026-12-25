// Scene compile pipeline (IR-006, docs section 6.10).
// Steps: validate -> normalize defaults -> resolve node types -> expand
// semantic nodes -> compile expression bindings -> lay out text (preflight) ->
// budgets -> CompiledScene. Pure and deterministic; never throws for document
// content, it returns diagnostics. Animation tracks (ANIM-001) and simulations
// (SIM tasks) are added by their own tasks; CompiledScene has no tracks yet.

import {
	createDiagnostic,
	type Diagnostic,
	type ValidationStats
} from '../ir/diagnostics.ts';
import type { NodeTypeId, SceneId } from '../ir/ids.ts';
import type {
	GeometrySpec,
	MaterialSpec,
	ParameterDef,
	SceneDocument,
	SceneNode
} from '../ir/types.ts';
import { SceneDocumentSchema } from '../ir/schema.ts';
import type { TextBox, TextProps } from '../ir/nodeProps.ts';
import type {
	ExpansionContext,
	ModuleRegistry,
	NodeTypeDef
} from '../module/sdk.ts';
import type { AstNode } from '../expr/ast.ts';
import { collectExpressionReferences, parseExpression } from '../expr/index.ts';
import {
	DEFAULT_FONT_ID,
	LINEBREAK_VERSION,
	TEXT_LAYOUT_VERSION,
	glyphDiagnostics,
	layoutText,
	type FontProvider,
	type LayoutCache,
	type LayoutSegment,
	type TextLayoutData
} from '../text/index.ts';
import { compileTimeline, type ResolvedTrack } from '../animation/compile.ts';
import type { CameraState, MaterialSide, RenderSpace, ResolvedLineMaterial } from './frame.ts';
import { sortDiagnostics, validateDocument } from './validate.ts';

// ---------------------------------------------------------------------------
// Limits and defaults (docs section 6.5, 7.2 and 19.1)
// ---------------------------------------------------------------------------

export const MAX_SCENE_GLYPHS = 8000;
export const DEFAULT_WIDTH = 1280;
export const DEFAULT_HEIGHT = 720;
export const DEFAULT_FPS = 30;
export const DEFAULT_BACKGROUND = '#0f172a';
export const DEFAULT_PIXEL_RATIO = 2;
export const DEFAULT_MATERIAL_COLOR = '#93c5fd';

export interface ResolvedSettings {
	width: number;
	height: number;
	fps: number;
	background: string;
	/** Display locale for scene content (`settings.contentLocale ?? defaultLocale`). */
	contentLocale: string;
	digits: 'latin' | 'native';
	pixelRatio: number;
	/** Explicit timeline duration from settings, when present. */
	duration?: number;
}

export interface CompileEnv {
	fonts: FontProvider;
	registry: ModuleRegistry;
	/** Override budget limits (tests). */
	limits?: { glyphs?: number };
	/** Optional em-unit layout cache shared across revisions (TEXT-005). */
	layoutCache?: LayoutCache;
}

export interface CompileLimits {
	glyphs: number;
}

// ---------------------------------------------------------------------------
// Compiled values and nodes
// ---------------------------------------------------------------------------

/** A value with its bindings parsed once at compile (docs section 6.4). */
export type CompiledValue =
	| { kind: 'literal'; value: unknown }
	| { kind: 'expr'; ast: AstNode | null }
	| { kind: 'sim'; simId: string; path: string }
	| { kind: 'array'; items: CompiledValue[] }
	| { kind: 'object'; entries: [string, CompiledValue][] };

export interface CompiledTransform {
	position: CompiledValue;
	rotation: CompiledValue;
	scale: CompiledValue;
}

export interface CompiledMaterial {
	color: CompiledValue;
	opacity: CompiledValue;
	unlit: boolean;
	side: MaterialSide;
	depthTest: boolean;
	metalness?: number;
	roughness?: number;
	emissive?: string;
	/** Line rendering options (RENDER-006): width in px, dash pattern. */
	line?: ResolvedLineMaterial;
}

export interface CompiledText {
	/** Logical text for the content locale (segments override it when present). */
	text: string;
	segments?: LayoutSegment[];
	lang: string;
	dir: 'auto' | 'ltr' | 'rtl';
	fontId: string;
	weight: number;
	size: number;
	align: 'start' | 'center' | 'end';
	lineHeight: number;
	letterSpacing: number;
	wrap: boolean;
	maxWidth?: number;
	anchor: [number, number];
	anchorX: 'start' | 'center' | 'end';
	anchorY: 'top' | 'middle' | 'bottom' | 'baseline';
	billboard: boolean;
	layoutKey: string;
	/** Layout computed once at compile (also text preflight). */
	layout?: TextLayoutData;
}

export interface CompiledDerivedNode {
	id: SceneId;
	slot: string;
	type: NodeTypeId;
	props: CompiledValue;
	transform: CompiledTransform;
	/** Absent when the expansion did not declare a material: inherit the owner. */
	material?: CompiledMaterial;
	opacity: CompiledValue;
	visible: CompiledValue;
	space: RenderSpace;
	text?: CompiledText;
}

export interface CompiledNode {
	id: SceneId;
	type: NodeTypeId;
	/** Document path for diagnostics, e.g. "nodes/0/children/1". */
	path: string;
	parentId?: SceneId;
	children: SceneId[];
	props: CompiledValue;
	transform: CompiledTransform;
	material: CompiledMaterial;
	opacity: CompiledValue;
	visible: CompiledValue;
	space: RenderSpace;
	container: boolean;
	/** Evaluator-backed node types (SDK): derived items per frame. */
	evaluator?: NodeTypeDef['evaluate'];
	derived: CompiledDerivedNode[];
	derivedIds: SceneId[];
	text?: CompiledText;
}

export interface CompileResources {
	/** Font faces used by text, as "id:weight". */
	fonts: string[];
	/** Layout cache keys of compiled text blocks. */
	textKeys: string[];
	mathKeys: string[];
	geometryKeys: string[];
}

export interface CompiledScene {
	document: SceneDocument;
	revision: number;
	settings: ResolvedSettings;
	fonts: FontProvider;
	registry: ModuleRegistry;
	limits: CompileLimits;
	roots: SceneId[];
	nodes: CompiledNode[];
	nodeById: Map<string, CompiledNode>;
	/** Authored node ids in dependency order (references before readers). */
	evalOrder: SceneId[];
	/** Sorted animation tracks (ANIM-001). Evaluation reads only this list. */
	tracks: ResolvedTrack[];
	/** Total duration in seconds (explicit settings or latest animation end). */
	duration: number;
	resources: CompileResources;
	stats: ValidationStats;
}

export interface CompileResult {
	ok: boolean;
	compiled?: CompiledScene;
	issues: Diagnostic[];
	stats: ValidationStats;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function literal(value: unknown): CompiledValue {
	return { kind: 'literal', value };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** JSON with sorted object keys: resource keys must not depend on input key order. */
function stableJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map((entry) => stableJson(entry)).join(',')}]`;
	if (isRecord(value)) {
		const keys = Object.keys(value).sort();
		const parts = keys
			.filter((key) => value[key] !== undefined)
			.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`);
		return `{${parts.join(',')}}`;
	}
	return JSON.stringify(value) ?? 'null';
}

function emptyStats(): ValidationStats {
	return { nodes: 0, derivedNodes: 0, glyphs: 0, animations: 0, estTriangles: 0 };
}

/** True when the value contains at least one `{ $expr }` or `{ $sim }` binding. */
function hasBinding(value: unknown, depth = 0): boolean {
	if (depth > 32 || value === null || typeof value !== 'object') return false;
	if (Array.isArray(value)) return value.some((entry) => hasBinding(entry, depth + 1));
	const record = value as Record<string, unknown>;
	if (typeof record.$expr === 'string') return true;
	if (isRecord(record.$sim)) return true;
	return Object.values(record).some((entry) => hasBinding(entry, depth + 1));
}

function formatNumber(
	value: number,
	count: number | undefined,
	locale: string,
	digits: 'latin' | 'native'
): string {
	if (!Number.isFinite(value)) return '';
	const fraction = count !== undefined && Number.isInteger(count) && count >= 0 ? count : undefined;
	const latin = fraction !== undefined ? value.toFixed(fraction) : String(value);
	if (digits === 'native' && locale.toLowerCase().startsWith('fa')) {
		return latin.replace(/[0-9]/g, (digit) => String.fromCharCode(0x06f0 + Number(digit)));
	}
	return latin;
}

// ---------------------------------------------------------------------------
// Text resolution and layout
// ---------------------------------------------------------------------------

interface ResolvedTextValue {
	text: string;
	lang?: string;
	dir?: 'auto' | 'ltr' | 'rtl';
	/** True when the content locale is missing and the default locale is used. */
	fallback: boolean;
	found: boolean;
}

function textValue(value: unknown): ResolvedTextValue | undefined {
	if (typeof value === 'string') return { text: value, fallback: false, found: true };
	if (!isRecord(value) || typeof value.text !== 'string') return undefined;
	return {
		text: value.text,
		...(typeof value.lang === 'string' ? { lang: value.lang } : {}),
		...(value.dir === 'auto' || value.dir === 'ltr' || value.dir === 'rtl'
			? { dir: value.dir }
			: {}),
		fallback: false,
		found: true
	};
}

/** Resolve LocalizedText (docs section 6.3) for a content locale. */
function resolveTextValue(
	value: unknown,
	contentLocale: string,
	defaultLocale: string
): ResolvedTextValue {
	const direct = textValue(value);
	if (direct) return direct;
	if (isRecord(value) && isRecord(value.localized)) {
		const map = value.localized;
		const chosen = textValue(map[contentLocale]);
		if (chosen) return chosen;
		if (contentLocale !== defaultLocale) {
			const fallback = textValue(map[defaultLocale]);
			if (fallback) return { ...fallback, fallback: true };
		}
	}
	return { text: '', fallback: false, found: false };
}

interface CompileContext {
	doc: SceneDocument;
	registry: ModuleRegistry;
	fonts: FontProvider;
	layoutCache?: LayoutCache;
	issues: Diagnostic[];
	contentLocale: string;
	digits: 'latin' | 'native';
	/** Node id -> referenced node ids collected from bindings. */
	refs: Map<string, Set<string>>;
	fontsUsed: Set<string>;
	textKeys: Set<string>;
	geometryKeys: Set<string>;
	glyphCount: number;
}

function addRef(ctx: CompileContext, ownerId: string | undefined, dep: string): void {
	if (ownerId === undefined) return;
	let set = ctx.refs.get(ownerId);
	if (!set) {
		set = new Set<string>();
		ctx.refs.set(ownerId, set);
	}
	set.add(dep);
}

/**
 * Compile a bindable value. Static values stay as literals; `{ $expr }` and
 * `{ $sim }` wrappers are parsed once here. Nested values in module props are
 * compiled recursively.
 */
function compileValue(
	value: unknown,
	path: string,
	ownerId: string | undefined,
	ctx: CompileContext
): CompiledValue {
	if (!hasBinding(value)) return literal(value);

	if (isRecord(value) && typeof value.$expr === 'string' && Object.keys(value).length === 1) {
		const parsed = parseExpression(value.$expr, { path });
		ctx.issues.push(...parsed.issues);
		if (parsed.ast) {
			const references = collectExpressionReferences(parsed.ast);
			for (const dep of references.nodes) addRef(ctx, ownerId, dep);
		}
		return { kind: 'expr', ast: parsed.ast };
	}

	if (
		isRecord(value) &&
		isRecord(value.$sim) &&
		Object.keys(value).length === 1 &&
		typeof value.$sim.sim === 'string' &&
		typeof value.$sim.path === 'string'
	) {
		return { kind: 'sim', simId: value.$sim.sim, path: value.$sim.path };
	}

	if (Array.isArray(value)) {
		return {
			kind: 'array',
			items: value.map((entry, index) => compileValue(entry, `${path}/${index}`, ownerId, ctx))
		};
	}

	return {
		kind: 'object',
		entries: Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
			key,
			compileValue(entry, `${path}/${key}`, ownerId, ctx)
		])
	};
}

function compileTransform(
	node: SceneNode,
	path: string,
	ownerId: string | undefined,
	ctx: CompileContext
): CompiledTransform {
	const transform = node.transform;
	return {
		position: compileValue(transform?.position ?? [0, 0, 0], `${path}/transform/position`, ownerId, ctx),
		rotation: compileValue(transform?.rotation ?? [0, 0, 0], `${path}/transform/rotation`, ownerId, ctx),
		scale: compileValue(transform?.scale ?? 1, `${path}/transform/scale`, ownerId, ctx)
	};
}

function compileMaterial(
	node: SceneNode,
	path: string,
	ownerId: string | undefined,
	ctx: CompileContext
): CompiledMaterial {
	const material: MaterialSpec | undefined = node.material;
	return {
		color:
			material?.color !== undefined
				? compileValue(material.color, `${path}/material/color`, ownerId, ctx)
				: literal(DEFAULT_MATERIAL_COLOR),
		opacity:
			material?.opacity !== undefined
				? compileValue(material.opacity, `${path}/material/opacity`, ownerId, ctx)
				: literal(1),
		unlit: material?.unlit ?? true,
		side: material?.side ?? 'front',
		depthTest: material?.depthTest ?? true,
		...(material?.metalness !== undefined ? { metalness: material.metalness } : {}),
		...(material?.roughness !== undefined ? { roughness: material.roughness } : {}),
		...(material?.emissive !== undefined ? { emissive: material.emissive } : {}),
		...(material?.line !== undefined ? { line: { ...material.line } } : {})
	};
}

function compileText(
	props: TextProps,
	nodeId: string,
	path: string,
	ctx: CompileContext
): CompiledText {
	const typography = props.typography;
	const resolved = resolveTextValue(props.text, ctx.contentLocale, ctx.doc.defaultLocale);
	if (resolved.fallback) {
		ctx.issues.push(
			createDiagnostic('TEXT_LOCALE_FALLBACK', {
				params: { locale: ctx.contentLocale, fallback: ctx.doc.defaultLocale },
				path: `${path}/props/text`,
				nodeId
			})
		);
	} else if (!resolved.found) {
		const textPath = `${path}/props/text`;
		ctx.issues.push(
			createDiagnostic('IR_SCHEMA', {
				params: { path: textPath },
				path: textPath,
				nodeId,
				hint: `No text for content locale "${ctx.contentLocale}" or default locale "${ctx.doc.defaultLocale}".`
			})
		);
	}

	const fontId =
		typeof typography.fontFamily === 'string' && typography.fontFamily.length > 0
			? typography.fontFamily
			: DEFAULT_FONT_ID;
	const weight = typography.weight;
	const lang = resolved.lang ?? typography.lang ?? ctx.contentLocale;
	const dir = resolved.dir ?? typography.dir ?? 'auto';
	const align = typography.align ?? 'start';
	const lineHeight = typography.lineHeight ?? 1.5;
	const wrap = typography.wrap ?? typography.maxWidth !== undefined;
	// Typography sizes are local units; the layout works in em units (TEXT-004).
	const maxWidthEm =
		typography.maxWidth !== undefined && typography.size > 0
			? typography.maxWidth / typography.size
			: undefined;
	const box: TextBox = props.box ?? {};
	const segments: LayoutSegment[] | undefined = typography.segments?.map((segment) =>
		segment.kind === 'math'
			? { kind: 'math', source: { ...segment.source } }
			: { kind: 'text', text: segment.text }
	);
	const layoutKey = JSON.stringify({
		version: TEXT_LAYOUT_VERSION,
		linebreak: LINEBREAK_VERSION,
		fontId,
		weight,
		lang,
		dir,
		align,
		lineHeight,
		wrap,
		maxWidth: maxWidthEm ?? null,
		text: resolved.text,
		segments: segments ?? null
	});

	let layout: TextLayoutData | undefined;
	if (!ctx.fonts.getFont(fontId, weight)) {
		ctx.issues.push(
			createDiagnostic('TEXT_FONT_NOT_LOADED', {
				params: { font: fontId },
				path: `${path}/props/typography/fontFamily`,
				nodeId
			})
		);
	} else {
		const layoutOptions = {
			lang,
			dir,
			fontId,
			weight,
			align,
			lineHeight,
			wrap,
			...(maxWidthEm !== undefined ? { maxWidth: maxWidthEm } : {}),
			...(segments !== undefined ? { segments } : {})
		};
		layout = ctx.layoutCache
			? ctx.layoutCache.layout(ctx.fonts, resolved.text, layoutOptions)
			: layoutText(ctx.fonts, resolved.text, layoutOptions);
		ctx.issues.push(
			...glyphDiagnostics(layout.missing, {
				path: `${path}/props/text`,
				nodeId,
				strictGlyphs: props.strictGlyphs !== false
			})
		);
		for (const overflow of layout.overflows) {
			ctx.issues.push(
				createDiagnostic('TEXT_OVERFLOW', {
					path: `${path}/props/typography/maxWidth`,
					nodeId,
					params: {
						path: `${path}/props/text`,
						width: Number((overflow.width * typography.size).toFixed(2))
					},
					hint: `Line ${overflow.line + 1} has an unbreakable token wider than maxWidth (${overflow.width.toFixed(
						2
					)} em > ${overflow.maxWidth.toFixed(2)} em).`
				})
			);
		}
		ctx.fontsUsed.add(`${fontId}:${weight}`);
		ctx.textKeys.add(layoutKey);
		for (const line of layout.lines) {
			for (const run of line.runs) ctx.glyphCount += run.glyphs.length;
		}
	}

	const compiled: CompiledText = {
		text: resolved.text,
		lang,
		dir,
		fontId,
		weight,
		size: typography.size,
		align,
		lineHeight,
		letterSpacing: typography.letterSpacing ?? 0,
		wrap,
		anchor: box.anchor ?? [0.5, 0.5],
		anchorX: box.anchorX ?? 'center',
		anchorY: box.anchorY ?? 'middle',
		billboard: box.billboard ?? false,
		layoutKey
	};
	if (segments !== undefined) compiled.segments = segments;
	if (typography.maxWidth !== undefined) compiled.maxWidth = typography.maxWidth;
	if (layout !== undefined) compiled.layout = layout;
	return compiled;
}

// ---------------------------------------------------------------------------
// Node compile (normalize, expand, compile bindings)
// ---------------------------------------------------------------------------

interface CompiledNodes {
	nodes: CompiledNode[];
	roots: SceneId[];
	derivedCount: number;
}

function compileDerivedNode(
	node: SceneNode,
	slot: string,
	path: string,
	owner: SceneNode,
	ctx: CompileContext
): CompiledDerivedNode {
	const id = `${owner.id}/${slot}`;
	const rawProps = node.props ?? {};
	let props: CompiledValue;
	let text: CompiledText | undefined;
	if (node.type === 'core.text') {
		props = literal(rawProps);
		text = compileText(rawProps as unknown as TextProps, owner.id, path, ctx);
	} else if (node.type === 'core.mesh') {
		// Compile bindings inside derived geometry (for example ctx.expr("self.props.*")).
		props = compileValue(rawProps, `${path}/props`, owner.id, ctx);
		const geometry = (rawProps as { geometry?: unknown }).geometry;
		if (geometry !== undefined) ctx.geometryKeys.add(stableJson(geometry));
	} else {
		props = compileValue(rawProps, `${path}/props`, owner.id, ctx);
	}

	const derived: CompiledDerivedNode = {
		id,
		slot,
		type: node.type,
		props,
		transform: compileTransform(node, path, owner.id, ctx),
		opacity: compileValue(node.opacity ?? 1, `${path}/opacity`, owner.id, ctx),
		visible: compileValue(node.visible ?? true, `${path}/visible`, owner.id, ctx),
		space: node.space ?? owner.space ?? 'world'
	};
	if (node.material !== undefined) {
		derived.material = compileMaterial(node, path, owner.id, ctx);
	}
	if (text !== undefined) derived.text = text;
	return derived;
}

function compileNodes(doc: SceneDocument, ctx: CompileContext): CompiledNodes {
	const nodes: CompiledNode[] = [];
	const roots: SceneId[] = [];
	const nodeById = new Map<string, CompiledNode>();
	let derivedCount = 0;

	const visit = (node: SceneNode, path: string, parentId: SceneId | undefined): void => {
		const def = ctx.registry.getNodeType(node.type);
		const rawProps = node.props ?? {};
		let props: CompiledValue;
		let text: CompiledText | undefined;

		if (node.type === 'core.text') {
			props = literal(rawProps);
			text = compileText(rawProps as unknown as TextProps, node.id, path, ctx);
		} else if (node.type === 'core.mesh') {
			props = literal(rawProps);
			const geometry = (rawProps as { geometry?: unknown }).geometry;
			if (geometry !== undefined) ctx.geometryKeys.add(stableJson(geometry));
		} else {
			props = compileValue(rawProps, `${path}/props`, node.id, ctx);
		}

		const compiled: CompiledNode = {
			id: node.id,
			type: node.type,
			path,
			...(parentId !== undefined ? { parentId } : {}),
			children: (node.children ?? []).map((child) => child.id),
			props,
			transform: compileTransform(node, path, node.id, ctx),
			material: compileMaterial(node, path, node.id, ctx),
			opacity: compileValue(node.opacity ?? 1, `${path}/opacity`, node.id, ctx),
			visible: compileValue(node.visible ?? true, `${path}/visible`, node.id, ctx),
			space: node.space ?? 'world',
			container: def?.container === true,
			derived: [],
			derivedIds: []
		};
		if (def?.evaluate) compiled.evaluator = def.evaluate;
		if (text !== undefined) compiled.text = text;
		// A second camera node is reported by validateDocument (CAM_MULTIPLE_ACTIVE).

		// Expand semantic nodes once (derived nodes are renderable leaves).
		if (def?.expand) {
			const expansionContext: ExpansionContext = {
				derivedId: (slot) => `${node.id}/${slot}`,
				expr: (source) => ({ $expr: source }),
				formatNumber: (value, count) =>
					formatNumber(value, count, ctx.contentLocale, ctx.digits)
			};
			const expanded = def.expand(node, expansionContext) ?? [];
			for (const derivedNode of expanded) {
				const prefix = `${node.id}/`;
				const slot = derivedNode.id.startsWith(prefix)
					? derivedNode.id.slice(prefix.length)
					: derivedNode.id;
				const derived = compileDerivedNode(
					derivedNode,
					slot,
					`${path}/derived/${slot}`,
					node,
					ctx
				);
				compiled.derived.push(derived);
				compiled.derivedIds.push(derived.id);
				derivedCount++;
			}
		}

		nodes.push(compiled);
		nodeById.set(compiled.id, compiled);

		(node.children ?? []).forEach((child, index) => {
			visit(child, `${path}/children/${index}`, node.id);
		});
	};

	doc.nodes.forEach((node, index) => {
		roots.push(node.id);
		visit(node, `nodes/${index}`, undefined);
	});

	return { nodes, roots, derivedCount };
}

/** Kahn topological sort with document order as the deterministic tie-break. */
function buildEvalOrder(nodes: CompiledNode[], refs: Map<string, Set<string>>): SceneId[] {
	const ids = nodes.map((node) => node.id);
	const idSet = new Set(ids);
	const indegree = new Map<string, number>();
	const dependents = new Map<string, Set<string>>();
	for (const id of ids) {
		indegree.set(id, 0);
		dependents.set(id, new Set());
	}
	for (const [owner, deps] of refs) {
		if (!idSet.has(owner)) continue;
		for (const dep of deps) {
			if (!idSet.has(dep) || dep === owner) continue;
			const set = dependents.get(dep)!;
			if (!set.has(owner)) {
				set.add(owner);
				indegree.set(owner, (indegree.get(owner) ?? 0) + 1);
			}
		}
	}
	const result: SceneId[] = [];
	const remaining = new Set(ids);
	while (remaining.size > 0) {
		let picked: SceneId | undefined;
		for (const id of ids) {
			if (remaining.has(id) && (indegree.get(id) ?? 0) === 0) {
				picked = id;
				break;
			}
		}
		if (picked === undefined) {
			// Cycle: validation reports EXPR_CYCLE, so compile fails before this.
			for (const id of ids) if (remaining.has(id)) result.push(id);
			break;
		}
		remaining.delete(picked);
		result.push(picked);
		for (const dependent of dependents.get(picked) ?? []) {
			indegree.set(dependent, (indegree.get(dependent) ?? 1) - 1);
		}
	}
	return result;
}

function computeStats(doc: SceneDocument, nodes: CompiledNode[], ctx: CompileContext, derived: number): ValidationStats {
	// Authored node count matches validation: every node in the document tree.
	let count = 0;
	const countNodes = (list: SceneNode[] | undefined): void => {
		for (const node of list ?? []) {
			count++;
			countNodes(node.children);
		}
	};
	countNodes(doc.nodes);
	return {
		nodes: count,
		derivedNodes: derived,
		glyphs: ctx.glyphCount,
		animations: doc.animations.length,
		estTriangles: 0
	};
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Compile a scene document into an immutable CompiledScene (docs section 6.10).
 * Returns diagnostics instead of throwing for invalid documents.
 */
export function compileScene(input: unknown, env: CompileEnv): CompileResult {
	const validation = validateDocument(input, { registry: env.registry });
	if (!validation.ok) {
		return { ok: false, issues: validation.issues, stats: validation.stats };
	}

	const parsed = SceneDocumentSchema.safeParse(input);
	if (!parsed.success) {
		// Validation passed, so this should not happen; report defensively.
		const issues = parsed.error.issues.map((issue) => {
			const path = issue.path.map((part) => String(part)).join('/');
			return createDiagnostic('IR_SCHEMA', {
				...(path ? { path } : {}),
				params: { path: path || '(document)' },
				hint: issue.message
			});
		});
		return { ok: false, issues: sortDiagnostics(issues), stats: emptyStats() };
	}

	const doc = parsed.data;
	const settings: ResolvedSettings = {
		width: doc.settings.width ?? DEFAULT_WIDTH,
		height: doc.settings.height ?? DEFAULT_HEIGHT,
		fps: doc.settings.fps ?? DEFAULT_FPS,
		background: doc.settings.background ?? DEFAULT_BACKGROUND,
		contentLocale: doc.settings.contentLocale ?? doc.defaultLocale,
		digits: doc.settings.digits ?? 'latin',
		pixelRatio: doc.settings.pixelRatio ?? DEFAULT_PIXEL_RATIO,
		...(doc.settings.timeline?.duration !== undefined
			? { duration: doc.settings.timeline.duration }
			: {})
	};
	const limits: CompileLimits = {
		glyphs: env.limits?.glyphs ?? MAX_SCENE_GLYPHS
	};

	const issues: Diagnostic[] = [];
	const ctx: CompileContext = {
		doc,
		registry: env.registry,
		fonts: env.fonts,
		layoutCache: env.layoutCache,
		issues,
		contentLocale: settings.contentLocale,
		digits: settings.digits,
		refs: new Map(),
		fontsUsed: new Set(),
		textKeys: new Set(),
		geometryKeys: new Set(),
		glyphCount: 0
	};

	const compiledNodes = compileNodes(doc, ctx);
	const timeline = compileTimeline(doc, { registry: env.registry });
	ctx.issues.push(...timeline.issues);
	const stats = computeStats(doc, compiledNodes.nodes, ctx, compiledNodes.derivedCount);

	if (ctx.glyphCount > limits.glyphs) {
		issues.push(
			createDiagnostic('LIMIT_GLYPHS', {
				path: 'nodes',
				params: { count: ctx.glyphCount, limit: limits.glyphs }
			})
		);
	}

	const sorted = sortDiagnostics(issues);
	const ok = !sorted.some((issue) => issue.severity === 'error');
	if (!ok) return { ok: false, issues: sorted, stats };

	const nodeById = new Map(compiledNodes.nodes.map((node) => [node.id, node]));
	const compiled: CompiledScene = {
		document: doc,
		revision: doc.revision,
		settings,
		fonts: env.fonts,
		registry: env.registry,
		limits,
		roots: compiledNodes.roots,
		nodes: compiledNodes.nodes,
		nodeById,
		evalOrder: buildEvalOrder(compiledNodes.nodes, ctx.refs),
		tracks: timeline.tracks,
		duration: timeline.duration,
		resources: {
			fonts: [...ctx.fontsUsed].sort(),
			textKeys: [...ctx.textKeys],
			mathKeys: [],
			geometryKeys: [...ctx.geometryKeys]
		},
		stats
	};
	return { ok: true, compiled, issues: sorted, stats };
}

/** Exposed for tools that list parameter defaults outside a compile run. */
export function parameterDefaults(parameters: readonly ParameterDef[]): Record<string, unknown> {
	const params: Record<string, unknown> = {};
	for (const parameter of parameters) params[parameter.id] = parameter.default;
	return params;
}
