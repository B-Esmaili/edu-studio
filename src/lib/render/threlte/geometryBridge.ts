// Geometry bridge (RENDER-001, docs section 17.3): neutral buffers to Three.js
// BufferGeometry. Text meshes use the spike path (HarfBuzz outlines ->
// ShapePath -> ExtrudeGeometry) behind this adapter until Phase 4 moves
// extrusion to the neutral geometry engine (TEXT-007, GEOM-006).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuiltGeometry } from '../../core/geometry/primitives.ts';
import type { FontProvider, TextLayoutData } from '../../core/text/types.ts';

export function toThreeGeometry(built: BuiltGeometry): THREE.BufferGeometry {
	if (built.kind === 'mesh') {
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
	const geos: THREE.BufferGeometry[] = [];

	for (const line of layout.lines) {
		const baselineY = top - (line.y + line.ascent) * size;
		for (const run of line.runs) {
			const face = faces.find((item) => item.id === run.fontId) ?? faces[0];
			if (!face) continue;
			const scale = size / face.upem;
			for (const glyph of run.glyphs) {
				const commands = face.glyphJson(glyph.gid);
				if (commands.length === 0) continue;
				const path = new THREE.ShapePath();
				const originX = left + (line.x + glyph.x) * size;
				const originY = baselineY + glyph.y * size;
				for (const command of commands) {
					const v = command.values;
					const wx = (index: number) => originX + (v[index] ?? 0) * scale;
					const wy = (index: number) => originY + (v[index] ?? 0) * scale;
					switch (command.type) {
						case 'M':
							path.moveTo(wx(0), wy(1));
							break;
						case 'L':
							path.lineTo(wx(0), wy(1));
							break;
						case 'Q':
							path.quadraticCurveTo(wx(0), wy(1), wx(2), wy(3));
							break;
						case 'C':
							path.bezierCurveTo(wx(0), wy(1), wx(2), wy(3), wx(4), wy(5));
							break;
						case 'Z':
							break;
					}
				}
				const shapes = path.toShapes();
				if (shapes.length === 0) continue;
				const geometry = new THREE.ExtrudeGeometry(shapes, {
					depth,
					bevelEnabled: false,
					curveSegments: 6
				});
				geometry.translate(0, 0, -depth / 2);
				geos.push(geometry);
			}
		}
	}

	const merged = geos.length > 0 ? mergeGeometries(geos, false) : null;
	for (const geometry of geos) geometry.dispose();
	const result = merged ?? new THREE.BufferGeometry();
	result.computeBoundingBox();
	result.computeBoundingSphere();
	return result;
}
