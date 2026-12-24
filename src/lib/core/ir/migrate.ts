// Migration framework for scene documents (docs section 6.13, IR-005).
//
// Migrations upgrade one version at a time: MIGRATIONS[n] turns a version n
// document into a version n + 1 document. The runner sets `irVersion` after
// each step. Migrations are pure functions and never validate their output;
// the load pipeline (core/scene/load.ts) validates before a document is used
// or saved.
//
// Unknown future versions fail with IR_VERSION_UNSUPPORTED; nothing guesses.

import { createDiagnostic, type Diagnostic } from './diagnostics.ts';
import { CURRENT_IR_VERSION } from './version.ts';

/** Upgrade a version n document to version n + 1. The runner sets irVersion. */
export type SceneMigration = (doc: Record<string, unknown>) => Record<string, unknown>;

/**
 * Registered migrations keyed by their source version. Version 1 is current,
 * so no migration exists yet. Add `1: migrate_1_to_2` here when irVersion 2
 * lands.
 */
export const MIGRATIONS: Readonly<Record<number, SceneMigration>> = {};

export interface MigrateOptions {
	/** Override the migration table (tests and tools). Defaults to MIGRATIONS. */
	migrations?: Readonly<Record<number, SceneMigration>>;
	/** Override the target version (tests). Defaults to CURRENT_IR_VERSION. */
	targetVersion?: number;
}

export interface MigrateResult {
	ok: boolean;
	/** The migrated (or unchanged) document when ok=true. */
	document?: Record<string, unknown>;
	fromVersion: number;
	toVersion: number;
	migrated: boolean;
	issues: Diagnostic[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function versionIssue(version: number, max: number, hint: string): Diagnostic {
	return createDiagnostic('IR_VERSION_UNSUPPORTED', {
		path: 'irVersion',
		params: { version, max },
		hint
	});
}

function schemaIssue(hint: string): Diagnostic {
	return createDiagnostic('IR_SCHEMA', {
		params: { path: '(document)' },
		hint
	});
}

export function migrateDocument(input: unknown, options: MigrateOptions = {}): MigrateResult {
	const targetVersion = options.targetVersion ?? CURRENT_IR_VERSION;
	const migrations = options.migrations ?? MIGRATIONS;

	if (!isRecord(input)) {
		return {
			ok: false,
			fromVersion: 0,
			toVersion: targetVersion,
			migrated: false,
			issues: [schemaIssue('The document must be an object.')]
		};
	}

	const rawVersion = input.irVersion;
	if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion)) {
		// Leave shape errors (missing or wrong irVersion) to schema validation.
		return {
			ok: true,
			document: input,
			fromVersion: 0,
			toVersion: targetVersion,
			migrated: false,
			issues: []
		};
	}

	const fromVersion = rawVersion;
	if (fromVersion > targetVersion) {
		return {
			ok: false,
			fromVersion,
			toVersion: fromVersion,
			migrated: false,
			issues: [
				versionIssue(
					fromVersion,
					targetVersion,
					`Scene version ${fromVersion} is newer than the maximum supported version ${targetVersion}.`
				)
			]
		};
	}

	if (fromVersion === targetVersion) {
		return {
			ok: true,
			document: input,
			fromVersion,
			toVersion: targetVersion,
			migrated: false,
			issues: []
		};
	}

	let working: Record<string, unknown>;
	try {
		working = structuredClone(input) as Record<string, unknown>;
	} catch {
		return {
			ok: false,
			fromVersion,
			toVersion: fromVersion,
			migrated: false,
			issues: [schemaIssue('The document is not valid JSON data.')]
		};
	}

	for (let version = fromVersion; version < targetVersion; version++) {
		const migration = migrations[version];
		if (!migration) {
			return {
				ok: false,
				fromVersion,
				toVersion: version,
				migrated: false,
				issues: [
					versionIssue(
						version,
						targetVersion,
						`No migration from version ${version} to version ${version + 1}.`
					)
				]
			};
		}
		let next: unknown;
		try {
			next = migration(working);
		} catch {
			return {
				ok: false,
				fromVersion,
				toVersion: version,
				migrated: false,
				issues: [schemaIssue(`Migration from version ${version} failed.`)]
			};
		}
		if (!isRecord(next)) {
			return {
				ok: false,
				fromVersion,
				toVersion: version,
				migrated: false,
				issues: [
					schemaIssue(`Migration from version ${version} did not return an object.`)
				]
			};
		}
		working = { ...next, irVersion: version + 1 };
	}

	return {
		ok: true,
		document: working,
		fromVersion,
		toVersion: targetVersion,
		migrated: true,
		issues: []
	};
}
