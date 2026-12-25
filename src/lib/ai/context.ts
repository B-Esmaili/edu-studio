// Context assembly (AI-005, docs section 16.2): system prompt + a compact
// capability index built from the registry descriptor. The full catalog and
// full schemas never go into the system prompt.

import type { CapabilityDescriptor } from '../core/module/sdk.ts';
import { PERSIAN_GUIDE, SCENE_GUIDE, SYSTEM_PROMPT } from './prompts.ts';

export const MAX_INDEX_TOKENS = 2500;

/** Rough token estimate used for budget checks (4 characters per token). */
export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

export function capabilityIndexLines(descriptor: CapabilityDescriptor): string[] {
	const lines: string[] = [];
	for (const [kind, entries] of Object.entries(descriptor.kinds)) {
		const sorted = [...entries].sort((a, b) => a.id.localeCompare(b.id));
		for (const entry of sorted) {
			const tags = entry.tags.length > 0 ? ` [${entry.tags.join(', ')}]` : '';
			lines.push(`- ${entry.id} (${kind}) - ${entry.summary}${tags}`);
		}
	}
	return lines;
}

/** One line per capability, capped to the token budget. */
export function buildCapabilityIndex(descriptor: CapabilityDescriptor): string {
	const lines = capabilityIndexLines(descriptor);
	const kept: string[] = [];
	let used = 0;
	for (const line of lines) {
		const cost = estimateTokens(line);
		if (used + cost > MAX_INDEX_TOKENS) break;
		kept.push(line);
		used += cost;
	}
	if (kept.length < lines.length) {
		kept.push(`- ... ${lines.length - kept.length} more capabilities (call discover_capabilities)`);
	}
	return kept.join('\n');
}

export interface SystemPromptOptions {
	descriptor: CapabilityDescriptor;
	/** Include the Persian content guide (default true). */
	persianGuide?: boolean;
}

export function buildSystemPrompt(options: SystemPromptOptions): string {
	const sections = [
		SYSTEM_PROMPT.trim(),
		`## Capability index\n${buildCapabilityIndex(options.descriptor)}`,
		SCENE_GUIDE.trim()
	];
	if (options.persianGuide !== false) sections.push(PERSIAN_GUIDE.trim());
	return sections.join('\n\n');
}
