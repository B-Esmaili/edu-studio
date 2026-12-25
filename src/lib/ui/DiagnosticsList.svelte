<script lang="ts">
	import type { Diagnostic } from '../core/ir/diagnostics.ts';
	import type { AppLocale } from '../core/i18n/locale.ts';
	import { localizeDiagnostic } from '../core/i18n/t.ts';
	import { i18n } from './i18n.svelte.ts';

	let { issues, locale }: { issues: readonly Diagnostic[]; locale: AppLocale } = $props();
</script>

{#if issues.length === 0}
	<p class="none">{i18n.t('studio.noDiagnostics')}</p>
{:else}
	<ul class="issues">
		{#each issues as issue, index (index)}
			<li class={issue.severity}>
				<code>{issue.code}</code>
				<span>{localizeDiagnostic(locale, issue)}</span>
				{#if issue.path}
					<span class="path">{issue.path}</span>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

<style>
	.none {
		color: #94a3b8;
		font-size: 0.8rem;
		margin: 0;
	}

	.issues {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		font-size: 0.8rem;
		max-block-size: 14rem;
		overflow: auto;
	}

	li {
		border-inline-start: 3px solid #475569;
		padding-inline-start: 0.5rem;
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		align-items: baseline;
	}

	li.error {
		border-inline-start-color: #f87171;
	}

	li.warning {
		border-inline-start-color: #fbbf24;
	}

	code {
		font-size: 0.7rem;
		color: #93c5fd;
	}

	.path {
		color: #64748b;
		font-size: 0.7rem;
		font-family: ui-monospace, monospace;
	}
</style>
