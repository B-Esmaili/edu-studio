// Neutral 3D text mesh (GEOM-006, docs sections 8.5 and 11.10).
//
// Glyph outlines arrive as neutral path commands (M, L, Q, C, Z) in font
// units. This module flattens them to closed 2D contours, groups holes with
// their outer contour and extrudes the result with the neutral extrusion
// engine. It imports no text or renderer module and no Three.js type.

import type { Vec2 } from '../curves.ts';
import { extrudeProfiles, signedArea, type ExtrudeProfile, type ExtrudeResult } from './extrude.ts';

export interface GlyphPathCommand {
	type: string;
	values: readonly number[];
}

/** One glyph outline positioned in the text block (world XY plane). */
export interface GlyphOutlinePlacement {
	commands: readonly GlyphPathCommand[];
	originX: number;
	originY: number;
	/** World units per font unit. */
	scale: number;
}

const CURVE_STEPS = 6;
const EPSILON = 1e-12;

function cleanContour(points: Vec2[]): Vec2[] {
	const out: Vec2[] = [];
	for (const point of points) {
		const last = out[out.length - 1];
		if (last && Math.abs(last[0] - point[0]) < EPSILON && Math.abs(last[1] - point[1]) < EPSILON) {
			continue;
		}
		out.push(point);
	}
	while (
		out.length > 1 &&
		Math.abs(out[0]![0] - out[out.length - 1]![0]) < EPSILON &&
		Math.abs(out[0]![1] - out[out.length - 1]![1]) < EPSILON
	) {
		out.pop();
	}
	return out;
}

/** Flatten one glyph's path commands into closed 2D contours in world units. */
export function flattenGlyphContours(glyph: GlyphOutlinePlacement): Vec2[][] {
	const contours: Vec2[][] = [];
	let current: Vec2[] = [];
	let cx = 0;
	let cy = 0;
	const mapX = (value: number): number => glyph.originX + value * glyph.scale;
	const mapY = (value: number): number => glyph.originY + value * glyph.scale;
	const finish = (): void => {
		const cleaned = cleanContour(current);
		if (cleaned.length >= 3) contours.push(cleaned);
		current = [];
	};

	for (const command of glyph.commands) {
		const v = command.values;
		switch (command.type) {
			case 'M': {
				finish();
				cx = v[0] ?? 0;
				cy = v[1] ?? 0;
				current.push([mapX(cx), mapY(cy)]);
				break;
			}
			case 'L': {
				cx = v[0] ?? 0;
				cy = v[1] ?? 0;
				current.push([mapX(cx), mapY(cy)]);
				break;
			}
			case 'Q': {
				const x1 = v[0] ?? 0;
				const y1 = v[1] ?? 0;
				const x2 = v[2] ?? 0;
				const y2 = v[3] ?? 0;
				for (let i = 1; i <= CURVE_STEPS; i++) {
					const t = i / CURVE_STEPS;
					const u = 1 - t;
					const x = u * u * cx + 2 * u * t * x1 + t * t * x2;
					const y = u * u * cy + 2 * u * t * y1 + t * t * y2;
					current.push([mapX(x), mapY(y)]);
				}
				cx = x2;
				cy = y2;
				break;
			}
			case 'C': {
				const x1 = v[0] ?? 0;
				const y1 = v[1] ?? 0;
				const x2 = v[2] ?? 0;
				const y2 = v[3] ?? 0;
				const x3 = v[4] ?? 0;
				const y3 = v[5] ?? 0;
				for (let i = 1; i <= CURVE_STEPS; i++) {
					const t = i / CURVE_STEPS;
					const u = 1 - t;
					const a = u * u * u;
					const b = 3 * u * u * t;
					const c = 3 * u * t * t;
					const d = t * t * t;
					const x = a * cx + b * x1 + c * x2 + d * x3;
					const y = a * cy + b * y1 + c * y2 + d * y3;
					current.push([mapX(x), mapY(y)]);
				}
				cx = x3;
				cy = y3;
				break;
			}
			case 'Z': {
				finish();
				break;
			}
			default:
				break;
		}
	}
	finish();
	return contours;
}

function pointInPolygon(point: Vec2, polygon: readonly Vec2[]): boolean {
	let inside = false;
	for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
		const a = polygon[i]!;
		const b = polygon[j]!;
		if (a[1] > point[1] !== b[1] > point[1]) {
			const x = ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0];
			if (point[0] < x) inside = !inside;
		}
	}
	return inside;
}

/** Group outer contours and holes per glyph placement into extrusion profiles. */
export function glyphOutlineProfiles(placements: readonly GlyphOutlinePlacement[]): ExtrudeProfile[] {
	const profiles: ExtrudeProfile[] = [];
	for (const placement of placements) {
		const contours = flattenGlyphContours(placement);
		const usable = contours.filter((contour) => Math.abs(signedArea(contour)) > EPSILON);
		const areas = usable.map((contour) => Math.abs(signedArea(contour)));
		const parents = usable.map((contour, i) => {
			let parent = -1;
			let parentArea = Infinity;
			for (let j = 0; j < usable.length; j++) {
				if (i === j) continue;
				if (areas[j]! <= areas[i]!) continue;
				if (!pointInPolygon(contour[0]!, usable[j]!)) continue;
				if (areas[j]! < parentArea) {
					parent = j;
					parentArea = areas[j]!;
				}
			}
			return parent;
		});
		const depth = usable.map((_, i) => {
			let level = 0;
			let cursor = parents[i]!;
			while (cursor !== -1) {
				level++;
				cursor = parents[cursor]!;
			}
			return level;
		});
		for (let i = 0; i < usable.length; i++) {
			if (depth[i]! % 2 !== 0) continue;
			const holes: Vec2[][] = [];
			for (let j = 0; j < usable.length; j++) {
				if (parents[j] === i && depth[j]! % 2 === 1) holes.push(usable[j]!);
			}
			profiles.push({ outer: usable[i]!, holes });
		}
	}
	return profiles;
}

/** Extrude positioned glyph outlines along Z (centered) with the neutral engine. */
export function extrudeGlyphOutlines(
	placements: readonly GlyphOutlinePlacement[],
	depth: number
): ExtrudeResult {
	const profiles = glyphOutlineProfiles(placements);
	return extrudeProfiles(profiles, depth);
}
