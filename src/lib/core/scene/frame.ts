// Preliminary FrameState contract for the Phase 1 render adapters (RENDER-001).
// The full compile/evaluate pipeline (IR-006) fills these structures later;
// the shape follows docs section 6.1 and section 17.1.

import type { SceneId } from '../ir/ids.ts';
import type { GeometrySpec } from '../ir/types.ts';
import type { TextLayoutData } from '../text/types.ts';

export type RenderSpace = 'world' | 'screen';
export type MaterialSide = 'front' | 'back' | 'double';

export interface ResolvedMaterial {
	color: string;
	opacity: number;
	unlit: boolean;
	side: MaterialSide;
	depthTest: boolean;
	metalness?: number;
	roughness?: number;
	emissive?: string;
}

export interface TextItemData {
	layout: TextLayoutData;
	fontId: string;
	weight: number;
	/** Local units: world units for world text, pixels for screen text. */
	size: number;
	color: string;
	opacity: number;
	align?: 'start' | 'center' | 'end';
	/** Screen items: normalized 0..1 anchor inside the output size. */
	anchor?: [number, number];
	/** World text depth in local units. Default 0.04 * size. */
	depth?: number;
}

export interface RenderItem {
	/** Stable key: nodeId or nodeId/slot. */
	key: string;
	nodeId: SceneId;
	space: RenderSpace;
	/** Column-major 4x4 world matrix (16 numbers). */
	matrix?: readonly number[];
	geometry?: GeometrySpec;
	material?: ResolvedMaterial;
	opacity: number;
	visible: boolean;
	/** Draw order inside the space. */
	order?: number;
	text?: TextItemData;
}

export interface FrameState {
	time: number;
	width: number;
	height: number;
	background: string;
	items: RenderItem[];
}

export interface ScreenItem {
	key: string;
	nodeId: SceneId;
	order: number;
	text: TextItemData;
}

export interface OverlayFrame {
	width: number;
	height: number;
	background: string;
	/** Screen items in document order. */
	items: ScreenItem[];
}
