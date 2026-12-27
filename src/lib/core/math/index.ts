// Math layout module (MATH-001/002). Own typesetter backend; MathLayout is the
// renderer-neutral result used by canvas overlay, inline text boxes and 3D mesh.

export type { MathItem, MathLayout, MathLayoutResult, MathPartBox } from './types.ts';
export { layoutMath, MATH_LAYOUT_VERSION, type MathLayoutOptions } from './tex.ts';
export {
	pathMatchesPart,
	partSelectorsFor,
	resolvePartEffect,
	type PartEffect,
	type PartEffects
} from './parts.ts';
