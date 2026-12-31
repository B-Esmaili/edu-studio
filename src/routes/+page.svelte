<script lang="ts">
	import { browser } from '$app/env';
	import { i18n } from '#lib/ui/i18n.svelte.ts';
	import { createDemoDocument } from '#lib/modules/core/index.ts';
	import { findExampleDocument, getAppRegistry } from '#lib/modules/index.ts';
	import { createSceneRuntime, createGeometryDiagnosticsCache, createGeometryBuildCache, type SceneRuntime } from '#lib/core/scene/runtime.ts';
	import { compileScene } from '#lib/core/scene/compile.ts';
	import { serializeDocument } from '#lib/core/ir/serialize.ts';
	import { loadDocument } from '#lib/core/scene/load.ts';
	import { loadBrowserFonts } from '#lib/core/text/fonts/loaders/browser.ts';
	import {
		advancePlayback,
		createPlaybackState,
		type PlaybackLoopMode
	} from '#lib/core/animation/playback.ts';
	import { untrack } from 'svelte';
	import { formatNumber } from '#lib/core/i18n/format.ts';
	import type { InteractionSpec, SceneDocument } from '#lib/core/ir/types.ts';
	import { resolveLocalizedText } from '#lib/core/scene/normalize.ts';
	import {
		applyInteractionActions,
		createInteractionSession,
		findPointerInteraction,
		pointerControlFor,
		pointerInteractions,
		pointerTargetIds,
		sessionParameters,
		setSessionParameter,
		type InteractionSessionState
	} from '#lib/core/scene/interactions.ts';
	import {
		dragPlaneDelta,
		rayPlaneIntersection,
		scalarDragDelta,
		type DragPlane
	} from '#lib/core/scene/picking.ts';
	import { dragParameterValue } from '#lib/core/scene/parameters.ts';
	import type { FrameState } from '#lib/core/scene/frame.ts';
	import type { FontProvider } from '#lib/core/text/types.ts';
	import SceneView from '#lib/render/threlte/SceneView.svelte';
	import AiPanel from '#lib/ui/AiPanel.svelte';
	import SceneTree from '#lib/ui/SceneTree.svelte';
	import DiagnosticsList from '#lib/ui/DiagnosticsList.svelte';
	import LanguageSwitch from '#lib/ui/LanguageSwitch.svelte';
	import ControlsPanel from '#lib/ui/ControlsPanel.svelte';
	import ExportDialog from '#lib/ui/ExportDialog.svelte';

	const registry = getAppRegistry();
	// Reuse geometry diagnostics across studio updates when specs and definitions do not change.
	const geometryDiagnosticsCache = createGeometryDiagnosticsCache();
	// Share neutral geometry builds between diagnostics and the render binder.
	const geometryBuildCache = createGeometryBuildCache();

	let doc = $state.raw<SceneDocument>(createDemoDocument());
	let fonts = $state.raw<FontProvider | null>(null);
	let fontError = $state('');
	let time = $state(0);
	let playing = $state(false);
	let speed = $state(1);
	let direction = $state<1 | -1>(1);
	let loopMode = $state<PlaybackLoopMode>('none');
	let stats = $state<Pick<FrameState['stats'], 'items' | 'glyphs' | 'instances' | 'missingGlyphs'> | null>(null);
	let loadError = $state('');
	let sceneView: ReturnType<typeof SceneView> | undefined = $state();
	let exampleId = $state('');
	let exportOpen = $state(false);
	const exampleGroups: Array<{ module: string; items: Array<{ id: string; title: string }> }> = [];
	for (const example of registry.listExamples()) {
		let group = exampleGroups.find((item) => item.module === example.module);
		if (!group) {
			group = { module: example.module, items: [] };
			exampleGroups.push(group);
		}
		group.items.push({ id: example.id, title: example.title });
	}
	// Viewer-only interaction state: never written to the document (INTERACT-001/003).
	let session = $state.raw<InteractionSessionState>(createInteractionSession());
	let hoverId = $state<string | null>(null);
	let dragging = $state(false);

	const width = $derived(doc.settings.width ?? 1280);
	const height = $derived(doc.settings.height ?? 720);

	// Load fonts (FontFace + HarfBuzz bytes) once in the browser.
	$effect(() => {
		if (!browser) return;
		let cancelled = false;
		loadBrowserFonts()
			.then((provider) => {
				if (!cancelled) fonts = provider;
			})
			.catch((error: unknown) => {
				if (!cancelled) fontError = error instanceof Error ? error.message : String(error);
			});
		return () => {
			cancelled = true;
		};
	});

	const compiled = $derived.by(() => compileScene(doc, { registry }));

	const runtime = $derived.by<SceneRuntime | null>(() => {
		if (!fonts) return null;
		try {
			return createSceneRuntime(doc, { registry, fonts, geometryDiagnosticsCache, geometryBuildCache });
		} catch {
			return null;
		}
	});

	// Text diagnostics need the fonts: missing glyphs and overflow come from the shaper.
	const textIssues = $derived.by(() =>
		runtime ? runtime.textDiagnostics(0, undefined, { contentLocale: i18n.contentLocale }) : []
	);
	const geometryIssues = $derived.by(() => (runtime ? runtime.geometryDiagnostics(0) : []));
	const issues = $derived([...compiled.issues, ...textIssues, ...geometryIssues]);
	const duration = $derived(runtime?.duration ?? 0);
	const parameterValues = $derived(sessionParameters(doc, session));
	const hiddenNodes = $derived(session.hiddenNodes);
	const pointerTargets = $derived(pointerTargetIds(doc));
	const pointerEntries = $derived(pointerInteractions(doc));
	const hoverControl = $derived(hoverId !== null ? pointerControlFor(doc, hoverId) : null);
	// Any hovered pointer target is highlighted, so drag and click targets look interactive.
	const highlightNodes = $derived(hoverId !== null ? [hoverId] : []);
	const sceneHostClass = $derived.by(() => {
		const classes = ['scene-host'];
		if (hoverId !== null) classes.push('interactive');
		if (hoverControl === 'drag') classes.push('can-drag');
		if (dragging) classes.push('dragging');
		return classes.join(' ');
	});

	function interactionLabel(interaction: InteractionSpec): string {
		let label = interaction.label;
		if (!label && interaction.parameter) {
			const control = doc.interactions.find(
				(item) =>
					item.parameter === interaction.parameter &&
					item.control !== 'drag' &&
					item.control !== 'click' &&
					item.control !== 'hover' &&
					item.label !== undefined
			);
			const parameter = doc.parameters.find((item) => item.id === interaction.parameter);
			label = control?.label ?? parameter?.label;
		}
		if (!label) return '';
		return resolveLocalizedText(label, i18n.contentLocale, i18n.locale).text.trim();
	}

	// Discoverability hint: says what the canvas targets do, and updates on hover.
	const pointerHint = $derived.by(() => {
		const entries = pointerEntries;
		if (entries.length === 0) return '';
		if (hoverId !== null) {
			const hovered = entries.find(
				(item) => item.target === hoverId && item.control === hoverControl
			);
			if (hovered) {
				const label = interactionLabel(hovered);
				if (hovered.control === 'drag') {
					return label
						? i18n.t('studio.hintDragTarget', { label })
						: i18n.t('studio.hintDrag');
				}
				if (hovered.control === 'click') {
					return label
						? i18n.t('studio.hintClickTarget', { label })
						: i18n.t('studio.hintClick');
				}
				return label ? i18n.t('studio.hintHoverTarget', { label }) : i18n.t('studio.hintHover');
			}
		}
		const drag = entries.some((item) => item.control === 'drag');
		const click = entries.some((item) => item.control === 'click');
		const hover = entries.some((item) => item.control === 'hover');
		if (drag && click) return i18n.t('studio.hintDragClick');
		if (drag) return i18n.t('studio.hintDrag');
		if (click) return i18n.t('studio.hintClick');
		if (hover) return i18n.t('studio.hintHover');
		return i18n.t('studio.hintPointer');
	});

	// Wall-clock playback maps time to scene time through the pure playback
	// controller (ANIM-007); paused/seeked renders one frame.
	$effect(() => {
		if (!playing || !runtime) return;
		const initialSpeed = speed;
		const initialLoop = loopMode;
		let state = createPlaybackState({
			duration: runtime.duration,
			time: untrack(() => time),
			playing: true,
			speed: initialSpeed,
			direction: untrack(() => direction),
			loop: initialLoop
		});
		let last = performance.now();
		let frame = 0;
		const tick = (now: number) => {
			const delta = Math.min(0.1, (now - last) / 1000);
			last = now;
			state = advancePlayback(state, delta);
			time = state.time;
			direction = state.direction;
			if (!state.playing) {
				playing = false;
				return;
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	});

	function togglePlay(): void {
		if (!runtime) return;
		if (!playing && time >= duration) time = 0;
		playing = !playing;
	}

	function restart(): void {
		playing = false;
		time = 0;
		sceneView?.renderAt(0);
	}

	function seek(value: number): void {
		playing = false;
		time = value;
	}

	function onStats(next: FrameState['stats']): void {
		stats = next;
	}

	function resetSession(): void {
		session = createInteractionSession();
		hoverId = null;
		dragging = false;
		drag = null;
		pointerDown = null;
	}

	function runActions(actions: Parameters<typeof applyInteractionActions>[2]): void {
		const result = applyInteractionActions(doc, session, actions, { time, duration });
		if (result.state !== session) session = result.state;
		for (const effect of result.effects) {
			if (effect.kind === 'play') {
				if (time >= duration) time = 0;
				playing = true;
			} else if (effect.kind === 'pause') {
				playing = false;
			} else if (effect.kind === 'seek') {
				playing = false;
				time = effect.time ?? 0;
			} else if (effect.kind === 'resetSimulation') {
				runtime?.resetSimulations(effect.sim);
			}
		}
		if (result.effects.length > 0) sceneView?.renderAt(time);
	}

	function onControlChange(parameterId: string, value: unknown): void {
		session = setSessionParameter(doc, session, parameterId, value);
	}

	function onControlAction(interaction: { actions?: Parameters<typeof applyInteractionActions>[2] }): void {
		runActions(interaction.actions);
	}

	interface DragState {
		pointerId: number;
		nodeId: string;
		parameterId: string;
		plane: DragPlane;
		planePoint: [number, number, number];
		startPoint: [number, number, number];
		startValue: unknown;
	}
	let drag: DragState | null = null;
	let pointerDown: { x: number; y: number; nodeId: string | null; moved: boolean } | null = null;

	function onScenePointerDown(event: PointerEvent): void {
		if (event.button !== 0 || !sceneView || pointerTargets.length === 0) return;
		const nodeId = sceneView.pickNode(event.clientX, event.clientY, pointerTargets);
		pointerDown = { x: event.clientX, y: event.clientY, nodeId, moved: false };
		hoverId = nodeId;
		if (!nodeId) return;
		const interaction = findPointerInteraction(doc, nodeId, ['drag']);
		if (!interaction?.parameter) return;
		const def = doc.parameters.find((parameter) => parameter.id === interaction.parameter);
		if (!def || (def.type !== 'number' && def.type !== 'vec3')) return;
		const plane: DragPlane = interaction.plane ?? 'xz';
		const ray = sceneView.ray(event.clientX, event.clientY);
		if (!ray) return;
		// The drag plane passes through the picked target, not the world origin.
		const targetItem = sceneView.getState()?.items.find((item) => item.nodeId === nodeId && item.visible);
		const planePoint: [number, number, number] = targetItem
			? [targetItem.world[12]!, targetItem.world[13]!, targetItem.world[14]!]
			: [0, 0, 0];
		const hit = rayPlaneIntersection(ray.origin, ray.direction, plane, planePoint);
		if (!hit) return;
		drag = {
			pointerId: event.pointerId,
			nodeId,
			parameterId: interaction.parameter,
			plane,
			planePoint,
			startPoint: hit,
			startValue: parameterValues[interaction.parameter]
		};
		dragging = true;
		try {
			event.currentTarget instanceof HTMLElement && event.currentTarget.setPointerCapture(event.pointerId);
		} catch {
			// Pointer capture is optional (synthetic events may not have an active pointer).
		}
		event.preventDefault();
	}

	function onScenePointerMove(event: PointerEvent): void {
		if (pointerDown && (Math.abs(event.clientX - pointerDown.x) > 4 || Math.abs(event.clientY - pointerDown.y) > 4)) {
			pointerDown.moved = true;
		}
		if (drag && event.pointerId === drag.pointerId && sceneView) {
			const ray = sceneView.ray(event.clientX, event.clientY);
			if (!ray) return;
			const hit = rayPlaneIntersection(ray.origin, ray.direction, drag.plane, drag.planePoint);
			if (!hit) return;
			const def = doc.parameters.find((parameter) => parameter.id === drag!.parameterId);
			if (!def) return;
			// Apply the total delta from the drag start so step snapping accumulates.
			const total = dragPlaneDelta(drag.startPoint, hit);
			const mapped = def.type === 'number' ? scalarDragDelta(drag.plane, total) : total;
			session = setSessionParameter(doc, session, drag.parameterId, dragParameterValue(def, drag.startValue, mapped));
			return;
		}
		if (!sceneView || pointerTargets.length === 0) return;
		const nodeId = sceneView.pickNode(event.clientX, event.clientY, pointerTargets);
		if (nodeId === hoverId) return;
		hoverId = nodeId;
		if (nodeId) {
			const hover = findPointerInteraction(doc, nodeId, ['hover']);
			if (hover) runActions(hover.actions);
		}
	}

	function onScenePointerUp(event: PointerEvent): void {
		if (drag && event.pointerId === drag.pointerId) {
			drag = null;
			dragging = false;
			pointerDown = null;
			return;
		}
		const down = pointerDown;
		pointerDown = null;
		if (!down || down.moved || !down.nodeId || !sceneView) return;
		const nodeId = sceneView.pickNode(event.clientX, event.clientY, pointerTargets);
		if (nodeId !== down.nodeId) return;
		const click = findPointerInteraction(doc, nodeId, ['click']);
		if (click) runActions(click.actions);
	}

	function onScenePointerLeave(): void {
		if (!drag) hoverId = null;
		if (!drag) pointerDown = null;
	}

	function onScenePointerCancel(): void {
		drag = null;
		dragging = false;
		pointerDown = null;
		hoverId = null;
	}

	function saveJson(): void {
		if (!browser) return;
		const text = serializeDocument(doc);
		const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = 'scene.eduscene.json';
		link.click();
		URL.revokeObjectURL(url);
	}

	async function loadJson(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		loadError = '';
		try {
			const parsed: unknown = JSON.parse(await file.text());
			const result = loadDocument(parsed, { registry: registry as never });
			if (result.ok && result.document) {
				playing = false;
				time = 0;
				exampleId = '';
				resetSession();
				doc = result.document;
			} else {
				loadError = result.issues
					.slice(0, 3)
					.map((issue) => issue.hint ?? issue.code)
					.join(' · ');
			}
		} catch (error) {
			loadError = error instanceof Error ? error.message : String(error);
		}
	}

	function openExample(id: string): void {
		exampleId = id;
		if (!id) return;
		loadError = '';
		const source = findExampleDocument(id);
		if (!source) return;
		const result = loadDocument(source, { registry: registry as never });
		if (result.ok && result.document) {
			playing = false;
			time = 0;
			resetSession();
			doc = result.document;
		} else {
			loadError = result.issues
				.slice(0, 3)
				.map((issue) => issue.hint ?? issue.code)
				.join(' · ');
		}
	}

	function onAiDocument(next: SceneDocument): void {
		playing = false;
		time = 0;
		exampleId = '';
		resetSession();
		doc = next;
	}

	const timeLabel = $derived(
		i18n.t('studio.time', { time: formatNumber(time, i18n.locale, { maximumFractionDigits: 2 }) })
	);
</script>

<div class="studio" dir={i18n.dir}>
	<header>
		<h1>{i18n.t('app.title')}</h1>
		<LanguageSwitch />
		<div class="actions">
			<label class="example-picker">
				{i18n.t('studio.examples')}
				<select
					value={exampleId}
					aria-label={i18n.t('studio.examples')}
					onchange={(event) => openExample(event.currentTarget.value)}
				>
					<option value="">{i18n.t('studio.chooseExample')}</option>
					{#each exampleGroups as group (group.module)}
						<optgroup label={group.module}>
							{#each group.items as example (example.id)}
								<option value={example.id}>{example.title}</option>
							{/each}
						</optgroup>
					{/each}
				</select>
			</label>
			<button type="button" onclick={() => (exportOpen = true)}>{i18n.t('export.button')}</button>
			<button type="button" onclick={saveJson}>{i18n.t('studio.save')}</button>
			<label class="file-button">
				{i18n.t('studio.load')}
				<input type="file" accept=".json,application/json" onchange={loadJson} />
			</label>
		</div>
	</header>

	{#if fontError}
		<p class="error" role="alert">{i18n.t('app.fontError', { detail: fontError })}</p>
	{/if}
	{#if loadError}
		<p class="error" role="alert">{i18n.t('studio.loadError', { detail: loadError })}</p>
	{/if}

	{#if !fonts && !fontError}
		<p class="loading">{i18n.t('app.loadingFonts')}</p>
	{/if}

	<main>
		<section class="stage">
			{#if runtime && fonts}
				<div
					class={sceneHostClass}
					role="application"
					aria-label={i18n.t('studio.previewAlt')}
					aria-describedby={pointerHint ? 'pointer-hint' : undefined}
					onpointerdown={onScenePointerDown}
					onpointermove={onScenePointerMove}
					onpointerup={onScenePointerUp}
					onpointerleave={onScenePointerLeave}
					onpointercancel={onScenePointerCancel}
				>
					<SceneView
						bind:this={sceneView}
						{runtime}
						{fonts}
						{time}
						contentLocale={i18n.contentLocale}
						params={parameterValues}
						hidden={hiddenNodes}
						highlight={highlightNodes}
						{registry}
						{geometryBuildCache}
						{width}
						{height}
						onstats={onStats}
					/>
				</div>
				{#if pointerHint}
					<p class="pointer-hint" id="pointer-hint">{pointerHint}</p>
				{/if}
				<div class="controls" dir="ltr">
					<button type="button" onclick={togglePlay}>
						{playing ? i18n.t('studio.pause') : i18n.t('studio.play')}
					</button>
					<button type="button" onclick={restart}>{i18n.t('studio.restart')}</button>
					<label class="speed">
						{i18n.t('studio.speed')}
						<select
							value={speed}
							onchange={(event) => (speed = Number(event.currentTarget.value))}
						>
							{#each [0.5, 1, 2] as option (option)}
								<option value={option}>{formatNumber(option, i18n.locale)}×</option>
							{/each}
						</select>
					</label>
					<button
						type="button"
						onclick={() =>
							(loopMode = loopMode === 'none' ? 'loop' : loopMode === 'loop' ? 'reverse' : 'none')}
					>
						{loopMode === 'none'
							? i18n.t('studio.loopNone')
							: loopMode === 'loop'
								? i18n.t('studio.loop')
								: i18n.t('studio.loopReverse')}
					</button>
					<button type="button" onclick={() => (direction = direction === 1 ? -1 : 1)}>
						{direction === 1 ? i18n.t('studio.reverse') : i18n.t('studio.forward')}
					</button>
					<input
						type="range"
						min="0"
						max={Math.max(duration, 0.001)}
						step="0.01"
						value={time}
						oninput={(event) => seek(Number(event.currentTarget.value))}
						aria-label={i18n.t('studio.time', { time: '' })}
					/>
					<span class="time">{timeLabel}</span>
					<span class="revision">{i18n.t('studio.revision', { revision: formatNumber(doc.revision, i18n.locale) })}</span>
				</div>
				{#if stats && stats.missingGlyphs > 0}
					<p class="warning">
						{i18n.t('studio.missingGlyphs', { count: formatNumber(stats.missingGlyphs, i18n.locale) })}
					</p>
				{/if}
			{:else if fonts}
				<p class="error" role="alert">{i18n.t('studio.compileFailed')}</p>
			{/if}
			{#if issues.some((issue) => issue.severity === 'error')}
				<DiagnosticsList issues={issues} locale={i18n.locale} />
			{/if}
		</section>

		<aside>
			<section class="panel">
				<h2>{i18n.t('studio.sceneTree')}</h2>
				{#if doc.nodes.length > 0}
					<SceneTree nodes={doc.nodes} />
				{:else}
					<p class="muted">{i18n.t('studio.noScene')}</p>
				{/if}
			</section>
			<ControlsPanel
				document={doc}
				contentLocale={i18n.contentLocale}
				values={parameterValues}
				onchange={onControlChange}
				onaction={onControlAction}
			/>
			<section class="panel">
				<h2>{i18n.t('studio.diagnostics')}</h2>
				<DiagnosticsList issues={issues} locale={i18n.locale} />
			</section>
			<section class="panel">
				<AiPanel {doc} {registry} {fonts} contentLocale={i18n.contentLocale} ondocument={onAiDocument} />
			</section>
		</aside>
	</main>
	<ExportDialog
		open={exportOpen}
		runtime={runtime}
		{fonts}
		{registry}
		contentLocale={i18n.contentLocale}
		params={parameterValues}
		hidden={hiddenNodes}
		onclose={() => (exportOpen = false)}
	/>
</div>

<style>
	.studio {
		max-inline-size: 1500px;
		margin-inline: auto;
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem 1.25rem;
	}

	h1 {
		font-size: 1.2rem;
		margin: 0;
	}

	h2 {
		font-size: 0.9rem;
		margin: 0 0 0.4rem;
		color: #cbd5e1;
	}

	.actions {
		display: flex;
		gap: 0.5rem;
		margin-inline-start: auto;
		flex-wrap: wrap;
	}

	button,
	.file-button {
		font: inherit;
		font-size: 0.85rem;
		padding: 0.35rem 0.8rem;
		border-radius: 0.375rem;
		border: 1px solid #475569;
		background: #1e293b;
		color: #e2e8f0;
		cursor: pointer;
	}

	.file-button input {
		display: none;
	}

	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(280px, 360px);
		gap: 1rem;
		align-items: start;
	}

	@media (max-width: 900px) {
		main {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.stage {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		min-inline-size: 0;
	}

	.scene-host {
		min-inline-size: 0;
	}

	.scene-host.interactive {
		cursor: pointer;
		touch-action: none;
	}

	.scene-host.can-drag {
		cursor: grab;
	}

	.scene-host.dragging {
		cursor: grabbing;
	}

	.pointer-hint {
		margin: 0;
		font-size: 0.8rem;
		color: #cbd5e1;
	}

	.controls {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}

	.controls input[type='range'] {
		flex: 1;
		min-inline-size: 120px;
	}

	.speed,
	.example-picker {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.8rem;
		color: #cbd5e1;
	}

	.speed select,
	.example-picker select {
		font: inherit;
		padding: 0.2rem 0.35rem;
		border-radius: 0.375rem;
		border: 1px solid #475569;
		background: #1e293b;
		color: #e2e8f0;
		max-inline-size: 15rem;
	}

	.time,
	.revision {
		font-size: 0.8rem;
		color: #cbd5e1;
	}

	aside {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.panel {
		border: 1px solid #1e293b;
		background: #111827;
		border-radius: 0.5rem;
		padding: 0.75rem;
	}

	.error {
		color: #fca5a5;
		background: #450a0a;
		border: 1px solid #7f1d1d;
		padding: 0.5rem 0.75rem;
		border-radius: 0.375rem;
		margin: 0;
	}

	.warning {
		color: #fde68a;
		margin: 0;
		font-size: 0.85rem;
	}

	.loading,
	.muted {
		color: #94a3b8;
		margin: 0;
		font-size: 0.85rem;
	}
</style>
