// IR-005 tests: migration framework and the migrate-then-validate load pipeline.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrateDocument } from '../../../src/lib/core/ir/migrate.ts';
import { loadDocument } from '../../../src/lib/core/scene/load.ts';

type Mutable = Record<string, any>;

const FIXTURE_PATH = join(process.cwd(), 'tests', 'fixtures', 'ir', 'rotation-scene.json');

function loadDoc(): Mutable {
	return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as Mutable;
}

describe('migrateDocument', () => {
	it('keeps a current-version document unchanged', () => {
		const doc = loadDoc();
		const result = migrateDocument(doc);
		expect(result.ok).toBe(true);
		expect(result.migrated).toBe(false);
		expect(result.fromVersion).toBe(1);
		expect(result.toVersion).toBe(1);
		expect(result.document).toBe(doc);
		expect(result.issues).toEqual([]);
		expect(Object.keys(MIGRATIONS)).toEqual([]);
	});

	it('rejects unknown future versions with IR_VERSION_UNSUPPORTED', () => {
		for (const version of [2, 99]) {
			const doc = loadDoc();
			doc.irVersion = version;
			const result = migrateDocument(doc);
			expect(result.ok).toBe(false);
			expect(result.migrated).toBe(false);
			expect(result.document).toBeUndefined();
			expect(result.fromVersion).toBe(version);
			expect(result.issues).toHaveLength(1);
			const issue = result.issues[0]!;
			expect(issue.code).toBe('IR_VERSION_UNSUPPORTED');
			expect(issue.path).toBe('irVersion');
			expect(issue.params).toEqual({ version, max: 1 });
		}
	});

	it('runs migrations in sequence, sets irVersion and leaves the input unchanged', () => {
		const input = { format: 'edu-scene', irVersion: 0, meta: { title: 'Old' }, nodes: [] };
		const calls: number[] = [];
		const migrations = {
			0: (doc: Mutable) => {
				calls.push(0);
				doc.legacy = true;
				doc.meta = { title: 'Step 1' };
				return doc;
			},
			1: (doc: Mutable) => {
				calls.push(1);
				doc.meta = { title: 'Step 2' };
				return doc;
			}
		};
		const result = migrateDocument(input, { migrations, targetVersion: 2 });
		expect(result.ok).toBe(true);
		expect(calls).toEqual([0, 1]);
		expect(result.fromVersion).toBe(0);
		expect(result.toVersion).toBe(2);
		expect(result.migrated).toBe(true);
		expect(result.document).toEqual({
			format: 'edu-scene',
			irVersion: 2,
			meta: { title: 'Step 2' },
			nodes: [],
			legacy: true
		});
		expect(input).toEqual({
			format: 'edu-scene',
			irVersion: 0,
			meta: { title: 'Old' },
			nodes: []
		});
	});

	it('fails when a migration step is missing', () => {
		const doc = loadDoc();
		doc.irVersion = 0;
		const result = migrateDocument(doc);
		expect(result.ok).toBe(false);
		expect(result.migrated).toBe(false);
		expect(result.document).toBeUndefined();
		expect(result.fromVersion).toBe(0);
		expect(result.toVersion).toBe(0);
		expect(result.issues).toHaveLength(1);
		expect(result.issues[0]?.code).toBe('IR_VERSION_UNSUPPORTED');
		expect(result.issues[0]?.params).toEqual({ version: 0, max: 1 });
		expect(result.issues[0]?.hint).toContain('No migration');
	});

	it('never throws when a migration fails or returns a non-object', () => {
		const doc = loadDoc();
		doc.irVersion = 0;
		const before = JSON.stringify(doc);

		const thrown = migrateDocument(doc, {
			migrations: {
				0: () => {
					throw new Error('boom');
				}
			}
		});
		expect(thrown.ok).toBe(false);
		expect(thrown.document).toBeUndefined();
		expect(thrown.issues[0]?.code).toBe('IR_SCHEMA');
		expect(thrown.issues[0]?.hint).toContain('failed');

		const badReturn = migrateDocument(doc, {
			migrations: { 0: () => null as any }
		});
		expect(badReturn.ok).toBe(false);
		expect(badReturn.document).toBeUndefined();
		expect(badReturn.issues[0]?.code).toBe('IR_SCHEMA');
		expect(badReturn.issues[0]?.hint).toContain('did not return an object');

		expect(JSON.stringify(doc)).toBe(before);
	});

	it('never throws on malformed input and leaves shape errors to validation', () => {
		for (const input of [null, undefined, 42, 'scene', []]) {
			expect(() => migrateDocument(input)).not.toThrow();
			const result = migrateDocument(input);
			expect(result.ok).toBe(false);
			expect(result.issues[0]?.code).toBe('IR_SCHEMA');
		}

		const missingVersion = { format: 'edu-scene', nodes: [] };
		const passthrough = migrateDocument(missingVersion);
		expect(passthrough.ok).toBe(true);
		expect(passthrough.document).toBe(missingVersion);
		expect(passthrough.migrated).toBe(false);

		const badVersion = { format: 'edu-scene', irVersion: '1', nodes: [] };
		const badVersionResult = migrateDocument(badVersion);
		expect(badVersionResult.ok).toBe(true);
		expect(badVersionResult.document).toBe(badVersion);
	});
});

describe('loadDocument', () => {
	it('loads and validates a current-version fixture', () => {
		const doc = loadDoc();
		const result = loadDocument(doc);
		expect(result.ok).toBe(true);
		expect(result.document).toEqual(doc);
		expect(result.issues).toEqual([]);
		expect(result.fromVersion).toBe(1);
		expect(result.migrated).toBe(false);
		expect(result.stats.nodes).toBe(3);
	});

	it('migrates an old document, then validates it at the current version', () => {
		const doc = loadDoc();
		doc.irVersion = 0;
		const result = loadDocument(doc, {}, {
			migrations: {
				0: (input) => ({
					...input,
					meta: { ...(input.meta as Mutable), description: 'from v0' }
				})
			}
		});
		expect(result.ok).toBe(true);
		expect(result.document?.irVersion).toBe(1);
		expect(result.document?.meta.description).toBe('from v0');
		expect(result.fromVersion).toBe(0);
		expect(result.migrated).toBe(true);
		expect(doc.irVersion).toBe(0);
	});

	it('does not return a migrated document when validation fails', () => {
		const doc = loadDoc();
		doc.irVersion = 0;
		const result = loadDocument(doc, {}, {
			migrations: { 0: (input) => ({ ...input, unexpected: true }) }
		});
		expect(result.ok).toBe(false);
		expect(result.document).toBeUndefined();
		expect(result.migrated).toBe(true);
		expect(result.fromVersion).toBe(0);
		expect(result.issues.some((issue) => issue.code === 'IR_SCHEMA')).toBe(true);
	});

	it('rejects a future version and never throws on malformed input', () => {
		const future = loadDoc();
		future.irVersion = 2;
		const futureResult = loadDocument(future);
		expect(futureResult.ok).toBe(false);
		expect(futureResult.document).toBeUndefined();
		expect(futureResult.issues).toHaveLength(1);
		expect(futureResult.issues[0]?.code).toBe('IR_VERSION_UNSUPPORTED');

		for (const input of [null, 42, { nodes: 'bad' }]) {
			expect(() => loadDocument(input)).not.toThrow();
			const result = loadDocument(input);
			expect(result.ok).toBe(false);
			expect(result.document).toBeUndefined();
			expect(result.issues.length).toBeGreaterThan(0);
		}
	});
});
