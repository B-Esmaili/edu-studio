// Canonical serialization for scene documents (docs section 6.13, IR-005).
//
// Canonical form:
// - Object keys are sorted by UTF-16 code unit (like RFC 8785 JCS). The same
//   document with a different key order gives the same bytes.
// - Array order is kept (node order, children order, keyframes).
// - Two-space indent, LF line endings, and one trailing newline.
// - `undefined` object values are dropped, as JSON.stringify does.

import type { SceneDocument } from './types.ts';

/** Deep copy of a JSON value with every object's keys sorted. */
export function canonicalizeValue(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map((item) => canonicalizeValue(item));
	}
	if (value !== null && typeof value === 'object') {
		const source = value as Record<string, unknown>;
		const sorted: Record<string, unknown> = {};
		for (const key of Object.keys(source).sort()) {
			const child = source[key];
			if (child === undefined) continue;
			sorted[key] = canonicalizeValue(child);
		}
		return sorted;
	}
	return value;
}

/**
 * Serialize a scene document to its canonical JSON text. Equal documents
 * always produce the same bytes. The result ends with a single "\n".
 */
export function serializeDocument(doc: SceneDocument): string {
	return JSON.stringify(canonicalizeValue(doc), null, 2) + '\n';
}
