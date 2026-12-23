// Regenerate the committed JSON Schema golden for the scene IR.
// Usage: bun run schema:gen
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { exportJsonSchema } from '../src/lib/core/ir/schema.ts';
import { CURRENT_IR_VERSION } from '../src/lib/core/ir/version.ts';

const outPath = join(
	process.cwd(),
	'docs',
	'architecture',
	'schema',
	`edu-scene-v${CURRENT_IR_VERSION}.schema.json`
);
const text = JSON.stringify(exportJsonSchema(), null, 2) + '\n';

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, text, 'utf8');
console.log(`Wrote ${outPath} (${text.length} bytes)`);
