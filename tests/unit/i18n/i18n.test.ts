// I18N-001 and I18N-004 tests: locale registry, translation helper,
// diagnostic localization and English fallback.

import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_CODE_LIST, createDiagnostic } from '../../../src/lib/core/ir/diagnostics.ts';
import {
	catalogs,
	formatMessage,
	getMessage,
	localeDirections,
	SUPPORTED_LOCALES,
	type AppLocale,
	type MessageKey
} from '../../../src/lib/core/i18n/catalog.ts';
import {
	LOCALES,
	getLocale,
	getLocaleDirection,
	isAppLocale,
	localeDirections as registryDirections
} from '../../../src/lib/core/i18n/locale.ts';
import { createTranslator, localizeDiagnostic, t } from '../../../src/lib/core/i18n/t.ts';

const PERSIAN_RE = /[\u0600-\u06FF]/;

describe('locale registry', () => {
	it('defines English and Persian with direction, digits and fonts', () => {
		expect(SUPPORTED_LOCALES).toEqual(['en', 'fa']);
		expect(LOCALES.en).toMatchObject({
			code: 'en',
			name: 'English',
			nativeName: 'English',
			direction: 'ltr',
			digits: 'latin',
			numberLocale: 'en-US'
		});
		expect(LOCALES.fa).toMatchObject({
			code: 'fa',
			name: 'Persian',
			nativeName: 'فارسی',
			direction: 'rtl',
			digits: 'native',
			numberLocale: 'fa-IR'
		});
		expect(LOCALES.en.fontStack).toContain('Vazirmatn');
		expect(LOCALES.fa.fontStack).toContain('Vazirmatn');
	});

	it('looks up locales and tags', () => {
		expect(getLocale('fa')?.nativeName).toBe('فارسی');
		expect(getLocale('fr')).toBeUndefined();
		expect(isAppLocale('en')).toBe(true);
		expect(isAppLocale('fa')).toBe(true);
		expect(isAppLocale('fa-IR')).toBe(false);

		expect(localeDirections).toEqual({ en: 'ltr', fa: 'rtl' });
		expect(registryDirections).toBe(localeDirections);
		expect(getLocaleDirection('fa')).toBe('rtl');
		expect(getLocaleDirection('fa-IR')).toBe('rtl');
		expect(getLocaleDirection('en-US')).toBe('ltr');
		expect(getLocaleDirection('de')).toBe('ltr');
	});
});

describe('translation helper', () => {
	it('translates and formats messages in both locales', () => {
		const en = t('en', 'diag.IR_SCHEMA', { path: 'nodes/0' });
		const fa = t('fa', 'diag.IR_SCHEMA', { path: 'nodes/0' });
		expect(en).toContain('nodes/0');
		expect(en).not.toContain('{path}');
		expect(fa).toContain('nodes/0');
		expect(fa).not.toContain('{path}');
		expect(PERSIAN_RE.test(fa)).toBe(true);
		expect(fa).not.toBe(en);
	});

	it('keeps unknown placeholders untouched', () => {
		expect(t('en', 'diag.IR_SCHEMA')).toContain('{path}');
		expect(formatMessage('Hello {name} {missing}', { name: 'Ali' })).toBe('Hello Ali {missing}');
	});

	it('builds a translator that reads the current locale each call', () => {
		let locale: AppLocale = 'en';
		const translate = createTranslator(() => locale);
		const english = translate('diag.IR_ID_DUPLICATE', { id: 'vec-a' });
		locale = 'fa';
		const persian = translate('diag.IR_ID_DUPLICATE', { id: 'vec-a' });
		expect(english).toContain('vec-a');
		expect(persian).toContain('vec-a');
		expect(persian).not.toBe(english);
		expect(PERSIAN_RE.test(persian)).toBe(true);
	});
});

describe('diagnostic localization (I18N-004)', () => {
	it('localizes every diagnostic code in English and Persian', () => {
		for (const code of DIAGNOSTIC_CODE_LIST) {
			const diagnostic = createDiagnostic(code, { params: {} });
			const en = localizeDiagnostic('en', diagnostic);
			const fa = localizeDiagnostic('fa', diagnostic);
			expect(en.length, code).toBeGreaterThan(0);
			expect(fa.length, code).toBeGreaterThan(0);
			expect(en, code).not.toBe(diagnostic.messageKey);
			expect(fa, code).not.toBe(diagnostic.messageKey);
			expect(PERSIAN_RE.test(fa), code).toBe(true);
			expect(fa, code).not.toBe(en);
		}
	});

	it('fills parameters and leaves unknown keys unchanged', () => {
		const diagnostic = createDiagnostic('IR_ID_DUPLICATE', { params: { id: 'axis-1' } });
			expect(localizeDiagnostic('en', diagnostic)).toContain('axis-1');
		expect(localizeDiagnostic('fa', diagnostic)).toContain('axis-1');
		expect(
			localizeDiagnostic('en', {
				messageKey: 'not.a.real.key' as MessageKey,
				params: { x: 1 }
			})
		).toBe('not.a.real.key');

	});

	it('falls back to English when a locale message is missing', () => {
		const key: MessageKey = 'diag.AI_TURN_BUDGET';
		const faCatalog = catalogs.fa as unknown as Record<string, string>;
		const saved = faCatalog[key];
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		delete faCatalog[key];
		try {
			const first = getMessage('fa', key);
			const second = getMessage('fa', key);
			expect(first).toBe(catalogs.en[key]);
			expect(second).toBe(catalogs.en[key]);
			expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
		} finally {
			faCatalog[key] = saved!;
			warn.mockRestore();
		}
		expect(getMessage('fa', key)).toBe(saved);
	});
});
