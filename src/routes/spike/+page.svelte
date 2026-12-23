<script lang="ts">
	import { browser } from '$app/env';
	import { loadFonts } from '#lib/spike/font.ts';
	import SpikeContent from '#lib/spike/SpikeContent.svelte';

	function detectCaps(): Record<string, boolean> {
		const hasRecorder = typeof MediaRecorder !== 'undefined';
		return {
			webcodecsVideoEncoder: typeof VideoEncoder !== 'undefined',
			mediaRecorder: hasRecorder,
			webmVp9: hasRecorder && MediaRecorder.isTypeSupported('video/webm;codecs=vp9'),
			webmVp8: hasRecorder && MediaRecorder.isTypeSupported('video/webm;codecs=vp8'),
			mp4Recorder: hasRecorder && MediaRecorder.isTypeSupported('video/mp4')
		};
	}

	// Fonts need browser APIs (FontFace, fetch, WebAssembly). On the server this
	// promise stays pending, so the page renders the loading state.
	const loading = browser ? loadFonts() : new Promise<never>(() => {});
	const caps = browser ? detectCaps() : null;
</script>

<svelte:head>
	<title>Phase 0 spike - Persian text</title>
</svelte:head>

{#await loading}
	<p class="state" data-testid="status">Status: loading</p>
{:then font}
	<SpikeContent {font} {caps} />
{:catch error}
	<p class="state" data-testid="status">
		Status: error: {error instanceof Error ? error.message : String(error)}
	</p>
{/await}

<style>
	.state {
		margin: 0;
		padding: 24px;
		min-height: 100vh;
		background: #0b1220;
		color: #fde68a;
		font-family: system-ui, sans-serif;
	}
</style>
