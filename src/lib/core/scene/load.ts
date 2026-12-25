// Scene load path (IR-005, docs section 6.13): parse JSON text, migrate old
// versions in sequence, then validate. The document is returned at the current
// IR version only after validation passes. Saving uses serializeDocument.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import { migrateDocument, type MigrationTable } from '../ir/migrate.ts';
import type { SceneDocument } from '../ir/types.ts';
import { validateDocument, type ValidationEnv } from './validate.ts';

export interface SceneLoadEnv extends ValidationEnv {
	/** Override the migration table (tests and future loaders). */
	migrations?: MigrationTable;
}

export interface SceneLoadResult {
	ok: boolean;
	/** Present when ok is true. */
	document?: SceneDocument;
	/** IR version of the input when a migration ran, e.g. 0 for a migrated v0 file. */
	migratedFrom?: number;
	issues: Diagnostic[];
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function stripBom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Load a `.eduscene.json` file text. Never throws. */
export function loadSceneDocument(text: string, env: SceneLoadEnv = {}): SceneLoadResult {
	if (typeof text !== 'string') {
		return {
			ok: false,
			issues: [
				createDiagnostic('IR_SCHEMA', {
					params: { path: '(file)' },
					hint: 'The scene file must be text.'
				})
			]
		};
	}
	let value: unknown;
	try {
		value = JSON.parse(stripBom(text));
	} catch (error) {
		return {
			ok: false,
			issues: [
				createDiagnostic('IR_SCHEMA', {
					params: { path: '(file)' },
					hint: `Invalid JSON: ${errorMessage(error)}`
				})
			]
		};
	}
	return loadSceneDocumentFromValue(value, env);
}

/** Load an already parsed value: migrate, then validate. Never throws. */
export function loadSceneDocumentFromValue(
	value: unknown,
	env: SceneLoadEnv = {}
): SceneLoadResult {
	const migration = migrateDocument(value, env.migrations);
	if (!migration.ok) return { ok: false, issues: migration.issues };

	const migratedFrom =
		migration.migrated && migration.fromVersion !== undefined ? migration.fromVersion : undefined;
	const validation = validateDocument(migration.document, env.registry ? { registry: env.registry } : {});
	const issues = validation.issues;
	if (!validation.ok) {
		return {
			ok: false,
			issues,
			...(migratedFrom !== undefined ? { migratedFrom } : {})
		};
	}
	return {
		ok: true,
		document: migration.document as SceneDocument,
		issues,
		...(migratedFrom !== undefined ? { migratedFrom } : {})
	};
}
