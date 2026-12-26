// Neutral 3D text mesh tests (GEOM-006): glyph contours, holes, extrusion.

import { describe, expect, it } from 'vitest';
import {
	extrudeGlyphOutlines,
	flattenGlyphContours,
	glyphOutlineProfiles,
	type GlyphPathCommand
} from '../../../src/lib/core/geometry/compose/textMesh.ts';
import { meshVolume } from '../../../src/lib/core/geometry/compose/extrude.ts';
import { layoutText } from '../../../src/lib/core/text/layout.ts';
import { loadNodeFonts } from '../../helpers/fonts.ts';

function commands(type: string, ...values: number[]): GlyphPathCommand {
	return { type, values };
}

// Outer square (0..2) with an inner hole (0.5..1.5), in font units.
function squareWithHole(): GlyphPathCommand[] {
	return [
		commands('M', 0, 0),
		commands('L', 2, 0),
		commands('L', 2, 2),
		commands('L', 0, 2),
		commands('Z'),
		commands('M', 0.5, 0.5),
		commands('L', 1.5, 0.5),
		commands('L', 1.5, 1.5),
		commands('L', 0.5, 1.5),
		commands('Z')
	];
}

describe('neutral text mesh (GEOM-006)', () => {
	it('flattens path commands into closed contours', () => {
		const contours = flattenGlyphContours({
			commands: [
				commands('M', 0, 0),
				commands('Q', 1, 1, 2, 0),
				commands('L', 2, 2),
				commands('Z')
			],
			originX: 10,
			originY: 20,
			scale: 0.5
		});
		expect(contours).toHaveLength(1);
		expect(contours[0]!.length).toBeGreaterThan(6);
		expect(contours[0]![0]).toEqual([10, 20]);
		const curved = contours[0]!.find((point) => Math.abs(point[0] - 10.5) < 1e-6);
		expect(curved).toBeDefined();
	});

	it('groups holes with outer contours and extrudes a closed solid', () => {
		const placements = [{ commands: squareWithHole(), originX: 0, originY: 0, scale: 1 }];
		const profiles = glyphOutlineProfiles(placements);
		expect(profiles).toHaveLength(1);
		expect(profiles[0]!.holes).toHaveLength(1);
		const result = extrudeGlyphOutlines(placements, 2);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.issues).toEqual([]);
		// Volume = (4 - 1) * depth 2.
		expect(meshVolume(result.data)).toBeCloseTo(6, 5);
		expect(result.data.bounds.min[2]).toBeCloseTo(-1, 6);
		expect(result.data.bounds.max[2]).toBeCloseTo(1, 6);
	});

	it('keeps multiple lobes of one glyph as separate profiles', () => {
		const placements = [
			{
				commands: [
					commands('M', 0, 0),
					commands('L', 1, 0),
					commands('L', 1, 1),
					commands('L', 0, 1),
					commands('Z'),
					commands('M', 2, 0),
					commands('L', 3, 0),
					commands('L', 3, 1),
					commands('L', 2, 1),
					commands('Z')
				],
				originX: 0,
				originY: 0,
				scale: 1
			}
		];
		const profiles = glyphOutlineProfiles(placements);
		expect(profiles).toHaveLength(2);
		const result = extrudeGlyphOutlines(placements, 1);
		expect(result.ok).toBe(true);
		if (result.ok) expect(meshVolume(result.data)).toBeCloseTo(2, 5);
	});

	it('extrudes shaped text glyphs from loaded fonts', async () => {
		const fonts = await loadNodeFonts();
		const layout = layoutText(fonts, {
			text: 'Ab',
			lang: 'en',
			typography: { size: 1, weight: 400, fontFamily: 'Vazirmatn' }
		});
		const layout2 = layoutText(fonts, {
			text: 'سلام',
			lang: 'fa',
			typography: { size: 1, weight: 400, fontFamily: 'Vazirmatn' }
		});
		const faces = fonts.list();
		for (const item of [layout, layout2]) {
			const placements = [];
			for (const line of item.lines) {
				for (const run of line.runs) {
					const face = faces.find((f) => f.id === run.fontId) ?? faces[0]!;
					for (const glyph of run.glyphs) {
						const cmds = face.glyphJson(glyph.gid);
						if (cmds.length === 0) continue;
						placements.push({
							commands: cmds,
							originX: glyph.x,
							originY: glyph.y,
							scale: 1 / face.upem
						});
					}
				}
			}
			const result = extrudeGlyphOutlines(placements, 0.04);
			expect(result.ok).toBe(true);
			if (!result.ok) continue;
			expect(result.data.indices.length).toBeGreaterThan(0);
			expect(result.data.bounds.max[0]).toBeGreaterThan(result.data.bounds.min[0]);
			expect(Array.from(result.data.positions).every(Number.isFinite)).toBe(true);
		}
	});
});
