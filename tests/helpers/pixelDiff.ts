// Pixel diff tooling for visual goldens (TEST-002, docs section 21.2).
// Pure: compares two RGBA pixel buffers. Default threshold: a pixel differs when
// any channel differs by more than 8/255. Fail when more than 0.5% differ.

export interface PixelImage {
	width: number;
	height: number;
	/** RGBA bytes, row-major. */
	data: Uint8Array | number[];
}

export interface PixelDiffOptions {
	channelThreshold?: number;
	maxRatio?: number;
}

export interface PixelDiffResult {
	ok: boolean;
	width: number;
	height: number;
	totalPixels: number;
	differingPixels: number;
	ratio: number;
	maxDelta: number;
}

export function diffPixels(
	a: PixelImage,
	b: PixelImage,
	options: PixelDiffOptions = {}
): PixelDiffResult {
	const channelThreshold = options.channelThreshold ?? 8;
	const maxRatio = options.maxRatio ?? 0.005;
	const width = a.width;
	const height = a.height;
	const totalPixels = width * height;
	if (b.width !== width || b.height !== height) {
		return {
			ok: false,
			width,
			height,
			totalPixels,
			differingPixels: totalPixels,
			ratio: 1,
			maxDelta: 255
		};
	}
	let differingPixels = 0;
	let maxDelta = 0;
	for (let i = 0; i < totalPixels; i++) {
		const offset = i * 4;
		let differs = false;
		for (let channel = 0; channel < 4; channel++) {
			const delta = Math.abs((a.data[offset + channel] ?? 0) - (b.data[offset + channel] ?? 0));
			if (delta > maxDelta) maxDelta = delta;
			if (delta > channelThreshold) differs = true;
		}
		if (differs) differingPixels++;
	}
	const ratio = totalPixels === 0 ? 0 : differingPixels / totalPixels;
	return {
		ok: ratio <= maxRatio,
		width,
		height,
		totalPixels,
		differingPixels,
		ratio,
		maxDelta
	};
}

/** Fraction of pixels that are not the background color (image has real content). */
export function contentRatio(image: PixelImage, background: [number, number, number] = [15, 23, 42]): number {
	const total = image.width * image.height;
	if (total === 0) return 0;
	let content = 0;
	for (let i = 0; i < total; i++) {
		const offset = i * 4;
		const delta =
			Math.abs((image.data[offset] ?? 0) - background[0]) +
			Math.abs((image.data[offset + 1] ?? 0) - background[1]) +
			Math.abs((image.data[offset + 2] ?? 0) - background[2]);
		if (delta > 24) content++;
	}
	return content / total;
}
