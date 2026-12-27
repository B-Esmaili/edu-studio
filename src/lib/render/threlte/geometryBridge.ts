// Geometry bridge (RENDER-001, docs section 17.3): neutral buffers to Three.js
// BufferGeometry. 3D text uses the neutral extrusion engine (GEOM-006): glyph
// outlines are flattened and extruded in core geometry, not with Three.js
// ShapePath or ExtrudeGeometry (ADR-003).

import * as THREE from 'three';
import type { BuiltGeometry } from '../../core/geometry/primitives.ts';
import { extrudeGlyphOutlines, type GlyphOutlinePlacement, type GlyphPathCommand } from '../../core/geometry/compose/textMesh.ts';
import type { FontProvider, TextLayoutData } from '../../core/text/types.ts';
import { pathMatchesPart, type MathItem, type MathLayout } from '../../core/math/index.ts';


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

function rectCommands(width: number, height: number): GlyphPathCommand[] {
	return [
		{ type: 'M', values: [0, 0] },
		{ type: 'L', values: [width, 0] },
		{ type: 'L', values: [width, height] },
		{ type: 'L', values: [0, height] },
		{ type: 'Z', values: [] }
	];
}

/**
 * Build one merged 3D math mesh from a MathLayout (MATH-002): glyphs are
 * extruded from their outlines and rules (fraction and radical bars) become
 * thin extruded boxes. Coordinates are centered on the layout box; XY plane,
 * extrusion along Z.
 */
export interface MathMeshOptions extends TextMeshOptions {
	/** Build only items matching this part selector, or all items except these selectors. */
	select?: { selector?: string; excludeSelectors?: readonly string[] };
}

export function buildMathMeshGeometry(
	fonts: FontProvider,
	layout: MathLayout,
	options: MathMeshOptions
): THREE.BufferGeometry {
	const size = options.size;
	const depth = options.depth ?? size * 0.04;
	const left = (-layout.width * size) / 2;
	const baselineY = ((layout.height + layout.depth) / 2 - layout.height) * size;
	const faces = fonts.list();
	const placements: GlyphOutlinePlacement[] = [];
	const select = options.select;
	const includeLeaf = (path: readonly string[]): boolean => {
		if (!select) return true;
		if (select.selector !== undefined) return pathMatchesPart(select.selector, path);
		if (select.excludeSelectors !== undefined) {
			for (const selector of select.excludeSelectors) {
				if (pathMatchesPart(selector, path)) return false;
			}
		}
		return true;
	};

	const collect = (
		items: readonly MathItem[],
		offX: number,
		offY: number,
		path: readonly string[]
	): void => {
		for (const item of items) {
			const itemPart = 'part' in item && typeof item.part === 'string' ? item.part : undefined;
			const itemPath = itemPart !== undefined ? [...path, itemPart] : path;
			if (item.kind === 'glyphs') {
				if (!includeLeaf(itemPath)) continue;
				const face = faces.find((entry) => entry.id === item.fontId) ?? faces[0];
				if (!face) continue;
				const fs = item.fontSize;
				const scale = (size * fs) / face.upem;
				for (const glyph of item.glyphs) {
					const commands = face.glyphJson(glyph.gid);
					if (commands.length === 0) continue;
					placements.push({
						commands,
						originX: left + (offX + item.x + glyph.x * fs) * size,
						originY: baselineY - (offY + item.y + glyph.y * fs) * size,
						scale
					});
				}
			} else if (item.kind === 'rule') {
				if (!includeLeaf(itemPath)) continue;
				if (item.width <= 0 || item.height <= 0) continue;
				placements.push({
					commands: rectCommands(item.width, item.height),
					originX: left + (offX + item.x) * size,
					originY: baselineY - (offY + item.y + item.height) * size,
					scale: size
				});
			} else if (item.kind === 'group') {
				collect(item.items, offX + item.x, offY + item.y, itemPath);
			}
		}
	};
	collect(layout.items, 0, 0, []);

	const result = extrudeGlyphOutlines(placements, depth);
	if (!result.ok) return new THREE.BufferGeometry();
	const geometry = toThreeGeometry({ kind: 'mesh', data: result.data });
	geometry.computeBoundingBox();
	geometry.computeBoundingSphere();
	return geometry;
}
