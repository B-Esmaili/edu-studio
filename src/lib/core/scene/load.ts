// Load pipeline for scene documents (docs section 6.13, IR-005).
//
// Order: migrate to the current IR version, then validate. The migrated
// document is returned only after validation passes, so a caller never saves a
// migrated-but-invalid document at a new version.

import type { Diagnostic, ValidationStats } from '../ir/diagnostics.ts';
import { migrateDocument, type MigrateOptions } from '../ir/migrate.ts';
import { parseSceneDocument } from '../ir/schema.ts';
import type { SceneDocument } from '../ir/types.ts';
import { validateDocument, type ValidationEnv } from './validate.ts';

export interface LoadResult {
	ok: boolean;
	/** Present only when ok=true: the migrated, validated document. */
	document?: SceneDocument;
	issues: Diagnostic[];
	stats: ValidationStats;
	fromVersion: number;
	/** True when a migration ran (the input version was older than current). */
	migrated: boolean;
}

function emptyStats(): ValidationStats {
	return { nodes: 0, derivedNodes: 0, glyphs: 0, animations: 0, estTriangles: 0 };
}

export function loadDocument(
	input: unknown,
	env: ValidationEnv = {},
	migrateOptions: MigrateOptions = {}
): LoadResult {
	const migrated = migrateDocument(input, migrateOptions);
	if (!migrated.ok || !migrated.document) {
		return {
			ok: false,
			issues: migrated.issues,
			stats: emptyStats(),
			fromVersion: migrated.fromVersion,
			migrated: false
		};
	}

	const validation = validateDocument(migrated.document, env);
	if (!validation.ok) {
		return {
			ok: false,
			issues: validation.issues,
			stats: validation.stats,
			fromVersion: migrated.fromVersion,
			migrated: migrated.migrated
		};
	}

	const document = parseSceneDocument(migrated.document);
	return {
		ok: true,
		document,
		issues: validation.issues,
		stats: validation.stats,
		fromVersion: migrated.fromVersion,
		migrated: migrated.migrated
	};
}
