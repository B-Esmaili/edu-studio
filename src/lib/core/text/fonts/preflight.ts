// Text preflight (TEXT-002, section 11.10): checks that required font faces
// are loaded and that scene text has no missing glyphs. Returns diagnostics.

import { createDiagnostic, type Diagnostic } from '../../ir/diagnostics.ts';
import type { SceneDocument, SceneNode } from '../../ir/types.ts';
import { glyphDiagnostics } from '../coverage.ts';
import { layoutText } from '../layout.ts';
import { DEFAULT_FONT_ID } from './registry.ts';
import type { FontProvider } from './provider.ts';

interface TextResolution {
	text: string;
	lang?: string;
	dir?: 'auto' | 'ltr' | 'rtl';
	missing: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textValue(value: unknown): TextResolution | undefined {
	if (typeof value === 'string') return { text: value, missing: false };
	if (!isRecord(value) || typeof value.text !== 'string') return undefined;
	return {
		text: value.text,
		...(typeof value.lang === 'string' ? { lang: value.lang } : {}),
		...(value.dir === 'auto' || value.dir === 'ltr' || value.dir === 'rtl'
			? { dir: value.dir }
			: {}),
		missing: false
	};
}

/** Resolve LocalizedText for a content locale, with fallback (section 6.3). */
function resolveLocalizedText(
	value: unknown,
	contentLocale: string,
	fallbackLocale: string
): TextResolution | undefined {
	if (typeof value === 'string') return { text: value, missing: false };
	if (!isRecord(value)) return undefined;
	if (isRecord(value.localized)) {
		const map = value.localized;
		const chosen = textValue(map[contentLocale]);
		if (chosen) return chosen;
		const fallback = textValue(map[fallbackLocale]);
		return fallback ? { ...fallback, missing: true } : undefined;
	}
	return textValue(value);
}

function resolveTextStyle(
	props: Record<string, unknown>,
	doc: SceneDocument
): {
	fontId: string;
	weight: number;
	lang: string;
	dir: 'auto' | 'ltr' | 'rtl';
	typography: Record<string, unknown>;
} {
	const typography = isRecord(props.typography) ? props.typography : {};
	const fontId =
		typeof typography.fontFamily === 'string' && typography.fontFamily.length > 0
			? typography.fontFamily
			: DEFAULT_FONT_ID;
	const weight = typeof typography.weight === 'number' ? typography.weight : 400;
	const lang = typeof typography.lang === 'string' ? typography.lang : doc.defaultLocale;
	const dir =
		typography.dir === 'auto' || typography.dir === 'ltr' || typography.dir === 'rtl'
			? typography.dir
			: 'auto';
	return { fontId, weight, lang, dir, typography };
}

/** Check font availability and glyph coverage for all core.text nodes. */
export function preflightDocumentFonts(
	doc: SceneDocument,
	fonts: FontProvider
): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];
	const defaultLocale = doc.defaultLocale;
	const contentLocale = doc.settings.contentLocale ?? defaultLocale;

	const visit = (node: SceneNode, path: string): void => {
		if (node.type === 'core.text' && isRecord(node.props)) {
			const style = resolveTextStyle(node.props, doc);
			const resolved = resolveLocalizedText(node.props.text, contentLocale, defaultLocale);
			if (resolved?.missing) {
				diagnostics.push(
					createDiagnostic('TEXT_LOCALE_FALLBACK', {
						params: { locale: contentLocale, fallback: defaultLocale },
						path: `${path}/props/text`,
						nodeId: node.id
					})
				);
			}
			const font = fonts.getFont(style.fontId, style.weight);
			if (!font) {
				diagnostics.push(
					createDiagnostic('TEXT_FONT_NOT_LOADED', {
						params: { font: style.fontId },
						path: `${path}/props/typography/fontFamily`,
						nodeId: node.id
					})
				);
			} else if (resolved) {
				const lang = resolved.lang ?? style.lang;
				const layout = layoutText(fonts, resolved.text, {
					lang,
					dir: resolved.dir ?? style.dir,
					fontId: style.fontId,
					weight: style.weight
				});
				diagnostics.push(
					...glyphDiagnostics(layout.missing, {
						path: `${path}/props/text`,
						nodeId: node.id,
						strictGlyphs: node.props.strictGlyphs !== false
					})
				);
			}
		}
		node.children?.forEach((child, index) => visit(child, `${path}/children/${index}`));
	};

	doc.nodes.forEach((node, index) => visit(node, `nodes/${index}`));
	return diagnostics;
}
