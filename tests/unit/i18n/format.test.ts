// I18N-001/I18N-003 tests: catalog key parity, placeholders and Intl formatters.

import { describe, expect, it } from 'vitest';
import en from '../../../src/lib/core/i18n/catalogs/en.ts';
import fa from '../../../src/lib/core/i18n/catalogs/fa.ts';
import {
	convertDigits,
	formatDate,
	formatDigits,
	formatNumber,
	formatPercent,
	formatRelativeTime,
	formatSceneNumber
} from '../../../src/lib/core/i18n/format.ts';

const PERSIAN_DIGITS_RE = /[۰-۹]/;
const LATIN_DIGITS_RE = /[0-9]/;

function placeholders(message: string): string[] {
	return [...message.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((match) => match[1]!).sort();
}

describe('catalog key parity (I18N-001)', () => {
	it('has the same keys in English and Persian', () => {
		expect(Object.keys(fa).sort()).toEqual(Object.keys(en).sort());
	});

	it('has the same placeholders in both catalogs', () => {
		for (const key of Object.keys(en) as Array<keyof typeof en>) {
			expect(placeholders(fa[key]), key).toEqual(placeholders(en[key]));
			expect(en[key].length, key).toBeGreaterThan(0);
			expect(fa[key].length, key).toBeGreaterThan(0);
		}
	});

	it('has Persian text in every Persian message', () => {
		for (const key of Object.keys(fa) as Array<keyof typeof fa>) {
			expect(/[\u0600-\u06FF]/.test(fa[key]), key).toBe(true);
		}
	});
});

describe('Intl formatters (I18N-003)', () => {
	it('formats numbers with Latin digits for en and Persian digits for fa', () => {
		expect(formatNumber(1234567.5, 'en', { maximumFractionDigits: 1 })).toBe('1,234,567.5');
		const faNumber = formatNumber(1234, 'fa');
		expect(PERSIAN_DIGITS_RE.test(faNumber)).toBe(true);
		expect(faNumber).not.toMatch(LATIN_DIGITS_RE);
	});

	it('allows a digit style override', () => {
		expect(formatNumber(1234, 'fa', {}, { digits: 'latin' })).toBe('1,234');
		expect(formatNumber(1234, 'en', {}, { digits: 'native' })).toBe('1,234');
		expect(PERSIAN_DIGITS_RE.test(formatNumber(1234, 'fa', {}, { digits: 'native' }))).toBe(true);
	});

	it('formats percents and dates per locale', () => {
		expect(formatPercent(0.25, 'en')).toBe('25%');
		expect(PERSIAN_DIGITS_RE.test(formatPercent(0.25, 'fa'))).toBe(true);
		const date = new Date(Date.UTC(2026, 11, 25));
		expect(formatDate(date, 'en', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })).toContain('December');
		const faDate = formatDate(date, 'fa', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
		expect(/[\u0600-\u06FF]/.test(faDate)).toBe(true);
		expect(faDate).not.toContain('December');
	});

	it('formats relative time', () => {
		expect(formatRelativeTime(-1, 'day', 'en')).toBe('yesterday');
		expect(/[\u0600-\u06FF]/.test(formatRelativeTime(-1, 'day', 'fa'))).toBe(true);
	});

	it('converts digits and formats scene numbers', () => {
		expect(convertDigits('123', 'native')).toBe('۱۲۳');
		expect(convertDigits('۱۲۳', 'latin')).toBe('123');
		expect(formatDigits('42', 'en')).toBe('42');
		expect(formatDigits('42', 'fa')).toBe('۴۲');
		expect(formatSceneNumber(2.5, 'fa', 'native')).toBe('۲٫۵');
		expect(formatSceneNumber(2.5, 'en', 'latin')).toBe('2.5');
		expect(formatSceneNumber(2, 'en', 'latin', 2)).toBe('2.00');
		expect(formatSceneNumber(2, 'fa', 'native', 0)).toBe('۲');
	});
});
