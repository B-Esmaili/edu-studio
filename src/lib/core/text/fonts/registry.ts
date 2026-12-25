// Font registry and face factory (docs sections 11.10 and 12.5, TEXT-002).
// Fonts are self-hosted files under /fonts. No system or network fonts.

import type * as hb from 'harfbuzzjs';
import type { FontFaceData, FontProvider } from '../types.ts';

export interface FontSource {
	id: string;
	family: string;
	weight: number;
	url: string;
}

export const FONT_FAMILY = 'Vazirmatn';

export const FONT_SOURCES: readonly FontSource[] = [
	{ id: 'vazirmatn-400', family: FONT_FAMILY, weight: 400, url: '/fonts/Vazirmatn-Regular.ttf' },
	{ id: 'vazirmatn-500', family: FONT_FAMILY, weight: 500, url: '/fonts/Vazirmatn-Medium.ttf' },
	{ id: 'vazirmatn-700', family: FONT_FAMILY, weight: 700, url: '/fonts/Vazirmatn-Bold.ttf' }
];

/** Map a requested weight to the nearest available source weight. */
export function nearestWeight(weight: number): number {
	if (weight <= 400) return 400;
	if (weight <= 500) return 500;
	return 700;
}

export function sameFamily(a: string, b: string): boolean {
	return a.trim().toLowerCase() === b.trim().toLowerCase();
}

const glyphCache = new WeakMap<FontFaceData, Map<number, string>>();

/** Create one face from raw font bytes. */
export function createFontFace(
	hbModule: typeof hb,
	meta: Pick<FontSource, 'id' | 'family' | 'weight' | 'url'>,
	bytes: ArrayBuffer
): FontFaceData {
	const blob = new hbModule.Blob(bytes);
	const hbFace = new hbModule.Face(blob);
	const hbFont = new hbModule.Font(hbFace);
	hbFont.setScale(hbFace.upem, hbFace.upem);
	const extents = hbFont.hExtents();
	const ascent = extents.ascender / hbFace.upem;
	const descent = Math.abs(extents.descender) / hbFace.upem;
	const face: FontFaceData = {
		id: meta.id,
		family: meta.family,
		weight: meta.weight,
		url: meta.url,
		upem: hbFace.upem,
		ascent: ascent > 0 ? ascent : 0.95,
		descent: descent > 0 ? descent : 0.35,
		hb: hbModule,
		font: hbFont,
		hasGlyph(codePoint: number): boolean {
			const gid = hbFont.nominalGlyph(codePoint);
			return gid !== undefined && gid !== 0;
		},
		glyphPath(glyphId: number): string {
			let cache = glyphCache.get(face);
			if (!cache) {
				cache = new Map();
				glyphCache.set(face, cache);
			}
			let path = cache.get(glyphId);
			if (path === undefined) {
				path = hbFont.glyphToPath(glyphId);
				cache.set(glyphId, path);
			}
			return path;
		},
		glyphJson(glyphId: number): hb.SvgPathCommand[] {
			return hbFont.glyphToJson(glyphId);
		}
	};
	return face;
}

/** Build a provider from loaded faces. Only registered families and weights are served. */
export function createFontProvider(faces: readonly FontFaceData[]): FontProvider {
	const list = [...faces];
	return {
		resolve(family: string, weight: number): readonly FontFaceData[] {
			const wanted = nearestWeight(weight);
			const exact = list.filter((face) => sameFamily(face.family, family) && face.weight === wanted);
			if (exact.length > 0) return exact;
			const sameFamilyFaces = list.filter((face) => sameFamily(face.family, family));
			if (sameFamilyFaces.length > 0) {
				return [...sameFamilyFaces].sort(
					(a, b) => Math.abs(a.weight - wanted) - Math.abs(b.weight - wanted)
				);
			}
			// Unknown family: report with the default family's faces so missing glyphs surface.
			return list.filter((face) => nearestWeight(weight) === face.weight || face.weight === 400);
		},
		list(): readonly FontFaceData[] {
			return list;
		}
	};
}

/** Font families available in the app. */
export function registeredFamilies(faces: readonly FontFaceData[]): string[] {
	return [...new Set(faces.map((face) => face.family))].sort();
}
