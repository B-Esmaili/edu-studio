<script lang="ts">
	import { i18n } from './i18n.svelte.ts';
	import { createProxyProvider } from './aiProxy.ts';
	import { runAiTurn } from '../ai/session.ts';
	import { createScenePreviewRenderer, type ScenePreviewRenderer } from '../render/threlte/preview.ts';
	import type { SceneDocument } from '../core/ir/types.ts';
	import type { ModuleRegistry } from '../core/module/sdk.ts';
	import type { FontProvider } from '../core/text/types.ts';

	interface Props {
		doc: SceneDocument;
		registry: ModuleRegistry;
		fonts: FontProvider | null;
		contentLocale: string;
		ondocument: (doc: SceneDocument) => void;
	}

	let { doc, registry, fonts, contentLocale, ondocument }: Props = $props();

	let prompt = $state('');
	let busy = $state(false);
	let statusText = $state('');
	let errorText = $state('');
	let preview = $state<string | null>(null);
	let log = $state<Array<{ kind: 'text' | 'tool' | 'error'; text: string; ok?: boolean }>>([]);
	let turnsDone = $state(0);
	let controller: AbortController | null = null;
	let previewRenderer: ScenePreviewRenderer | null = null;

	const provider = createProxyProvider();

	$effect(() => {
		return () => {
			previewRenderer?.dispose();
			previewRenderer = null;
			controller?.abort();
		};
	});

	async function send(): Promise<void> {
		if (busy) return;
		const text = prompt.trim();
		if (text.length === 0) {
			errorText = i18n.t('studio.aiEmptyPrompt');
			return;
		}
		if (!fonts) return;
		busy = true;
		errorText = '';
		statusText = i18n.t('studio.aiThinking');
		log = [];
		if (!previewRenderer) previewRenderer = createScenePreviewRenderer({ fonts, registry });
		const renderer = previewRenderer;
		const current = doc;
		const abort = new AbortController();
		controller = abort;
		try {
			const result = await runAiTurn(
				{
					provider,
					document: current,
					registry,
					contentLocale,
					signal: abort.signal,
					preview: {
						render: async (request) => {
							const rendered = await renderer.render(request);
							preview = rendered.image.ref;
							return rendered;
						}
					},
					onEvent: (event) => {
						if (event.type === 'text' && event.delta.length > 0) {
							log = [...log, { kind: 'text', text: event.delta }];
						} else if (event.type === 'toolResult') {
							log = [...log, { kind: 'tool', text: event.name, ok: event.ok }];
						} else if (event.type === 'error') {
							log = [...log, { kind: 'error', text: event.detail }];
						}
					}
				},
				text
			);
			if (result.document !== current) ondocument(result.document);
			statusText = result.text;
			if (result.stopReason === 'error' && result.errors.length > 0) {
				const detail = result.errors[0]!.detail;
				errorText = detail.includes('AI_NOT_CONFIGURED')
					? i18n.t('studio.aiNotConfigured')
					: i18n.t('studio.aiError', { detail });
			}
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			errorText = detail.includes('AI_NOT_CONFIGURED')
				? i18n.t('studio.aiNotConfigured')
				: i18n.t('studio.aiError', { detail });
			statusText = '';
		} finally {
			busy = false;
			controller = null;
			turnsDone += 1;
		}
	}

	function stop(): void {
		controller?.abort();
	}

	function onSubmit(event: SubmitEvent): void {
		event.preventDefault();
		void send();
	}
</script>

<section class="ai-panel" data-busy={busy ? 'true' : 'false'} data-turns={turnsDone}>
	<h2>{i18n.t('studio.aiTitle')}</h2>
	<form onsubmit={onSubmit}>
		<textarea
			bind:value={prompt}
			rows="3"
			placeholder={i18n.t('studio.aiPromptPlaceholder')}
			aria-label={i18n.t('studio.aiTitle')}
		></textarea>
		<div class="row">
			<button type="submit" disabled={busy}>{i18n.t('studio.aiSend')}</button>
			{#if busy}
				<button type="button" onclick={stop}>{i18n.t('studio.aiStop')}</button>
			{/if}
		</div>
	</form>
	{#if errorText}
		<p class="error" role="alert">{errorText}</p>
	{/if}
	{#if busy}
		<p class="muted">{i18n.t('studio.aiThinking')}</p>
	{:else if statusText}
		<p class="status">{statusText}</p>
	{/if}
	{#if log.length > 0}
		<ul class="log">
							{#each log as entry, index (index)}
					<li
						class={{ [entry.kind]: true, failed: entry.ok === false }}
						data-tool={entry.kind === 'tool' ? entry.text : undefined}
						data-ok={entry.ok === undefined ? undefined : entry.ok ? 'true' : 'false'}
					>
						{#if entry.kind === 'tool'}<code>{entry.text}</code>{:else}{entry.text}{/if}
					</li>
				{/each}
		</ul>
	{/if}
	{#if preview}
		<figure>
			<img src={preview} alt={i18n.t('studio.aiPreview')} />
			<figcaption>{i18n.t('studio.aiPreview')}</figcaption>
		</figure>
	{/if}
</section>

<style>
	.ai-panel {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	h2 {
		font-size: 0.95rem;
		margin: 0;
	}

	form {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	textarea {
		font: inherit;
		padding: 0.5rem;
		border-radius: 0.375rem;
		border: 1px solid #334155;
		background: #0f172a;
		color: #e2e8f0;
		resize: vertical;
	}

	.row {
		display: flex;
		gap: 0.4rem;
	}

	button {
		font: inherit;
		padding: 0.35rem 0.8rem;
		border-radius: 0.375rem;
		border: 1px solid #475569;
		background: #1e293b;
		color: #e2e8f0;
		cursor: pointer;
	}

	button:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.error {
		color: #fca5a5;
		margin: 0;
	}

	.status {
		color: #cbd5e1;
		margin: 0;
		white-space: pre-wrap;
	}

	.muted {
		color: #94a3b8;
		margin: 0;
	}

	.log {
		list-style: none;
		margin: 0;
		padding: 0;
		max-block-size: 12rem;
		overflow: auto;
		font-size: 0.8rem;
		color: #94a3b8;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.log .tool {
		color: #93c5fd;
	}

	.log .error,
	.log .tool.failed {
		color: #fca5a5;
	}

	figure {
		margin: 0;
	}

	img {
		inline-size: 100%;
		border-radius: 0.375rem;
		display: block;
	}

	figcaption {
		font-size: 0.75rem;
		color: #94a3b8;
	}
</style>
