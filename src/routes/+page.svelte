<script lang="ts">
	import { browser } from '$app/env';
	import { i18n } from '#lib/ui/i18n.svelte.ts';
	import { getAppRegistry, createDemoDocument } from '#lib/modules/core/index.ts';
	import { createSceneRuntime, createGeometryDiagnosticsCache, createGeometryBuildCache, type SceneRuntime } from '#lib/core/scene/runtime.ts';
	import { compileScene } from '#lib/core/scene/compile.ts';
	import { serializeDocument } from '#lib/core/ir/serialize.ts';
	import { loadDocument } from '#lib/core/scene/load.ts';
	import { loadBrowserFonts } from '#lib/core/text/fonts/loaders/browser.ts';
	import { formatNumber } from '#lib/core/i18n/format.ts';
	import type { SceneDocument } from '#lib/core/ir/types.ts';
	import type { FrameState } from '#lib/core/scene/frame.ts';
	import type { FontProvider } from '#lib/core/text/types.ts';
	import SceneView from '#lib/render/threlte/SceneView.svelte';
	import AiPanel from '#lib/ui/AiPanel.svelte';
	import SceneTree from '#lib/ui/SceneTree.svelte';
	import DiagnosticsList from '#lib/ui/DiagnosticsList.svelte';
	import LanguageSwitch from '#lib/ui/LanguageSwitch.svelte';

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
	let stats = $state<Pick<FrameState['stats'], 'items' | 'glyphs' | 'instances' | 'missingGlyphs'> | null>(null);
	let loadError = $state('');
	let sceneView: ReturnType<typeof SceneView> | undefined = $state();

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

	// Wall-clock playback maps time to scene time; paused/seeked renders one frame.
	$effect(() => {
		if (!playing || !runtime) return;
		const total = runtime.duration;
		let current = time;
		let last = performance.now();
		let frame = 0;
		const tick = (now: number) => {
			const delta = Math.min(0.1, (now - last) / 1000);
			last = now;
			current += delta;
			if (current >= total) {
				time = total;
				playing = false;
				return;
			}
			time = current;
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

	function onAiDocument(next: SceneDocument): void {
		playing = false;
		time = 0;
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
				<SceneView
					bind:this={sceneView}
					{runtime}
					{fonts}
					{time}
					contentLocale={i18n.contentLocale}
					{registry}
					{geometryBuildCache}
					{width}
					{height}
					onstats={onStats}
				/>
				<div class="controls" dir="ltr">
					<button type="button" onclick={togglePlay}>
						{playing ? i18n.t('studio.pause') : i18n.t('studio.play')}
					</button>
					<button type="button" onclick={restart}>{i18n.t('studio.restart')}</button>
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
			<section class="panel">
				<h2>{i18n.t('studio.diagnostics')}</h2>
				<DiagnosticsList issues={issues} locale={i18n.locale} />
			</section>
			<section class="panel">
				<AiPanel {doc} {registry} {fonts} contentLocale={i18n.contentLocale} ondocument={onAiDocument} />
			</section>
		</aside>
	</main>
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
