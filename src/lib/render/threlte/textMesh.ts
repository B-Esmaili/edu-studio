// 3D text glyph mesh from TextLayoutData (TEXT-007, docs section 11.8).
// Phase 1 uses the spike adapter path: HarfBuzz glyph outlines -> ShapePath ->
// ExtrudeGeometry. GEOM-003 replaces the internals with neutral extrusion.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LoadedFont, TextLayoutData } from '../../core/text/index.ts';

export interface TextMeshOptions {
	/** Em size in local units. Default 1. */
	size?: number;
	/** Extrusion depth. Default 0.04 * size. */
	depth?: number;
	/** Line step multiplier. Default 1.5. */
	lineHeight?: number;
	align?: 'start' | 'center' | 'end';
}

export interface TextMesh {
	geometry: THREE.BufferGeometry;
	width: number;
	height: number;
}

/** Deterministic cache key for a text mesh. */
export function textMeshKey(
	layout: TextLayoutData,
	options: TextMeshOptions = {}
): string {
	const size = options.size ?? 1;
	const depth = options.depth ?? 0.04 * size;
	const lineHeight = options.lineHeight ?? 1.5;
	const align = options.align ?? 'start';
	const glyphs = layout.lines.map((line) =>
		line.runs.map((run) => run.glyphs.map((glyph) => [glyph.gid, glyph.x, glyph.y]))
	);
	return JSON.stringify({ version: layout.version, size, depth, lineHeight, align, glyphs });
}

function alignOffset(
	lineDir: 'ltr' | 'rtl',
	align: 'start' | 'center' | 'end',
	blockWidth: number,
	lineWidth: number
): number {
	const slack = blockWidth - lineWidth;
	if (align === 'center') return slack / 2;
	if (align === 'start') return lineDir === 'rtl' ? slack : 0;
	return lineDir === 'rtl' ? 0 : slack;
}

/**
 * Build one merged extruded mesh for a laid-out text block. The block is
 * centered at the origin in y; lines align logically inside the block width.
 */
export function buildTextMeshGeometry(
	font: LoadedFont,
	layout: TextLayoutData,
	options: TextMeshOptions = {}
): TextMesh {
	const size = options.size ?? 1;
	const depth = options.depth ?? 0.04 * size;
	const lineHeight = options.lineHeight ?? 1.5;
	const align = options.align ?? 'start';

	const scale = size / font.upem;
	const blockWidth = layout.width * size;
	const step = size * lineHeight;
	const totalHeight = step * layout.lines.length;
	const geos: THREE.BufferGeometry[] = [];

	layout.lines.forEach((line, lineIndex) => {
		const lineWidth = line.width * size;
		const left = -blockWidth / 2 + alignOffset(line.dir, align, blockWidth, lineWidth);
		const baselineY = totalHeight / 2 - step * lineIndex - size * 0.72;

		for (const run of line.runs) {
			for (const glyph of run.glyphs) {
				const commands = font.font.glyphToJson(glyph.gid);
				if (commands.length === 0) continue;

				const shapePath = new THREE.ShapePath();
				for (const command of commands) {
					const values = command.values;
					const wx = (index: number) => left + glyph.x * size + values[index]! * scale;
					const wy = (index: number) => baselineY + glyph.y * size + values[index]! * scale;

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
				geos.push(
					new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false, curveSegments: 6 })
				);
			}
		}
	});

	const merged = geos.length > 0 ? mergeGeometries(geos, false) : null;
	const geometry = merged ?? new THREE.BufferGeometry();
	for (const geo of geos) geo.dispose();
	geometry.computeBoundingBox();
	return { geometry, width: blockWidth, height: totalHeight };
}
