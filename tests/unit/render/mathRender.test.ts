// MATH-002 tests: MathLayout to 3D mesh (glyphs + fraction rule bars).

import { describe, expect, it } from 'vitest';
import { loadNodeFonts } from '../../helpers/fonts.ts';
import { layoutMath } from '../../../src/lib/core/math/index.ts';
import { buildMathMeshGeometry } from '../../../src/lib/render/threlte/geometryBridge.ts';

describe('math 3D mesh (MATH-002)', () => {
	it('builds a non-empty extruded mesh for a fraction layout', async () => {
		const fonts = await loadNodeFonts();
		const { layout } = layoutMath({ tex: '\\frac{x}{2}', display: true }, fonts);
		const geometry = buildMathMeshGeometry(fonts, layout, { size: 0.6 });
		const position = geometry.getAttribute('position');
		expect(position.count).toBeGreaterThan(0);
		geometry.computeBoundingBox();
		expect(geometry.boundingBox!.max.x - geometry.boundingBox!.min.x).toBeGreaterThan(0.1);
		expect(geometry.boundingBox!.max.y - geometry.boundingBox!.min.y).toBeGreaterThan(0.1);
		geometry.dispose();
	});

	it('returns a deterministic mesh for the same layout', async () => {
		const fonts = await loadNodeFonts();
		const { layout } = layoutMath({ tex: 'E = mc^2' }, fonts);
		const a = buildMathMeshGeometry(fonts, layout, { size: 0.5 });
		const b = buildMathMeshGeometry(fonts, layout, { size: 0.5 });
		expect(Array.from(a.getAttribute('position').array)).toEqual(
			Array.from(b.getAttribute('position').array)
		);
		a.dispose();
		b.dispose();
	});

	it('builds part-selected meshes for reveal and highlight', async () => {
		const fonts = await loadNodeFonts();
		const { layout } = layoutMath({ tex: '\\frac{xxx}{y} + z' }, fonts);
		const count = (geometry: { getAttribute: (name: string) => { count: number } }): number =>
			geometry.getAttribute('position').count;
		const full = buildMathMeshGeometry(fonts, layout, { size: 0.6 });
		const numerator = buildMathMeshGeometry(fonts, layout, {
			size: 0.6,
			select: { selector: 'frac:numerator' }
		});
		const denominator = buildMathMeshGeometry(fonts, layout, {
			size: 0.6,
			select: { selector: 'frac:denominator' }
		});
		const bar = buildMathMeshGeometry(fonts, layout, { size: 0.6, select: { selector: 'frac:bar' } });
		const base = buildMathMeshGeometry(fonts, layout, {
			size: 0.6,
			select: { excludeSelectors: ['frac'] }
		});

		expect(count(full)).toBeGreaterThan(count(numerator));
		expect(count(numerator)).toBeGreaterThan(0);
		expect(count(denominator)).toBeGreaterThan(0);
		expect(count(numerator)).not.toBe(count(denominator));
		expect(count(bar)).toBeGreaterThan(0);
		expect(count(base)).toBeGreaterThan(0);
		expect(count(numerator) + count(denominator) + count(bar) + count(base)).toBe(count(full));
		for (const geometry of [full, numerator, denominator, bar, base]) geometry.dispose();
	});
});
