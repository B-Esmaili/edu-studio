// IR-005 tests: canonical serialization (fixed key order, stable bytes).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalizeValue, serializeDocument } from '../../../src/lib/core/ir/serialize.ts';
import { parseSceneDocument } from '../../../src/lib/core/ir/schema.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

type Mutable = Record<string, any>;
type Doc = SceneDocument & Mutable;

const FIXTURE_PATH = join(process.cwd(), 'tests', 'fixtures', 'ir', 'rotation-scene.json');

function loadDoc(): Doc {
	return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as Doc;
}

/** Rebuild every object with its keys in reverse insertion order. */
function reverseKeys(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(reverseKeys);
	if (value !== null && typeof value === 'object') {
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(value).reverse()) {
			out[key] = reverseKeys((value as Record<string, unknown>)[key]);
		}
		return out;
	}
	return value;
}

describe('serializeDocument', () => {
	it('is deterministic, ends with one LF newline and uses no CR', () => {
		const doc = loadDoc();
		const text = serializeDocument(doc);
		expect(text).toBe(serializeDocument(doc));
		expect(text.endsWith('\n')).toBe(true);
		expect(text.endsWith('\n\n')).toBe(false);
		expect(text.includes('\r')).toBe(false);
	});

	it('sorts object keys and keeps array order', () => {
		const doc = loadDoc();
		const text = serializeDocument(doc);
		const parsed = JSON.parse(text) as Mutable;
		const rootKeys = Object.keys(parsed);
		expect(rootKeys).toEqual([...rootKeys].sort());
		const vector = parsed.nodes[1];
		expect(parsed.nodes.map((node: Mutable) => node.id)).toEqual(['axes', 'vec-a', 'title']);
		expect(Object.keys(vector.props)).toEqual(['color', 'end', 'label', 'start']);
		expect(Object.keys(parsed.animations[0])).toEqual([...Object.keys(parsed.animations[0])].sort());
	});

	it('produces the same bytes for equal documents with a different key order', () => {
		const doc = loadDoc();
		const expected = serializeDocument(doc);
		expect(serializeDocument(reverseKeys(doc) as Doc)).toBe(expected);
	});

	it('matches JSON.stringify of the sorted document with two-space indent', () => {
		const doc = loadDoc();
		const text = serializeDocument(doc);
		expect(text).toBe(JSON.stringify(JSON.parse(text), null, 2) + '\n');
	});

	it('round trips through the schema parser', () => {
		const doc = loadDoc();
		const parsed = parseSceneDocument(JSON.parse(serializeDocument(doc)));
		expect(parsed).toEqual(doc);
		expect(serializeDocument(parsed)).toBe(serializeDocument(doc));
	});

	it('drops undefined object values and sorts nested records', () => {
		const value = { z: 1, a: { y: 2, x: 3 }, list: [{ b: 1, a: 2 }], skip: undefined };
		expect(canonicalizeValue(value)).toEqual({
			a: { x: 3, y: 2 },
			list: [{ a: 2, b: 1 }],
			z: 1
		});
		const doc = loadDoc();
		(doc.meta as Mutable).note = undefined;
		expect(serializeDocument(doc)).not.toContain('"note"');
	});
});
