// TEST-002 golden scene test: compiled/evaluated frame summaries must match
// the committed golden files. Update them with `bun run golden:update`.

import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FontProvider } from '../../../src/lib/core/text/index.ts';
import { GOLDEN_SCENES, buildGolden, goldenFile } from '../../support/goldenScene.ts';
import { loadTestFonts } from '../text/helpers.ts';

let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

describe('golden scene harness (TEST-002)', () => {
	for (const def of GOLDEN_SCENES) {
		it(`matches the frame golden for ${def.name}`, () => {
			const path = goldenFile(def.name);
			expect(existsSync(path), `missing golden ${path}; run "bun run golden:update"`).toBe(true);
			const golden = JSON.parse(readFileSync(path, 'utf8'));
			const actual = buildGolden(def, fonts);
			expect(actual).toEqual(golden);
			// Rebuilding gives the same output (deterministic golden capture).
			expect(JSON.stringify(buildGolden(def, fonts))).toBe(JSON.stringify(actual));
		});
	}
});
