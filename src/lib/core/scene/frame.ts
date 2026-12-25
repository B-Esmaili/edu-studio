// Production FrameState contract (IR-006, docs section 9.6 and 17.1).
// evaluate_frame(compiled, time, params) produces this structure; render
// adapters read only FrameState. Text layouts are already shaped.

import type { SceneId } from '../ir/ids.ts';
import type { GeometrySpec } from '../ir/types.ts';
import type { TextLayoutData } from '../text/types.ts';

export type RenderSpace = 'world' | 'screen';
export type MaterialSide = 'front' | 'back' | 'double';

/** Line rendering options (RENDER-006): width in pixels, dash pattern in world units. */
export interface ResolvedLineMaterial {
	width?: number;
	dashed?: boolean;
	dashSize?: number;
	gapSize?: number;
}

export interface ResolvedMaterial {
	color: string;
	opacity: number;
	unlit: boolean;
	side: MaterialSide;
	depthTest: boolean;
	metalness?: number;
	roughness?: number;
	emissive?: string;
	line?: ResolvedLineMaterial;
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
	/** Line step multiplier (TEXT-004). Default 1.5. */
	lineHeight?: number;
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
	/** Column-major 4x4 world matrix (16 numbers). World items only. */
	world?: readonly number[];
	geometry?: GeometrySpec;
	material?: ResolvedMaterial;
	/** Node opacity after parent inheritance and animation tracks. */
	opacity: number;
	visible: boolean;
	/** Draw order inside the space. */
	order?: number;
	text?: TextItemData;
}

export interface CameraState {
	projection: 'perspective' | 'orthographic';
	position: [number, number, number];
	target: [number, number, number];
	up: [number, number, number];
	/** Vertical field of view in degrees (perspective). */
	fov: number;
	near: number;
	far: number;
	/** Orthographic zoom. */
	zoom: number;
}

/** Default camera when the scene has no camera node (docs section 9.7). */
export const DEFAULT_CAMERA: CameraState = {
	projection: 'perspective',
	position: [0, 4, 10],
	target: [0, 0, 0],
	up: [0, 1, 0],
	fov: 45,
	near: 0.1,
	far: 1000,
	zoom: 1
};

export type LightType = 'ambient' | 'directional' | 'hemisphere' | 'point';

export interface ResolvedLight {
	/** Stable key: nodeId, or "default/ambient" and "default/directional". */
	key: string;
	/** Owning node; absent for the default rig. */
	nodeId?: SceneId;
	lightType: LightType;
	color: string;
	intensity: number;
	position?: [number, number, number];
	target?: [number, number, number];
}

/** Simulation snapshot shape (docs section 10.2). Simulations arrive in P9. */
export interface SimSnapshot {
	simId: SceneId;
	step: number;
	time: number;
	paramsHash: string;
	outputs: Record<string, unknown>;
}

export interface FrameStats {
	items: number;
	glyphs: number;
	instances: number;
}

export interface FrameState {
	time: number;
	/** Design size in pixels from the scene settings. */
	width: number;
	height: number;
	background: string;
	params: Record<string, unknown>;
	camera: CameraState;
	lights: ResolvedLight[];
	items: RenderItem[];
	sim: Record<SceneId, SimSnapshot>;
	stats: FrameStats;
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
