// Translation and diagnostic localization helpers (I18N-001, I18N-004).
// The reactive UI wrapper (ui/i18n.svelte.ts) calls these functions.

import type { Diagnostic } from '../ir/diagnostics.ts';
import { catalogs, formatMessage, getMessage, type AppLocale, type MessageKey, type MessageParams } from './catalog.ts';

/** Translate a key in one locale and fill its placeholders. */
export function t(locale: AppLocale, key: MessageKey, params?: MessageParams): string {
	return formatMessage(getMessage(locale, key), params);
}

/**
 * Build a translate function that reads the current locale each call.
 * The UI passes a getter over its reactive locale state.
 */
export function createTranslator(
	getLocale: () => AppLocale
): (key: MessageKey, params?: MessageParams) => string {
	return (key, params) => t(getLocale(), key, params);
}

/**
 * Localize a diagnostic through its messageKey and params. Unknown message keys
 * return the key unchanged instead of throwing.
 */
export function localizeDiagnostic(
	locale: AppLocale,
	diagnostic: Pick<Diagnostic, 'messageKey' | 'params'>
): string {
	const key = diagnostic.messageKey;
	const englishCatalog = catalogs.en as Record<string, string>;
	const template = key in englishCatalog ? getMessage(locale, key as MessageKey) : key;
	return formatMessage(template, diagnostic.params);
}
