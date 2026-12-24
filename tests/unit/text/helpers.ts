// Test helpers for the text service: load Vazirmatn bytes from static/fonts
// into a FontProvider (Node, no DOM).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	FONT_ASSETS,
	createFontProvider,
	loadHarfBuzzFont,
	type FontProvider
} from '../../../src/lib/core/text/index.ts';

const FONTS_DIR = join(process.cwd(), 'static', 'fonts');

let cached: Promise<FontProvider> | null = null;

export function loadTestFonts(): Promise<FontProvider> {
	if (cached) return cached;
	cached = (async () => {
		const asset = FONT_ASSETS.vazirmatn!;
		const loaded = [];
		for (const file of asset.files) {
			const bytes = readFileSync(join(FONTS_DIR, file.file));
			loaded.push(
				await loadHarfBuzzFont(bytes, {
					id: asset.id,
					family: asset.family,
					weight: file.weight
				})
			);
		}
		return createFontProvider(loaded);
	})();
	return cached;
}
