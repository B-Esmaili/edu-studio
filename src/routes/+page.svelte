<script lang="ts">
	import { browser } from '$app/env';
	import type { SceneDocument } from '#lib/core/ir/types.ts';
	import { loadSceneDocument } from '#lib/core/scene/load.ts';
	import { createDefaultRegistry } from '#lib/modules/registry.ts';
	import { loadBrowserFontProvider } from '#lib/core/text/loaders/browser.ts';
	import StudioApp from '#lib/ui/studio/StudioApp.svelte';
	import sliceDocument from '../../tests/fixtures/scenes/phase1-slice.eduscene.json';

	const registry = createDefaultRegistry();
	const loading = browser
		? (async () => {
				const fonts = await loadBrowserFontProvider();
				const loaded = loadSceneDocument(JSON.stringify(sliceDocument), { registry });
				if (!loaded.ok || !loaded.document) {
					throw new Error(loaded.issues.map((issue) => issue.code).join(', '));
				}
				return { fonts, doc: loaded.document, issues: loaded.issues };
			})()
		: new Promise<never>(() => {});
</script>

<main class="preview">
	{#await loading}
		<div class="stage"></div>
	{:then initial}
		<StudioApp fonts={initial.fonts} initialDoc={initial.doc} initialIssues={initial.issues} />
	{:catch error}
		<p class="error">{error instanceof Error ? error.message : String(error)}</p>
	{/await}
</main>

<style>
	.preview {
		width: 100vw;
		min-height: 100vh;
		min-height: 100dvh;
		display: grid;
		place-items: stretch;
	}

	.stage {
		width: min(100%, 1280px);
		aspect-ratio: 16 / 9;
		margin-inline: auto;
		margin-block: 16px;
		border-radius: 12px;
		overflow: hidden;
	}

	.error {
		color: #fca5a5;
		padding-inline: 16px;
	}
</style>
