<script lang="ts">
	import { untrack } from 'svelte';
	import { i18n } from './i18n.svelte.ts';
	import { formatNumber } from '../core/i18n/format.ts';
	import type { ModuleRegistry } from '../core/module/sdk.ts';
	import type { SceneRuntime } from '../core/scene/runtime.ts';
	import type { FontProvider } from '../core/text/types.ts';
	import type { ExportPreflightIssue, ExportMode } from '../core/export/preflight.ts';
	import {
		DEFAULT_EXPORT_PRESET,
		EXPORT_PRESETS,
		type ExportPresetId
	} from '../core/export/presets.ts';
	import type { ExportSuccess, ExportProgress, ExportPreflightReport } from '../render/export/pipeline.ts';

	interface Props {
		open: boolean;
		onclose: () => void;
		runtime: SceneRuntime | null;
		fonts: FontProvider | null;
		registry: ModuleRegistry;
		contentLocale: string;
		params: Record<string, unknown>;
		hidden: readonly string[];
	}

	let { open, onclose, runtime, fonts, registry, contentLocale, params, hidden }: Props = $props();

	let presetId = $state<ExportPresetId>(DEFAULT_EXPORT_PRESET);
	let mode = $state<ExportMode>('video');
	let checking = $state(false);
	let preflight = $state<ExportPreflightReport | null>(null);
	let preflightError = $state('');
	let busy = $state(false);
	let progress = $state<ExportProgress | null>(null);
	let result = $state<ExportSuccess | null>(null);
	let statusText = $state('');
	let errorText = $state('');
	let downloadUrl = $state<string | null>(null);
	let downloadName = $state('scene.mp4');
	let controller: AbortController | null = null;

	const modes: readonly { id: ExportMode; key: 'export.modeVideo' | 'export.modePng' | 'export.modeRecorder' }[] = [
		{ id: 'video', key: 'export.modeVideo' },
		{ id: 'png', key: 'export.modePng' },
		{ id: 'recorder', key: 'export.modeRecorder' }
	];

	function issueText(issue: ExportPreflightIssue): string {
		return i18n.t(issue.messageKey, issue.params);
	}

	function releaseDownload(): void {
		if (downloadUrl) URL.revokeObjectURL(downloadUrl);
		downloadUrl = null;
	}

	function resetOutput(): void {
		releaseDownload();
		result = null;
		progress = null;
		statusText = '';
		errorText = '';
	}

	function summaryText(report: ExportPreflightReport): string {
		const plan = report.plan;
		return i18n.t('export.summary', {
			width: formatNumber(plan.width, i18n.locale),
			height: formatNumber(plan.height, i18n.locale),
			fps: formatNumber(plan.fps, i18n.locale),
			frames: formatNumber(plan.frameCount, i18n.locale),
			duration: formatNumber(plan.duration, i18n.locale, { maximumFractionDigits: 2 })
		});
	}

	function progressText(event: ExportProgress): string {
		if (event.phase === 'retry') {
			return i18n.t('export.retrying', { attempt: formatNumber(event.attempt, i18n.locale) });
		}
		if (event.phase === 'finalizing') return i18n.t('export.finalizing');
		if (event.phase === 'recording') return i18n.t('export.recording');
		return i18n.t('export.progress', {
			frame: formatNumber(event.frame, i18n.locale),
			total: formatNumber(event.totalFrames, i18n.locale),
			percent: formatNumber(Math.round(event.ratio * 100), i18n.locale)
		});
	}

	function doneText(done: ExportSuccess): string {
		const size = formatNumber(done.bytes / 1024, i18n.locale, { maximumFractionDigits: 0 });
		if (done.mode === 'png') {
			return i18n.t('export.donePng', {
				frames: formatNumber(done.frameCount, i18n.locale),
				size
			});
		}
		return i18n.t('export.done', {
			frames: formatNumber(done.frameCount, i18n.locale),
			duration: formatNumber(done.duration, i18n.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
			codec: done.codec,
			size
		});
	}

	function extensionFor(done: ExportSuccess): string {
		if (done.mode === 'png') return 'zip';
		if (done.container === 'mp4') return 'mp4';
		if (done.container === 'webm') return 'webm';
		return done.mime.includes('mp4') ? 'mp4' : 'webm';
	}

	// Run preflight whenever the dialog opens or the preset/mode changes.
	$effect(() => {
		if (!open || !runtime || !fonts) {
			checking = false;
			return;
		}
		const currentPreset = presetId;
		const currentMode = mode;
		const currentRuntime = runtime;
		const currentFonts = fonts;
		let cancelled = false;
		// Reset is an action, not a dependency: untrack keeps download/result writes
		// from re-triggering this preflight effect.
		untrack(() => resetOutput());
		checking = true;
		preflight = null;
		preflightError = '';
		void (async () => {
			try {
				const pipeline = await import('../render/export/pipeline.ts');
				const report = await pipeline.preflightExport({
					runtime: currentRuntime,
					preset: currentPreset,
					mode: currentMode,
					contentLocale,
					params
				});
				if (cancelled) return;
				preflight = report;
			} catch (error) {
				if (cancelled) return;
				preflightError = error instanceof Error ? error.message : String(error);
			} finally {
				if (!cancelled) checking = false;
			}
		})();
		void currentFonts;
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		return () => {
			if (downloadUrl) URL.revokeObjectURL(downloadUrl);
			controller?.abort();
		};
	});

	async function startExport(): Promise<void> {
		if (busy || checking || !preflight?.preflight.ok || !runtime || !fonts) return;
		busy = true;
		resetOutput();
		const abort = new AbortController();
		controller = abort;
		try {
			const pipeline = await import('../render/export/pipeline.ts');
			const outcome = await pipeline.exportScene({
				runtime,
				fonts,
				registry,
				preset: presetId,
				mode,
				signal: abort.signal,
				contentLocale,
				params,
				hidden,
				onProgress: (event) => {
					progress = event;
				}
			});
			if (outcome.ok) {
				result = outcome;
				progress = null;
				statusText = doneText(outcome);
				downloadUrl = URL.createObjectURL(outcome.blob);
				downloadName = `scene.${extensionFor(outcome)}`;
			} else if (outcome.cancelled) {
				progress = null;
				statusText = i18n.t('export.cancelled');
			} else {
				progress = null;
				const issueMessage = outcome.issues
					.filter((item) => item.severity === 'error')
					.map((item) => issueText(item))
					.join(' ');
				errorText = issueMessage || i18n.t('export.failed', { detail: outcome.detail ?? outcome.code });
			}
		} catch (error) {
			progress = null;
			errorText = i18n.t('export.failed', {
				detail: error instanceof Error ? error.message : String(error)
			});
		} finally {
			busy = false;
			controller = null;
		}
	}

	function cancelExport(): void {
		controller?.abort();
	}

	function close(): void {
		if (busy) return;
		resetOutput();
		onclose();
	}

	function onKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape' && open && !busy) close();
	}

	function selectPreset(value: string): void {
		presetId = value as ExportPresetId;
	}

	function selectMode(value: string): void {
		mode = value as ExportMode;
	}

	const startDisabled = $derived(busy || checking || preflight?.preflight.ok !== true);
	const errors = $derived(
		preflight ? preflight.preflight.issues.filter((item) => item.severity === 'error') : []
	);
	const warnings = $derived(
		preflight ? preflight.preflight.issues.filter((item) => item.severity === 'warning') : []
	);
</script>

<svelte:window onkeydown={onKeydown} />

{#if open}
	<div
		class="export-backdrop"
		role="presentation"
		onclick={(event) => {
			if (event.target === event.currentTarget) close();
		}}
	>
		<div class="export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title">
			<h2 id="export-title">{i18n.t('export.title')}</h2>

			<div class="fields">
				<label>
					{i18n.t('export.preset')}
					<select
						value={presetId}
						disabled={busy}
						aria-label={i18n.t('export.preset')}
						onchange={(event) => selectPreset(event.currentTarget.value)}
					>
						{#each EXPORT_PRESETS as preset (preset.id)}
							<option value={preset.id}>{i18n.t(preset.labelKey)}</option>
						{/each}
					</select>
				</label>
				<label>
					{i18n.t('export.mode')}
					<select
						value={mode}
						disabled={busy}
						aria-label={i18n.t('export.mode')}
						onchange={(event) => selectMode(event.currentTarget.value)}
					>
						{#each modes as item (item.id)}
							<option value={item.id}>{i18n.t(item.key)}</option>
						{/each}
					</select>
				</label>
			</div>

			<div class="preflight" data-testid="export-preflight">
				{#if checking}
					<p class="muted">{i18n.t('export.preflightChecking')}</p>
				{:else if preflightError}
					<p class="error" role="alert">{i18n.t('export.failed', { detail: preflightError })}</p>
				{:else if preflight}
					<p class="summary">{summaryText(preflight)}</p>
					{#if errors.length === 0}
						<p class="ready">{i18n.t('export.ready')}</p>
					{/if}
					{#each errors as item (item.code)}
						<p class="error" role="alert" data-code={item.code}>{issueText(item)}</p>
					{/each}
					{#each warnings as item (item.code)}
						<p class="warning" data-code={item.code}>{issueText(item)}</p>
					{/each}
				{/if}
			</div>

			{#if progress}
				<div class="progress">
					<progress max="1" value={progress.ratio} aria-label={progressText(progress)}></progress>
					<p class="muted" data-testid="export-progress">{progressText(progress)}</p>
				</div>
			{/if}

			{#if statusText}
				<p class="status" data-testid="export-status">{statusText}</p>
			{/if}
			{#if errorText}
				<p class="error" role="alert" data-testid="export-error">{errorText}</p>
			{/if}
			{#if downloadUrl && result}
				<a class="download" data-testid="export-download" href={downloadUrl} download={downloadName}>
					{i18n.t('export.download')}
				</a>
			{/if}

			<div class="actions">
				{#if busy}
					<button type="button" onclick={cancelExport}>{i18n.t('export.cancel')}</button>
				{:else}
					<button
						type="button"
						class="primary"
						disabled={startDisabled}
						onclick={() => void startExport()}
					>
						{i18n.t('export.start')}
					</button>
					<button type="button" onclick={close}>{i18n.t('export.close')}</button>
				{/if}
			</div>
	</div>
	</div>
{/if}

<style>
	.export-backdrop {
		position: fixed;
		inset: 0;
		z-index: 50;
		display: grid;
		place-items: center;
		padding: 1rem;
		background: rgba(2, 6, 23, 0.75);
	}

	.export-dialog {
		inline-size: min(100%, 30rem);
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 1rem;
		border-radius: 0.75rem;
		border: 1px solid #334155;
		background: #0f172a;
		color: inherit;
		box-shadow: 0 18px 45px rgba(0, 0, 0, 0.45);
	}

	.export-dialog h2 {
		margin: 0;
		font-size: 1rem;
	}

	.fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
		gap: 0.6rem;
	}

	.fields label {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.8rem;
		color: #cbd5e1;
	}

	.fields select {
		font: inherit;
		padding: 0.35rem 0.45rem;
		border-radius: 0.375rem;
		border: 1px solid #475569;
		background: #1e293b;
		color: #e2e8f0;
	}

	.preflight {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		font-size: 0.8rem;
	}

	.preflight p,
	.progress p,
	.status,
	.error {
		margin: 0;
	}

	.preflight .summary,
	.muted {
		color: #94a3b8;
	}

	.ready {
		color: #4ade80;
	}

	.warning {
		color: #fbbf24;
	}

	.error {
		color: #f87171;
	}

	.status {
		color: #4ade80;
	}

	.progress {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}

	.progress progress {
		inline-size: 100%;
		block-size: 0.5rem;
	}

	.download {
		align-self: flex-start;
		padding: 0.35rem 0.7rem;
		border-radius: 0.375rem;
		background: #1d4ed8;
		color: #f8fafc;
		text-decoration: none;
		font-size: 0.85rem;
	}

	.actions {
		display: flex;
		gap: 0.5rem;
		justify-content: flex-end;
	}

	.actions button {
		padding: 0.4rem 0.8rem;
		border-radius: 0.375rem;
		border: 1px solid #475569;
		background: #1e293b;
		color: #e2e8f0;
		cursor: pointer;
	}

	.actions button:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}

	.actions .primary {
		background: #1d4ed8;
		border-color: #1d4ed8;
	}
</style>
