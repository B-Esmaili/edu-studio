// Golden test: the generated AI tool JSON Schema must match the committed file.
// Regenerate with `bun run ai-schema:gen` and review the diff.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportToolSchemaDocument } from '../../src/lib/ai/tools/toolSchemas.ts';

const GOLDEN_PATH = join(
	process.cwd(),
	'docs',
	'architecture',
	'schema',
	'ai-tools-v1.schema.json'
);

describe('AI tool schema golden', () => {
	it('matches the committed schema file', () => {
		// Normalize CRLF so the golden comparison is stable on Windows checkouts.
		const expected = readFileSync(GOLDEN_PATH, 'utf8').replace(/\r\n/g, '\n');
		expect(JSON.stringify(exportToolSchemaDocument(), null, 2) + '\n').toBe(expected);
	});

	it('lists all 8 tools in stable order', () => {
		const document = exportToolSchemaDocument();
		expect(document.schemaVersion).toBe(1);
		expect(document.tools.map((tool) => tool.name)).toEqual([
			'discover_capabilities',
			'describe',
			'search_examples',
			'read_scene',
			'apply_patch',
			'validate_scene',
			'evaluate_at',
			'render_preview'
		]);
	});
});
