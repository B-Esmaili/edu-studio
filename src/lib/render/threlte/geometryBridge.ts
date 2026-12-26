// Geometry bridge (RENDER-001, docs section 17.3): neutral buffers to Three.js
// BufferGeometry. 3D text uses the neutral extrusion engine (GEOM-006): glyph
// outlines are flattened and extruded in core geometry, not with Three.js
// ShapePath or ExtrudeGeometry (ADR-003).

import * as THREE from 'three';
import type { BuiltGeometry } from '../../core/geometry/primitives.ts';
import {
	extrudeGlyphOutlines,
	type GlyphOutlinePlacement
} from '../../core/geometry/compose/textMesh.ts';
import type { FontProvider, TextLayoutData } from '../../core/text/types.ts';

export function toThreeGeometry(built: BuiltGeometry): THREE.BufferGeometry {
	if (built.kind === 'mesh' || built.kind === 'instanced') {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.BufferAttribute(built.data.positions, 3));
		geometry.setAttribute('normal', new THREE.BufferAttribute(built.data.normals, 3));
		geometry.setIndex(new THREE.BufferAttribute(built.data.indices, 1));
		geometry.computeBoundingSphere();
		return geometry;
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(built.data.points, 3));
	geometry.computeBoundingSphere();
	return geometry;
}

export interface TextMeshOptions {
	/** World size of 1 em. */
	size: number;
	/** Extrusion depth; default 0.04 * size. */
	depth?: number;
}

/**
 * Build one merged 3D text mesh geometry from a shaped layout. Coordinates are
 * centered on the text block; the mesh lies in the XY plane and extrudes along Z.
 */
export function buildTextMeshGeometry(
	fonts: FontProvider,
	layout: TextLayoutData,
	options: TextMeshOptions
): THREE.BufferGeometry {
	const size = options.size;
	const depth = options.depth ?? size * 0.04;
	const left = (-layout.width * size) / 2;
	const top = (layout.height * size) / 2;
	const faces = fonts.list();
	const placements: GlyphOutlinePlacement[] = [];

	for (const line of layout.lines) {
		const baselineY = top - (line.y + line.ascent) * size;
		for (const run of line.runs) {
			const face = faces.find((item) => item.id === run.fontId) ?? faces[0];
			if (!face) continue;
			const scale = size / face.upem;
			for (const glyph of run.glyphs) {
				const commands = face.glyphJson(glyph.gid);
				if (commands.length === 0) continue;
				placements.push({
					commands,
					originX: left + (line.x + glyph.x) * size,
					originY: baselineY + glyph.y * size,
					scale
				});
			}
		}
	}

	const result = extrudeGlyphOutlines(placements, depth);
	if (!result.ok) return new THREE.BufferGeometry();
	const geometry = toThreeGeometry({ kind: 'mesh', data: result.data });
	geometry.computeBoundingBox();
	geometry.computeBoundingSphere();
	return geometry;
}
