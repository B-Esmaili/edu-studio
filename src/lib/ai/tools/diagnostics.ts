// Model-facing diagnostics (docs sections 16.3, 16.5, AI-002/AI-003).
//
// Diagnostics are compact and deterministic: code, severity, path, ids,
// message, hint and suggestion. At most 20 items are returned with a
// `truncated` flag.

import type { Diagnostic, DiagnosticCode, Severity } from '../../core/ir/diagnostics.ts';
import { localizeDiagnostic } from '../../core/i18n/t.ts';

export const MAX_MODEL_DIAGNOSTICS = 20;

export interface ModelDiagnostic {
	code: DiagnosticCode;
	severity: Severity;
	path?: string;
	nodeId?: string;
	animationId?: string;
	params?: Record<string, string | number>;
	message: string;
	hint?: string;
	suggestion?: unknown;
}

export interface CompactIssues {
	issues: ModelDiagnostic[];
	truncated: boolean;
	total: number;
}

const SEVERITY_RANK: Record<Severity, number> = { info: 0, warning: 1, error: 2 };

function appLocale(locale: string | undefined): 'en' | 'fa' {
	return locale?.toLowerCase().startsWith('fa') ? 'fa' : 'en';
}

export function compactDiagnostic(diagnostic: Diagnostic, locale?: string): ModelDiagnostic {
	return {
		code: diagnostic.code,
		severity: diagnostic.severity,
		...(diagnostic.path !== undefined ? { path: diagnostic.path } : {}),
		...(diagnostic.nodeId !== undefined ? { nodeId: diagnostic.nodeId } : {}),
		...(diagnostic.animationId !== undefined ? { animationId: diagnostic.animationId } : {}),
		...(diagnostic.params !== undefined ? { params: diagnostic.params } : {}),
		message: localizeDiagnostic(appLocale(locale), diagnostic),
		...(diagnostic.hint !== undefined ? { hint: diagnostic.hint } : {}),
		...(diagnostic.suggestion !== undefined ? { suggestion: diagnostic.suggestion } : {})
	};
}

export interface CompactIssuesOptions {
	/** Minimum severity. 'error' keeps only errors, 'warning' keeps warnings and errors. Default: all. */
	minSeverity?: 'error' | 'warning';
	limit?: number;
	locale?: string;
}

export function compactIssues(
	issues: readonly Diagnostic[],
	options: CompactIssuesOptions = {}
): CompactIssues {
	const minRank = options.minSeverity !== undefined ? SEVERITY_RANK[options.minSeverity] : 0;
	const limit = options.limit ?? MAX_MODEL_DIAGNOSTICS;
	const filtered = issues.filter((issue) => SEVERITY_RANK[issue.severity] >= minRank);
	const shown = filtered.slice(0, limit).map((issue) => compactDiagnostic(issue, options.locale));
	return {
		issues: shown,
		truncated: filtered.length > shown.length,
		total: filtered.length
	};
}

/** Deduplicate diagnostics by code, path, animation id and severity, keeping order. */
export function mergeIssues(...lists: readonly (readonly Diagnostic[])[]): Diagnostic[] {
	const seen = new Set<string>();
	const out: Diagnostic[] = [];
	for (const list of lists) {
		for (const issue of list) {
			const key = `${issue.severity}|${issue.code}|${issue.path ?? ''}|${issue.animationId ?? ''}|${issue.nodeId ?? ''}`;
			if (seen.has(key)) continue;
			seen.add(key);
			out.push(issue);
		}
	}
	return out;
}
