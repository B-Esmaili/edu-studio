// Message catalog registry for the app UI and diagnostic messages
// (docs section 12.2). Catalogs are typed plain objects; no dependency is needed.

import en from './catalogs/en.ts';
import fa from './catalogs/fa.ts';
import type { MessageKey } from './catalogs/en.ts';
import { localeDirections, SUPPORTED_LOCALES, type AppLocale } from './locale.ts';

export { localeDirections, SUPPORTED_LOCALES };
export type { AppLocale };
export type { MessageKey };

export type MessageParams = Record<string, string | number>;

export const catalogs: Record<AppLocale, Record<MessageKey, string>> = { en, fa };

const warnedMissing = new Set<string>();

function warnMissing(locale: AppLocale, key: string): void {
	const id = `${locale}:${key}`;
	if (warnedMissing.has(id)) return;
	warnedMissing.add(id);
	try {
		if (import.meta.env?.DEV) console.warn(`Missing ${locale} message for "${key}"`);
	} catch {
		// No Vite env (plain Node script): skip the warning.
	}
}

/**
 * Look up a message. A missing message in a non-English locale falls back to
 * English, then to the key itself. The message is logged once in dev.
 */
export function getMessage(locale: AppLocale, key: MessageKey): string {
	const localeCatalog = catalogs[locale] as Record<string, string> | undefined;
	const englishCatalog = catalogs.en as Record<string, string>;
	const message = localeCatalog?.[key];
	if (message !== undefined) return message;
	warnMissing(locale, key);
	return englishCatalog[key] ?? key;
}

/** Replace {name} placeholders with parameter values. Unknown placeholders stay as-is. */
export function formatMessage(template: string, params?: MessageParams): string {
	if (!params) return template;
	return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) =>
		Object.hasOwn(params, name) ? String(params[name]) : match
	);
}
