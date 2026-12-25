// Node font loader for tests: read the self-hosted TTF files and shape with HarfBuzz.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as hb from 'harfbuzzjs';
import {
	FONT_SOURCES,
	createFontFace,
	createFontProvider
} from '../../src/lib/core/text/fonts/registry.ts';
import type { FontFaceData, FontProvider } from '../../src/lib/core/text/types.ts';

let providerPromise: Promise<FontProvider> | null = null;
let facesPromise: Promise<FontFaceData[]> | null = null;

export function loadNodeFaces(): Promise<FontFaceData[]> {
	if (!facesPromise) {
		facesPromise = (async () => {
			const faces: FontFaceData[] = [];
			for (const source of FONT_SOURCES) {
				const buffer = await readFile(join(process.cwd(), 'static', source.url));
				const bytes = buffer.buffer.slice(
					buffer.byteOffset,
					buffer.byteOffset + buffer.byteLength
				) as ArrayBuffer;
				faces.push(createFontFace(hb, source, bytes));
			}
			return faces;
		})();
	}
	return facesPromise;
}

export function loadNodeFonts(): Promise<FontProvider> {
	if (!providerPromise) {
		providerPromise = loadNodeFaces().then((faces) => createFontProvider(faces));
	}
	return providerPromise;
}
