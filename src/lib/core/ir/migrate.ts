// Version migration framework for scene documents (IR-005, docs section 6.13).
// Migrations run in sequence on load. A migration maps a document of version N
// to version N + 1; this module bumps `irVersion` after each step. Unknown
// future versions fail with IR_VERSION_UNSUPPORTED: no guessing.

import { createDiagnostic, type Diagnostic } from './diagnostics.ts';
import { CURRENT_IR_VERSION, SCENE_FORMAT } from './version.ts';

/** Maps a document of version N to version N + 1. Must not mutate the input. */
export type MigrationFn = (doc: Record<string, unknown>) => Record<string, unknown>;

/** Migrations keyed by the version they start from (n -> n + 1). */
export type MigrationTable = Readonly<Record<number, MigrationFn>>;

/** No migrations exist yet for IR v1. Add `1: migrate_1_to_2` with a version bump. */
export const MIGRATIONS: MigrationTable = Object.freeze({});

export interface MigrationResult {
	ok: boolean;
	/** Present when ok is true. Newer version after a successful migration. */
	document?: unknown;
	/** True when at least one migration ran. */
	migrated: boolean;
	/** Version found on the input, when it was readable. */
	fromVersion?: number;
	/** Version this build accepts. */
	toVersion: number;
	issues: Diagnostic[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function versionUnsupported(version: number, hint?: string): Diagnostic {
	return createDiagnostic('IR_VERSION_UNSUPPORTED', {
		path: 'irVersion',
		params: { version, max: CURRENT_IR_VERSION },
		...(hint !== undefined ? { hint } : {})
	});
}

/**
 * Migrate a raw document to the current IR version. Never throws.
 * Input that is not a versioned scene document is passed through unchanged so
 * schema validation can report the missing or invalid fields.
 */
export function migrateDocument(
	input: unknown,
	migrations: MigrationTable = MIGRATIONS
): MigrationResult {
	if (!isRecord(input) || input.format !== SCENE_FORMAT || !Number.isInteger(input.irVersion)) {
		return {
			ok: true,
			document: input,
			migrated: false,
			toVersion: CURRENT_IR_VERSION,
			issues: []
		};
	}

	const fromVersion = input.irVersion as number;
	if (fromVersion > CURRENT_IR_VERSION) {
		return {
			ok: false,
			migrated: false,
			fromVersion,
			toVersion: CURRENT_IR_VERSION,
			issues: [versionUnsupported(fromVersion)]
		};
	}
	if (fromVersion === CURRENT_IR_VERSION) {
		return {
			ok: true,
			document: input,
			migrated: false,
			fromVersion,
			toVersion: CURRENT_IR_VERSION,
			issues: []
		};
	}

	let current = cloneJson(input);
	for (let version = fromVersion; version < CURRENT_IR_VERSION; version++) {
		const migrate = migrations[version];
		if (!migrate) {
			return {
				ok: false,
				migrated: false,
				fromVersion,
				toVersion: CURRENT_IR_VERSION,
				issues: [
					versionUnsupported(
						fromVersion,
						`No migration is registered from IR version ${version} to ${version + 1}.`
					)
				]
			};
		}
		let next: unknown;
		try {
			next = migrate(current);
		} catch (error) {
			return {
				ok: false,
				migrated: false,
				fromVersion,
				toVersion: CURRENT_IR_VERSION,
				issues: [
					createDiagnostic('IR_SCHEMA', {
						path: 'irVersion',
						params: { path: 'irVersion' },
						hint: `Migration from IR version ${version} to ${version + 1} failed: ${errorMessage(error)}`
					})
				]
			};
		}
		if (!isRecord(next)) {
			return {
				ok: false,
				migrated: false,
				fromVersion,
				toVersion: CURRENT_IR_VERSION,
				issues: [
					createDiagnostic('IR_SCHEMA', {
						path: 'irVersion',
						params: { path: 'irVersion' },
						hint: `Migration from IR version ${version} to ${version + 1} did not return an object.`
					})
				]
			};
		}
		current = { ...next, irVersion: version + 1 };
	}

	return {
		ok: true,
		document: current,
		migrated: true,
		fromVersion,
		toVersion: CURRENT_IR_VERSION,
		issues: []
	};
}
