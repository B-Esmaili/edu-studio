// Locale formatters for UI and scene numbers (I18N-003, docs sections 12.2 and
// 12.4). Uses built-in Intl formatters; no dependency is added.

import { LOCALES, type AppLocale } from './locale.ts';

export type DigitStyle = 'latin' | 'native';

export interface NumberFormatOptions {
	/** Digit style override. Default: the locale's native digits. */
	digits?: DigitStyle;
	minimumFractionDigits?: number;
	maximumFractionDigits?: number;
	useGrouping?: boolean;
	/** Sign display for positive numbers ("always" adds "+"). */
	signDisplay?: 'auto' | 'always' | 'never';
}

const NATIVE_DIGIT_TAG: Record<AppLocale, string> = {
	en: 'latn',
	fa: 'arabext'
};

function intlLocale(locale: AppLocale, digits?: DigitStyle): string {
	if (!digits) return LOCALES[locale].numberLocale;
	const native = NATIVE_DIGIT_TAG[locale];
	const tag = digits === 'latin' ? 'latn' : native;
	return `${LOCALES[locale].numberLocale}-u-nu-${tag}`;
}

/** Format a number with the active locale's grouping and digit style. */
export function formatNumber(
	value: number,
	locale: AppLocale,
	options: NumberFormatOptions = {}
): string {
	const { digits, ...intlOptions } = options;
	return new Intl.NumberFormat(intlLocale(locale, digits), intlOptions).format(value);
}

/** Format a percentage (0.25 -> 25% / ۲۵٪) with the locale's digits. */
export function formatPercent(
	ratio: number,
	locale: AppLocale,
	options: NumberFormatOptions = {}
): string {
	const { digits, ...intlOptions } = options;
	return new Intl.NumberFormat(intlLocale(locale, digits), {
		style: 'percent',
		...intlOptions
	}).format(ratio);
}

/** Format a date/time for the UI with the active locale. */
export function formatDateTime(
	value: Date | number,
	locale: AppLocale,
	options: Intl.DateTimeFormatOptions = {}
): string {
	return new Intl.DateTimeFormat(intlLocale(locale), options).format(value);
}

/** Format a relative time, e.g. -2 with "second" -> "2 seconds ago". */
export function formatRelativeTime(
	value: number,
	unit: Intl.RelativeTimeFormatUnit,
	locale: AppLocale,
	options: Intl.RelativeTimeFormatOptions = {}
): string {
	return new Intl.RelativeTimeFormat(intlLocale(locale), options).format(value, unit);
}

function appLocaleForTag(locale: string): AppLocale {
	const base = locale.trim().toLowerCase().split('-')[0] ?? '';
	return base === 'fa' ? 'fa' : 'en';
}

/**
 * Format a scene number. The document's `settings.digits` value overrides the
 * locale default; the content locale picks the language (section 12.4).
 */
export function formatSceneNumber(
	value: number,
	scene: { locale: string; digits?: DigitStyle },
	options: Omit<NumberFormatOptions, 'digits'> = {}
): string {
	const locale = appLocaleForTag(scene.locale);
	const digits = scene.digits ?? LOCALES[locale].digits;
	return formatNumber(value, locale, { ...options, digits });
}
