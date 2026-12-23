// Message catalog registry for the app UI and diagnostic messages
// (docs section 12.2). Catalogs are plain objects; no dependency is needed.

import en from './catalogs/en.ts';
import fa from './catalogs/fa.ts';
import type { MessageKey } from './catalogs/en.ts';

export type { MessageKey };

export const SUPPORTED_LOCALES = ['en', 'fa'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const catalogs: Record<AppLocale, Record<MessageKey, string>> = { en, fa };

export const localeDirections: Record<AppLocale, 'ltr' | 'rtl'> = {
	en: 'ltr',
	fa: 'rtl'
};

export type MessageParams = Record<string, string | number>;

/** Look up a message in a supported locale. */
export function getMessage(locale: AppLocale, key: MessageKey): string {
	return catalogs[locale][key];
}

/** Replace {name} placeholders with parameter values. Unknown placeholders stay as-is. */
export function formatMessage(template: string, params?: MessageParams): string {
	if (!params) return template;
	return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) =>
		Object.hasOwn(params, name) ? String(params[name]) : match
	);
}
