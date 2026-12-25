// IR-005 load path tests: save -> load round-trip, invalid JSON, schema
// diagnostics, future versions and migrated input.

import { describe, expect, it } from 'vitest';
import type { MigrationTable } from '../../../src/lib/core/ir/migrate.ts';
import { serializeDocument } from '../../../src/lib/core/ir/serialize.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';
import { loadSceneDocument, loadSceneDocumentFromValue } from '../../../src/lib/core/scene/load.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import { fixture } from './helpers.ts';

const REGISTRY = createCoreRegistry();

function codes(result: { issues: { code: string }[] }): string[] {
	return result.issues.map((issue) => issue.code);
}

describe('loadSceneDocument (IR-005)', () => {
	it('loads a saved scene and saves it back to the same bytes', () => {
		const text = serializeDocument(fixture());
		const result = loadSceneDocument(text, { registry: REGISTRY });
		expect(result.ok).toBe(true);
		expect(result.issues).toEqual([]);
		expect(result.document).toBeDefined();
		expect(result.migratedFrom).toBeUndefined();
		expect(serializeDocument(result.document!)).toBe(text);
	});

	it('accepts a leading byte-order mark', () => {
		const result = loadSceneDocument(`\uFEFF${serializeDocument(fixture())}`, {
			registry: REGISTRY
		});
		expect(result.ok).toBe(true);
		expect(result.document).toBeDefined();
	});

	it('rejects invalid JSON with IR_SCHEMA and no document', () => {
		const result = loadSceneDocument('{ not json');
		expect(result.ok).toBe(false);
		expect(result.document).toBeUndefined();
		expect(codes(result)).toEqual(['IR_SCHEMA']);
		expect(result.issues[0]!.hint).toContain('Invalid JSON');
	});

	it('rejects non-text input', () => {
		const result = loadSceneDocument(42 as unknown as string);
		expect(result.ok).toBe(false);
		expect(codes(result)).toEqual(['IR_SCHEMA']);
		expect(result.issues[0]!.hint).toContain('must be text');
	});

	it('reports schema diagnostics and no document for invalid content', () => {
		const result = loadSceneDocumentFromValue({ ...fixture(), nodes: 'bad' });
		expect(result.ok).toBe(false);
		expect(result.document).toBeUndefined();
		expect(codes(result)).toContain('IR_SCHEMA');
	});

	it('reports semantic validation errors too', () => {
		const doc = fixture();
		const broken = {
			...doc,
			animations: [
				{
					id: 'bad-target',
					target: 'missing-node',
					kind: 'set',
					property: 'opacity',
					to: 1,
					start: 0,
					duration: 0
				}
			]
		};
		const result = loadSceneDocumentFromValue(broken, { registry: REGISTRY });
		expect(result.ok).toBe(false);
		expect(codes(result)).toContain('ANIM_TARGET_MISSING');
	});

	it('rejects a future version with IR_VERSION_UNSUPPORTED', () => {
		const result = loadSceneDocumentFromValue({ ...fixture(), irVersion: 2 });
		expect(result.ok).toBe(false);
		expect(result.document).toBeUndefined();
		expect(codes(result)).toEqual(['IR_VERSION_UNSUPPORTED']);
	});

	it('migrates an old version before validation and reports migratedFrom', () => {
		const migrations: MigrationTable = {
			0: (doc) => ({ ...doc, meta: { title: 'Migrated title' } })
		};
		const oldDoc = { ...fixture(), irVersion: 0 } as unknown as SceneDocument;
		const result = loadSceneDocumentFromValue(oldDoc, { registry: REGISTRY, migrations });
		expect(result.ok).toBe(true);
		expect(result.migratedFrom).toBe(0);
		expect(result.document!.irVersion).toBe(1);
		expect(result.document!.meta.title).toBe('Migrated title');
		// The input stays at the old version until the caller saves it.
		expect(oldDoc.irVersion).toBe(0);
	});

	it('returns no document when a migrated result fails validation', () => {
		const migrations: MigrationTable = {
			0: (doc) => {
				const { meta: _meta, ...rest } = doc;
				return rest;
			}
		};
		const result = loadSceneDocumentFromValue(
			{ ...fixture(), irVersion: 0 },
			{ registry: REGISTRY, migrations }
		);
		expect(result.ok).toBe(false);
		expect(result.document).toBeUndefined();
		expect(result.migratedFrom).toBe(0);
		expect(codes(result)).toContain('IR_SCHEMA');
	});
});
