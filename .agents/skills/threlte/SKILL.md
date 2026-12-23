---
name: threlte
description: Build and edit 3D scenes in this project with Svelte 5 runes and Threlte (Canvas, T, useTask, GLTF loading, interactivity, disposal, SSR, performance). Use before adding or changing anything Three.js or Threlte related.
---

# Threlte in this project

Sources checked: https://threlte.xyz/docs (learn + reference pages) and the installed type definitions in `node_modules/@threlte/*`.

## Installed versions

- `svelte` 5.63.0 (runes only)
- `@threlte/core` 8.7.0
- `@threlte/extras` 9.25.1
- `three` 0.188.0
- `@types/three` 0.188.0 (dev)
- `vite` 8.4.5, `@sveltejs/kit` 3.7.0 (from the lockfile)

## Svelte 5 rules

- Use `$state`, `$derived`, `$effect`, `$props` and snippet syntax.
- Use event attributes such as `onclick={...}` on `<T>` components. Do not use `on:click`.
- Do not use `export let`, `$:` or `<slot>`.

## `<Canvas>` and `<T>`

- `<Canvas>` is the root of a Threlte scene. It creates the renderer, a default camera and the runtime context. Hooks and components that use that context must be **child components of `<Canvas>`**.
- The `<canvas>` element fills 100% of the width and height of its parent. Set the size on the parent element.
- `<Canvas>` props (all optional): `autoRender` (default `true`), `colorManagementEnabled` (default `true`), `colorSpace` (default `'srgb'`), `createRenderer(canvas)`, `dpr` (number or `[min, max]`, default `window.devicePixelRatio`), `renderMode` (`'on-demand'` default, `'always'`, `'manual'`), `shadows` (boolean or shadow map type; Threlte 8.7.0 defaults to `PCFSoftShadowMap`, which Three.js 0.188 deprecates, so this project passes `PCFShadowMap` from `three`), `toneMapping` (default `AgXToneMapping`).
- `<T>` is a generic wrapper for any Three.js class: `<T.Mesh>`, `<T.BoxGeometry>`, `<T.MeshStandardMaterial>`, `<T.PerspectiveCamera>`, `<T.DirectionalLight>`, `<T.AmbientLight>`, `<T.PlaneGeometry>`, `<T.Group>`.
- `args` holds constructor arguments: `<T.BoxGeometry args={[1, 2, 1]} />`. Changing `args` rebuilds the object.
- Geometry and materials attach automatically to `geometry` and `material`. Use `attach="..."` for other properties.
- Auto props map to Three.js properties: `<T.MeshStandardMaterial color="hotpink" />` calls `material.color.set(...)`.
- Pierced props set nested values directly and are cheap: `position.y={1}`, `rotation.y={rotation}`, `scale.x={2}`.
- Keep a prop's value type constant for the lifetime of the component. Do not change a prop from a number to an array.
- `makeDefault` on a camera makes it the default render camera. Threlte updates the camera aspect ratio on canvas resize unless `manual` is set.
- `ref` is bindable: `<T.Mesh bind:ref={mesh}>` gives the Three.js instance.
- `oncreate={(ref) => { ... }}` runs when the object is created. It can return a cleanup function.
- Wrap an existing Three.js object with `<T is={object} />`. Set `dispose={false}` on it when the object is shared or owned elsewhere.
- Raw Three.js classes work inside `<T>` (for example `new THREE.Mesh()`); plain Three.js APIs are documented at https://threejs.org/docs/llms.txt.

Example camera and object:

```svelte
<script lang="ts">
	import { T } from '@threlte/core';
</script>

<T.PerspectiveCamera makeDefault position={[6, 5, 8]} fov={45} />
<T.DirectionalLight position={[5, 10, 7]} castShadow />
<T.Mesh castShadow position.y={0.75}>
	<T.BoxGeometry args={[1.5, 1.5, 1.5]} />
	<T.MeshStandardMaterial color="#3b82f6" />
</T.Mesh>
```

## `useTask`

- `useTask(fn, options?)` runs `fn(delta)` on every frame. `delta` is the time since the last frame in seconds; multiply by it for frame-rate-independent motion.
- Call it inside a component below `<Canvas>` (it needs the Threlte context).
- The task automatically invalidates the frame, so the scene re-renders in `'on-demand'` mode.
- Options: `autoInvalidate` (default `true`), `after` / `before` (task or key dependencies), `stage`, `running: () => boolean` to start and stop it from a rune.
- Keyed form: `useTask('name', fn, options?)`. It returns `{ task, started }` (`started` is a store; `start` and `stop` are deprecated in favour of `running`).
- With `autoInvalidate: false`, call `invalidate()` from `useThrelte()` yourself.

```svelte
<script lang="ts">
	import { useTask } from '@threlte/core';

	let rotation = $state(0);
	useTask((delta) => {
		rotation += delta;
	});
</script>
```

## Interactivity (pointer events)

- Call the `interactivity()` plugin from `@threlte/extras` inside a component below `<Canvas>` (for example in `Scene.svelte`) before using pointer handlers.
- Supported handlers on `<T>`: `onclick`, `oncontextmenu`, `ondblclick`, `onwheel`, `onpointerup`, `onpointerdown`, `onpointerover`, `onpointerout`, `onpointerenter`, `onpointerleave`, `onpointermove`, `onpointermissed`.
- The event is an `IntersectionEvent`: `object`, `distance`, `point`, `face`, `eventObject`, `intersections`, `camera`, `delta`, `nativeEvent`, `pointer`, `ray`, `stopPropagation`, `stopImmediatePropagation`, `stopped`.
- Events go to the nearest object first and bubble up. Call `e.stopPropagation()` to block events for objects behind.
- `useCursor()` returns `{ onPointerEnter, onPointerLeave, hovering }` and changes the cursor to `pointer` while hovering.
- Props are typed through `src/app.d.ts`: `Threlte.UserProps extends InteractivityProps`. Keep that declaration.
- If the canvas is the main interaction surface, set `touch-action: none` on a wrapper element so touch drags keep firing pointer events.

```svelte
<script lang="ts">
	import { T } from '@threlte/core';
	import { interactivity } from '@threlte/extras';

	interactivity();
</script>

<T.Mesh onclick={() => console.log('clicked')} onpointerenter={() => console.log('enter')}>
	<T.BoxGeometry />
	<T.MeshStandardMaterial />
</T.Mesh>
```

## Loading GLTF models

Put files in `static/models/` and reference them as `/models/name.glb`.

`<GLTF>` component (from `@threlte/extras`):

```svelte
<script lang="ts">
	import { GLTF } from '@threlte/extras';
</script>

<GLTF url="/models/robot.glb" position={{ y: 0 }} scale={1} />
```

- `url` is required and reactive; a new URL swaps the model when loading finishes.
- Props: `dracoLoader`, `meshoptDecoder`, `ktx2Loader`, `onload(gltf)`, `onunload()`, `onerror(error)`.
- Bindable/read-only values: `gltf`, `scene`, `animations`, `asset`, `cameras`, `scenes`, `userData`, `parser`, `materials`, `nodes`.
- It extends `<T.Group>`, so position, scale, rotation and events work.

`useGltf` hook (from `@threlte/extras`):

```svelte
<script lang="ts">
	import { T } from '@threlte/core';
	import { useGltf } from '@threlte/extras';
</script>

{#await useGltf('/models/robot.glb') then gltf}
	<T is={gltf.scene} />
{/await}
```

- `useGltf(url, options?)` returns an async store. Await it, or use `$gltf` when its value is a promise.
- It accepts `{ dracoLoader, meshoptDecoder, ktx2Loader }`.
- `useGltf` and `useLoader` cache by URL and need the `<Canvas>` context, so call them in a component below `<Canvas>`.
- `useGltfAnimations` is available for animation clips.
- Core alternative: `const gltf = useLoader(GLTFLoader).load('/models/robot.glb')` with `GLTFLoader` from `three/examples/jsm/loaders/GLTFLoader.js`, then `<T is={$gltf.scene} />`.
- If a model is invisible, check lights, scale, camera direction and that the file opens in a glTF viewer.
- For reusable models with per-part control, `npx @threlte/gltf` generates a Svelte component (requires `@threlte/extras`).

## Disposal

- Threlte automatically calls `dispose()` on unmounted objects that are referenced by a `<T>` component and not used anywhere else in the scene.
- `dispose={false}` turns off automatic disposal for the whole subtree. Use it on shared or externally owned objects, then dispose them yourself.
- Textures and assets loaded with `useTexture` / `useLoader` / `useGltf` are not tied to a `<T>` component and are not auto-disposed. Dispose them manually when you own them (`texture.dispose()`, `geometry.dispose()`, `material.dispose()`).
- Manual cleanup: return a function from `oncreate`; it runs on unmount.
- Disposing only frees GPU memory. Using the object again reallocates it; it does not throw.

## SSR pitfalls

- `vite.config.ts` sets `ssr: { noExternal: ['three'] }` for Threlte. Keep it. Add other Three.js-related packages (for example `postprocessing`) to the same list if SSR breaks with them.
- `<Canvas>` needs browser APIs. Keep it inside Svelte components; do not create renderers, cameras or controls in server-only modules, `+page.server.ts` or `+layout.server.ts`.
- Do not touch `window` or `document` at module top level. `interactivity()` with a `target` uses a DOM element, so call it inside the component.
- Threlte hooks (`useTask`, `useLoader`, `useGltf`, `useThrelte`) depend on the context from `<Canvas>`. Call them in a child component under `<Canvas>`, not in the route component that renders `<Canvas>` itself.
- Put the scene in its own component (`src/lib/components/Scene.svelte`) and render it inside `<Canvas>` in `src/routes/+page.svelte`.

## Performance

- The default render mode `'on-demand'` renders only when a frame is invalidated. Keep it; use `'always'` only when needed.
- `useTask` invalidates every frame by default. Use `autoInvalidate: false` plus `invalidate()` from `useThrelte()` when only some frames need a render.
- Clamp the pixel ratio on high-DPI screens: `<Canvas dpr={[1, 2]}>`.
- Prefer pierced primitive props (`position.x={x}`) over whole vector objects. Threlte skips unchanged primitives.
- Do not allocate vectors, geometries or materials inside `useTask`. Create them once outside the loop and reuse.
- Load a model once and reuse it; loaders cache by URL. For many copies of one mesh, use instancing (`<InstancedMesh>` from `@threlte/extras`).
- Enable `castShadow` / `receiveShadow` only on objects that need them.
- OrbitControls with `enableDamping` runs `controls.update()` each frame; that is expected for smooth damping.
- Use `<Canvas shadows={PCFShadowMap}>` with `<T.DirectionalLight castShadow>` and `castShadow` / `receiveShadow` on meshes to get shadows. Without the light and mesh flags, no shadow appears.
