// Pure export preflight checks (EXPORT-003/005, docs section 18.3 step 1).
// Browser capability detection lives in render/export/pipeline.ts; this module
// maps the facts and the export plan to localized issues.

import type { MessageKey } from '../i18n/catalog.ts';
import type { ExportPreset } from './presets.ts';
import { createExportPlan, type ExportPlan } from './timing.ts';

export type ExportMode = 'video' | 'png' | 'recorder';

export type ExportIssueCode =
	| 'EXPORT_BROWSER_UNSUPPORTED'
	| 'EXPORT_CODEC_UNSUPPORTED'
	| 'EXPORT_CANVAS_UNAVAILABLE'
	| 'EXPORT_NO_FRAMES'
	| 'EXPORT_SCENE_ERRORS'
	| 'EXPORT_MISSING_GLYPHS'
	| 'EXPORT_LONG';

export interface ExportPreflightIssue {
	code: ExportIssueCode;
	severity: 'error' | 'warning';
	messageKey: MessageKey;
	params?: Record<string, string | number | boolean>;
}

export interface ExportCapabilities {
	/** WebCodecs / MediaRecorder / canvas support needed by the mode. */
	browserSupported: boolean;
	/** At least one suitable video codec (video mode), or canvas support for PNG. */
	codecSupported: boolean;
	canvas2d: boolean;
	mediaRecorder?: boolean;
}

export interface ExportPreflightInput {
	preset: ExportPreset;
	duration: number;
	/** Export mode; default 'video'. */
	mode?: ExportMode;
	capabilities: ExportCapabilities;
	/** Compile and runtime issues for the scene. */
	sceneIssues?: ReadonlyArray<{ severity?: string; code?: string | number }>;
	missingGlyphs?: number;
}

export interface ExportPreflightResult {
	ok: boolean;
	plan: ExportPlan;
	mode: ExportMode;
	issues: ExportPreflightIssue[];
}

function issue(
	code: ExportIssueCode,
	severity: 'error' | 'warning',
	messageKey: MessageKey,
	params?: Record<string, string | number | boolean>
): ExportPreflightIssue {
	return { code, severity, messageKey, ...(params !== undefined ? { params } : {}) };
}

/** Evaluate preflight rules. Errors block the export; warnings do not. */
export function checkExportPreflight(input: ExportPreflightInput): ExportPreflightResult {
	const mode = input.mode ?? 'video';
	const plan = createExportPlan(input.preset, input.duration);
	const issues: ExportPreflightIssue[] = [];

	if (!Number.isFinite(input.duration) || input.duration < 0 || plan.frameCount === 0) {
		issues.push(issue('EXPORT_NO_FRAMES', 'error', 'export.errorNoFrames'));
	}
	if (!input.capabilities.canvas2d) {
		issues.push(issue('EXPORT_CANVAS_UNAVAILABLE', 'error', 'export.errorCanvas'));
	}
	if (!input.capabilities.browserSupported) {
		issues.push(issue('EXPORT_BROWSER_UNSUPPORTED', 'error', 'export.errorBrowser'));
	} else if (!input.capabilities.codecSupported) {
		issues.push(
			issue(
				'EXPORT_CODEC_UNSUPPORTED',
				'error',
				mode === 'video' ? 'export.errorCodec' : 'export.errorBrowser'
			)
		);
	}
	const sceneErrors = (input.sceneIssues ?? []).filter((item) => item.severity === 'error');
	if (sceneErrors.length > 0) {
		issues.push(
			issue('EXPORT_SCENE_ERRORS', 'error', 'export.errorScene', { count: sceneErrors.length })
		);
	}
	if ((input.missingGlyphs ?? 0) > 0) {
		issues.push(
			issue('EXPORT_MISSING_GLYPHS', 'error', 'export.errorGlyphs', {
				count: input.missingGlyphs ?? 0
			})
		);
	}
	if (plan.longWarning) {
		issues.push(
			issue('EXPORT_LONG', 'warning', 'export.warnLong', {
				minutes: Math.round(plan.duration / 60)
			})
		);
	}

	return {
		ok: issues.every((item) => item.severity !== 'error'),
		plan,
		mode,
		issues
	};
}
