// Browser font loader (TEXT-002): register each face with the DOM through
// FontFace, then load the same bytes into HarfBuzz. Must only run in a browser.

import type * as hb from 'harfbuzzjs';
import type { FontFaceData, FontProvider } from '../../types.ts';
import { FONT_SOURCES, createFontFace, createFontProvider } from '../registry.ts';

let providerPromise: Promise<FontProvider> | null = null;

export function loadBrowserFonts(): Promise<FontProvider> {
	if (providerPromise) return providerPromise;
	providerPromise = (async () => {
		const faces: FontFaceData[] = [];
		for (const source of FONT_SOURCES) {
			const response = await fetch(source.url);
			if (!response.ok) {
				throw new Error(`Font request failed for ${source.url}: ${response.status}`);
			}
			const bytes = await response.arrayBuffer();
			if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
				const domFace = new FontFace(source.family, bytes.slice(0), {
					weight: String(source.weight),
					style: 'normal'
				});
				document.fonts.add(await domFace.load());
			}
			const hbModule = (await import('harfbuzzjs')) as unknown as typeof hb;
			faces.push(createFontFace(hbModule, source, bytes));
		}
		if (typeof document !== 'undefined') await document.fonts.ready;
		return createFontProvider(faces);
	})();
	return providerPromise;
}

/** Reset the cached provider (tests). */
export function resetBrowserFonts(): void {
	providerPromise = null;
}
