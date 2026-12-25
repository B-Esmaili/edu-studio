<script lang="ts">
	import type { AiToolLogEntry } from '../../ai/session.ts';
	import { t } from '../i18n.svelte.ts';

	interface Props {
		running: boolean;
		status: string;
		reply: string;
		toolLog: readonly AiToolLogEntry[];
		previewUrl: string | null;
		onrun: (prompt: string) => void;
		oncancel: () => void;
	}

	let { running, status, reply, toolLog, previewUrl, onrun, oncancel }: Props = $props();
	let prompt = $state('');

	function submit() {
		const text = prompt.trim();
		if (text.length === 0 || running) return;
		onrun(text);
	}
</script>

<section class="panel assistant">
	<h2>{t('ui.assistant')}</h2>
	<textarea
		class="ai-prompt"
		rows="3"
		aria-label={t('ui.aiPrompt')}
		placeholder={t('ui.aiPromptPlaceholder')}
		disabled={running}
		bind:value={prompt}
	></textarea>
	<div class="ai-actions">
		<button
			type="button"
			class="ai-run"
			disabled={running || prompt.trim().length === 0}
			onclick={submit}
		>
			{t('ui.aiRun')}
		</button>
		{#if running}
			<button type="button" class="ai-cancel" onclick={oncancel}>{t('ui.aiCancel')}</button>
		{/if}
	</div>
	{#if status}
		<p class="ai-status" role="status">{status}</p>
	{/if}
	{#if previewUrl}
		<figure class="ai-preview-wrap">
			<img class="ai-preview" src={previewUrl} alt={t('ui.aiPreviewAlt')} />
			<figcaption>{t('ui.aiPreview')}</figcaption>
		</figure>
	{/if}
	{#if reply}
		<div class="ai-reply-wrap">
			<h3>{t('ui.aiReply')}</h3>
			<p class="ai-reply">{reply}</p>
		</div>
	{/if}
	{#if toolLog.length > 0}
		<div class="ai-log-wrap">
			<h3>{t('ui.aiToolLog')}</h3>
			<ol class="ai-log">
				{#each toolLog as entry (entry.id)}
					<li class={entry.ok ? 'ok' : 'failed'}>
						<span class="tool-name">{entry.name}</span>
						<span class="tool-state">
							{entry.ok ? t('ui.aiToolOk') : entry.errorCode ?? t('ui.aiToolFailed')}
						</span>
					</li>
				{/each}
			</ol>
		</div>
	{/if}
</section>

<style>
	.assistant {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.ai-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.ai-prompt {
		width: 100%;
		box-sizing: border-box;
		resize: vertical;
		font: inherit;
		color: inherit;
		background: #0b1526;
		border: 1px solid #30405f;
		border-radius: 6px;
		padding: 6px 8px;
	}

	.ai-prompt:disabled {
		opacity: 0.6;
	}

	.ai-prompt::placeholder {
		color: #64748b;
	}

	.ai-status {
		margin: 0;
		color: #93c5fd;
	}

	.ai-preview-wrap {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.ai-preview {
		display: block;
		width: 100%;
		height: auto;
		border-radius: 6px;
		border: 1px solid #24324d;
	}

	.ai-preview-wrap figcaption,
	h3 {
		margin: 0;
		font-size: 11px;
		font-weight: 600;
		color: #94a3b8;
	}

	.ai-reply-wrap,
	.ai-log-wrap {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.ai-reply {
		margin: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.ai-log {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.ai-log li {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding-inline-start: 8px;
		border-inline-start: 2px solid #64748b;
	}

	.ai-log li.ok {
		border-inline-start-color: #86efac;
	}

	.ai-log li.failed {
		border-inline-start-color: #f87171;
	}

	.tool-name,
	.tool-state {
		direction: ltr;
		unicode-bidi: isolate;
		overflow-wrap: anywhere;
	}

	.tool-state {
		color: #94a3b8;
		font-size: 11px;
	}
</style>
