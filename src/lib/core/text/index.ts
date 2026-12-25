// Public surface of the text service (L1).
export type {
	GlyphPosition,
	GlyphRun,
	LaidOutLine,
	LayoutSegment,
	LayoutTextOptions,
	MissingGlyph,
	PlacedMathBox,
	TextAlign,
	TextDirection,
	TextLayoutData,
	TextOverflow,
	TextScript,
	TextSegmentMath,
	TextSegmentText,
	TextUnit,
	TextUnitKind
} from './types.ts';
export {
	DEFAULT_FONT_ID,
	FONT_ASSETS,
	getFontAsset,
	listFontAssets,
	resolveFontFile,
	type FontAsset,
	type FontFile
} from './fonts/registry.ts';
export {
	createFontProvider,
	loadHarfBuzzFont,
	type FontFaceInfo,
	type FontProvider,
	type LoadedFont,
	type LoadedFontMeta
} from './fonts/provider.ts';
export { preflightDocumentFonts } from './fonts/preflight.ts';
export { baseDirection, normalizeText, resolveScripts, splitByScript } from './itemize.ts';
export { resolveBidi, type BidiResult, type BidiRun } from './bidi.ts';
export { shapeRun, type ShapeInput } from './shape.ts';
export {
	findBreakOpportunities,
	LINEBREAK_VERSION,
	type BreakOpportunity
} from './linebreak.ts';
export { layoutText, TEXT_LAYOUT_VERSION } from './layout.ts';
export {
	createLayoutCache,
	DEFAULT_LAYOUT_CACHE_BYTES,
	estimateLayoutBytes,
	layoutCacheKey,
	type LayoutCache,
	type LayoutCacheOptions,
	type LayoutCacheStats,
	type PrefixLayoutOptions
} from './cache.ts';
export { checkGlyphCoverage, computeUnits, glyphDiagnostics } from './coverage.ts';
