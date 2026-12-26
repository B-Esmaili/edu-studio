// Prompt files and context assembly (docs sections 16.2, 16.7, AI-005).
//
// Prompts are versioned Markdown files. The static system prompt holds rules
// only. The capability index (one line per capability) and a compact scene
// summary are added per call so prompts stay small.

import systemMd from './system.md?raw';
import sceneGuideMd from './sceneGuide.md?raw';
import persianGuideMd from './persianGuide.md?raw';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import type { SceneDocument } from '../../core/ir/types.ts';
import { readSceneSummary } from '../tools/readScene.ts';

export const PROMPT_VERSION = 2;

export const PROMPTS = {
	version: PROMPT_VERSION,
	system: systemMd,
	sceneGuide: sceneGuideMd,
	persianGuide: persianGuideMd
} as const;

export const CAPABILITY_INDEX_TOKEN_BUDGET = 2500;

/** Rough token estimate: about 4 characters per token. */
export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

export interface CapabilityIndexOptions {
	/** Only include capabilities under these module ids (first id segment). */
	modules?: readonly string[];
	maxEntries?: number;
}

export interface CapabilityIndexResult {
	text: string;
	entryCount: number;
	truncated: boolean;
	tokens: number;
}

const DEFAULT_MAX_INDEX_ENTRIES = 200;

function moduleOf(id: string): string {
	const dot = id.indexOf('.');
	return dot > 0 ? id.slice(0, dot) : id;
}

/**
 * Build a compact capability index from the registry descriptor:
 * one line per entry (`id - title - summary [tags]`), grouped by module.
 * Deterministic; filtered by module and capped by entry count.
 */
export function buildCapabilityIndex(
	registry: ModuleRegistry | undefined,
	options: CapabilityIndexOptions = {}
): CapabilityIndexResult {
	if (!registry) return { text: '', entryCount: 0, truncated: false, tokens: 0 };
	const descriptor = registry.capabilityDescriptor();
	const modules = options.modules !== undefined ? new Set(options.modules) : null;
	const maxEntries = options.maxEntries ?? DEFAULT_MAX_INDEX_ENTRIES;
	const groups = new Map<string, string[]>();
	const kinds = ['node', 'animation', 'simulation', 'interaction', 'operation'] as const;
	let entryCount = 0;
	let truncated = false;

	for (const kind of kinds) {
		for (const entry of descriptor.kinds[kind]) {
			const module = moduleOf(entry.id);
			if (modules !== null && !modules.has(module)) continue;
			if (entryCount >= maxEntries) {
				truncated = true;
				break;
			}
			const tags = entry.tags.length > 0 ? ` [${entry.tags.join(', ')}]` : '';
			const line = `${entry.id} - ${entry.title} - ${entry.summary}${tags}`;
			const list = groups.get(module);
			if (list) list.push(line);
			else groups.set(module, [line]);
			entryCount += 1;
		}
		if (truncated) break;
	}

	const moduleIds = [...groups.keys()].sort();
	const lines: string[] = [];
	for (const moduleId of moduleIds) {
		lines.push(`### ${moduleId}`);
		for (const line of groups.get(moduleId) ?? []) lines.push(`- ${line}`);
	}
	if (truncated) lines.push(`... more capabilities omitted (${maxEntries} shown)`);
	const text = lines.join('\n');
	return { text, entryCount, truncated, tokens: estimateTokens(text) };
}

export interface SystemPromptOptions {
	registry?: ModuleRegistry;
	document: SceneDocument;
	contentLocale?: string;
	/** Optional explicit capability index text (default: built from the registry). */
	capabilityIndex?: string;
}

/**
 * Assemble the system message for one provider call: static rules, guides,
 * the capability index and a compact scene summary.
 */
export function buildSystemPrompt(options: SystemPromptOptions): string {
	const locale = options.contentLocale ?? options.document.defaultLocale;
	const index = options.capabilityIndex ?? buildCapabilityIndex(options.registry).text;
	const summary = readSceneSummary(options.document);
	const parts: string[] = [PROMPTS.system.trim(), PROMPTS.sceneGuide.trim()];
	if (locale.toLowerCase().startsWith('fa')) parts.push(PROMPTS.persianGuide.trim());
	parts.push('## Capabilities\n' + (index.length > 0 ? index : '(no capabilities registered)'));
	parts.push('## Current scene\n' + summary);
	return parts.join('\n\n');
}
