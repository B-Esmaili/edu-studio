<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';
	import { i18n } from '#lib/ui/i18n.svelte.ts';

	let { children }: LayoutProps = $props();

	$effect(() => {
		void i18n.locale;
		i18n.applyDocument();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>{i18n.t('app.title')}</title>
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
		inline-size: 100%;
		min-block-size: 100%;
	}

	:global(body) {
		font-family: 'Vazirmatn', Tahoma, sans-serif;
		background: #0b1120;
		color: #e2e8f0;
	}

	:global(*),
	:global(*::before),
	:global(*::after) {
		box-sizing: border-box;
	}
</style>
