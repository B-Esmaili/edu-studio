// Regenerate the golden frame files (TEST-002): `bun run golden:update`.
// Pixel baselines for Playwright are updated with
// `bunx playwright test --update-snapshots`.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { loadTestFonts } from '../tests/unit/text/helpers.ts';
import {
	GOLDEN_DIR,
	GOLDEN_SCENES,
	buildGolden,
	goldenFile
} from '../tests/support/goldenScene.ts';

const fonts = await loadTestFonts();
mkdirSync(GOLDEN_DIR, { recursive: true });
for (const def of GOLDEN_SCENES) {
	const golden = buildGolden(def, fonts);
	const path = goldenFile(def.name);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(golden, null, 2)}\n`, 'utf8');
	console.log(`Wrote ${path}`);
}
