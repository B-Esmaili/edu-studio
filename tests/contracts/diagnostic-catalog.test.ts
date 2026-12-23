// Diagnostic catalog and en/fa catalog parity tests (IR-002, PERSIAN/ i18n).
// Every diagnostic code must have localized English and Persian messages with
// matching {placeholders}.

import { describe, expect, it } from 'vitest';
import {
	DIAGNOSTIC_CODES,
	DIAGNOSTIC_CODE_LIST,
	createDiagnostic
} from '../../src/lib/core/ir/diagnostics.ts';
import en from '../../src/lib/core/i18n/catalogs/en.ts';
import fa from '../../src/lib/core/i18n/catalogs/fa.ts';
import { formatMessage, getMessage, localeDirections } from '../../src/lib/core/i18n/catalog.ts';

const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;

function placeholders(template: string): string[] {
	return [...template.matchAll(PLACEHOLDER_RE)].map((match) => match[1] ?? '').sort();
}

const PERSIAN_RE = /[\u0600-\u06FF]/;

describe('diagnostic code catalog', () => {
	it('gives every code a diag.<CODE> message key and a valid severity', () => {
		for (const code of DIAGNOSTIC_CODE_LIST) {
			const spec = DIAGNOSTIC_CODES[code];
			expect(spec.messageKey).toBe(`diag.${code}`);
			expect(['error', 'warning', 'info']).toContain(spec.severity);
		}
	});

	it('lists codes and catalog entries in a stable order (no duplicates)', () => {
		expect(new Set(DIAGNOSTIC_CODE_LIST).size).toBe(DIAGNOSTIC_CODE_LIST.length);
		expect(DIAGNOSTIC_CODE_LIST).toEqual(Object.keys(DIAGNOSTIC_CODES));
	});

	it('sets the documented default severities', () => {
		expect(DIAGNOSTIC_CODES.IR_SCHEMA.severity).toBe('error');
		expect(DIAGNOSTIC_CODES.TEXT_LOCALE_FALLBACK.severity).toBe('warning');
		expect(DIAGNOSTIC_CODES.ANIM_PROPERTY_WRITE_CONFLICT.severity).toBe('warning');
		expect(DIAGNOSTIC_CODES.PATCH_CASCADE_REMOVED.severity).toBe('info');
		expect(DIAGNOSTIC_CODES.AI_TURN_BUDGET.severity).toBe('warning');
	});

	it('builds diagnostics with severity override and params', () => {
		const diag = createDiagnostic('IR_SCHEMA', {
			path: 'nodes/0/props',
			params: { path: 'nodes/0/props' }
		});
		expect(diag.code).toBe('IR_SCHEMA');
		expect(diag.severity).toBe('error');
		expect(diag.messageKey).toBe('diag.IR_SCHEMA');
		expect(diag.params).toEqual({ path: 'nodes/0/props' });

		const warn = createDiagnostic('IR_SCHEMA', { severity: 'warning', hint: 'Check props.' });
		expect(warn.severity).toBe('warning');
		expect(warn.hint).toBe('Check props.');
	});
});

describe('English and Persian message catalogs', () => {
	it('has the same keys in en and fa', () => {
		expect(Object.keys(fa).sort()).toEqual(Object.keys(en).sort());
	});

	it('has a non-empty message for every diagnostic code in both languages', () => {
		for (const code of DIAGNOSTIC_CODE_LIST) {
			const key = `diag.${code}` as const;
			expect(en[key], `missing en message for ${code}`).toBeTypeOf('string');
			expect(fa[key], `missing fa message for ${code}`).toBeTypeOf('string');
			expect(en[key].trim().length, `empty en message for ${code}`).toBeGreaterThan(0);
			expect(fa[key].trim().length, `empty fa message for ${code}`).toBeGreaterThan(0);
		}
	});

	it('keeps the same {placeholders} in en and fa', () => {
		for (const key of Object.keys(en) as (keyof typeof en)[]) {
			expect(placeholders(fa[key]), `placeholder mismatch for ${key}`).toEqual(placeholders(en[key]));
		}
	});

	it('has only diag.* keys that exist in the diagnostic catalog', () => {
		const codes = new Set<string>(DIAGNOSTIC_CODE_LIST);
		for (const key of Object.keys(en)) {
			if (key.startsWith('diag.')) {
				expect(codes.has(key.slice('diag.'.length)), `unknown diagnostic key ${key}`).toBe(true);
			}
		}
	});

	it('writes Persian messages in Persian script with Latin placeholders', () => {
		for (const code of DIAGNOSTIC_CODE_LIST) {
			const message = fa[`diag.${code}` as keyof typeof fa];
			expect(PERSIAN_RE.test(message), `fa message for ${code} is not Persian`).toBe(true);
			// Placeholder names must stay ASCII.
			for (const name of placeholders(message)) {
				expect(/^[a-zA-Z0-9_]+$/.test(name), `non-ASCII placeholder in ${code}`).toBe(true);
			}
		}
	});

	it('uses the expected locale directions', () => {
		expect(localeDirections.en).toBe('ltr');
		expect(localeDirections.fa).toBe('rtl');
	});

	it('localizes and formats messages', () => {
		const enMessage = formatMessage(getMessage('en', 'diag.IR_SCHEMA'), { path: 'nodes/0' });
		expect(enMessage).toContain('nodes/0');
		expect(enMessage).not.toContain('{path}');

		const faMessage = formatMessage(getMessage('fa', 'diag.IR_SCHEMA'), { path: 'nodes/0' });
		expect(faMessage).toContain('nodes/0');
		expect(faMessage).not.toContain('{path}');
		expect(faMessage).not.toBe(enMessage);

		// Unknown placeholders stay untouched instead of becoming "undefined".
		expect(formatMessage('Hello {name} {missing}', { name: 'Ali' })).toBe('Hello Ali {missing}');
	});
});
