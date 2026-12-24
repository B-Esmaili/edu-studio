// Compact scene reading for the model (docs section 16.3, AI-002).
//
// read_scene returns a small JSON summary of the document: settings, a node
// tree with ids and types, animations, parameters, interactions, simulations
// and optionally issues and duration. Large arrays are capped and marked with
// `truncated`. Nothing here changes the document.

import type { Diagnostic } from '../../core/ir/diagnostics.ts';
import type { SceneDocument, SceneNode } from '../../core/ir/types.ts';
import { compactIssues, type CompactIssues } from './diagnostics.ts';

export type ReadSceneSection =
	| 'tree'
	| 'animations'
	| 'params'
	| 'interactions'
	| 'simulations'
	| 'issues'
	| 'settings';

export const READ_SCENE_SECTIONS: readonly ReadSceneSection[] = [
	'tree',
	'animations',
	'params',
	'interactions',
	'simulations',
	'issues',
	'settings'
];

export const DEFAULT_READ_SCENE_SECTIONS: readonly ReadSceneSection[] = [
	'tree',
	'animations',
	'params',
	'interactions',
	'simulations',
	'settings'
];

export const MAX_READ_ARRAY_ITEMS = 50;
export const MAX_READ_TREE_NODES = 200;
const MAX_STRING_LENGTH = 300;
const MAX_COMPACT_DEPTH = 8;

export interface CompactNode {
	id: string;
	type: string;
	props?: Record<string, unknown>;
	children?: CompactNode[];
}

export interface ReadSceneOptions {
	include?: readonly ReadSceneSection[];
	issues?: readonly Diagnostic[];
	duration?: number;
}

export interface ReadSceneOutput {
	revision: number;
	defaultLocale: string;
	truncated?: boolean;
	duration?: number;
	settings?: Record<string, unknown>;
	nodes?: CompactNode[];
	animations?: Record<string, unknown>[];
	parameters?: unknown[];
	interactions?: unknown[];
	simulations?: unknown[];
	issues?: CompactIssues;
}

function compactString(value: string): string {
	return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH - 3)}...` : value;
}

/** Cap arrays at 50 items and shorten long strings; deterministic. */
export function compactValue(value: unknown, depth = 0): unknown {
	if (value === null || value === undefined) return value;
	if (typeof value === 'string') return compactString(value);
	if (typeof value === 'number' || typeof value === 'boolean') return value;
	if (depth >= MAX_COMPACT_DEPTH) return '[depth]';
	if (Array.isArray(value)) {
		const shown = value
			.slice(0, MAX_READ_ARRAY_ITEMS)
			.map((item) => compactValue(item, depth + 1));
		if (value.length > MAX_READ_ARRAY_ITEMS) {
			shown.push(`+${value.length - MAX_READ_ARRAY_ITEMS} more`);
		}
		return shown;
	}
	if (typeof value === 'object') {
		const out: Record<string, unknown> = {};
		for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
			if (child === undefined) continue;
			out[key] = compactValue(child, depth + 1);
		}
		return out;
	}
	return String(value);
}

function compactRecord(value: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [key, child] of Object.entries(value)) {
		if (child === undefined) continue;
		out[key] = compactValue(child);
	}
	return out;
}

function capArray<T>(items: readonly T[], counter: { truncated: boolean }): T[] {
	if (items.length <= MAX_READ_ARRAY_ITEMS) return [...items];
	counter.truncated = true;
	return items.slice(0, MAX_READ_ARRAY_ITEMS);
}

function treeNodes(
	nodes: readonly SceneNode[],
	counter: { truncated: boolean; count: number }
): CompactNode[] {
	const out: CompactNode[] = [];
	for (const node of nodes) {
		if (counter.count >= MAX_READ_TREE_NODES) {
			counter.truncated = true;
			break;
		}
		counter.count += 1;
		const props =
			node.props !== undefined && Object.keys(node.props).length > 0
				? compactRecord(node.props as Record<string, unknown>)
				: undefined;
		const item: CompactNode = {
			id: node.id,
			type: node.type,
			...(props !== undefined ? { props } : {})
		};
		if (node.children && node.children.length > 0) {
			item.children = treeNodes(node.children, counter);
		}
		out.push(item);
	}
	return out;
}

function compactAnimation(animation: SceneDocument['animations'][number]): Record<string, unknown> {
	const record = animation as unknown as Record<string, unknown>;
	const keys = [
		'id',
		'target',
		'kind',
		'property',
		'start',
		'duration',
		'delay',
		'ease',
		'fill',
		'priority',
		'group',
		'loop'
	] as const;
	const out: Record<string, unknown> = {};
	for (const key of keys) {
		if (record[key] !== undefined) out[key] = compactValue(record[key]);
	}
	const keyCount = Array.isArray(record.keys) ? record.keys.length : 0;
	if (keyCount > 0) out.keyCount = keyCount;
	return out;
}

function compactSettings(settings: SceneDocument['settings']): Record<string, unknown> {
	return compactRecord(settings as unknown as Record<string, unknown>);
}

/** Build the compact read_scene output for a document. */
export function readScene(document: SceneDocument, options: ReadSceneOptions = {}): ReadSceneOutput {
	const include = new Set<ReadSceneSection>(options.include ?? DEFAULT_READ_SCENE_SECTIONS);
	const counter = { truncated: false, count: 0 };
	const out: ReadSceneOutput = {
		revision: document.revision,
		defaultLocale: document.defaultLocale
	};
	if (include.has('settings')) out.settings = compactSettings(document.settings);
	if (include.has('tree')) out.nodes = treeNodes(document.nodes, counter);
	if (include.has('animations')) {
		out.animations = capArray(document.animations.map(compactAnimation), counter);
	}
	if (include.has('params')) out.parameters = capArray(document.parameters.map((p) => compactValue(p)), counter);
	if (include.has('interactions')) {
		out.interactions = capArray(document.interactions.map((item) => compactValue(item)), counter);
	}
	if (include.has('simulations')) {
		out.simulations = capArray(document.simulations.map((item) => compactValue(item)), counter);
	}
	if (include.has('issues')) out.issues = compactIssues(options.issues ?? []);
	if (include.has('issues') && options.duration !== undefined) out.duration = options.duration;
	if (counter.truncated) out.truncated = true;
	return out;
}

function plainText(value: unknown): string {
	if (typeof value === 'string') return value;
	if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
		const record = value as Record<string, unknown>;
		if (typeof record.text === 'string') return record.text;
		if (record.localized !== null && typeof record.localized === 'object') {
			const map = record.localized as Record<string, unknown>;
			const firstKey = Object.keys(map).sort()[0];
			const first = firstKey !== undefined ? map[firstKey] : undefined;
			if (first !== null && typeof first === 'object' && typeof (first as Record<string, unknown>).text === 'string') {
				return (first as Record<string, unknown>).text as string;
			}
		}
	}
	return '';
}

export function sceneTitle(document: SceneDocument): string {
	return plainText(document.meta.title);
}

/**
 * Short text summary for the system prompt: title, revision, locale, settings,
 * node lines (indented), animations and parameters. Bounded for large scenes.
 */
export function readSceneSummary(document: SceneDocument): string {
	const lines: string[] = [];
	const title = sceneTitle(document);
	lines.push(`Scene "${title}" (revision ${document.revision}, locale ${document.defaultLocale})`);
	const settings = document.settings as Record<string, unknown>;
	const parts: string[] = [];
	if (settings.width !== undefined && settings.height !== undefined) parts.push(`${settings.width}x${settings.height}`);
	if (settings.fps !== undefined) parts.push(`${settings.fps} fps`);
	if (typeof settings.background === 'string') parts.push(`background ${settings.background}`);
	if (parts.length > 0) lines.push(`Settings: ${parts.join(', ')}`);

	let nodeCount = 0;
	const addNodes = (nodes: readonly SceneNode[], depth: number): void => {
		for (const node of nodes) {
			if (nodeCount >= 40) return;
			nodeCount += 1;
			lines.push(`${'  '.repeat(depth)}- ${node.id} (${node.type})`);
			if (node.children) addNodes(node.children, depth + 1);
		}
	};
	lines.push(`Nodes (${document.nodes.length} root):`);
	if (document.nodes.length === 0) lines.push('  (none)');
	addNodes(document.nodes, 1);

	lines.push(`Animations (${document.animations.length}):`);
	for (const animation of document.animations.slice(0, 20)) {
		lines.push(
			`  - ${animation.id} ${animation.kind} -> ${animation.target} at ${animation.start}s for ${animation.duration}s`
		);
	}
	if (document.animations.length > 20) lines.push(`  ... ${document.animations.length - 20} more`);
	if (document.parameters.length > 0) {
		lines.push(`Parameters (${document.parameters.length}):`);
		for (const parameter of document.parameters.slice(0, 20)) {
			const record = parameter as unknown as Record<string, unknown>;
			lines.push(`  - ${parameter.id} (${String(record.type ?? 'unknown')})`);
		}
	}
	return lines.join('\n');
}
