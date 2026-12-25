// IR-005 serialization tests: fixed key order, stable bytes, newline and a
// lossless round-trip through the schema parser.

import { describe, expect, it } from 'vitest';
import { parseSceneDocument } from '../../../src/lib/core/ir/schema.ts';
import {
	DOCUMENT_KEY_ORDER,
	canonicalizeDocument,
	serializeDocument
} from '../../../src/lib/core/ir/serialize.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';
import { fixture } from '../scene/helpers.ts';

function reverseKeys(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(reverseKeys);
	if (value !== null && typeof value === 'object') {
		const source = value as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(source).reverse()) out[key] = reverseKeys(source[key]);
		return out;
	}
	return value;
}

describe('serializeDocument (IR-005)', () => {
	it('writes top-level keys in the fixed document order', () => {
		const parsed = JSON.parse(serializeDocument(fixture())) as Record<string, unknown>;
		const expected = DOCUMENT_KEY_ORDER.filter((key) => key in parsed);
		expect(Object.keys(parsed)).toEqual(expected);
		expect(Object.keys(parsed).slice(0, 4)).toEqual(['format', 'irVersion', 'id', 'revision']);
		expect(Object.keys(parsed).at(-1)).toBe('assets');
	});

	it('sorts nested object keys and keeps array order', () => {
		const parsed = JSON.parse(serializeDocument(fixture())) as SceneDocument;
		expect(Object.keys(parsed.nodes[0]!)).toEqual(['children', 'id', 'transform', 'type']);
		expect(parsed.nodes[0]!.children!.map((child) => child.id)).toEqual([
			'sphere-a',
			'arrow-a',
			'title-en',
			'title-fa',
			'label-en',
			'label-fa'
		]);
	});

	it('ends with a newline and is stable across calls', () => {
		const doc = fixture();
		const first = serializeDocument(doc);
		const second = serializeDocument(doc);
		expect(first.endsWith('\n')).toBe(true);
		expect(first).toBe(second);
		expect(JSON.parse(first)).toEqual(doc);
	});

	it('gives the same bytes for equal documents built in a different key order', () => {
		const doc = fixture();
		const reordered = reverseKeys(doc) as SceneDocument;
		expect(Object.keys(reordered)).not.toEqual(Object.keys(doc));
		expect(serializeDocument(reordered)).toBe(serializeDocument(doc));
	});

	it('round-trips through the schema parser without loss', () => {
		const doc = fixture();
		const text = serializeDocument(doc);
		const parsed = parseSceneDocument(JSON.parse(text));
		expect(parsed).toEqual(doc);
		expect(serializeDocument(parsed)).toBe(text);
	});

	it('drops undefined optional values', () => {
		const doc = fixture();
		const meta: Record<string, unknown> = { ...doc.meta, description: undefined };
		const withUndefined = { ...doc, meta } as unknown as SceneDocument;
		const parsed = JSON.parse(serializeDocument(withUndefined)) as SceneDocument;
		expect(Object.hasOwn(parsed.meta, 'description')).toBe(false);
		expect(parsed).toEqual(doc);
		expect(parseSceneDocument(parsed)).toEqual(doc);
	});

	it('canonicalizeDocument returns the canonical plain object', () => {
		const canonical = canonicalizeDocument(fixture());
		expect(Object.keys(canonical)[0]).toBe('format');
		expect(canonical.irVersion).toBe(1);
	});
});
