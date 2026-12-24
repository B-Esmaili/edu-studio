// Normalization pass for the compile pipeline (docs section 6.10, IR-006).
// Fills document defaults and resolves localized text. The input document is
// never changed: normalization works on a clone.

import type {
	AnimationSpec,
	EaseSpec,
	LocalizedText,
	MaterialSpec,
	SceneDocument,
	SceneNode,
	SimulationSpec,
	Space,
	TextValue,
	Transform
} from '../ir/types.ts';
import { getLocale, getLocaleDirection } from '../i18n/locale.ts';

export const DEFAULT_WIDTH = 1280;
export const DEFAULT_HEIGHT = 720;
export const DEFAULT_FPS = 30;
export const DEFAULT_BACKGROUND = '#0f172a';
export const DEFAULT_PIXEL_RATIO = 2;
export const DEFAULT_MATERIAL_COLOR = '#93c5fd';
export const DEFAULT_FONT_FAMILY = 'Vazirmatn';
export const DEFAULT_SIMULATION_DT = 1 / 120;
export const DEFAULT_SIMULATION_MAX_STEPS = 36000;
export const DEFAULT_CHECKPOINT_EVERY = 120;

export type TextDirection = 'ltr' | 'rtl';

export interface ResolvedText {
	text: string;
	lang: string;
	dir: TextDirection;
	/** True when a `{ localized }` value had no entry for contentLocale. */
	missing: boolean;
}

export interface NormalizedSettings {
	width: number;
	height: number;
	fps: number;
	background: string;
	contentLocale: string;
	digits: 'latin' | 'native';
	pixelRatio: number;
	timeline: { duration?: number };
}

export interface NormalizedTransform {
	position: NonNullable<Transform['position']>;
	rotation: NonNullable<Transform['rotation']>;
	scale: NonNullable<Transform['scale']>;
}

export interface NormalizedMaterial extends MaterialSpec {
	color: NonNullable<MaterialSpec['color']>;
	opacity: NonNullable<MaterialSpec['opacity']>;
	unlit: boolean;
	side: NonNullable<MaterialSpec['side']>;
	depthTest: boolean;
}

export interface NormalizedNode
	extends Omit<SceneNode, 'transform' | 'material' | 'visible' | 'opacity' | 'space' | 'children'> {
	transform: NormalizedTransform;
	material: NormalizedMaterial;
	visible: NonNullable<SceneNode['visible']>;
	opacity: NonNullable<SceneNode['opacity']>;
	space: Space;
	children?: NormalizedNode[];
}

export interface NormalizedAnimation extends AnimationSpec {
	delay: number;
	ease: EaseSpec;
	fill: 'hold' | 'none';
	priority: number;
}

export interface NormalizedSimulation extends SimulationSpec {
	params: Record<string, unknown>;
	dt: number;
	seed: number;
	checkpointEvery: number;
	maxSteps: number;
	snapshotAtStart: boolean;
}

export interface NormalizedDocument
	extends Omit<SceneDocument, 'settings' | 'nodes' | 'animations' | 'simulations'> {
	settings: NormalizedSettings;
	nodes: NormalizedNode[];
	animations: NormalizedAnimation[];
	simulations: NormalizedSimulation[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isTextValue(value: unknown): value is TextValue {
	return isRecord(value) && typeof value.text === 'string';
}

function isLocalizedMap(value: unknown): value is { localized: Record<string, TextValue> } {
	return isRecord(value) && isRecord(value.localized);
}

function resolveDirection(dir: TextValue['dir'], lang: string): TextDirection {
	if (dir === 'ltr' || dir === 'rtl') return dir;
	return getLocaleDirection(lang);
}

/**
 * Resolve one LocalizedText value for a content locale (section 6.3).
 * A `{ localized }` map falls back to `fallback` and sets `missing: true`.
 */
export function resolveLocalizedText(
	value: LocalizedText,
	contentLocale: string,
	fallback: string
): ResolvedText {
	if (typeof value === 'string') {
		const lang = fallback;
		return { text: value, lang, dir: resolveDirection(undefined, lang), missing: false };
	}
	if (isLocalizedMap(value)) {
		const map = value.localized;
		const direct = map[contentLocale];
		if (direct) {
			const lang = direct.lang ?? contentLocale;
			return {
				text: direct.text,
				lang,
				dir: resolveDirection(direct.dir, lang),
				missing: false
			};
		}
		const fallbackValue = map[fallback];
		if (fallbackValue) {
			const lang = fallbackValue.lang ?? fallback;
			return {
				text: fallbackValue.text,
				lang,
				dir: resolveDirection(fallbackValue.dir, lang),
				missing: true
			};
		}
		const keys = Object.keys(map).sort();
		const firstKey = keys[0];
		const first = firstKey !== undefined ? map[firstKey] : undefined;
		if (first) {
			const lang = first.lang ?? firstKey;
			return {
				text: first.text,
				lang,
				dir: resolveDirection(first.dir, lang),
				missing: true
			};
		}
		return { text: '', lang: fallback, dir: getLocaleDirection(fallback), missing: true };
	}
	if (isTextValue(value)) {
		const lang = value.lang ?? fallback;
		return {
			text: value.text,
			lang,
			dir: resolveDirection(value.dir, lang),
			missing: false
		};
	}
	return { text: '', lang: fallback, dir: getLocaleDirection(fallback), missing: false };
}

/** Default content locale and digits for a document (section 6.5). */
export function resolveContentLocale(
	defaultLocale: string,
	contentLocale?: string
): { contentLocale: string; digits: 'latin' | 'native' } {
	const resolved = contentLocale ?? defaultLocale;
	const locale = getLocale(resolved);
	return {
		contentLocale: resolved,
		digits: locale?.digits ?? 'latin'
	};
}

function normalizeTransform(transform: Transform | undefined): NormalizedTransform {
	return {
		position: transform?.position ?? [0, 0, 0],
		rotation: transform?.rotation ?? [0, 0, 0],
		scale: transform?.scale ?? 1
	};
}

function normalizeMaterial(material: MaterialSpec | undefined): NormalizedMaterial {
	return {
		...(material ?? {}),
		color: material?.color ?? DEFAULT_MATERIAL_COLOR,
		opacity: material?.opacity ?? 1,
		unlit: material?.unlit ?? true,
		side: material?.side ?? 'front',
		depthTest: material?.depthTest ?? true
	};
}

export function normalizeNode(node: SceneNode): NormalizedNode {
	const { children: rawChildren, ...rest } = node;
	const children = rawChildren?.map(normalizeNode);
	return {
		...rest,
		transform: normalizeTransform(node.transform),
		material: normalizeMaterial(node.material),
		visible: node.visible ?? true,
		opacity: node.opacity ?? 1,
		space: node.space ?? 'world',
		...(children !== undefined ? { children } : {})
	};
}

function normalizeAnimation(animation: AnimationSpec): NormalizedAnimation {
	return {
		...animation,
		delay: animation.delay ?? 0,
		ease: animation.ease ?? { name: 'linear' },
		fill: animation.fill ?? 'hold',
		priority: animation.priority ?? 0
	};
}

function normalizeSimulation(simulation: SimulationSpec): NormalizedSimulation {
	return {
		...simulation,
		params: simulation.params ?? {},
		dt: simulation.dt ?? DEFAULT_SIMULATION_DT,
		seed: simulation.seed ?? 1,
		checkpointEvery: simulation.checkpointEvery ?? DEFAULT_CHECKPOINT_EVERY,
		maxSteps: simulation.maxSteps ?? DEFAULT_SIMULATION_MAX_STEPS,
		snapshotAtStart: simulation.snapshotAtStart ?? true
	};
}

function normalizeSettings(doc: SceneDocument): NormalizedSettings {
	const settings = doc.settings;
	const locale = resolveContentLocale(doc.defaultLocale, settings.contentLocale);
	return {
		width: settings.width ?? DEFAULT_WIDTH,
		height: settings.height ?? DEFAULT_HEIGHT,
		fps: settings.fps ?? DEFAULT_FPS,
		background: settings.background ?? DEFAULT_BACKGROUND,
		contentLocale: locale.contentLocale,
		digits: settings.digits ?? locale.digits,
		pixelRatio: settings.pixelRatio ?? DEFAULT_PIXEL_RATIO,
		timeline:
			settings.timeline?.duration !== undefined ? { duration: settings.timeline.duration } : {}
	};
}

/** Build a normalized copy of a validated document. */
export function normalizeDocument(doc: SceneDocument): NormalizedDocument {
	return {
		...doc,
		settings: normalizeSettings(doc),
		nodes: doc.nodes.map(normalizeNode),
		animations: doc.animations.map(normalizeAnimation),
		simulations: doc.simulations.map(normalizeSimulation)
	};
}
