// Browser font loader (TEXT-002): FontFace for DOM UI and raw TTF bytes for
// HarfBuzz. Client-only: never import this module from server code or tests
// that run in Node. harfbuzzjs is loaded with a dynamic import in provider.ts.

import { FONT_ASSETS, resolveFontFile, type FontAsset } from '../fonts/registry.ts';
import { createFontProvider, loadHarfBuzzFont, type FontProvider } from '../fonts/provider.ts';

export interface BrowserFontLoadOptions {
	/** Registry ids to load. Default: every registered font. */
	fontIds?: string[];
	/** Optional prefix for font URLs (for example a CDN or base path). */
	baseUrl?: string;
	/** Verify file bytes against the registry sha256. Default true. */
	verifyChecksums?: boolean;
}

async function sha256Hex(data: ArrayBuffer): Promise<string | undefined> {
	const subtle = globalThis.crypto?.subtle;
	if (!subtle) return undefined;
	const digest = await subtle.digest('SHA-256', data);
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function loadBrowserFontProvider(
	options: BrowserFontLoadOptions = {}
): Promise<FontProvider> {
	const baseUrl = options.baseUrl ?? '';
	const verify = options.verifyChecksums !== false;
	const assets: FontAsset[] = options.fontIds
		? options.fontIds.map((id) => {
				const resolved = resolveFontFile(id);
				if (!resolved) throw new Error(`Unknown font "${id}"`);
				return resolved.asset;
			})
		: Object.values(FONT_ASSETS);

	const loaded = [];
	for (const asset of assets) {
		for (const file of asset.files) {
			const url = `${baseUrl}${file.url}`;
			const face = new FontFace(asset.family, `url(${url})`, {
				weight: String(file.weight),
				style: file.style
			});
			document.fonts.add(await face.load());

			const response = await fetch(url);
			if (!response.ok) throw new Error(`Font request failed: ${response.status}`);
			const bytes = await response.arrayBuffer();
			if (verify) {
				const actual = await sha256Hex(bytes);
				if (actual !== undefined && actual !== file.sha256) {
					throw new Error(`Font checksum mismatch for "${file.file}"`);
				}
			}
			loaded.push(
				await loadHarfBuzzFont(bytes, {
					id: asset.id,
					family: asset.family,
					weight: file.weight
				})
			);
		}
	}
	await document.fonts.ready;
	return createFontProvider(loaded);
}
