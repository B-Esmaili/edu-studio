// IR-005 migration framework tests: current-version passthrough, rejection of
// future versions, migration sequence, version bump and failure handling.

import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrateDocument, type MigrationTable } from '../../../src/lib/core/ir/migrate.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';
import { CURRENT_IR_VERSION } from '../../../src/lib/core/ir/version.ts';
import { fixture } from '../scene/helpers.ts';

function codes(result: { issues: { code: string }[] }): string[] {
	return result.issues.map((issue) => issue.code);
}

describe('migrateDocument (IR-005)', () => {
	it('passes a current-version document through unchanged', () => {
		const doc = fixture();
		const result = migrateDocument(doc);
		expect(result.ok).toBe(true);
		expect(result.migrated).toBe(false);
		expect(result.document).toBe(doc);
		expect(result.fromVersion).toBe(CURRENT_IR_VERSION);
		expect(result.toVersion).toBe(CURRENT_IR_VERSION);
		expect(result.issues).toEqual([]);
	});

	it('has no migrations registered for the current IR version', () => {
		expect(CURRENT_IR_VERSION).toBe(1);
		expect(Object.keys(MIGRATIONS)).toEqual([]);
	});

	it('rejects a future version with IR_VERSION_UNSUPPORTED', () => {
		const result = migrateDocument({ ...fixture(), irVersion: CURRENT_IR_VERSION + 1 });
		expect(result.ok).toBe(false);
		expect(result.document).toBeUndefined();
		expect(result.migrated).toBe(false);
		expect(codes(result)).toEqual(['IR_VERSION_UNSUPPORTED']);
		expect(result.issues[0]!.params).toEqual({
			version: CURRENT_IR_VERSION + 1,
			max: CURRENT_IR_VERSION
		});
	});

	it('leaves non-document input for schema validation', () => {
		expect(migrateDocument('text')).toMatchObject({ ok: true, migrated: false, document: 'text' });
		expect(migrateDocument(null)).toMatchObject({ ok: true, migrated: false, document: null });
		const noVersion = { format: 'edu-scene' };
		expect(migrateDocument(noVersion)).toMatchObject({
			ok: true,
			migrated: false,
			document: noVersion
		});
		const otherFormat = { format: 'other', irVersion: 0 };
		expect(migrateDocument(otherFormat)).toMatchObject({
			ok: true,
			migrated: false,
			document: otherFormat
		});
	});

	it('fails when no migration is registered for an old version', () => {
		const result = migrateDocument({ ...fixture(), irVersion: 0 });
		expect(result.ok).toBe(false);
		expect(result.migrated).toBe(false);
		expect(result.document).toBeUndefined();
		expect(codes(result)).toEqual(['IR_VERSION_UNSUPPORTED']);
		expect(result.issues[0]!.params).toEqual({ version: 0, max: CURRENT_IR_VERSION });
		expect(result.issues[0]!.hint).toContain('No migration is registered');
	});

	it('runs migrations, bumps the version and does not mutate the input', () => {
		const migrations: MigrationTable = {
			0: (doc) => ({ ...doc, meta: { title: 'From version 0' } })
		};
		const input = { ...fixture(), irVersion: 0 } as unknown as SceneDocument;
		const result = migrateDocument(input, migrations);
		expect(result.ok).toBe(true);
		expect(result.migrated).toBe(true);
		expect(result.fromVersion).toBe(0);
		expect(result.toVersion).toBe(CURRENT_IR_VERSION);
		const migrated = result.document as SceneDocument;
		expect(migrated.irVersion).toBe(CURRENT_IR_VERSION);
		expect(migrated.meta.title).toBe('From version 0');
		expect(input.irVersion).toBe(0);
		expect(input.meta.title).toBe(fixture().meta.title);
	});

	it('reports a throwing migration as IR_SCHEMA with a hint', () => {
		const migrations: MigrationTable = {
			0: () => {
				throw new Error('boom');
			}
		};
		const result = migrateDocument({ ...fixture(), irVersion: 0 }, migrations);
		expect(result.ok).toBe(false);
		expect(result.document).toBeUndefined();
		expect(codes(result)).toEqual(['IR_SCHEMA']);
		expect(result.issues[0]!.hint).toContain('boom');
	});

	it('reports a migration that returns a non-object as IR_SCHEMA', () => {
		const migrations: MigrationTable = {
			0: () => 42 as unknown as Record<string, unknown>
		};
		const result = migrateDocument({ ...fixture(), irVersion: 0 }, migrations);
		expect(result.ok).toBe(false);
		expect(codes(result)).toEqual(['IR_SCHEMA']);
		expect(result.issues[0]!.hint).toContain('did not return an object');
	});
});
