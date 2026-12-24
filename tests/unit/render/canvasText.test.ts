// TEXT-006 and RENDER-004 tests: canvas glyph renderer, Path2D cache,
// overlay draw order and canvas size/dpr.

import { describe, expect, it } from 'vitest';
import {
	layoutText,
	type FontProvider,
	type LoadedFont,
	type TextLayoutData
} from '../../../src/lib/core/text/index.ts';
import type { OverlayFrame } from '../../../src/lib/core/scene/frame.ts';
import {
	createGlyphPathCache,
	drawTextLayout
} from '../../../src/lib/render/overlay/canvasText.ts';
import {
	computeOverlaySize,
	drawOverlayFrame
} from '../../../src/lib/render/overlay/overlayRenderer.ts';
import { loadTestFonts } from '../text/helpers.ts';

interface FillCall {
	path: unknown;
	x: number;
	y: number;
	scaleX: number;
	scaleY: number;
	fillStyle: string;
	globalAlpha: number;
}

interface MockContext {
	ctx: CanvasRenderingContext2D;
	fills: FillCall[];
	state: {
		fillStyle: string;
		globalAlpha: number;
		matrix: [number, number, number, number, number, number];
		stack: { fillStyle: string; globalAlpha: number; matrix: [number, number, number, number, number, number] }[];
	};
	ops: string[];
}

function makeContext(): MockContext {
	const state = {
		fillStyle: '#000000',
		globalAlpha: 1,
		matrix: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number],
		stack: [] as { fillStyle: string; globalAlpha: number; matrix: [number, number, number, number, number, number] }[]
	};
	const fills: FillCall[] = [];
	const ops: string[] = [];
	const ctx = {
		get fillStyle() {
			return state.fillStyle;
		},
		set fillStyle(value: string) {
			state.fillStyle = value;
		},
		get globalAlpha() {
			return state.globalAlpha;
		},
		set globalAlpha(value: number) {
			state.globalAlpha = value;
		},
		save() {
			ops.push('save');
			state.stack.push({
				fillStyle: state.fillStyle,
				globalAlpha: state.globalAlpha,
				matrix: [...state.matrix] as [number, number, number, number, number, number]
			});
		},
		restore() {
			ops.push('restore');
			const saved = state.stack.pop();
			if (saved) {
				state.fillStyle = saved.fillStyle;
				state.globalAlpha = saved.globalAlpha;
				state.matrix = saved.matrix;
			}
		},
		translate(x: number, y: number) {
			const [a, b, c, d, e, f] = state.matrix;
			state.matrix = [a, b, c, d, e + a * x + c * y, f + b * x + d * y];
		},
		scale(x: number, y: number) {
			const [a, b, c, d, e, f] = state.matrix;
			state.matrix = [a * x, b * x, c * y, d * y, e, f];
		},
		setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
			state.matrix = [a, b, c, d, e, f];
		},
		clearRect() {
			ops.push('clearRect');
		},
		fill(path: unknown) {
			ops.push('fill');
			fills.push({
				path,
				x: state.matrix[4],
				y: state.matrix[5],
				scaleX: state.matrix[0],
				scaleY: state.matrix[3],
				fillStyle: state.fillStyle,
				globalAlpha: state.globalAlpha
			});
		}
	} as unknown as CanvasRenderingContext2D;
	return { ctx, fills, state, ops };
}

function makePaths() {
	const built: string[] = [];
	const cache = createGlyphPathCache((data) => {
		built.push(data);
		return { data } as unknown as Path2D;
	});
	return { cache, built };
}

describe('canvas glyph renderer (TEXT-006)', () => {
	it('draws glyph outlines at the baseline with the em scale and color', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn', 400)!;
		const layout = layoutText(fonts, 'A', { lang: 'en' });
		const { cache, built } = makePaths();
		const mock = makeContext();

		const bounds = drawTextLayout(
			mock.ctx,
			font,
			layout,
			{ x: 100, y: 50, size: 40, color: '#ff0000' },
			cache
		);

		const ascent = layout.lines[0]!.ascent;
		expect(mock.fills).toHaveLength(1);
		expect(mock.fills[0]!.x).toBeCloseTo(100, 10);
		expect(mock.fills[0]!.y).toBeCloseTo(50 + ascent * 40, 10);
		expect(mock.fills[0]!.scaleX).toBeCloseTo(40 / font.upem, 12);
		expect(mock.fills[0]!.scaleY).toBeCloseTo(-40 / font.upem, 12);
		expect(mock.fills[0]!.fillStyle).toBe('#ff0000');
		expect(mock.fills[0]!.globalAlpha).toBe(1);
		expect(built).toHaveLength(1);
		expect(bounds.width).toBeCloseTo(layout.width * 40, 10);
		expect(bounds.height).toBeCloseTo(layout.height * 40, 10);
	});

	it('caches a Path2D per font and glyph id', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn', 400)!;
		const layout = layoutText(fonts, 'سلام', { lang: 'fa' });
		const { cache, built } = makePaths();
		const mock = makeContext();

		drawTextLayout(mock.ctx, font, layout, { x: 0, y: 0, size: 32, color: '#fff' }, cache);
		const firstCount = built.length;
		expect(firstCount).toBeGreaterThan(0);
		expect(mock.fills).toHaveLength(3);

		drawTextLayout(mock.ctx, font, layout, { x: 0, y: 0, size: 64, color: '#fff' }, cache);
		expect(built.length).toBe(firstCount);
		const firstBatchPaths = new Set(mock.fills.slice(0, 3).map((fill) => fill.path));
		expect(firstBatchPaths.size).toBe(3);
	});

	it('aligns start/center/end using the line direction', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn', 400)!;
		const rtl = layoutText(fonts, 'سلام', { lang: 'fa' });
		const size = 20;
		const left = 1000;

		for (const align of ['start', 'center', 'end'] as const) {
			const { cache } = makePaths();
			const mock = makeContext();
			drawTextLayout(
				mock.ctx,
				font,
				rtl,
				{ x: left, y: 0, size, color: '#fff', align },
				cache
			);
			const firstX = Math.min(...mock.fills.map((fill) => fill.x));
			const width = rtl.width * size;
			if (align === 'start') expect(firstX).toBeCloseTo(left - width, 8);
			if (align === 'center') expect(firstX).toBeCloseTo(left - width / 2, 8);
			if (align === 'end') expect(firstX).toBeCloseTo(left, 8);
		}
	});

	it('applies opacity and works for an empty layout', async () => {
		const fonts = await loadTestFonts();
		const font = fonts.getFont('vazirmatn', 400)!;
		const empty = layoutText(fonts, '', { lang: 'en' });
		const { cache } = makePaths();
		const mock = makeContext();
		const bounds = drawTextLayout(
			mock.ctx,
			font,
			empty,
			{ x: 10, y: 20, size: 16, color: '#fff', opacity: 0.5 },
			cache
		);
		expect(mock.fills).toHaveLength(0);
		expect(bounds.width).toBe(0);
		expect(mock.state.globalAlpha).toBe(1); // restored by save/restore
	});
});

describe('overlay renderer and sizing (RENDER-004)', () => {
	it('caps preview dpr at 2 and computes buffer size', () => {
		expect(computeOverlaySize(1280, 720, 1)).toEqual({
			width: 1280,
			height: 720,
			pixelWidth: 1280,
			pixelHeight: 720,
			dpr: 1
		});
		expect(computeOverlaySize(1280, 720, 3)).toEqual({
			width: 1280,
			height: 720,
			pixelWidth: 2560,
			pixelHeight: 1440,
			dpr: 2
		});
		expect(computeOverlaySize(800, 600, Number.NaN).dpr).toBe(1);
	});

	it('draws screen items in order with anchors and dpr scaling', async () => {
		const fonts = await loadTestFonts();
		const layout = layoutText(fonts, 'A', { lang: 'en' });
		const makeItem = (key: string, order: number, color: string) => ({
			key,
			nodeId: key,
			order,
			text: {
				layout,
				fontId: 'vazirmatn',
				weight: 400,
				size: 20,
				color,
				opacity: 0.8,
				align: 'start' as const,
				anchor: [0.5, 0.25] as [number, number]
			}
		});
		const frame: OverlayFrame = {
			width: 1280,
			height: 720,
			background: '#0f172a',
			items: [makeItem('b', 2, '#0000ff'), makeItem('a', 1, '#ff0000')]
		};
		const { cache } = makePaths();
		const mock = makeContext();
		const drawn = drawOverlayFrame(mock.ctx, frame, fonts, { paths: cache, dpr: 2 });
		expect(drawn).toBe(2);
		expect(mock.fills).toHaveLength(2);
		// Items are drawn by order (order 1 first), even when supplied unsorted.
		expect(mock.fills[0]!.fillStyle).toBe('#ff0000');
		expect(mock.fills[1]!.fillStyle).toBe('#0000ff');
		expect(mock.fills[0]!.globalAlpha).toBeCloseTo(0.8, 10);
		// First fill x = 0.5 * 1280 * dpr
		expect(mock.fills[0]!.x).toBeCloseTo(0.5 * 1280 * 2, 8);
		// First fill baseline = (0.25*720 + ascent*20) * dpr
		expect(mock.fills[0]!.y).toBeCloseTo((0.25 * 720 + layout.lines[0]!.ascent * 20) * 2, 8);
	});

	it('skips screen items whose font is not loaded', async () => {
		const fonts = await loadTestFonts();
		const layout = layoutText(fonts, 'A', { lang: 'en' });
		const frame: OverlayFrame = {
			width: 100,
			height: 100,
			background: '#000',
			items: [
				{
					key: 'a',
					nodeId: 'a',
					order: 0,
					text: {
						layout,
						fontId: 'missing',
						weight: 400,
						size: 20,
						color: '#fff',
						opacity: 1
					}
				}
			]
		};
		const { cache } = makePaths();
		const mock = makeContext();
		expect(drawOverlayFrame(mock.ctx, frame, fonts, { paths: cache })).toBe(0);
	});
});
