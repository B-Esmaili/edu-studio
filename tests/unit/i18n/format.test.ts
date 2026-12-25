// I18N-003 tests: locale number, percent, date and relative-time formatters,
// digit styles and scene number formatting.

import { describe, expect, it } from 'vitest';
import {
	formatDateTime,
	formatNumber,
	formatPercent,
	formatRelativeTime,
	formatSceneNumber
} from '../../../src/lib/core/i18n/format.ts';

const PERSIAN_RE = /[\u06F0-\u06F9]/;

describe('locale formatters (I18N-003)', () => {
	it('formats numbers with each locale default digit style', () => {
		expect(formatNumber(1234.5, 'en')).toBe('1,234.5');
		const fa = formatNumber(1234.5, 'fa');
		expect(PERSIAN_RE.test(fa)).toBe(true);
		expect(fa).toContain('۲۳۴');
	});

	it('honors an explicit digit style override and rounding options', () => {
		expect(formatNumber(1234.5, 'fa', { digits: 'latin' })).toBe('1,234.5');
		expect(formatNumber(1234.5, 'en', { digits: 'native' })).toBe('1,234.5');
		expect(formatNumber(1234.567, 'en', { maximumFractionDigits: 2 })).toBe('1,234.57');
		expect(formatNumber(1234.5, 'fa', { digits: 'latin', maximumFractionDigits: 0 })).toBe(
			'1,235'
		);
	});

	it('formats percents with locale digits', () => {
		expect(formatPercent(0.25, 'en')).toBe('25%');
		const fa = formatPercent(0.25, 'fa');
		expect(fa).toContain('۲۵');
		expect(fa).not.toBe(formatPercent(0.25, 'en'));
	});

	it('formats dates with Intl.DateTimeFormat', () => {
		const instant = Date.UTC(2026, 2, 21, 12, 0, 0);
		const en = formatDateTime(instant, 'en', {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			timeZone: 'UTC'
		});
		const fa = formatDateTime(instant, 'fa', {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			timeZone: 'UTC'
		});
		expect(en).toContain('2026');
		expect(fa).toMatch(/[۰-۹]/);
		expect(fa).not.toBe(en);
	});

	it('formats relative time in both locales', () => {
		expect(formatRelativeTime(-2, 'second', 'en')).toBe('2 seconds ago');
		expect(formatRelativeTime(1, 'day', 'en')).toBe('in 1 day');
		const fa = formatRelativeTime(-2, 'second', 'fa');
		expect(fa).toMatch(/[۰-۹]/);
		expect(fa).not.toBe(formatRelativeTime(-2, 'second', 'en'));
	});

	it('formats scene numbers from content locale and settings.digits', () => {
		expect(formatSceneNumber(1234.5, { locale: 'en' })).toBe('1,234.5');
		expect(formatSceneNumber(1234.5, { locale: 'en', digits: 'native' })).toBe('1,234.5');
		expect(formatSceneNumber(1234.5, { locale: 'fa' })).toContain('۲۳۴');
		expect(formatSceneNumber(1234.5, { locale: 'fa-IR' })).toContain('۲۳۴');
		expect(formatSceneNumber(1234.5, { locale: 'fa', digits: 'latin' })).toBe('1,234.5');
		expect(formatSceneNumber(1234.5, { locale: 'fa', digits: 'latin' }, { maximumFractionDigits: 0 })).toBe(
			'1,235'
		);
		expect(formatSceneNumber(1234.5, { locale: 'fr', digits: 'latin' })).toBe('1,234.5');
	});
});
