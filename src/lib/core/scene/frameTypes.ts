// Small shared typography/box helper types for FrameState text items.

import type { TextAlign, TextDirection } from '../text/types.ts';

export interface TextTypography {
	size: number;
	weight: number;
	fontFamily: string;
	lineHeight: number;
	align: TextAlign;
	maxWidth?: number;
	wrap: boolean;
	lang: string;
	dir: TextDirection;
}

export interface TextBox {
	anchor?: [number, number];
	anchorX?: 'start' | 'center' | 'end';
	anchorY?: 'top' | 'middle' | 'bottom' | 'baseline';
	billboard?: boolean;
}
