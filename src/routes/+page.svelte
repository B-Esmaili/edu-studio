<script lang="ts">
	import { browser } from '$app/env';
	import type { SceneDocument } from '#lib/core/ir/types.ts';
	import type { SceneViewApi } from '#lib/render/threlte/sceneViewApi.ts';
	import { createSceneRuntime } from '#lib/core/scene/runtime.ts';
	import { createCoreRegistry } from '#lib/modules/core/registry.ts';
	import { loadBrowserFontProvider } from '#lib/core/text/loaders/browser.ts';
	import SceneView from '#lib/render/threlte/SceneView.svelte';
	import sliceDocument from '../../tests/fixtures/scenes/phase1-slice.eduscene.json';

	const doc = sliceDocument as unknown as SceneDocument;
	const loading = browser
		? loadBrowserFontProvider().then((fonts) => ({
				fonts,
				runtime: createSceneRuntime(doc, { fonts, registry: createCoreRegistry() })
			}))
		: new Promise<never>(() => {});

	function handleReady(api: SceneViewApi) {
		api.renderAt(0);
	}
</script>

<main class="preview">
	{#await loading}
		<div class="stage"></div>
	{:then { fonts, runtime }}
		<div class="stage">
			<SceneView {fonts} {runtime} onready={handleReady} />
		</div>
	{:catch error}
		<p class="error">{error instanceof Error ? error.message : String(error)}</p>
	{/await}
</main>

<style>
	:global(html),
	:global(body) {
		margin: 0;
		width: 100%;
		height: 100%;
		background: #0b1220;
		font-family: system-ui, 'Segoe UI', sans-serif;
	}

	.preview {
		width: 100vw;
		height: 100vh;
		height: 100dvh;
		display: grid;
		place-items: center;
		box-sizing: border-box;
		padding: 16px;
	}

	.stage {
		width: min(100%, 1280px);
		aspect-ratio: 16 / 9;
		border-radius: 12px;
		overflow: hidden;
	}

	.error {
		color: #fca5a5;
	}
</style>
