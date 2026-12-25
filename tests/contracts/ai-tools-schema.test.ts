// AI tool schema golden (AI-002, AI-006): generated JSON Schema must stay
// stable and fit the token budget. Regenerate with `bun run ai-schema:gen`
// and review the diff (same rule as the IR schema golden).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { estimateTokens } from '../../src/lib/ai/context.ts';
import {
	TOOL_DEFINITIONS,
	TOOL_NAMES,
	TOOL_SCHEMA_RELATIVE_PATH,
	TOOL_SCHEMA_VERSION,
	exportToolJsonSchema
} from '../../src/lib/ai/tools/toolSchemas.ts';

const GOLDEN_PATH = join(process.cwd(), ...TOOL_SCHEMA_RELATIVE_PATH.split('/'));

describe('AI tool schema golden (AI-002)', () => {
	it('matches the committed schema file', () => {
		const schema = exportToolJsonSchema();
		expect(schema.schemaVersion).toBe(TOOL_SCHEMA_VERSION);
		expect(schema.tools.map((tool) => tool.name)).toEqual([...TOOL_NAMES]);
		const expected = readFileSync(GOLDEN_PATH, 'utf8');
		expect(`${JSON.stringify(schema, null, 2)}\n`).toBe(expected);
	});

	it('keeps every tool schema under the token budget', () => {
		const schema = exportToolJsonSchema();
		const tokens = estimateTokens(JSON.stringify(schema));
		expect(tokens).toBeLessThan(4500);
		for (const tool of TOOL_DEFINITIONS) {
			expect(tool.description.length).toBeGreaterThan(10);
			expect(tool.inputSchema.type).toBe('object');
			// Strict object schemas reject unknown fields.
			expect(tool.inputSchema.additionalProperties).toBe(false);
		}
	});
});
