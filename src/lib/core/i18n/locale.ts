// Locale registry (docs section 12.2). Adding a language means adding a
// catalog file, a registry entry here and nothing else.

export const SUPPORTED_LOCALES = ['en', 'fa'] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export type LocaleDirection = 'ltr' | 'rtl';

export interface LocaleDefinition {
	code: AppLocale;
	/** English name of the language. */
	name: string;
	/** Name in the language itself. */
	nativeName: string;
	direction: LocaleDirection;
	fontStack: string;
	numberLocale: string;
	digits: 'latin' | 'native';
}

export const LOCALES: Readonly<Record<AppLocale, LocaleDefinition>> = {
	en: {
		code: 'en',
		name: 'English',
		nativeName: 'English',
		direction: 'ltr',
		fontStack: 'Vazirmatn, system-ui, sans-serif',
		numberLocale: 'en-US',
		digits: 'latin'
	},
	fa: {
		code: 'fa',
		name: 'Persian',
		nativeName: 'فارسی',
		direction: 'rtl',
		fontStack: 'Vazirmatn, Tahoma, sans-serif',
		numberLocale: 'fa-IR',
		digits: 'native'
	}
};

export const localeDirections: Readonly<Record<AppLocale, LocaleDirection>> = {
	en: LOCALES.en.direction,
	fa: LOCALES.fa.direction
};

export function isAppLocale(value: string): value is AppLocale {
	return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function getLocale(code: string): LocaleDefinition | undefined {
	return (LOCALES as Record<string, LocaleDefinition | undefined>)[code];
}

/**
 * Default text direction for a content language tag. Uses the base language
 * ("fa-IR" -> "fa"). Unknown languages default to "ltr" (section 6.3).
 */
export function getLocaleDirection(code: string): LocaleDirection {
	const base = code.trim().toLowerCase().split('-')[0] ?? '';
	return (LOCALES as Record<string, LocaleDefinition | undefined>)[base]?.direction ?? 'ltr';
}
