// FrameState: the fully resolved scene at one time (docs section 9.6).
// Renderers read FrameState only; they never read the document or run animation math.

import type { GeometrySpec, Space, TextDirection } from '../ir/types.ts';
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
	sim: Record<string, unknown>;
	stats: { items: number; glyphs: number; instances: number; missingGlyphs: number };
	background: string;
	width: number;
	height: number;
	contentLocale: string;
	missingGlyphs: number;
}
