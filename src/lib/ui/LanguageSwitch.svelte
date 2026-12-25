<script lang="ts">
	import { i18n } from './i18n.svelte.ts';
	import { LOCALES } from '../core/i18n/locale.ts';

	const locales = Object.values(LOCALES);
</script>

<div class="language-switch">
	<div class="group" role="group" aria-label={i18n.t('studio.language')}>
		<span class="label">{i18n.t('studio.language')}</span>
		{#each locales as locale (locale.code)}
			<button
				type="button"
				class={{ active: i18n.locale === locale.code }}
				onclick={() => i18n.setLocale(locale.code)}
			>
				{locale.nativeName}
			</button>
		{/each}
	</div>
	<label class="group">
		<span class="label">{i18n.t('studio.contentLanguage')}</span>
		<select
			value={i18n.contentLocale}
			onchange={(event) => i18n.setContentLocale(event.currentTarget.value as 'en' | 'fa')}
		>
			{#each locales as locale (locale.code)}
				<option value={locale.code}>{locale.nativeName}</option>
			{/each}
		</select>
	</label>
</div>

<style>
	.language-switch {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: center;
	}

	.group {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.8rem;
	}

	.label {
		color: #94a3b8;
	}

	button,
	select {
		font: inherit;
		padding: 0.25rem 0.6rem;
		border-radius: 0.375rem;
		border: 1px solid #475569;
		background: #1e293b;
		color: #e2e8f0;
		cursor: pointer;
	}

	button.active {
		background: #2563eb;
		border-color: #3b82f6;
	}
</style>
