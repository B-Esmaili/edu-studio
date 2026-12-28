// FrameState: the fully resolved scene at one time (docs section 9.6).
// Renderers read FrameState only; they never read the document or run animation math.

import type { GeometrySpec, MathSource, Space, TextDirection } from '../ir/types.ts';
import type { SimValue } from '../module/sdk.ts';
import type { PartEffects } from '../math/parts.ts';

export interface SimSnapshot {
	simId: string;
	step: number;
	time: number;
	paramsHash: string;
	outputs: Record<string, SimValue>;
}
import type { TextBox, TextTypography } from './frameTypes.ts';

export type { TextBox };

export interface CameraState {
	projection: 'perspective' | 'orthographic';
	position: [number, number, number];
	target: [number, number, number];
	up: [number, number, number];
	fov: number;
	zoom: number;
}

export interface ResolvedLight {
	nodeId: string;
	kind: 'ambient' | 'directional' | 'point';
	color: string;
	intensity: number;
	position: [number, number, number];
	target: [number, number, number];
}

export interface ResolvedLineMaterial {
	width: number;
	dashed: boolean;
	dashSize: number;
	gapSize: number;
}

export interface ResolvedMaterial {
	color: string;
	opacity: number;
	unlit: boolean;
	metalness: number;
	roughness: number;
	emissive: string | null;
	side: 'front' | 'back' | 'double';
	depthTest: boolean;
	line: ResolvedLineMaterial | null;
}

export interface TextPlacement {
	text: string;
	lang: string;
	dir: TextDirection;
	typography: TextTypography;
	box: TextBox;
	/** Resolved glyph count (code points of the text). */
	glyphCount: number;
}

export interface MathPlacement {
	source: MathSource;
	/** Font size in local units (px for screen space, world units for 3D). */
	size: number;
	align: 'start' | 'center' | 'end';
	fontFamily: string;
	weight: number;
	lang: string;
	/** Screen-space anchor in normalized stage coordinates (default [0.5, 0.5]). */
	anchor?: [number, number];
	/** Per-part reveal and highlight effects keyed by MathLayout part selector. */
	partEffects?: PartEffects;
}

export interface LeaderLine {
	/** Endpoints in normalized stage coordinates (0..1). */
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	color: string;
	width: number;
}

export interface PanelBox {
	padding: number;
	color: string;
	fill: string;
	height?: number;
}

export interface MorphState {
	/** Source geometry spec (the node geometry). */
	from: GeometrySpec;
	/** Target geometry spec from the morph animation. */
	to: GeometrySpec;
	/** Eased progress in [0, 1]. */
	progress: number;
}

export interface RenderItem {
	/** Stable key: node id or `nodeId/slot`. */
	key: string;
	nodeId: string;
	type: string;
	space: Space;
	geometry?: GeometrySpec;
	/** World matrix, 16 numbers, column-major. */
	world: Float32Array;
	material: ResolvedMaterial;
	opacity: number;
	visible: boolean;
	/** Document order index. */
	order: number;
	text?: TextPlacement;
	/** Math item (core.math): screen overlay or 3D mesh from MathLayout. */
	math?: MathPlacement;
	/** Screen-space leader line in output pixels (labels, callouts). */
	leader?: LeaderLine;
	/** Background panel behind a screen text item (callouts). */
	panel?: PanelBox;
	/** Colored swatch drawn at the logical start of a screen text item (legends). */
	swatch?: string;
	drawProgress?: number;
	reveal?: number;
	/** Reveal unit: word (default) or grapheme cluster. */
	revealUnit?: 'word' | 'grapheme';
	highlight?: number;
	/** Geometry morph state (ANIM-006): interpolate from -> to by progress. */
	morph?: MorphState;
	instances?: Float32Array;
}

export interface FrameState {
	time: number;
	params: Record<string, unknown>;
	camera: CameraState;
	lights: ResolvedLight[];
	items: RenderItem[];
	sim: Record<string, SimSnapshot>;
	stats: { items: number; glyphs: number; instances: number; missingGlyphs: number };
	background: string;
	width: number;
	height: number;
	contentLocale: string;
	missingGlyphs: number;
}
