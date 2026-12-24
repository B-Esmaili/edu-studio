// Regenerate the committed JSON Schema golden for the AI tool inputs.
// Usage: bun run ai-schema:gen
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { exportToolSchemaDocument } from '../src/lib/ai/tools/toolSchemas.ts';

const outPath = join(
	process.cwd(),
	'docs',
	'architecture',
	'schema',
	'ai-tools-v1.schema.json'
);
const text = JSON.stringify(exportToolSchemaDocument(), null, 2) + '\n';

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, text, 'utf8');
console.log(`Wrote ${outPath} (${text.length} bytes)`);
