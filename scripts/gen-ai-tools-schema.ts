// Regenerate the AI tool schema golden (AI-002, AI-006): `bun run ai-schema:gen`.
// The golden file name comes from TOOL_SCHEMA_VERSION.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
	TOOL_SCHEMA_RELATIVE_PATH,
	exportToolJsonSchema
} from '../src/lib/ai/tools/toolSchemas.ts';

const path = join(process.cwd(), ...TOOL_SCHEMA_RELATIVE_PATH.split('/'));
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, `${JSON.stringify(exportToolJsonSchema(), null, 2)}\n`, 'utf8');
console.log(`Wrote ${TOOL_SCHEMA_RELATIVE_PATH}`);
