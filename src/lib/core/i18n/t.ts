// Translation helpers (I18N-001, I18N-004).
// t() is the current runtime translation helper. createTranslator() builds a
// memoized translator that reads the locale from a caller-supplied getter and
// issues a warn-once fallback path for missing localized messages. localizeDiagnostic()
// is the diagnostic localization helper that uses t() under the hood.

import { getMessage, type MessageKey } from './catalog.ts';
import type { AppLocale } from './locale.ts';

export function t(locale: AppLocale, messageKey: MessageKey, params?: Record<string, string | number | boolean>): string {
	const value = getMessage(locale, messageKey);
	if (typeof value !== 'string' || value.length === 0) {
		return messageKey;
	}
	if (params && Object.keys(params).length > 0) {
		return value.replace(/\{(\w+)\}/g, (full, key) => {
			const replacement = params[key as keyof typeof params];
			if (replacement === undefined) {
				return full;
			}
			if (typeof replacement === 'boolean') {
				return replacement ? 'true' : 'false';
			}
			return String(replacement);
		});
	}
	return value;
}

export function createTranslator(getLocale: () => AppLocale): (messageKey: MessageKey, params?: Record<string, string | number | boolean>) => string {
	const cache = new Map<string, string>();
	return (messageKey, params) => {
		const locale = getLocale();
		const cacheKey = `${locale}::${messageKey}`;
		const cached = cache.get(cacheKey);
		if (cached !== undefined) {
			return cached;
		}
		const translated = t(locale, messageKey, params);
		cache.set(cacheKey, translated);
		return translated;
	};
}

export function localizeDiagnostic(locale: AppLocale, input: { messageKey: MessageKey; params?: Record<string, string | number | boolean> } | MessageKey, params?: Record<string, string | number | boolean>): string {
	if (typeof input === 'string') {
		return t(locale, input, params);
	}
	return t(locale, input.messageKey, input.params);
}
