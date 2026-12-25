// Reactive UI language and content language state (docs section 12.2, I18N-002).
// Switching either language does not reload the page.

import { browser } from '$app/env';
import { LOCALES, type AppLocale } from '../core/i18n/locale.ts';
import { t as translate } from '../core/i18n/t.ts';
import type { MessageKey } from '../core/i18n/catalog.ts';

export class I18nState {
	/** UI language: menus, buttons, tooltips, diagnostics. */
	locale = $state<AppLocale>('en');
	/** Content language: scene text resolution. */
	contentLocale = $state<AppLocale>('en');

	get dir(): 'ltr' | 'rtl' {
		return LOCALES[this.locale].direction;
	}

	get contentDir(): 'ltr' | 'rtl' {
		return LOCALES[this.contentLocale].direction;
	}

	t(key: MessageKey, params?: Record<string, string | number | boolean>): string {
		return translate(this.locale, key, params);
	}

	setLocale(locale: AppLocale): void {
		this.locale = locale;
		this.applyDocument();
	}

	setContentLocale(locale: AppLocale): void {
		this.contentLocale = locale;
	}

	/** Apply lang and dir to the root html element. */
	applyDocument(): void {
		if (!browser) return;
		const root = document.documentElement;
		root.lang = this.locale;
		root.dir = this.dir;
		root.dataset.locale = this.locale;
	}
}

export const i18n = new I18nState();
