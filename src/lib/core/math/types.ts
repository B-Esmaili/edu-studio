// MathLayout IR (docs section 13.2, MATH-001). Em units, baseline at y = 0 and
// y up. Both math backends emit this same type.

import type { GlyphPosition } from '../text/types.ts';
import type { Diagnostic } from '../ir/diagnostics.ts';

export interface MathPartBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

export type MathItem =
	| {
			kind: 'glyphs';
			fontId: string;
			fontSize: number;
			glyphs: GlyphPosition[];
			x: number;
			y: number;
			part?: string;
	  }
	| { kind: 'rule'; x: number; y: number; width: number; height: number; part?: string }
	| { kind: 'path'; d: string; x: number; y: number; fill?: boolean; stroke?: boolean; part?: string }
	| { kind: 'group'; x: number; y: number; items: MathItem[]; part?: string };

export interface MathLayout {
	width: number;
	/** Height above the baseline. */
	height: number;
	/** Depth below the baseline. */
	depth: number;
	items: MathItem[];
	/** Named parts for part-level animation (for example `frac:numerator`). */
	parts: Record<string, MathPartBox>;
	backend: 'own' | 'mathjax-svg';
	version: string;
}

export interface MathLayoutResult {
	layout: MathLayout;
	/** Parse and coverage diagnostics (MATH_PARSE, MATH_UNSUPPORTED_CONSTRUCT). */
	issues: Diagnostic[];
	/** True when the linear fallback form was laid out instead of the TeX source. */
	fallback: boolean;
}
