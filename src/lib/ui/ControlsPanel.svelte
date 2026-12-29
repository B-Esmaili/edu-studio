<script lang="ts">
	import { i18n } from './i18n.svelte.ts';
	import { buildControls, type ControlModel } from '../core/scene/interactions.ts';
	import { resolveLocalizedText } from '../core/scene/normalize.ts';
	import { formatNumber } from '../core/i18n/format.ts';
	import type { InteractionSpec, SceneDocument, Vec3 } from '../core/ir/types.ts';

	interface Props {
		document: Pick<SceneDocument, 'parameters' | 'interactions'>;
		contentLocale: string;
		values: Record<string, unknown>;
		onchange: (parameterId: string, value: unknown) => void;
		onaction: (interaction: InteractionSpec) => void;
	}

	let { document, contentLocale, values, onchange, onaction }: Props = $props();

	const controls = $derived(buildControls(document));

	function labelText(control: ControlModel): string {
		const text = resolveLocalizedText(control.label, contentLocale, i18n.locale).text.trim();
		return text.length > 0 ? text : control.id;
	}

	function numberValue(control: ControlModel): number {
		const value = control.parameter ? values[control.parameter.id] : undefined;
		return typeof value === 'number' && Number.isFinite(value) ? value : 0;
	}

	function boolValue(control: ControlModel): boolean {
		const value = control.parameter ? values[control.parameter.id] : undefined;
		return value === true;
	}

	function stringValue(control: ControlModel): string {
		const value = control.parameter ? values[control.parameter.id] : undefined;
		return typeof value === 'string' ? value : '';
	}

	function vecValue(control: ControlModel): Vec3 {
		const value = control.parameter ? values[control.parameter.id] : undefined;
		if (Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === 'number')) {
			return [value[0], value[1], value[2]];
		}
		return [0, 0, 0];
	}

	function setVecPart(control: ControlModel, axis: 0 | 1 | 2, raw: string): void {
		const parsed = Number(raw);
		if (!Number.isFinite(parsed)) return;
		const next = vecValue(control);
		next[axis] = parsed;
		onchange(control.id, next);
	}

	function displayNumber(value: number): string {
		return formatNumber(value, i18n.locale, { maximumFractionDigits: 4 });
	}
</script>

<section class="panel">
	<h2>{i18n.t('studio.controls')}</h2>
	{#if controls.length === 0}
		<p class="empty">{i18n.t('studio.noControls')}</p>
	{:else}
		<div class="controls-list">
			{#each controls as control (control.id)}
				<div class="control">
					{#if control.kind === 'button'}
						<button type="button" class="action" onclick={() => control.interaction && onaction(control.interaction)}>
							{labelText(control)}
						</button>
					{:else if control.kind === 'toggle'}
						<label class="inline" for={`control-${control.id}`}>
							<input
								id={`control-${control.id}`}
								type="checkbox"
								checked={boolValue(control)}
								onchange={(event) => onchange(control.id, event.currentTarget.checked)}
							/>
							<span>{labelText(control)}</span>
						</label>
					{:else}
						<label class="name" for={`control-${control.id}`}>{labelText(control)}</label>
						{#if control.kind === 'slider'}
							<div class="row">
								<input
									id={`control-${control.id}`}
									type="range"
									min={control.min ?? 0}
									max={control.max ?? 1}
									step={control.step ?? 'any'}
									value={numberValue(control)}
									oninput={(event) => onchange(control.id, Number(event.currentTarget.value))}
								/>
								<output class="value" for={`control-${control.id}`}>{displayNumber(numberValue(control))}</output>
							</div>
						{:else if control.kind === 'number'}
							<div class="row">
								<input
									id={`control-${control.id}`}
									type="number"
									min={control.min}
									max={control.max}
									step={control.step ?? 'any'}
									value={numberValue(control)}
									oninput={(event) => {
										const parsed = Number(event.currentTarget.value);
										if (Number.isFinite(parsed)) onchange(control.id, parsed);
									}}
								/>
								<output class="value" for={`control-${control.id}`}>{displayNumber(numberValue(control))}</output>
							</div>
						{:else if control.kind === 'select' && control.parameter?.type === 'enum'}
							<select
								id={`control-${control.id}`}
								value={stringValue(control)}
								onchange={(event) => onchange(control.id, event.currentTarget.value)}
							>
								{#each control.parameter.options as option (option.value)}
									<option value={option.value}>
										{resolveLocalizedText(option.label, contentLocale, i18n.locale).text || option.value}
									</option>
								{/each}
							</select>
						{:else if control.kind === 'color'}
							<input
								id={`control-${control.id}`}
								type="color"
								value={stringValue(control) || '#000000'}
								oninput={(event) => onchange(control.id, event.currentTarget.value)}
							/>
						{:else if control.kind === 'vec3'}
							<div class="row vec3">
								{#each [0, 1, 2] as const as axis (axis)}
									<input
										type="number"
										step="any"
										aria-label={i18n.t(axis === 0 ? 'studio.axisX' : axis === 1 ? 'studio.axisY' : 'studio.axisZ')}
										value={vecValue(control)[axis]}
										oninput={(event) => setVecPart(control, axis, event.currentTarget.value)}
									/>
								{/each}
							</div>
						{/if}
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.panel {
		border: 1px solid #1e293b;
		background: #111827;
		border-radius: 0.5rem;
		padding: 0.75rem;
	}

	h2 {
		font-size: 0.9rem;
		margin: 0 0 0.4rem;
		color: #cbd5e1;
	}

	.empty {
		color: #94a3b8;
		margin: 0;
		font-size: 0.85rem;
	}

	.controls-list {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.control {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.82rem;
		color: #e2e8f0;
	}

	.name {
		color: #cbd5e1;
	}

	.inline {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		cursor: pointer;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.row input[type='range'] {
		flex: 1;
		min-inline-size: 80px;
	}

	.row input[type='number'] {
		inline-size: 5rem;
	}

	.vec3 input[type='number'] {
		inline-size: 4.2rem;
	}

	input[type='number'],
	select {
		font: inherit;
		padding: 0.2rem 0.35rem;
		border-radius: 0.375rem;
		border: 1px solid #475569;
		background: #1e293b;
		color: #e2e8f0;
	}

	input[type='color'] {
		inline-size: 3rem;
		block-size: 1.8rem;
		padding: 0;
		border: 1px solid #475569;
		border-radius: 0.375rem;
		background: #1e293b;
	}

	.value {
		font-variant-numeric: tabular-nums;
		color: #94a3b8;
		min-inline-size: 2.5rem;
		text-align: end;
	}

	.action {
		font: inherit;
		font-size: 0.85rem;
		padding: 0.35rem 0.8rem;
		border-radius: 0.375rem;
		border: 1px solid #475569;
		background: #1e293b;
		color: #e2e8f0;
		cursor: pointer;
	}
</style>
