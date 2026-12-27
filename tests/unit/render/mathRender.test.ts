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
});
