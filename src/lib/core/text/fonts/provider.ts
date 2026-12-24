// Loaded font provider. The text service takes a FontProvider; it never loads
// WASM or fonts itself. HarfBuzz is imported dynamically in this file only.

import type { Face, Font } from 'harfbuzzjs';

export type HarfBuzzModule = typeof import('harfbuzzjs');

export interface LoadedFont {
	/** Font registry id, e.g. "vazirmatn". */
	id: string;
	family: string;
	weight: number;
	upem: number;
	hb: HarfBuzzModule;
	face: Face;
	font: Font;
}

export interface FontFaceInfo {
	id: string;
	weight: number;
}

export interface FontProvider {
	getFont(fontId: string, weight?: number): LoadedFont | undefined;
	listFonts(): FontFaceInfo[];
}

export interface LoadedFontMeta {
	id: string;
	family: string;
	weight: number;
}

function toArrayBuffer(data: ArrayBuffer | Uint8Array): ArrayBuffer {
	if (data instanceof ArrayBuffer) return data;
	const copy = new Uint8Array(data.byteLength);
	copy.set(data);
	return copy.buffer as ArrayBuffer;
}

/** Build a HarfBuzz font from raw TTF/OTF bytes. Works in Node and the browser. */
export async function loadHarfBuzzFont(
	data: ArrayBuffer | Uint8Array,
	meta: LoadedFontMeta
): Promise<LoadedFont> {
	const hb = await import('harfbuzzjs');
	const blob = new hb.Blob(toArrayBuffer(data));
	const face = new hb.Face(blob);
	const font = new hb.Font(face);
	font.setScale(face.upem, face.upem);
	return { id: meta.id, family: meta.family, weight: meta.weight, upem: face.upem, hb, face, font };
}

export function createFontProvider(fonts: readonly LoadedFont[]): FontProvider {
	const loaded = fonts.slice();

	const candidates = (fontId: string): LoadedFont[] => {
		const needle = fontId.trim().toLowerCase();
		return loaded.filter(
			(entry) => entry.id.toLowerCase() === needle || entry.family.toLowerCase() === needle
		);
	};

	const getFont = (fontId: string, weight = 400): LoadedFont | undefined => {
		const matches = candidates(fontId);
		if (matches.length === 0) return undefined;
		let best = matches[0]!;
		let bestDiff = Math.abs(best.weight - weight);
		for (const entry of matches.slice(1)) {
			const diff = Math.abs(entry.weight - weight);
			if (diff < bestDiff || (diff === bestDiff && entry.weight > best.weight)) {
				best = entry;
				bestDiff = diff;
			}
		}
		return best;
	};

	const listFonts = (): FontFaceInfo[] => {
		const seen = new Map<string, FontFaceInfo>();
		for (const entry of loaded) seen.set(`${entry.id}:${entry.weight}`, { id: entry.id, weight: entry.weight });
		return [...seen.values()].sort((a, b) => a.id.localeCompare(b.id) || a.weight - b.weight);
	};

	return { getFont, listFonts };
}
