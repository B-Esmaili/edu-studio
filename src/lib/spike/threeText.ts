import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HarfBuzzFont } from './font';
import type { ShapedLine } from './shaping';

export interface TextBlockOptions {
	size?: number;
	depth?: number;
	lineHeight?: number;
}

export interface TextBlock {
	geometry: THREE.BufferGeometry;
	width: number;
	height: number;
}

/**
 * Build a 3D text block from shaped lines.
 * Each glyph comes from the HarfBuzz outline, so joining, ligatures, bidi order
 * and mirrored characters are already applied.
 */
export function textBlockGeometry(
	font: HarfBuzzFont,
	lines: ShapedLine[],
	options: TextBlockOptions = {}
): TextBlock {
	const size = options.size ?? 0.4;
	const depth = options.depth ?? 0.05;
	const lineHeight = options.lineHeight ?? 1.55;

	const scale = size / font.upem;
	const maxWidth = Math.max(...lines.map((line) => line.width), 1) * scale;
	const step = size * lineHeight;
	const totalHeight = step * lines.length;
	const geos: THREE.BufferGeometry[] = [];

	lines.forEach((line, lineIndex) => {
		const lineWidth = line.width * scale;
		// Center each line horizontally. Align RTL lines to the right edge of the block instead?
		// For the spike, center keeps both directions readable.
		const lineLeft = (maxWidth - lineWidth) / 2 - maxWidth / 2;
		const baselineY = totalHeight / 2 - step * lineIndex - size * 0.72;

		for (const glyph of line.glyphs) {
			const commands = font.font.glyphToJson(glyph.id);
			if (commands.length === 0) continue;

			const shapePath = new THREE.ShapePath();
			for (const command of commands) {
				const v = command.values;
				// Values are [x, y] for M/L, [cx, cy, x, y] for Q and
				// [c1x, c1y, c2x, c2y, x, y] for C.
				const wx = (valueIndex: number) => lineLeft + (glyph.x + v[valueIndex]) * scale;
				const wy = (valueIndex: number) => baselineY + (glyph.y + v[valueIndex]) * scale;

				switch (command.type) {
					case 'M':
						shapePath.moveTo(wx(0), wy(1));
						break;
					case 'L':
						shapePath.lineTo(wx(0), wy(1));
						break;
					case 'Q':
						shapePath.quadraticCurveTo(wx(0), wy(1), wx(2), wy(3));
						break;
					case 'C':
						shapePath.bezierCurveTo(wx(0), wy(1), wx(2), wy(3), wx(4), wy(5));
						break;
					case 'Z':
						break;
				}
			}

			const shapes = shapePath.toShapes();
			if (shapes.length === 0) continue;

			geos.push(new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false, curveSegments: 6 }));
		}
	});

	const merged = mergeGeometries(geos, false) ?? new THREE.BufferGeometry();
	geos.forEach((geo) => geo.dispose());
	merged.computeBoundingBox();

	return { geometry: merged, width: maxWidth, height: totalHeight };
}
