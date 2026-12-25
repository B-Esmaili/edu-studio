// Timeline compile (ANIM-001, docs sections 9.1, 9.2 and 9.4).
// Flattens doc.animations and timelineGroups into one sorted ResolvedTrack[]
// with absolute times. Evaluation (ANIM-002, Phase 5) reads only this list.
//
// Time rules (documented once, tested):
// - local start of an animation = base + animation.start + (delay ?? 0)
//   (delay adds to start before any group offset)
// - top-level base = 0; group base = parent base + group.start
// - parallel group: every child starts at the group base
// - sequence group: each child starts at the end of the previous child
// - nested groups flatten with the same rules
// - loops repeat the track window: a finite count extends the end time;
//   "infinite" keeps one window in `end` and stays active through `loop`
// - tracks sort by (start, priority, order); `order` is the index in
//   doc.animations and is the deterministic tie-break

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import type { NodeTypeId } from '../ir/ids.ts';
import type {
	AnimationKind,
	AnimationSpec,
	EaseSpec,
	SceneDocument,
	SceneId,
	SceneNode,
	TimelineGroup
} from '../ir/types.ts';

export interface ResolvedTrack {
	animationId: SceneId;
	/** Index in doc.animations (deterministic tie-break). */
	order: number;
	target: SceneId;
	kind: AnimationKind;
	/** Canonical property key for keys/set tracks. */
	property?: string;
	/** Absolute seconds after group flattening. */
	start: number;
	end: number;
	ease: EaseSpec;
	/** Keyframes with `at` in [0, 1]; empty for kinds without keys. */
	keys: { at: number; to: unknown; ease: EaseSpec }[];
	from?: unknown;
	relative: boolean;
	fill: 'hold' | 'none';
	priority: number;
	loop?: { count: number | 'infinite'; mode: 'restart' | 'reverse' };
}

/** Structural registry view used for animatable path checks. */
export interface TimelineRegistry {
	getNodeType(id: NodeTypeId): { animatable?: readonly string[] } | undefined;
}

export interface TimelineCompileEnv {
	registry?: TimelineRegistry;
}

export interface TimelineCompileResult {
	tracks: ResolvedTrack[];
	/** Explicit settings duration, or the latest track end. */
	duration: number;
	issues: Diagnostic[];
}

const LINEAR: EaseSpec = { name: 'linear' };

/** Properties every node may animate (section 9.1; mirrors core/scene/validate.ts). */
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

function collectNodes(
	doc: SceneDocument,
	types: Map<string, NodeTypeId>,
	paths: Map<string, string>
): void {
	const visit = (nodes: readonly SceneNode[], base: string): void => {
		nodes.forEach((node, index) => {
			const path = `${base}/${index}`;
			if (!types.has(node.id)) types.set(node.id, node.type);
			if (!paths.has(node.id)) paths.set(node.id, path);
			if (node.children) visit(node.children, `${path}/children`);
		});
	};
	visit(doc.nodes, 'nodes');
}

function animatablePathsFor(
	type: NodeTypeId | undefined,
	registry: TimelineRegistry | undefined
): readonly string[] | undefined {
	const nodeType = type !== undefined ? registry?.getNodeType(type) : undefined;
	if (!nodeType) return undefined;
	return [...CORE_ANIMATABLE_PATHS, ...(nodeType.animatable ?? [])];
}

/**
 * Compile the document timeline into sorted tracks. Never throws for document
 * content; problems are diagnostics.
 */
export function compileTimeline(
	doc: SceneDocument,
	env: TimelineCompileEnv = {}
): TimelineCompileResult {
	const issues: Diagnostic[] = [];
	const nodeTypes = new Map<string, NodeTypeId>();
	const nodePaths = new Map<string, string>();
	collectNodes(doc, nodeTypes, nodePaths);
	const simIds = new Set(doc.simulations.map((simulation) => simulation.id));
	const paramIds = new Set(doc.parameters.map((parameter) => parameter.id));

	const animations = new Map<string, { animation: AnimationSpec; order: number }>();
	doc.animations.forEach((animation, order) => {
		if (!animations.has(animation.id)) animations.set(animation.id, { animation, order });
	});
	const groups = new Map<string, TimelineGroup>();
	for (const group of doc.timelineGroups ?? []) {
		if (!groups.has(group.id)) groups.set(group.id, group);
	}
	const groupOrder = (doc.timelineGroups ?? []).map((group) => group.id);

	const spans = new Map<string, { start: number; end: number }>();
	const resolving = new Set<string>();

	const resolveItem = (id: string, base: number): { start: number; end: number } | undefined => {
		const animationEntry = animations.get(id);
		if (animationEntry) {
			const animation = animationEntry.animation;
			const start = base + animation.start + (animation.delay ?? 0);
			const count = animation.loop?.count;
			const repeats = typeof count === 'number' && count > 0 ? count : 1;
			const end = start + animation.duration * repeats;
			spans.set(id, { start, end });
			return { start, end };
		}
		const group = groups.get(id);
		if (group) {
			if (resolving.has(id)) return undefined;
			resolving.add(id);
			const groupBase = base + group.start;
			let end = groupBase;
			let cursor = groupBase;
			for (const child of group.children) {
				const childBase = group.mode === 'sequence' ? cursor : groupBase;
				const span = resolveItem(child, childBase);
				if (!span) continue;
				if (group.mode === 'sequence') cursor = span.end;
				if (span.end > end) end = span.end;
			}
			resolving.delete(id);
			return { start: groupBase, end };
		}
		issues.push(
			createDiagnostic('ANIM_TARGET_MISSING', {
				params: { id, target: id },
				hint: `Timeline item "${id}" was not found.`
			})
		);
		return undefined;
	};

	// Roots: animations and groups that are not a child of any group.
	const childIds = new Set<string>();
	for (const group of groups.values()) {
		for (const child of group.children) childIds.add(child);
	}
	for (const animation of animations.keys()) {
		if (!childIds.has(animation)) resolveItem(animation, 0);
	}
	for (const groupId of groupOrder) {
		if (!childIds.has(groupId)) resolveItem(groupId, 0);
	}

	const tracks: ResolvedTrack[] = [];
	for (const animation of doc.animations) {
		const span = spans.get(animation.id);
		if (!span) continue;
		const path = nodePaths.get(animation.target);

		if (simIds.has(animation.target) || paramIds.has(animation.target)) {
			issues.push(
				createDiagnostic('ANIM_TARGET_INVALID', {
					...(path !== undefined ? { path } : {}),
					animationId: animation.id,
					params: {
						id: animation.id,
						target: animation.target,
						type: simIds.has(animation.target) ? 'simulation' : 'parameter'
					},
					hint: 'Animations target scene nodes, not simulations or parameters.'
				})
			);
			continue;
		}
		if (!nodeTypes.has(animation.target)) {
			issues.push(
				createDiagnostic('ANIM_TARGET_MISSING', {
					animationId: animation.id,
					params: { id: animation.id, target: animation.target }
				})
			);
			continue;
		}

		let property: string | undefined;
		if (animation.kind === 'keys' || animation.kind === 'set') {
			if (!animation.property) {
				issues.push(
					createDiagnostic('ANIM_PROPERTY_UNKNOWN', {
						animationId: animation.id,
						params: { target: animation.target, property: '(missing)' },
						hint: 'This animation kind needs "property".'
					})
				);
				continue;
			}
			const allowed = animatablePathsFor(nodeTypes.get(animation.target), env.registry);
			const known = allowed
				? allowed.includes(animation.property)
				: CORE_ANIMATABLE.has(animation.property) || animation.property.startsWith('props.');
			if (!known) {
				const candidates = allowed ?? CORE_ANIMATABLE_PATHS;
				const suggestion = findSuggestion(animation.property, candidates);
				issues.push(
					createDiagnostic('ANIM_PROPERTY_UNKNOWN', {
						animationId: animation.id,
						params: { target: animation.target, property: animation.property },
						...(suggestion !== undefined
							? { hint: `Did you mean "${suggestion}"?` }
							: {})
					})
				);
				continue;
			}
			property = animation.property;
		}

		const ease = animation.ease ?? LINEAR;
		// ResolvedTrack has no top-level `to` (docs 9.2): a `set` track stores its
		// value as one keyframe at at = 0. Kinds without keys flatten to [].
		const keys =
			animation.kind === 'keys'
				? (animation.keys ?? []).map((key) => ({
						at: key.at,
						to: key.to,
						ease: key.ease ?? ease
					}))
				: animation.kind === 'set' && animation.to !== undefined
					? [{ at: 0, to: animation.to, ease }]
					: [];
		const track: ResolvedTrack = {
			animationId: animation.id,
			order: animations.get(animation.id)?.order ?? 0,
			target: animation.target,
			kind: animation.kind,
			start: span.start,
			end: span.end,
			ease,
			keys,
			relative: animation.relative === true,
			fill: animation.fill ?? 'hold',
			priority: animation.priority ?? 0
		};
		if (property !== undefined) track.property = property;
		if (animation.from !== undefined) track.from = animation.from;
		if (animation.loop !== undefined) track.loop = animation.loop;
		tracks.push(track);
	}

	tracks.sort(
		(a, b) => a.start - b.start || a.priority - b.priority || a.order - b.order
	);

	const explicit = doc.settings.timeline?.duration;
	let maxEnd = 0;
	for (const track of tracks) if (track.end > maxEnd) maxEnd = track.end;
	const duration = explicit !== undefined ? explicit : maxEnd;

	return { tracks, duration, issues };
}
