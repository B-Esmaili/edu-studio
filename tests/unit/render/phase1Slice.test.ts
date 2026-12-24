// Phase 1 renderer slice: the hand-written scene document maps to FrameState
// with sphere, arrow, and English/Persian screen text through SceneView data.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SceneDocumentSchema } from '../../../src/lib/core/ir/schema.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';
import { buildSliceFrame } from '../../../src/lib/render/demo/phase1Slice.ts';
import { loadTestFonts } from '../text/helpers.ts';

const FIXTURE_PATH = join(
	process.cwd(),
	'tests',
	'fixtures',
	'scenes',
	'phase1-slice.eduscene.json'
);

describe('Phase 1 renderer slice scene', () => {
	it('is a valid scene document', () => {
		const parsed = SceneDocumentSchema.safeParse(JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')));
		expect(parsed.success).toBe(true);
	});

	it('builds world sphere and arrow items plus English and Persian screen text', async () => {
		const fonts = await loadTestFonts();
		const doc = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as SceneDocument;
		const frame = buildSliceFrame(doc, fonts, 0);

		expect(frame.width).toBe(1280);
		expect(frame.height).toBe(720);
		expect(frame.background).toBe('#0f172a');

		const world = frame.items.filter((item) => item.space === 'world');
		expect(world.map((item) => item.key)).toEqual(['sphere-a', 'arrow-a']);
		expect(world.map((item) => item.geometry?.kind)).toEqual(['sphere', 'arrow']);
		expect(world[0]!.matrix?.[12]).toBeCloseTo(-1.5, 6);
		expect(world[0]!.matrix?.[13]).toBeCloseTo(0.2, 6);
		expect(world[1]!.matrix?.[12]).toBeCloseTo(-0.4, 6);

		const screen = frame.items.filter((item) => item.space === 'screen');
		expect(screen.map((item) => item.key)).toEqual([
			'title-en',
			'title-fa',
			'label-en',
			'label-fa'
		]);
		for (const item of screen) {
			expect(item.text).toBeDefined();
			expect(item.text!.layout.missing).toEqual([]);
			expect(item.text!.layout.lines.length).toBeGreaterThan(0);
		}
		const titleEn = screen[0]!.text!;
		const titleFa = screen[1]!.text!;
		expect(titleEn.layout.lines[0]!.dir).toBe('ltr');
		expect(titleFa.layout.lines[0]!.dir).toBe('rtl');
		expect(titleFa.size).toBe(46);
		expect(screen[1]!.text!.anchor).toEqual([0.96, 0.16]);
		expect(screen[0]!.text!.align).toBe('start');
		expect(screen[2]!.text!.align).toBe('center');
	});

	it('is deterministic for the same document and fonts', async () => {
		const fonts = await loadTestFonts();
		const doc = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as SceneDocument;
		const first = buildSliceFrame(doc, fonts, 0);
		const second = buildSliceFrame(doc, fonts, 0);
		expect(second).toEqual(first);
	});
});
