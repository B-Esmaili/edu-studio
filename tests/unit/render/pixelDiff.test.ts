// Pixel diff tooling tests (TEST-002).

import { describe, expect, it } from 'vitest';
import { diffRgba } from '../../support/pixelDiff.ts';

function solid(width: number, height: number, rgba: [number, number, number, number]): Uint8Array {
	const out = new Uint8Array(width * height * 4);
	for (let i = 0; i < width * height; i++) out.set(rgba, i * 4);
	return out;
}

describe('pixel diff tooling (TEST-002)', () => {
	it('reports identical images as equal', () => {
		const image = solid(4, 3, [10, 20, 30, 255]);
		const result = diffRgba(image, image.slice(), 4, 3);
		expect(result).toMatchObject({
			width: 4,
			height: 3,
			totalPixels: 12,
			differentPixels: 0,
			ratio: 0,
			maxDelta: 0,
			meanDelta: 0,
			boundingBox: null
		});
	});

	it('counts different pixels and their bounding box', () => {
		const a = solid(4, 4, [0, 0, 0, 255]);
		const b = a.slice();
		// Change (1, 1) to white.
		b.set([255, 255, 255, 255], (1 * 4 + 1) * 4);
		const result = diffRgba(a, b, 4, 4);
		expect(result.differentPixels).toBe(1);
		expect(result.ratio).toBeCloseTo(1 / 16, 10);
		expect(result.maxDelta).toBe(255);
		expect(result.boundingBox).toEqual({ x: 1, y: 1, width: 1, height: 1 });
	});

	it('respects the threshold and the alpha option', () => {
		const a = solid(2, 2, [100, 100, 100, 255]);
		const b = solid(2, 2, [104, 100, 100, 255]);
		expect(diffRgba(a, b, 2, 2, { threshold: 3 }).differentPixels).toBe(4);
		expect(diffRgba(a, b, 2, 2, { threshold: 4 }).differentPixels).toBe(0);
		const alphaOnly = solid(2, 2, [100, 100, 100, 254]);
		expect(diffRgba(a, alphaOnly, 2, 2).differentPixels).toBe(4);
		expect(diffRgba(a, alphaOnly, 2, 2, { alpha: false }).differentPixels).toBe(0);
	});

	it('throws on a size mismatch', () => {
		expect(() => diffRgba(new Uint8Array(4), new Uint8Array(8), 1, 1)).toThrow(/size mismatch/);
	});
});
