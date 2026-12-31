// Export presets (EXPORT-003, docs sections 18.4). Pure data, no browser APIs.

import type { MessageKey } from '../i18n/catalog.ts';

export type ExportPresetId = 'standard' | 'smooth' | 'cinema' | 'qhd' | 'qhd60';

export interface ExportPreset {
	id: ExportPresetId;
	width: number;
	height: number;
	fps: number;
	labelKey: MessageKey;
}

export const EXPORT_PRESETS: readonly ExportPreset[] = [
	{ id: 'standard', width: 1920, height: 1080, fps: 30, labelKey: 'export.presetStandard' },
	{ id: 'smooth', width: 1920, height: 1080, fps: 60, labelKey: 'export.presetSmooth' },
	{ id: 'cinema', width: 1920, height: 1080, fps: 24, labelKey: 'export.presetCinema' },
	{ id: 'qhd', width: 2560, height: 1440, fps: 30, labelKey: 'export.presetQhd' },
	{ id: 'qhd60', width: 2560, height: 1440, fps: 60, labelKey: 'export.presetQhd60' }
];

export const DEFAULT_EXPORT_PRESET: ExportPresetId = 'standard';

export function getExportPreset(id: string): ExportPreset | undefined {
	return EXPORT_PRESETS.find((preset) => preset.id === id);
}

export function resolveExportPreset(preset: ExportPresetId | ExportPreset): ExportPreset {
	if (typeof preset !== 'string') return preset;
	const found = getExportPreset(preset);
	if (!found) throw new Error(`Unknown export preset: ${preset}`);
	return found;
}
