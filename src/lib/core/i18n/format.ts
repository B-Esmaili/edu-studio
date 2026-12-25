// Number, date and relative-time formatting through Intl (I18N-003).
// All displayed numbers use the active locale; a digits override selects
// Latin or native (Persian) digits.

import { getLocale, type AppLocale } from './locale.ts';

export type DigitStyle = 'latin' | 'native';

export interface FormatOptions {
	digits?: DigitStyle;
}

function numberLocale(locale: AppLocale, digits?: DigitStyle): string {
	const definition = getLocale(locale);
	const base = definition?.numberLocale ?? 'en-US';
	const style = digits ?? definition?.digits ?? 'latin';
	const resolved = style === 'native' ? definition?.digits ?? 'latin' : 'latin';
	return `${base}-u-nu-${resolved === 'native' ? 'arabext' : 'latn'}`;
}

export function formatNumber(
	value: number,
	locale: AppLocale,
	options: Intl.NumberFormatOptions = {},
	format: FormatOptions = {}
): string {
	if (!Number.isFinite(value)) return String(value);
	return new Intl.NumberFormat(numberLocale(locale, format.digits), options).format(value);
}

export function formatPercent(
	ratio: number,
	locale: AppLocale,
	options: Intl.NumberFormatOptions = {},
	format: FormatOptions = {}
): string {
	return formatNumber(ratio, locale, { style: 'percent', ...options }, format);
}

export function formatDate(
	value: Date | number | string,
	locale: AppLocale,
	options: Intl.DateTimeFormatOptions = {},
	format: FormatOptions = {}
): string {
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return '';
	const definition = getLocale(locale);
	const base = definition?.numberLocale ?? 'en-US';
	const style = format.digits ?? definition?.digits ?? 'latin';
	const resolved = style === 'native' ? definition?.digits ?? 'latin' : 'latin';
	const calendar = locale === 'fa' ? 'persian' : 'gregory';
	return new Intl.DateTimeFormat(
		`${base}-u-nu-${resolved === 'native' ? 'arabext' : 'latn'}-ca-${calendar}`,
		options
	).format(date);
}

export function formatRelativeTime(
	value: number,
	unit: Intl.RelativeTimeFormatUnit,
	locale: AppLocale,
	options: Intl.RelativeTimeFormatOptions = {}
): string {
	const definition = getLocale(locale);
	const base = definition?.numberLocale ?? 'en-US';
	return new Intl.RelativeTimeFormat(base, { numeric: 'auto', ...options }).format(value, unit);
}

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;
const LATIN_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/** Convert ASCII digits to Persian digits, or Persian digits to Latin digits. */
export function convertDigits(text: string, to: DigitStyle): string {
	if (to === 'latin') {
		return text.replace(/[۰-۹]/g, (ch) => {
			const index = PERSIAN_DIGITS.indexOf(ch as (typeof PERSIAN_DIGITS)[number]);
			return LATIN_DIGITS[index] ?? ch;
		});
	}
	return text.replace(/[0-9]/g, (ch) => PERSIAN_DIGITS[Number(ch)] ?? ch);
}

/** Format digits for the UI locale, with an optional explicit digit style. */
export function formatDigits(text: string, locale: AppLocale, digits?: DigitStyle): string {
	const style = digits ?? getLocale(locale)?.digits ?? 'latin';
	const target: DigitStyle = style === 'native' && locale === 'fa' ? 'native' : 'latin';
	return convertDigits(text, target);
}

/** Format a scene number with a locale and digit style (for engine-computed labels). */
export function formatSceneNumber(
	value: number,
	locale: string,
	digits: DigitStyle = 'latin',
	count?: number
): string {
	if (!Number.isFinite(value)) return String(value);
	const base = locale.trim().toLowerCase().split('-')[0] ?? '';
	const native = digits === 'native' && base === 'fa';
	const tag = native ? 'fa-IR-u-nu-arabext' : 'en-US';
	const max = count === undefined ? 2 : Math.max(0, Math.min(10, Math.floor(count)));
	const min = count === undefined ? 0 : max;
	return new Intl.NumberFormat(tag, {
		useGrouping: false,
		minimumFractionDigits: min,
		maximumFractionDigits: max
	}).format(value);
}
