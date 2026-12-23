import type * as hb from 'harfbuzzjs';

export const FONT_FAMILY = 'Vazirmatn';
export const FONT_URL = '/fonts/Vazirmatn-Regular.ttf';

export interface HarfBuzzFont {
	hb: typeof hb;
	font: hb.Font;
	upem: number;
}

let fontPromise: Promise<HarfBuzzFont> | null = null;

/** Load Vazirmatn for the DOM (FontFace) and for HarfBuzz (raw TTF bytes). */
export function loadFonts(): Promise<HarfBuzzFont> {
	if (fontPromise) return fontPromise;

	fontPromise = (async () => {
		const face = new FontFace(FONT_FAMILY, `url(${FONT_URL})`, { weight: '400', style: 'normal' });
		document.fonts.add(await face.load());
		await document.fonts.ready;

		const [hbModule, response] = await Promise.all([import('harfbuzzjs'), fetch(FONT_URL)]);
		if (!response.ok) throw new Error(`Font request failed: ${response.status}`);

		const blob = new hbModule.Blob(await response.arrayBuffer());
		const hbFace = new hbModule.Face(blob);
		const hbFont = new hbModule.Font(hbFace);
		hbFont.setScale(hbFace.upem, hbFace.upem);

		return { hb: hbModule, font: hbFont, upem: hbFace.upem };
	})();

	return fontPromise;
}
