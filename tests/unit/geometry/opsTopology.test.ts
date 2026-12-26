// GEOM-007 topology tests: closed shells and outward normals for tube, sweep,
// loft and revolve builders.

import { describe, expect, it } from 'vitest';
import { buildGeometrySpec, type BuiltGeometry } from '../../../src/lib/core/geometry/primitives.ts';
import { meshVolume } from '../../../src/lib/core/geometry/compose/extrude.ts';
import type { MeshBuffers } from '../../../src/lib/core/geometry/compose/ops.ts';

function meshOf(built: BuiltGeometry | null): MeshBuffers {
	expect(built?.kind).toBe('mesh');
	if (built?.kind !== 'mesh') throw new Error('not a mesh');
	return built.data;
}

/** Count undirected welded edges; a closed manifold shell has count 2 for every edge. */
function edgeCounts(data: MeshBuffers): Map<string, number> {
	const key = (index: number): string => {
		const x = Math.round(data.positions[index * 3]! * 1e5);
		const y = Math.round(data.positions[index * 3 + 1]! * 1e5);
		const z = Math.round(data.positions[index * 3 + 2]! * 1e5);
		return `${x},${y},${z}`;
	};
	const counts = new Map<string, number>();
	for (let i = 0; i < data.indices.length; i += 3) {
		const keys = [key(data.indices[i]!), key(data.indices[i + 1]!), key(data.indices[i + 2]!)];
		for (let e = 0; e < 3; e++) {
			const a = keys[e]!;
			const b = keys[(e + 1) % 3]!;
			const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
			counts.set(edge, (counts.get(edge) ?? 0) + 1);
		}
	}
	return counts;
}

function expectClosedManifold(data: MeshBuffers): void {
	const edges = edgeCounts(data);
	expect(edges.size).toBeGreaterThan(0);
	for (const [edge, count] of edges) expect(count, `edge ${edge}`).toBe(2);
}

function expectUnitNormals(data: MeshBuffers): void {
	for (let i = 0; i < data.normals.length; i += 3) {
		expect(Math.hypot(data.normals[i]!, data.normals[i + 1]!, data.normals[i + 2]!)).toBeCloseTo(1, 4);
	}
}

describe('GEOM-007 builders: closed shells and outward normals', () => {
	it('tube along a straight path is closed with outward caps and walls', () => {
		const data = meshOf(
			buildGeometrySpec({
				kind: 'tube',
				params: { curve: { kind: 'polyline', points: [[0, 0, 0], [2, 0, 0]] }, radius: 0.2, radialSegments: 12 }
			})
		);
		expectClosedManifold(data);
		expectUnitNormals(data);
		const expectedVolume = 0.5 * 12 * 0.2 * 0.2 * Math.sin((Math.PI * 2) / 12) * 2;
		expect(meshVolume(data)).toBeCloseTo(expectedVolume, 4);
		for (let i = 0; i < data.positions.length; i += 3) {
			const x = data.positions[i]!;
			const y = data.positions[i + 1]!;
			const z = data.positions[i + 2]!;
			const nx = data.normals[i]!;
			const ny = data.normals[i + 1]!;
			const nz = data.normals[i + 2]!;
			if (Math.abs(nx) > 0.99) {
				// Flat end caps face away from the tube: -X at x=0, +X at x=2.
				expect(nx * (x < 1 ? -1 : 1)).toBeGreaterThan(0);
				expect(x === 0 || x === 2).toBe(true);
			} else {
				// Wall normals point away from the X axis.
				expect(Math.abs(nx)).toBeLessThan(1e-4);
				expect(ny * y + nz * z).toBeGreaterThan(0);
				expect(Math.hypot(y, z)).toBeGreaterThan(0.15);
			}
		}
		expect(data.bounds.min[0]).toBeCloseTo(0, 5);
		expect(data.bounds.max[0]).toBeCloseTo(2, 5);
	});

	it('sweep along a straight path is closed with outward caps and side walls', () => {
		const data = meshOf(
			buildGeometrySpec({
				kind: 'sweep',
				profile: {
					kind: 'polygon',
					params: { points: [[-0.2, -0.1], [0.2, -0.1], [0.2, 0.1], [-0.2, 0.1]] }
				},
				path: { kind: 'polyline', points: [[0, 0, 0], [0, 2, 0]] }
			})
		);
		expectClosedManifold(data);
		expectUnitNormals(data);
		const expectedVolume = 0.4 * 0.2 * 2;
		expect(meshVolume(data)).toBeCloseTo(expectedVolume, 4);
		for (let i = 0; i < data.positions.length; i += 3) {
			const x = data.positions[i]!;
			const y = data.positions[i + 1]!;
			const z = data.positions[i + 2]!;
			const nx = data.normals[i]!;
			const ny = data.normals[i + 1]!;
			const nz = data.normals[i + 2]!;
			if (Math.abs(ny) > 0.99) {
				// Start cap faces -Y and end cap faces +Y.
				expect(ny * (y < 1 ? -1 : 1)).toBeGreaterThan(0);
				expect(y === 0 || y === 2).toBe(true);
			} else {
				// Side walls face away from the sweep axis (the Y axis).
				expect(Math.abs(ny)).toBeLessThan(1e-4);
				expect(nx * x + nz * z).toBeGreaterThan(0);
			}
		}
		expect(data.bounds.min[1]).toBeCloseTo(0, 5);
		expect(data.bounds.max[1]).toBeCloseTo(2, 5);
	});

	it('loft between two loops is closed with outward caps and tapered walls', () => {
		const data = meshOf(
			buildGeometrySpec({
				kind: 'loft',
				sections: [
					{ kind: 'polyline', params: { points: [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], closed: true } },
					{ kind: 'polyline', params: { points: [[-0.5, -0.5, 2], [0.5, -0.5, 2], [0.5, 0.5, 2], [-0.5, 0.5, 2]], closed: true } }
				]
			})
		);
		expectClosedManifold(data);
		expectUnitNormals(data);
		// Square frustum: base 2 x 2 at z=0, top 1 x 1 at z=2.
		expect(meshVolume(data)).toBeCloseTo(14 / 3, 3);
		for (let i = 0; i < data.positions.length; i += 3) {
			const x = data.positions[i]!;
			const y = data.positions[i + 1]!;
			const z = data.positions[i + 2]!;
			const nx = data.normals[i]!;
			const ny = data.normals[i + 1]!;
			const nz = data.normals[i + 2]!;
			if (Math.abs(nz) > 0.99) {
				// End caps face away from the solid: -Z at z=0, +Z at z=2.
				expect(nz * (z < 1 ? -1 : 1)).toBeGreaterThan(0);
				expect(z === 0 || z === 2).toBe(true);
			} else {
				// Tapered side walls face away from the Z axis.
				expect(nx * x + ny * y).toBeGreaterThan(0);
			}
		}
		expect(data.bounds.min[2]).toBeCloseTo(0, 5);
		expect(data.bounds.max[2]).toBeCloseTo(2, 5);
	});

	it('revolve of a closed profile forms a closed ring shell with outward normals', () => {
		const segments = 24;
		const data = meshOf(
			buildGeometrySpec({
				kind: 'revolve',
				of: { kind: 'polygon', params: { points: [[1, 0], [1.5, 0], [1.5, 1], [1, 1]] } },
				axis: [[0, 0, 0], [0, 1, 0]],
				segments
			})
		);
		expectClosedManifold(data);
		expectUnitNormals(data);
		// Polygon-approximated annulus (inner radius 1, outer 1.5, height 1) x segments.
		const area = 0.5 * segments * Math.sin((Math.PI * 2) / segments) * (1.5 * 1.5 - 1 * 1);
		expect(meshVolume(data)).toBeCloseTo(area * 1, 3);
		for (let i = 0; i < data.positions.length; i += 3) {
			const x = data.positions[i]!;
			const y = data.positions[i + 1]!;
			const z = data.positions[i + 2]!;
			const nx = data.normals[i]!;
			const ny = data.normals[i + 1]!;
			const nz = data.normals[i + 2]!;
			const radius = Math.hypot(x, z);
			const radialDot = (nx * x + nz * z) / radius;
			// Outer wall (r=1.5) faces out; inner wall (r=1) faces the axis.
			if (Math.abs(radius - 1.5) < 1e-3) expect(radialDot).toBeGreaterThan(0);
			else expect(radialDot).toBeLessThan(0);
			// Bottom (y=0) faces -Y; top (y=1) faces +Y.
			if (Math.abs(y) < 1e-5) expect(ny).toBeLessThan(0);
			else expect(ny).toBeGreaterThan(0);
		}
		expect(data.bounds.min[1]).toBeCloseTo(0, 5);
		expect(data.bounds.max[1]).toBeCloseTo(1, 5);
		expect(data.bounds.max[0]).toBeCloseTo(1.5, 5);
		expect(data.bounds.min[0]).toBeCloseTo(-1.5, 5);
	});
});
