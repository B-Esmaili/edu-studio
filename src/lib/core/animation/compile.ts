// Timeline compile (docs sections 9.1-9.2, ANIM-001).
//
// Flattens doc.animations and timeline groups into sorted ResolvedTrack[]
// with absolute times and canonical property paths. Pure and deterministic:
// the input document is never changed. Evaluate(t) consumes only this result.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import type { EaseSpec, Loop, SceneNode } from '../ir/types.ts';

export type AnimationKind =
	| 'keys'
	| 'set'
	| 'create'
	| 'destroy'
	| 'draw'
	| 'reveal'
	| 'morph'
	| 'highlight'
	| 'camera.focus';

/** Animatable property paths every node has (section 9.1). */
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

/** Structural input animation: raw or normalized AnimationSpec. */
export interface TimelineAnimation {
	id: string;
	target: string;
	kind: AnimationKind;
	property?: string;
	keys?: readonly { at: number; to: unknown; ease?: EaseSpec }[];
	to?: unknown;
	from?: unknown;
	start: number;
	duration: number;
	delay?: number;
	ease?: EaseSpec;
	fill?: 'hold' | 'none';
	priority?: number;
	group?: string;
	loop?: Loop;
	relative?: boolean;
	unit?: 'word' | 'grapheme';
	/** reveal/highlight only: MathLayout part selector. */
	part?: string;
	padding?: number;
	instant?: boolean;
}

export interface TimelineGroupInput {
	id: string;
	mode: 'parallel' | 'sequence';
	start: number;
	children: readonly string[];
}

export interface TimelineNodeInput {
	id: string;
	type?: string;
	children?: readonly TimelineNodeInput[];
}

export interface TimelineSource {
	animations: readonly TimelineAnimation[];
	timelineGroups?: readonly TimelineGroupInput[];
	nodes?: readonly TimelineNodeInput[];
	parameters?: readonly { id: string }[];
	simulations?: readonly { id: string }[];
	settings?: { timeline?: { duration?: number } };
}

export interface TimelineNodeType {
	animatable?: readonly string[];
}

export interface TimelineRegistry {
	getNodeType(id: string): TimelineNodeType | undefined;
}

export interface TimelineEnv {
	registry?: TimelineRegistry;
}

export interface ResolvedTrack {
	animationId: string;
	/** Index in doc.animations (deterministic tie-break). */
	order: number;
	target: string;
	kind: AnimationKind;
	/** Canonical dot path (keys/set tracks). */
	property?: string;
	/** Absolute seconds after group flattening (includes delay). */
	start: number;
	end: number;
	ease: EaseSpec;
	keys: { at: number; to: unknown; ease: EaseSpec }[];
	from?: unknown;
	to?: unknown;
	relative: boolean;
	fill: 'hold' | 'none';
	priority: number;
	loop?: Loop;
	/** End of the loop window when loop.count is finite; otherwise undefined. */
	loopEnd?: number;
	/** reveal only: unit of reveal (default "word"). */
	unit?: 'word' | 'grapheme';
	/** reveal/highlight only: MathLayout part selector. */
	part?: string;
	/** camera.focus only: framing padding (default 1). */
	padding?: number;
	/** camera.focus only: skip interpolation. */
	instant?: boolean;
}

export interface TimelineResult {
	tracks: ResolvedTrack[];
	/** Explicit settings.timeline.duration, or the latest track end (loops included). */
	duration: number;
	issues: Diagnostic[];
}

const LINEAR: EaseSpec = { name: 'linear' };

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

/**
 * Canonical property path: dot-separated segments without spaces.
 * Returns null for malformed paths (empty segments, brackets, control chars).
 */
export function canonicalPropertyPath(property: string): string | null {
	if (typeof property !== 'string') return null;
	const trimmed = property.trim();
	if (trimmed.length === 0) return null;
	if (/[[\]\s]/.test(trimmed)) return null;
	const segments = trimmed.split('.');
	if (segments.some((segment) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(segment))) return null;
	return segments.join('.');
}

function collectNodeIds(nodes: readonly TimelineNodeInput[], into: Set<string>): void {
	for (const node of nodes) {
		into.add(node.id);
		if (node.children) collectNodeIds(node.children, into);
	}
}

/**
 * Activity window end of a property track. A finite loop covers start..loopEnd;
 * an infinite loop never ends. `fill: hold` keeps the last value but does not
 * extend the write window, so sequential windows that touch at one instant do
 * not conflict.
 */
function activityEnd(track: ResolvedTrack): number {
	if (track.loop && track.loop.count === 'infinite') return Number.POSITIVE_INFINITY;
	return track.loopEnd ?? track.end;
}

/** True when two write windows share time (positive overlap or one instant). */
function overlaps(a: ResolvedTrack, b: ResolvedTrack): boolean {
	const aStart = a.start;
	const aEnd = activityEnd(a);
	const bStart = b.start;
	const bEnd = activityEnd(b);
	// Positive-length intersection.
	if (aStart < bEnd && bStart < aEnd) return true;
	// Instant tracks (set, zero length): conflict only when both write at that instant.
	const aInstant = aStart === aEnd;
	const bInstant = bStart === bEnd;
	if (aInstant && bInstant) return aStart === bStart;
	if (aInstant) return aStart > bStart && aStart < bEnd;
	if (bInstant) return bStart > aStart && bStart < aEnd;
	// Windows that only touch at one boundary are sequential, not a conflict.
	return false;
}

interface IndexedAnimation {
	animation: TimelineAnimation;
	order: number;
}

/**
 * Flatten animations and timeline groups into sorted tracks.
 * Sequence groups place children one after another from the group start;
 * parallel groups place all children at the group start. A nested group
 * starts at its parent base plus its own start. Track sort key is
 * (start, priority, order) with ascending priority.
 */
export function compileTimeline(source: TimelineSource, env: TimelineEnv = {}): TimelineResult {
	const issues: Diagnostic[] = [];
	const tracks: ResolvedTrack[] = [];
	const animations = source.animations ?? [];
	const groups = source.timelineGroups ?? [];
	const registry = env.registry;

	const nodeById = new Map<string, TimelineNodeInput>();
	const registerNodes = (nodes: readonly TimelineNodeInput[]): void => {
		for (const node of nodes) {
			if (!nodeById.has(node.id)) nodeById.set(node.id, node);
			if (node.children) registerNodes(node.children);
		}
	};
	registerNodes(source.nodes ?? []);
	const simulationIds = new Set((source.simulations ?? []).map((sim) => sim.id));
	const parameterIds = new Set((source.parameters ?? []).map((parameter) => parameter.id));

	const groupById = new Map<string, TimelineGroupInput>();
	for (const group of groups) {
		if (!groupById.has(group.id)) groupById.set(group.id, group);
	}
	const animationById = new Map<string, IndexedAnimation>();
	animations.forEach((animation, order) => {
		if (!animationById.has(animation.id)) animationById.set(animation.id, { animation, order });
	});

	// ---- Target and property checks (deterministic document order) --------
	const allowedPathsFor = (node: TimelineNodeInput): Set<string> | null => {
		if (!registry || typeof node.type !== 'string') return null;
		const def = registry.getNodeType(node.type);
		if (!def) return null;
		return new Set([...CORE_ANIMATABLE, ...(def.animatable ?? [])]);
	};
	const canonicalProperties = new Map<string, string>();
	animations.forEach((animation, index) => {
		const path = `animations/${index}`;
		const node = nodeById.get(animation.target);
		if (!node) {
			if (simulationIds.has(animation.target) || parameterIds.has(animation.target)) {
				issues.push(
					createDiagnostic('ANIM_TARGET_INVALID', {
						path: `${path}/target`,
						animationId: animation.id,
						params: {
							id: animation.id,
							target: animation.target,
							type: simulationIds.has(animation.target) ? 'simulation' : 'parameter'
						},
						hint: 'Animations can target only scene nodes.'
					})
				);
			} else {
				issues.push(
					createDiagnostic('ANIM_TARGET_MISSING', {
						path: `${path}/target`,
						animationId: animation.id,
						params: { id: animation.id, target: animation.target }
					})
				);
			}
			return;
		}
		if (animation.kind !== 'keys' && animation.kind !== 'set') return;
		const raw = animation.property;
		if (raw === undefined || raw.trim().length === 0) {
			issues.push(
				createDiagnostic('ANIM_PROPERTY_UNKNOWN', {
					path: `${path}/property`,
					animationId: animation.id,
					params: { target: animation.target, property: '(missing)' },
					hint: 'This animation kind needs "property".'
				})
			);
			return;
		}
		const canonical = canonicalPropertyPath(raw);
		const allowed = allowedPathsFor(node);
		const candidates = allowed ? [...allowed].sort() : [...CORE_ANIMATABLE_PATHS];
		const ok =
			canonical !== null &&
			(allowed
				? allowed.has(canonical)
				: CORE_ANIMATABLE.has(canonical) || canonical.startsWith('props.'));
		if (!ok) {
			const suggestion = findSuggestion(raw, candidates);
			issues.push(
				createDiagnostic('ANIM_PROPERTY_UNKNOWN', {
					path: `${path}/property`,
					animationId: animation.id,
					params: {
						target: animation.target,
						property: raw,
						...(suggestion !== undefined ? { suggestion } : {})
					},
					...(suggestion !== undefined
						? { hint: `Use "${suggestion}" or another animatable path in the capability catalog.` }
						: {})
				})
			);
			return;
		}
		canonicalProperties.set(animation.id, canonical);
	});

	// ---- Group membership -------------------------------------------------
	// group.children first, then animation.group when the animation is not listed.
	const memberOf = new Map<string, string>();
	for (const group of groups) {
		for (const child of group.children) {
			if (!memberOf.has(child)) memberOf.set(child, group.id);
		}
	}
	for (const animation of animations) {
		if (animation.group !== undefined && !memberOf.has(animation.id)) {
			memberOf.set(animation.id, animation.group);
		}
	}
	const effectiveChildren = new Map<string, string[]>();
	for (const group of groups) {
		if (effectiveChildren.has(group.id)) continue;
		const list = [...group.children];
		const present = new Set(list);
		for (const animation of animations) {
			if (
				animation.group === group.id &&
				!present.has(animation.id) &&
				memberOf.get(animation.id) === group.id
			) {
				list.push(animation.id);
				present.add(animation.id);
			}
		}
		effectiveChildren.set(group.id, list);
	}

	// ---- Flatten ----------------------------------------------------------
	const placedAnimations = new Set<string>();
	const placedGroups = new Set<string>();

	const addTrack = (animation: TimelineAnimation, order: number, start: number): number => {
		placedAnimations.add(animation.id);
		const end = start + animation.duration;
		const ease = animation.ease ?? LINEAR;
		const keys = (animation.keys ?? []).map((key) => ({
			at: key.at,
			to: key.to,
			ease: key.ease ?? ease
		}));
		const canonical = canonicalProperties.get(animation.id);
		const property =
			animation.property !== undefined
				? (canonical ?? canonicalPropertyPath(animation.property) ?? animation.property)
				: undefined;
		let loopEnd: number | undefined;
		if (animation.loop && animation.loop.count !== 'infinite') {
			loopEnd = start + animation.duration * animation.loop.count;
		}
		tracks.push({
			animationId: animation.id,
			order,
			target: animation.target,
			kind: animation.kind,
			...(property !== undefined ? { property } : {}),
			start,
			end,
			ease,
			keys,
			...(Object.hasOwn(animation, 'from') && animation.from !== undefined
				? { from: animation.from }
				: {}),
			...(Object.hasOwn(animation, 'to') && animation.to !== undefined
				? { to: animation.to }
				: {}),
			relative: animation.relative === true,
			fill: animation.fill ?? 'hold',
			priority: animation.priority ?? 0,
			...(animation.loop !== undefined ? { loop: animation.loop } : {}),
			...(loopEnd !== undefined ? { loopEnd } : {}),
			...(animation.unit !== undefined ? { unit: animation.unit } : {}),
			...(animation.part !== undefined ? { part: animation.part } : {}),
			...(animation.padding !== undefined ? { padding: animation.padding } : {}),
			...(animation.instant !== undefined ? { instant: animation.instant } : {})
		});
		return loopEnd ?? end;
	};

	const visitingGroups = new Set<string>();
	const layoutGroup = (groupId: string, baseOffset: number): number => {
		const group = groupById.get(groupId);
		if (!group || visitingGroups.has(groupId) || placedGroups.has(groupId)) return baseOffset;
		visitingGroups.add(groupId);
		const groupStart = baseOffset + group.start;
		const children = effectiveChildren.get(groupId) ?? [];
		let cursor = groupStart;
		let maxEnd = groupStart;

		for (const childId of children) {
			const entry = animationById.get(childId);
			if (entry) {
				if (placedAnimations.has(childId)) continue;
				const animation = entry.animation;
				const start = cursor + animation.start + (animation.delay ?? 0);
				const end = addTrack(animation, entry.order, start);
				if (group.mode === 'sequence') cursor = end;
				else maxEnd = Math.max(maxEnd, end);
				continue;
			}
			if (!groupById.has(childId) || placedGroups.has(childId)) continue;
			const end = layoutGroup(childId, group.mode === 'sequence' ? cursor : groupStart);
			if (group.mode === 'sequence') cursor = end;
			else maxEnd = Math.max(maxEnd, end);
		}

		visitingGroups.delete(groupId);
		placedGroups.add(groupId);
		return group.mode === 'sequence' ? cursor : maxEnd;
	};

	// Top-level animations keep their own start + delay.
	animations.forEach((animation, order) => {
		if (memberOf.has(animation.id)) return;
		addTrack(animation, order, animation.start + (animation.delay ?? 0));
	});
	// Top-level groups.
	for (const group of groups) {
		if (memberOf.has(group.id)) continue;
		layoutGroup(group.id, 0);
	}

	// Sort key: (start, priority, order), ascending priority.
	tracks.sort((a, b) => {
		if (a.start !== b.start) return a.start - b.start;
		if (a.priority !== b.priority) return a.priority - b.priority;
		return a.order - b.order;
	});

	// Simple overlap check for property tracks (full rules come with ANIM-003).
	const byProperty = new Map<string, ResolvedTrack[]>();
	for (const track of tracks) {
		if (track.property === undefined) continue;
		if (track.kind !== 'keys' && track.kind !== 'set') continue;
		const key = `${track.target}\u0000${track.property}`;
		const list = byProperty.get(key);
		if (list) list.push(track);
		else byProperty.set(key, [track]);
	}
	for (const list of byProperty.values()) {
		for (let i = 0; i < list.length; i++) {
			const earlier = list[i]!;
			for (let j = i + 1; j < list.length; j++) {
				const later = list[j]!;
				if (!overlaps(earlier, later)) continue;
				issues.push(
					createDiagnostic('ANIM_PROPERTY_WRITE_CONFLICT', {
						path: `animations/${later.order}/property`,
						animationId: later.animationId,
						params: {
							a: earlier.animationId,
							b: later.animationId,
							property: later.property ?? '',
							target: later.target
						},
						hint: 'Change one start time, set a higher priority, or merge the keys.'
					})
				);
			}
		}
	}

	const latestEnd = tracks.reduce(
		(max, track) => Math.max(max, track.loopEnd ?? track.end),
		0
	);
	const duration = source.settings?.timeline?.duration ?? latestEnd;
	return { tracks, duration, issues };
}

/** Collect all node ids in a node tree (authored nodes only). */
export function collectTimelineNodeIds(nodes: readonly SceneNode[]): Set<string> {
	const ids = new Set<string>();
	collectNodeIds(nodes as readonly TimelineNodeInput[], ids);
	return ids;
}
