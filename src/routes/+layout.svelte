<script lang="ts">
	import { onMount } from 'svelte';
	import { browser } from '$app/env';
	import favicon from '#lib/assets/favicon.svg';
	import { LOCALES, localeDirections } from '#lib/core/i18n/locale.ts';
	import { readStoredUiLocale, setUiLocale, ui } from '#lib/ui/i18n.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(() => {
		const saved = readStoredUiLocale();
		if (saved && saved !== ui.locale) setUiLocale(saved);
	});

	// Root layout applies <html lang dir> and the UI font stack (I18N-002).
	$effect(() => {
		if (!browser) return;
		const locale = ui.locale;
		const root = document.documentElement;
		root.lang = locale;
		root.dir = localeDirections[locale];
		root.style.fontFamily = LOCALES[locale].fontStack;
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}

<style>
	@font-face {
		font-family: 'Vazirmatn';
		src: url('/fonts/Vazirmatn-Regular.ttf') format('truetype');
		font-weight: 400;
		font-style: normal;
		font-display: swap;
	}

	@font-face {
		font-family: 'Vazirmatn';
		src: url('/fonts/Vazirmatn-Medium.ttf') format('truetype');
		font-weight: 500;
		font-style: normal;
		font-display: swap;
	}

	@font-face {
		font-family: 'Vazirmatn';
		src: url('/fonts/Vazirmatn-Bold.ttf') format('truetype');
		font-weight: 700;
		font-style: normal;
		font-display: swap;
	}

	:global(html),
	:global(body) {
		margin: 0;
		width: 100%;
		height: 100%;
		background: #0b1220;
		color: #e2e8f0;
		font-family: 'Vazirmatn', system-ui, 'Segoe UI', sans-serif;
	}
</style>
