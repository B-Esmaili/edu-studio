<script lang="ts">
	import { T, useTask } from '@threlte/core';
	import { Text } from '@threlte/extras';
	import type { BufferGeometry } from 'three';
	import { samples } from './samples';

	let { geometry, troika = true }: { geometry?: BufferGeometry | null; troika?: boolean } = $props();

	let wobble = $state(0);
	let elapsed = 0;

	useTask((delta) => {
		elapsed += delta;
		wobble = Math.sin(elapsed * 0.9) * 0.36;
	});
</script>

<T.PerspectiveCamera makeDefault position={[0, 0, 8]} fov={45} />
<T.AmbientLight intensity={1.1} />
<T.DirectionalLight position={[3, 6, 7]} intensity={2.4} />

{#if geometry}
	<T.Group position={[0, 1.45, 0]} rotation.y={wobble}>
		<T.Mesh {geometry}>
			<T.MeshStandardMaterial color="#93c5fd" roughness={0.45} metalness={0.05} />
		</T.Mesh>
	</T.Group>
{/if}

{#if troika}
	<T.Group position={[0, -1.95, 0]}>
		<Text
			text={samples.greeting}
			font="/fonts/Vazirmatn-Regular.ttf"
			fontSize={0.44}
			anchorX="center"
			anchorY="middle"
			position={[0, 0.5, 0]}
			color="#f59e0b"
		/>
		<Text
			text={samples.persianLetters}
			font="/fonts/Vazirmatn-Regular.ttf"
			fontSize={0.44}
			anchorX="center"
			anchorY="middle"
			position={[0, 0, 0]}
			color="#f59e0b"
		/>
		<Text
			text={samples.diacritics}
			font="/fonts/Vazirmatn-Regular.ttf"
			fontSize={0.44}
			anchorX="center"
			anchorY="middle"
			position={[0, -0.5, 0]}
			color="#f59e0b"
		/>
	</T.Group>
{/if}
