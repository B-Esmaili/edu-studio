// Golden test: the generated JSON Schema must match the committed file.
// Regenerate with `bun run schema:gen` and review the diff.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportJsonSchema } from '../../src/lib/core/ir/schema.ts';
import { CURRENT_IR_VERSION } from '../../src/lib/core/ir/version.ts';

const GOLDEN_PATH = join(
	process.cwd(),
	'docs',
	'architecture',
	'schema',
	`edu-scene-v${CURRENT_IR_VERSION}.schema.json`
);

describe('IR JSON Schema golden', () => {
	it('matches the committed schema file', () => {
		const expected = readFileSync(GOLDEN_PATH, 'utf8');
		expect(JSON.stringify(exportJsonSchema(), null, 2) + '\n').toBe(expected);
	});
});
