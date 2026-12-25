// Reactive UI language state (I18N-002, docs section 12.2). The UI language is
// separate from the scene content language. The root layout applies <html
// lang dir> and the font stack from this state.

import { browser } from '$app/env';
import {
	formatMessage,
	getMessage,
	type MessageKey,
	type MessageParams
} from '../core/i18n/catalog.ts';
import {
	isAppLocale,
	LOCALES,
	localeDirections,
	type AppLocale,
	type LocaleDefinition,
	type LocaleDirection
} from '../core/i18n/locale.ts';

const STORAGE_KEY = 'edu-studio.ui-locale';

/** Reactive UI locale. Starts as English so server render and hydration match. */
export const ui = $state<{ locale: AppLocale }>({ locale: 'en' });

/** Read the saved UI locale from the browser (client only). */
export function readStoredUiLocale(): AppLocale | null {
	if (!browser) return null;
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		return saved && isAppLocale(saved) ? saved : null;
	} catch {
		return null;
	}
}

/** Switch the UI language at runtime and store the preference in the browser. */
export function setUiLocale(locale: AppLocale): void {
	ui.locale = locale;
	if (!browser) return;
	try {
		localStorage.setItem(STORAGE_KEY, locale);
	} catch {
		// Private mode or blocked storage: the switch still works for this page.
	}
}

/** Translate one UI message with the current UI locale. Reactive in templates. */
export function t(key: MessageKey, params?: MessageParams): string {
	return formatMessage(getMessage(ui.locale, key), params);
}

export function direction(): LocaleDirection {
	return localeDirections[ui.locale];
}

export function localeDefinition(): LocaleDefinition {
	return LOCALES[ui.locale];
}
