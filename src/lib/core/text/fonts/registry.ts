// Font registry (docs section 11.10, TEXT-002). Fonts are self-hosted files
// from static/fonts/. The registry records weights, URLs and checksums.

export interface FontFile {
	weight: number;
	style: 'normal';
	/** Root-relative URL, served from static/. */
	url: string;
	/** File name in static/fonts/. */
	file: string;
	sha256: string;
}

export interface FontAsset {
	id: string;
	family: string;
	files: FontFile[];
	upem: number;
	scripts: string[];
	fallback: string[];
	license: string;
}

export const DEFAULT_FONT_ID = 'vazirmatn';

export const FONT_ASSETS: Readonly<Record<string, FontAsset>> = {
	vazirmatn: {
		id: 'vazirmatn',
		family: 'Vazirmatn',
		files: [
			{
				weight: 400,
				style: 'normal',
				url: '/fonts/Vazirmatn-Regular.ttf',
				file: 'Vazirmatn-Regular.ttf',
				sha256: 'b69fd4c680b8f3f225feabcc655a2c585d97627b8f5f5c0f9985e894069f3a56'
			},
			{
				weight: 500,
				style: 'normal',
				url: '/fonts/Vazirmatn-Medium.ttf',
				file: 'Vazirmatn-Medium.ttf',
				sha256: 'b986623e4ddef10755e04be39f8ea7bcb1dc08bfe8dd0aa6af395736f256ad4a'
			},
			{
				weight: 700,
				style: 'normal',
				url: '/fonts/Vazirmatn-Bold.ttf',
				file: 'Vazirmatn-Bold.ttf',
				sha256: 'f635fdbea28f265de395ba83b4b1570dcf2f58d13c65469e61903b1c2d2ae723'
			}
		],
		upem: 2048,
		scripts: ['arab', 'latn'],
		fallback: [],
		license: 'SIL Open Font License 1.1'
	}
};

export function listFontAssets(): FontAsset[] {
	return Object.values(FONT_ASSETS);
}

/** Find a font asset by registry id (or family name, case-insensitive). */
export function getFontAsset(id: string): FontAsset | undefined {
	const direct = (FONT_ASSETS as Record<string, FontAsset | undefined>)[id];
	if (direct) return direct;
	const family = id.trim().toLowerCase();
	return listFontAssets().find((asset) => asset.family.toLowerCase() === family);
}

function nearestFile(asset: FontAsset, weight: number): FontFile {
	let best = asset.files[0]!;
	let bestDiff = Math.abs(best.weight - weight);
	for (const file of asset.files.slice(1)) {
		const diff = Math.abs(file.weight - weight);
		if (diff < bestDiff || (diff === bestDiff && file.weight > best.weight)) {
			best = file;
			bestDiff = diff;
		}
	}
	return best;
}

/** Resolve a font id and weight to the nearest registered file, or undefined. */
export function resolveFontFile(
	fontId: string,
	weight = 400
): { asset: FontAsset; file: FontFile } | undefined {
	const asset = getFontAsset(fontId);
	if (!asset || asset.files.length === 0) return undefined;
	return { asset, file: nearestFile(asset, weight) };
}
