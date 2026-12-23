<script lang="ts">
	import { Canvas } from '@threlte/core';
	import { PCFShadowMap } from 'three';
	import Scene from '#lib/components/Scene.svelte';
</script>

<main>
	<Canvas shadows={PCFShadowMap}>
		<Scene />
	</Canvas>
</main>

<style>
	:global(html),
	:global(body) {
		margin: 0;
		width: 100%;
		height: 100%;
		overflow: hidden;
	}

	main {
		width: 100vw;
		height: 100vh;
		height: 100dvh;
	}
</style>
