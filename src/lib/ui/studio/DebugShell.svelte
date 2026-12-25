<script lang="ts">
	import type { Diagnostic } from '../../core/ir/diagnostics.ts';
	import type { SceneNode } from '../../core/ir/types.ts';
	import { localizeDiagnostic } from '../../core/i18n/t.ts';
	import { formatNumber } from '../../core/i18n/format.ts';
	import type { AiToolLogEntry } from '../../ai/session.ts';
	import { setUiLocale, t, ui } from '../i18n.svelte.ts';
	import { flattenSceneTree } from './tree.ts';
	import AiPanel from './AiPanel.svelte';

	interface Props {
		nodes: readonly SceneNode[];
		issues: readonly Diagnostic[];
		time: number;
		duration: number;
		playing: boolean;
		revision: number;
		selected: string | null;
		status: string;
		onselect: (id: string) => void;
		onseek: (time: number) => void;
		ontoggle: () => void;
		onsavefile: () => void;
		onopenfile: (file: File) => void;
		onsavebrowser: () => void;
		onloadbrowser: () => void;
		aiRunning: boolean;
		aiStatus: string;
		aiReply: string;
		aiToolLog: readonly AiToolLogEntry[];
		aiPreviewUrl: string | null;
		onairun: (prompt: string) => void;
		onaicancel: () => void;
	}

	let {
		nodes,
		issues,
		time,
		duration,
		playing,
		revision,
		selected,
		status,
		onselect,
		onseek,
		ontoggle,
		onsavefile,
		onopenfile,
		onsavebrowser,
		onloadbrowser,
		aiRunning,
		aiStatus,
		aiReply,
		aiToolLog,
		aiPreviewUrl,
		onairun,
		onaicancel
	}: Props = $props();

	const rows = $derived(flattenSceneTree(nodes));
	const timeText = $derived(
		formatNumber(time, ui.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
	);
	const durationText = $derived(
		formatNumber(duration, ui.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
	);

	let fileInput = $state<HTMLInputElement | undefined>();

	function attachFileInput(node: HTMLInputElement) {
		fileInput = node;
		return () => {
			fileInput = undefined;
		};
	}

	function handleFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (file) onopenfile(file);
		input.value = '';
	}
</script>

<aside class="debug-shell">
	<header class="shell-header">
		<h1>{t('ui.appTitle')}</h1>
		<div class="language-switch" role="group" aria-label={t('ui.language')}>
			<button
				type="button"
				class={ui.locale === 'en' ? 'active' : ''}
				aria-pressed={ui.locale === 'en'}
				onclick={() => setUiLocale('en')}>{t('ui.english')}</button
			>
			<button
				type="button"
				class={ui.locale === 'fa' ? 'active' : ''}
				aria-pressed={ui.locale === 'fa'}
				onclick={() => setUiLocale('fa')}>{t('ui.persian')}</button
			>
		</div>
	</header>

	<p class="meta">
		{t('ui.revision', { n: revision })} · {t('ui.nodeCount', { count: rows.length })}
	</p>

	<section class="panel">
		<h2>{t('ui.sceneTree')}</h2>
		<ul class="tree">
			{#each rows as row (row.id)}
				<li>
					<button
						type="button"
						class={selected === row.id ? 'tree-row selected' : 'tree-row'}
						style={`padding-inline-start: ${8 + row.depth * 14}px`}
						aria-pressed={selected === row.id}
						onclick={() => onselect(row.id)}
					>
						<span class="node-id">{row.id}</span>
						<span class="node-type">{row.type}</span>
					</button>
				</li>
			{/each}
		</ul>
	</section>

	<section class="panel">
		<h2>{t('ui.play')}</h2>
		<div class="playback">
			<button
				type="button"
				class="play-button"
				disabled={duration <= 0}
				aria-pressed={playing}
				onclick={ontoggle}
			>
				{playing ? t('ui.pause') : t('ui.play')}
			</button>
			<input
				class="scrub"
				type="range"
				min="0"
				max={duration > 0 ? duration : 0}
				step="0.01"
				value={time}
				disabled={duration <= 0}
				aria-label={t('ui.scrub')}
				oninput={(event) => onseek(event.currentTarget.valueAsNumber)}
			/>
			<output class="time">{timeText} / {durationText}</output>
		</div>
	</section>

	<AiPanel
		running={aiRunning}
		status={aiStatus}
		reply={aiReply}
		toolLog={aiToolLog}
		previewUrl={aiPreviewUrl}
		onrun={onairun}
		oncancel={onaicancel}
	/>

	<section class="panel">
		<h2>{t('ui.diagnostics')}</h2>
		{#if issues.length === 0}
			<p class="ok">{t('ui.noIssues')}</p>
		{:else}
			<ul class="issues">
				{#each issues as issue, index (index)}
					<li class={`issue ${issue.severity}`}>
						<span class="issue-text">{localizeDiagnostic(ui.locale, issue)}</span>
						<span class="issue-code">{issue.code}{issue.path ? ` · ${issue.path}` : ''}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="panel">
		<h2>{t('ui.project')}</h2>
		<div class="actions">
			<button type="button" onclick={onsavefile}>{t('ui.saveFile')}</button>
			<button type="button" onclick={() => fileInput?.click()}>{t('ui.openFile')}</button>
			<button type="button" onclick={onsavebrowser}>{t('ui.saveBrowser')}</button>
			<button type="button" onclick={onloadbrowser}>{t('ui.loadBrowser')}</button>
		</div>
		<input
			{@attach attachFileInput}
			class="file-input"
			type="file"
			accept=".json,.eduscene.json,application/json"
			onchange={handleFile}
		/>
		{#if status}
			<p class="status" role="status">{status}</p>
		{/if}
	</section>
</aside>

<style>
	.debug-shell {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
		max-height: 100%;
		overflow: auto;
		padding: 14px;
		border-radius: 12px;
		background: #111c33;
		border: 1px solid #24324d;
		color: #e2e8f0;
		font-size: 13px;
	}

	.shell-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	h1 {
		margin: 0;
		font-size: 16px;
		font-weight: 600;
	}

	h2 {
		margin: 0 0 6px;
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: #94a3b8;
	}

	.meta {
		margin: 0;
		color: #94a3b8;
	}

	.panel {
		min-width: 0;
		padding-block-start: 10px;
		border-block-start: 1px solid #24324d;
	}

	.language-switch,
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	button {
		font: inherit;
		color: inherit;
		background: #1b2942;
		border: 1px solid #30405f;
		border-radius: 6px;
		padding: 5px 9px;
		cursor: pointer;
		text-align: start;
	}

	button:hover:not(:disabled) {
		background: #243552;
	}

	button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	button:focus-visible,
	input:focus-visible {
		outline: 2px solid #93c5fd;
		outline-offset: 2px;
	}

	.language-switch button.active,
	.tree-row.selected {
		background: #1d4ed8;
		border-color: #60a5fa;
	}

	.tree,
	.issues {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.tree-row {
		display: flex;
		width: 100%;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		background: transparent;
		border-color: transparent;
		padding-block: 3px;
	}

	.node-id {
		font-family: ui-monospace, 'Cascadia Code', monospace;
		direction: ltr;
		unicode-bidi: isolate;
		overflow-wrap: anywhere;
	}

	.node-type {
		color: #94a3b8;
		font-size: 11px;
		direction: ltr;
		unicode-bidi: isolate;
	}

	.playback {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 6px 10px;
	}

	.scrub {
		width: 100%;
		accent-color: #60a5fa;
	}

	.time {
		grid-column: 1 / -1;
		color: #94a3b8;
		font-variant-numeric: tabular-nums;
	}

	.ok {
		margin: 0;
		color: #86efac;
	}

	.issues {
		gap: 6px;
	}

	.issue {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding-inline-start: 8px;
		border-inline-start: 2px solid #64748b;
	}

	.issue.error {
		border-inline-start-color: #f87171;
	}

	.issue.warning {
		border-inline-start-color: #fbbf24;
	}

	.issue-code {
		color: #94a3b8;
		font-size: 11px;
		direction: ltr;
		unicode-bidi: isolate;
		text-align: start;
	}

	.file-input {
		display: none;
	}

	.status {
		margin: 6px 0 0;
		color: #93c5fd;
	}
</style>
