// Neutral extrusion vs Three.js reference geometry (GEOM-003, M2 exit check).
// Compares bounds and triangle counts of the neutral square prism with
// THREE.ExtrudeGeometry for the same profile and depth.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { extrudeProfiles } from '../../../src/lib/core/geometry/compose/extrude.ts';

const square = [
	[0, 0],
	[2, 0],
	[2, 2],
	[0, 2]
] as Array<[number, number]>;

describe('neutral extrusion reference comparison', () => {
	it('matches THREE.ExtrudeGeometry bounds and triangle count for a square prism', () => {
		const depth = 1.5;
		const neutral = extrudeProfiles([{ outer: square }], depth);
		expect(neutral.ok).toBe(true);
		if (!neutral.ok) return;

		const shape = new THREE.Shape();
		shape.moveTo(square[0]![0], square[0]![1]);
		for (let i = 1; i < square.length; i++) shape.lineTo(square[i]![0], square[i]![1]);
		shape.closePath();
		const reference = new THREE.ExtrudeGeometry(shape, {
			depth,
			bevelEnabled: false,
			curveSegments: 6
		});
		reference.translate(0, 0, -depth / 2);
		reference.computeBoundingBox();
		const refBox = reference.boundingBox!;
		const refTriangles =
			(reference.index ? reference.index.count : reference.getAttribute('position').count) / 3;

		const neutralTriangles = neutral.data.indices.length / 3;
		expect(neutralTriangles).toBe(refTriangles);
		expect(neutral.data.bounds.min[0]).toBeCloseTo(refBox.min.x, 5);
		expect(neutral.data.bounds.max[0]).toBeCloseTo(refBox.max.x, 5);
		expect(neutral.data.bounds.min[1]).toBeCloseTo(refBox.min.y, 5);
		expect(neutral.data.bounds.max[1]).toBeCloseTo(refBox.max.y, 5);
		expect(neutral.data.bounds.min[2]).toBeCloseTo(refBox.min.z, 5);
		expect(neutral.data.bounds.max[2]).toBeCloseTo(refBox.max.z, 5);
		reference.dispose();
	});
});
