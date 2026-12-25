// Pixel diff tooling (TEST-002). Pure RGBA buffer compare used by golden
// tests and later by export frame checks (EXPORT-006). No dependencies.

export interface PixelDiffOptions {
	/** Largest per-channel difference (0..255) still counted as equal. Default 0. */
	threshold?: number;
	/** Compare the alpha channel too. Default true. */
	alpha?: boolean;
}

export interface PixelDiffBoundingBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface PixelDiffResult {
	width: number;
	height: number;
	totalPixels: number;
	differentPixels: number;
	/** differentPixels / totalPixels (0..1). */
	ratio: number;
	/** Largest per-channel difference anywhere in the image (0..255). */
	maxDelta: number;
	/** Mean per-channel difference over all channels compared. */
	meanDelta: number;
	/** Bounding box of different pixels, or null when the images match. */
	boundingBox: PixelDiffBoundingBox | null;
}

/**
 * Compare two RGBA buffers of the same size (width * height * 4 values each).
 * A pixel counts as different when any compared channel differs by more than
 * the threshold. Throws on size mismatch.
 */
export function diffRgba(
	a: ArrayLike<number>,
	b: ArrayLike<number>,
	width: number,
	height: number,
	options: PixelDiffOptions = {}
): PixelDiffResult {
	if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
		throw new Error(`diffRgba needs a positive integer size, got ${width}x${height}`);
	}
	const expected = width * height * 4;
	if (a.length !== expected || b.length !== expected) {
		throw new Error(
			`diffRgba size mismatch: buffers are ${a.length} and ${b.length}, expected ${expected}`
		);
	}
	const threshold = options.threshold ?? 0;
	const compareAlpha = options.alpha ?? true;
	const channels = compareAlpha ? 4 : 3;
	const totalPixels = width * height;
	let differentPixels = 0;
	let maxDelta = 0;
	let sumDelta = 0;
	let minX = width;
	let minY = height;
	let maxX = -1;
	let maxY = -1;

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const offset = (y * width + x) * 4;
			let pixelDelta = 0;
			for (let c = 0; c < channels; c++) {
				const delta = Math.abs(a[offset + c]! - b[offset + c]!);
				if (delta > pixelDelta) pixelDelta = delta;
				sumDelta += delta;
			}
			if (pixelDelta > maxDelta) maxDelta = pixelDelta;
			if (pixelDelta > threshold) {
				differentPixels += 1;
				if (x < minX) minX = x;
				if (x > maxX) maxX = x;
				if (y < minY) minY = y;
				if (y > maxY) maxY = y;
			}
		}
	}

	const boundingBox =
		differentPixels > 0
			? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
			: null;

	return {
		width,
		height,
		totalPixels,
		differentPixels,
		ratio: differentPixels / totalPixels,
		maxDelta,
		meanDelta: sumDelta / (totalPixels * channels),
		boundingBox
	};
}
