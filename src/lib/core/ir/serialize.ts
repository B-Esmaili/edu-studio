// Canonical document serialization (IR-005, docs section 6.13).
// Two equal documents produce the same bytes: keys have a fixed order, nested
// objects are sorted, and the output ends with a newline. That makes tests,
// diffs and file round-trips stable.

import type { SceneDocument } from './types.ts';

/** Top-level key order of a serialized document (section 6.2 example order). */
export const DOCUMENT_KEY_ORDER: readonly string[] = [
	'format',
	'irVersion',
	'id',
	'revision',
	'defaultLocale',
	'meta',
	'modules',
	'settings',
	'parameters',
	'definitions',
	'nodes',
	'simulations',
	'animations',
	'timelineGroups',
	'interactions',
	'assets'
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Code-unit order, not localeCompare: the same on every platform. */
function compareKeys(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function orderKeys(keys: string[], keyOrder?: readonly string[]): string[] {
	if (!keyOrder) return [...keys].sort(compareKeys);
	const rank = new Map(keyOrder.map((key, index) => [key, index] as const));
	return [...keys].sort((a, b) => {
		const rankA = rank.get(a);
		const rankB = rank.get(b);
		if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
		if (rankA !== undefined) return -1;
		if (rankB !== undefined) return 1;
		return compareKeys(a, b);
	});
}

function canonicalValue(value: unknown, keyOrder?: readonly string[]): unknown {
	if (Array.isArray(value)) return value.map((item) => canonicalValue(item));
	if (!isPlainObject(value)) return value;
	const keys = orderKeys(
		Object.keys(value).filter((key) => value[key] !== undefined),
		keyOrder
	);
	const out: Record<string, unknown> = {};
	for (const key of keys) out[key] = canonicalValue(value[key]);
	return out;
}

/** Plain JSON form of a document with canonical key order (undefined values dropped). */
export function canonicalizeDocument(document: SceneDocument): Record<string, unknown> {
	return canonicalValue(document, DOCUMENT_KEY_ORDER) as Record<string, unknown>;
}

/** Canonical UTF-8 JSON text for a `.eduscene.json` file. Always ends with "\n". */
export function serializeDocument(document: SceneDocument): string {
	return `${JSON.stringify(canonicalizeDocument(document), null, 2)}\n`;
}
