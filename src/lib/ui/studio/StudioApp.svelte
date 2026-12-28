<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import type { Diagnostic } from '../../core/ir/diagnostics.ts';
	import type { SceneDocument } from '../../core/ir/types.ts';
	import { compileScene } from '../../core/scene/compile.ts';
	import { createRuntimeFromCompiled, type SceneRuntime } from '../../core/scene/runtime.ts';
	import { loadSceneDocument } from '../../core/scene/load.ts';
	import type { MessageKey } from '../../core/i18n/catalog.ts';
	import { createDefaultRegistry } from '../../modules/registry.ts';
	import type { FontProvider } from '../../core/text/index.ts';
	import { createLayoutCache } from '../../core/text/cache.ts';
	import { createHttpProvider } from '../../ai/providers/httpProvider.ts';
	import { createSceneViewPreview } from '../../ai/preview/sceneViewPreview.ts';
	import { runAiTurn, type AiToolLogEntry } from '../../ai/session.ts';
	import { ToolServer, type PreviewRenderer } from '../../ai/tools/toolServer.ts';
	import SceneView from '../../render/threlte/SceneView.svelte';
	import type { SceneViewApi } from '../../render/threlte/sceneViewApi.ts';
	import { t } from '../i18n.svelte.ts';
	import DebugShell from './DebugShell.svelte';
	import {
		downloadProjectFile,
		loadProjectFromDb,
		saveProjectToDb
	} from './persistence.ts';

	interface Props {
		fonts: FontProvider;
		initialDoc: SceneDocument;
		initialIssues: Diagnostic[];
	}

	let { fonts, initialDoc, initialIssues }: Props = $props();

	const registry = createDefaultRegistry();
	const layoutCache = createLayoutCache();

	function buildRuntime(nextDoc: SceneDocument): {
		runtime: SceneRuntime | null;
		issues: Diagnostic[];
	} {
		const result = compileScene(nextDoc, { fonts, registry, layoutCache });
		if (result.ok && result.compiled) {
			return { runtime: createRuntimeFromCompiled(result.compiled), issues: result.issues };
		}
		return { runtime: null, issues: result.issues };
	}

	const first = untrack(() => {
		const built = buildRuntime(initialDoc);
		return {
			doc: initialDoc,
			runtime: built.runtime,
			issues: built.issues.length > 0 ? built.issues : initialIssues
		};
	});

	let doc = $state.raw<SceneDocument>(first.doc);
	let runtime = $state.raw<SceneRuntime | null>(first.runtime);
	let issues = $state.raw<Diagnostic[]>(first.issues);
	let time = $state(0);
	let playing = $state(false);
	let selected = $state<string | null>(null);
	let status = $state('');
	let aiRunning = $state(false);
	let aiStatus = $state('');
	let aiReply = $state('');
	let aiToolLog = $state<AiToolLogEntry[]>([]);
	let aiPreviewUrl = $state<string | null>(null);
	let aiAbort: AbortController | null = null;
	let api: SceneViewApi | undefined;
	let rafId = 0;

	const duration = $derived(runtime?.duration ?? 0);

	function handleReady(next: SceneViewApi) {
		api = next;
		api.renderAt(time);
	}

	function seek(next: number) {
		const total = duration;
		const clamped = Math.min(Math.max(next, 0), total > 0 ? total : next < 0 ? 0 : next);
		time = clamped;
		api?.renderAt(clamped);
	}

	function stopPlayback() {
		if (rafId) cancelAnimationFrame(rafId);
		rafId = 0;
		playing = false;
	}

	function startPlayback() {
		const total = duration;
		if (total <= 0) return;
		if (time >= total) seek(0);
		playing = true;
		let current = time;
		let last = performance.now();
		const tick = (now: number) => {
			current += (now - last) / 1000;
			last = now;
			if (current >= total) current = current % total;
			time = current;
			api?.renderAt(current);
			rafId = requestAnimationFrame(tick);
		};
		rafId = requestAnimationFrame(tick);
	}

	function togglePlay() {
		if (playing) stopPlayback();
		else startPlayback();
	}

	onDestroy(() => {
		if (rafId) cancelAnimationFrame(rafId);
	});

	function applyLoadedText(text: string, successKey: MessageKey) {
		const loaded = loadSceneDocument(text, { registry });
		if (!loaded.ok || !loaded.document) {
			issues = loaded.issues;
			status = t('ui.loadFailed');
			return;
		}
		const built = buildRuntime(loaded.document);
		if (!built.runtime) {
			issues = built.issues;
			status = t('ui.loadFailed');
			return;
		}
		stopPlayback();
		doc = loaded.document;
		runtime = built.runtime;
		issues = built.issues;
		time = 0;
		selected = null;
		status = t(successKey);
		api?.renderAt(0);
	}

	async function openFile(file: File) {
		try {
			const text = await file.text();
			applyLoadedText(text, 'ui.loadedFile');
		} catch {
			status = t('ui.loadFailed');
		}
	}

	function saveFile() {
		downloadProjectFile(doc);
		status = t('ui.savedFile');
	}

	async function saveBrowser() {
		try {
			await saveProjectToDb(doc);
			status = t('ui.savedBrowser');
		} catch {
			status = t('ui.saveFailed');
		}
	}

	async function loadBrowser() {
		try {
			const text = await loadProjectFromDb();
			if (text === null) {
				status = t('ui.noSavedScene');
				return;
			}
			applyLoadedText(text, 'ui.loadedBrowser');
		} catch {
			status = t('ui.loadFailed');
		}
	}

	function cancelAssistant() {
		aiAbort?.abort();
	}

	async function runAssistant(prompt: string) {
		if (aiRunning || !api) return;
		const trimmed = prompt.trim();
		if (trimmed.length === 0) return;
		stopPlayback();
		aiRunning = true;
		aiReply = '';
		aiToolLog = [];
		aiPreviewUrl = null;
		aiStatus = t('ui.aiRunning');
		const controller = new AbortController();
		aiAbort = controller;
		const view = api;
		const preview: PreviewRenderer = {
			render(request) {
				return createSceneViewPreview(view).render(request);
			}
		};
		const server = new ToolServer({
			document: doc,
			registry,
			fonts,
			preview,
			onEvent(event) {
				if (event.type !== 'revision') return;
				const nextDoc = server.getDocument();
				const built = buildRuntime(nextDoc);
				if (!built.runtime) return;
				doc = nextDoc;
				runtime = built.runtime;
				issues = built.issues;
				view.renderAt(time);
			}
		});
		try {
			const result = await runAiTurn({
				provider: createHttpProvider(),
				tools: server,
				userMessage: trimmed,
				signal: controller.signal,
				onEvent(event) {
					if (event.type !== 'toolResult' || event.name !== 'render_preview' || !event.ok) {
						return;
					}
					const last = server.previewHistory.at(-1);
					if (last?.image.dataUrl) aiPreviewUrl = last.image.dataUrl;
				}
			});
			aiToolLog = result.toolLog;
			aiReply = result.text;
			if (result.ok) aiStatus = t('ui.aiDone');
			else if (result.stopped?.reason === 'cancelled') aiStatus = t('ui.aiCancelled');
			else if (result.stopped?.message.includes('status 503')) aiStatus = t('ui.aiNoProvider');
			else aiStatus = t('ui.aiStopped', { reason: result.stopped?.reason ?? 'error' });
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			aiStatus = detail.includes('status 503')
				? t('ui.aiNoProvider')
				: t('ui.aiFailed', { detail });
		} finally {
			aiRunning = false;
			aiAbort = null;
			api?.renderAt(time);
		}
	}
</script>

<div class="studio">
	<div class="stage-wrap">
		<div class="stage">
			<SceneView {fonts} runtime={runtime ?? undefined} onready={handleReady} />
		</div>
	</div>
	<DebugShell
		nodes={doc.nodes}
		{issues}
		{time}
		{duration}
		{playing}
		revision={doc.revision}
		{selected}
		{status}
		onselect={(id) => (selected = id)}
		onseek={seek}
		ontoggle={togglePlay}
		onsavefile={saveFile}
		onopenfile={openFile}
		onsavebrowser={saveBrowser}
		onloadbrowser={loadBrowser}
		aiRunning={aiRunning}
		aiStatus={aiStatus}
		aiReply={aiReply}
		aiToolLog={aiToolLog}
		aiPreviewUrl={aiPreviewUrl}
		onairun={runAssistant}
		onaicancel={cancelAssistant}
	/>
</div>

<style>
	.studio {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(260px, 320px);
		gap: 12px;
		width: 100%;
		height: 100dvh;
		padding: 12px;
	}

	.stage-wrap {
		display: grid;
		place-items: center;
		min-width: 0;
		min-height: 0;
	}

	.stage {
		width: 100%;
		max-width: 1280px;
		aspect-ratio: 16 / 9;
		border-radius: 12px;
		overflow: hidden;
	}

	@media (max-width: 900px) {
		.studio {
			grid-template-columns: 1fr;
			height: auto;
			min-height: 100dvh;
		}
	}
</style>
