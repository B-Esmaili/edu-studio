<script lang="ts">
	import { T, useTask } from '@threlte/core';
	import { OrbitControls, interactivity, useCursor } from '@threlte/extras';

	interactivity();

	const { onPointerEnter, onPointerLeave } = useCursor();

	const baseColor = '#3b82f6';
	const hoverColor = '#f59e0b';
	const activeColor = '#22c55e';

	let rotation = $state(0);
	let hovering = $state(false);
	let active = $state(false);

	const color = $derived(active ? activeColor : hovering ? hoverColor : baseColor);

	useTask((delta) => {
		rotation += delta * 0.6;
	});

	function handlePointerEnter() {
		hovering = true;
		onPointerEnter();
	}

	function handlePointerLeave() {
		hovering = false;
		onPointerLeave();
	}

	function handleClick() {
		active = !active;
	}
</script>

<T.PerspectiveCamera makeDefault position={[6, 5, 8]} fov={45}>
	<OrbitControls target={[0, 0.75, 0]} minDistance={2} maxDistance={25} enableDamping />
</T.PerspectiveCamera>

<T.AmbientLight intensity={0.5} />
<T.DirectionalLight position={[5, 10, 7]} intensity={2.5} castShadow />

<T.Mesh rotation.x={-Math.PI / 2} receiveShadow>
	<T.PlaneGeometry args={[40, 40]} />
	<T.MeshStandardMaterial color="#1e293b" roughness={1} metalness={0} />
</T.Mesh>

<T.Mesh
	position.y={0.75}
	rotation.y={rotation}
	scale={hovering ? 1.1 : 1}
	castShadow
	onclick={handleClick}
	onpointerenter={handlePointerEnter}
	onpointerleave={handlePointerLeave}
>
	<T.BoxGeometry args={[1.5, 1.5, 1.5]} />
	<T.MeshStandardMaterial color={color} roughness={0.35} metalness={0.1} />
</T.Mesh>
