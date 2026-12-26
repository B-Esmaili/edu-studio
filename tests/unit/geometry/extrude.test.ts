// Neutral extrusion tests (GEOM-003): manifold edges, winding, volume, bounds.

import { describe, expect, it } from 'vitest';
import {
	circleProfile,
	extrudeProfiles,
	meshVolume,
	signedArea,
	type ExtrudeMeshData
} from '../../../src/lib/core/geometry/compose/extrude.ts';
import { buildGeometrySpec } from '../../../src/lib/core/geometry/primitives.ts';

/** Count undirected edges by welded position, as [min,max] keys. */
function sharedEdges(data: ExtrudeMeshData): Map<string, number> {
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

function expectClosedManifold(data: ExtrudeMeshData): void {
	for (const [edge, count] of sharedEdges(data)) {
		expect(count, `edge ${edge}`).toBe(2);
	}
}

function expectUnitNormals(data: ExtrudeMeshData): void {
	for (let i = 0; i < data.normals.length; i += 3) {
		const length = Math.hypot(data.normals[i]!, data.normals[i + 1]!, data.normals[i + 2]!);
		expect(length).toBeCloseTo(1, 5);
	}
}

const square = [
	[0, 0],
	[2, 0],
	[2, 2],
	[0, 2]
] as Array<[number, number]>;

describe('neutral extrusion (GEOM-003)', () => {
	it('extrudes a square into a closed prism with outward normals', () => {
		const result = extrudeProfiles([{ outer: square }], 3);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const data = result.data;
		expect(result.issues).toEqual([]);
		// 2 caps x 2 triangles + 4 walls x 2 triangles = 12 triangles.
		expect(data.indices.length).toBe(12 * 3);
		expectClosedManifold(data);
		expectUnitNormals(data);
		expect(meshVolume(data)).toBeCloseTo(4 * 3, 5);
		expect(data.bounds.min[2]).toBeCloseTo(-1.5, 6);
		expect(data.bounds.max[2]).toBeCloseTo(1.5, 6);
		expect(data.bounds.min[0]).toBeCloseTo(0, 6);
		expect(data.bounds.max[1]).toBeCloseTo(2, 6);
		// Cap normals point along +Z / -Z; wall normals lie in the XY plane.
		let front = 0;
		let back = 0;
		for (let i = 0; i < data.normals.length; i += 3) {
			const nz = data.normals[i + 2]!;
			if (nz > 0.99) front++;
			if (nz < -0.99) back++;
		}
		expect(front).toBeGreaterThan(0);
		expect(back).toBeGreaterThan(0);
		// Outer walls face away from the profile center (1, 1).
		for (let i = 0; i < data.positions.length; i += 3) {
			const nz = data.normals[i + 2]!;
			if (Math.abs(nz) > 0.5) continue;
			const dx = data.positions[i]! - 1;
			const dy = data.positions[i + 1]! - 1;
			expect(data.normals[i]! * dx + data.normals[i + 1]! * dy).toBeGreaterThan(0);
		}
	});

	it('handles holes and profile orientation automatically', () => {
		const hole = [
			[0.5, 0.5],
			[0.5, 1.5],
			[1.5, 1.5],
			[1.5, 0.5]
		] as Array<[number, number]>;
		// Outer given clockwise, hole given counter-clockwise: the builder fixes both.
		const clockwiseOuter = [...square].reverse();
		const result = extrudeProfiles([{ outer: clockwiseOuter, holes: [hole] }], 2);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.issues).toEqual([]);
		expectClosedManifold(result.data);
		expectUnitNormals(result.data);
		expect(meshVolume(result.data)).toBeCloseTo((4 - 1) * 2, 5);
		// Hole walls face into the hole.
		for (let i = 0; i < result.data.positions.length; i += 3) {
			const nz = result.data.normals[i + 2]!;
			if (Math.abs(nz) > 0.5) continue;
			const x = result.data.positions[i]!;
			const y = result.data.positions[i + 1]!;
			const inHole = x > 0.5 - 1e-6 && x < 1.5 + 1e-6 && y > 0.5 - 1e-6 && y < 1.5 + 1e-6;
			if (!inHole) continue;
			// Pointing toward the hole center (1, 1).
			expect(result.data.normals[i]! * (1 - x) + result.data.normals[i + 1]! * (1 - y)).toBeGreaterThan(0);
		}
	});

	it('extrudes circles and rings with the expected volume', () => {
		const disk = extrudeProfiles([circleProfile(1, 0, Math.PI * 2, 64)], 0.5);
		expect(disk.ok).toBe(true);
		if (!disk.ok) return;
		expectClosedManifold(disk.data);
		expect(meshVolume(disk.data)).toBeCloseTo(Math.PI * 0.5, 2);

		const outer = circleProfile(1, 0, Math.PI * 2, 64).outer;
		const inner = circleProfile(0.5, 0, Math.PI * 2, 64).outer;
		const ring = extrudeProfiles([{ outer, holes: [inner] }], 1);
		expect(ring.ok).toBe(true);
		if (!ring.ok) return;
		expectClosedManifold(ring.data);
		expect(meshVolume(ring.data)).toBeCloseTo(Math.PI * (1 - 0.25), 2);
	});

	it('is deterministic for the same input', () => {
		const a = extrudeProfiles([{ outer: square }], 1);
		const b = extrudeProfiles([{ outer: square }], 1);
		expect(a.ok && b.ok).toBe(true);
		if (!a.ok || !b.ok) return;
		expect(Array.from(a.data.positions)).toEqual(Array.from(b.data.positions));
		expect(Array.from(a.data.indices)).toEqual(Array.from(b.data.indices));
	});

	it('reports bad profiles as diagnostics instead of throwing', () => {
		const zeroArea = extrudeProfiles(
			[
				{
					outer: [
						[0, 0],
						[1, 0],
						[2, 0]
					]
				}
			],
			1
		);
		expect(zeroArea.ok).toBe(false);
		if (!zeroArea.ok) expect(zeroArea.issues[0]?.code).toBe('GEOM_DEGENERATE');

		const tooFew = extrudeProfiles([{ outer: [[0, 0], [1, 0]] }], 1);
		expect(tooFew.ok).toBe(false);
		const badDepth = extrudeProfiles([{ outer: square }], 0);
		expect(badDepth.ok).toBe(false);
		const badNumber = extrudeProfiles(
			[
				{
					outer: [
						[0, 0],
						[Number.NaN, 0],
						[1, 1]
					]
				}
			],
			1
		);
		expect(badNumber.ok).toBe(false);
		const holeOutside = extrudeProfiles(
			[
				{
					outer: square,
					holes: [
						[
							[5, 5],
							[6, 5],
							[6, 6],
							[5, 6]
						]
					]
				}
			],
			1
		);
		expect(holeOutside.ok).toBe(false);
		const noProfiles = extrudeProfiles([], 1);
		expect(noProfiles.ok).toBe(false);
	});

	it('computes contour orientation with signedArea', () => {
		expect(signedArea(square)).toBeCloseTo(4, 9);
		expect(signedArea([...square].reverse())).toBeCloseTo(-4, 9);
	});
});

describe('geometry spec integration (GEOM-001/002/003)', () => {
	it('builds a torus, a ring and an extruded polygon through buildGeometrySpec', () => {
		const torus = buildGeometrySpec({ kind: 'torus' });
		expect(torus?.kind).toBe('mesh');
		if (torus?.kind === 'mesh') {
			expect(torus.data.bounds.max[0]).toBeCloseTo(1.25, 2);
			expect(torus.data.bounds.max[2]).toBeCloseTo(0.25, 2);
		}
		const ring = buildGeometrySpec({ kind: 'ring' });
		expect(ring?.kind).toBe('mesh');
		const ringLine = buildGeometrySpec({ kind: 'ring', params: { filled: false } });
		expect(ringLine?.kind).toBe('line');

		const prism = buildGeometrySpec({
			kind: 'extrude',
			of: { kind: 'polygon', params: { points: square } },
			depth: 2
		});
		expect(prism?.kind).toBe('mesh');
		if (prism?.kind === 'mesh') {
			expect(meshVolume(prism.data)).toBeCloseTo(8, 5);
			expectClosedManifold(prism.data);
		}

		const tubeRing = buildGeometrySpec({
			kind: 'extrude',
			of: { kind: 'ring', params: { outerRadius: 1, innerRadius: 0.5, segments: 48 } },
			depth: 1
		});
		expect(tubeRing?.kind).toBe('mesh');
		if (tubeRing?.kind === 'mesh') {
			expect(meshVolume(tubeRing.data)).toBeCloseTo(Math.PI * 0.75, 1);
		}

		const unfilled = buildGeometrySpec({
			kind: 'extrude',
			of: { kind: 'polygon', params: { points: square, filled: false } },
			depth: 1
		});
		expect(unfilled).toBeNull();
	});

	it('builds curve specs as lines', () => {
		const arc = buildGeometrySpec({
			kind: 'curve',
			params: {
				curve: { kind: 'arc', center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: Math.PI }
			}
		});
		expect(arc?.kind).toBe('line');
		if (arc?.kind === 'line') {
			expect(arc.data.points.length).toBeGreaterThan(9);
		}
		const tube = buildGeometrySpec({
			kind: 'curve',
			params: {
				curve: { kind: 'polyline', points: [[0, 0, 0], [1, 0, 0]] },
				as: 'tube'
			}
		});
		expect(tube?.kind).toBe('mesh');
	});

	it('bevels extrude profiles into a closed chamfered solid', () => {
		const beveled = extrudeProfiles([{ outer: square }], 2, 0.2);
		expect(beveled.ok).toBe(true);
		if (!beveled.ok) return;
		expect(beveled.issues).toEqual([]);
		expectClosedManifold(beveled.data);
		expectUnitNormals(beveled.data);
		expect(beveled.data.bounds.min[2]).toBeCloseTo(-1, 6);
		expect(beveled.data.bounds.max[2]).toBeCloseTo(1, 6);
		// The caps shrink by the bevel: the front cap outline sits inside the full wall.
		expect(beveled.data.bounds.max[0]).toBeCloseTo(2, 6);
		let capVertices = 0;
		for (let i = 0; i < beveled.data.normals.length; i += 3) {
			if (Math.abs(beveled.data.normals[i + 2]!) > 0.999) {
				capVertices++;
				expect(beveled.data.positions[i]!).toBeGreaterThanOrEqual(-(2 - 0.2) - 1e-5);
				expect(beveled.data.positions[i]!).toBeLessThanOrEqual(2 - 0.2 + 1e-5);
			}
		}
		expect(capVertices).toBeGreaterThan(0);
		// Chamfered prism has less volume than the sharp prism.
		expect(meshVolume(beveled.data)).toBeLessThan(4 * 2);
		expect(meshVolume(beveled.data)).toBeGreaterThan(0);

		const tooLarge = extrudeProfiles([{ outer: square }], 1, 0.6);
		expect(tooLarge.ok).toBe(false);
		if (!tooLarge.ok) expect(tooLarge.issues[0]?.code).toBe('GEOM_DEGENERATE');
		const negative = extrudeProfiles([{ outer: square }], 1, -0.1);
		expect(negative.ok).toBe(false);
	});

	it('bevels an extrude profile with a hole (ring) and keeps manifold edges, normals and bounds', () => {
		const hole = [
			[0.7, 0.7],
			[0.7, 1.3],
			[1.3, 1.3],
			[1.3, 0.7]
		] as Array<[number, number]>;
		const bevel = 0.15;
		const result = extrudeProfiles([{ outer: square, holes: [hole] }], 2, bevel);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.issues).toEqual([]);
		expectClosedManifold(result.data);
		expectUnitNormals(result.data);
		// Centered Z extent and full outer bounds come from the wall contour.
		expect(result.data.bounds.min[2]).toBeCloseTo(-1, 6);
		expect(result.data.bounds.max[2]).toBeCloseTo(1, 6);
		expect(result.data.bounds.min[0]).toBeCloseTo(0, 6);
		expect(result.data.bounds.max[0]).toBeCloseTo(2, 6);
		expect(result.data.bounds.min[1]).toBeCloseTo(0, 6);
		expect(result.data.bounds.max[1]).toBeCloseTo(2, 6);
		// Caps: the outer contour is inset by the bevel and the hole opens by the bevel.
		let front = 0;
		let back = 0;
		for (let i = 0; i < result.data.normals.length; i += 3) {
			const nz = result.data.normals[i + 2]!;
			if (Math.abs(nz) > 0.999) {
				if (nz > 0) front++;
				else back++;
				const x = result.data.positions[i]!;
				const y = result.data.positions[i + 1]!;
				expect(x).toBeGreaterThanOrEqual(bevel - 1e-5);
				expect(x).toBeLessThanOrEqual(2 - bevel + 1e-5);
				expect(y).toBeGreaterThanOrEqual(bevel - 1e-5);
				expect(y).toBeLessThanOrEqual(2 - bevel + 1e-5);
			}
		}
		expect(front).toBeGreaterThan(0);
		expect(back).toBeGreaterThan(0);
		// Caps face outward in Z; walls and chamfers face away from the solid center (1, 1)
		// on the outer contour and toward the hole center on the hole contour.
		for (let i = 0; i < result.data.normals.length; i += 3) {
			const x = result.data.positions[i]!;
			const y = result.data.positions[i + 1]!;
			const z = result.data.positions[i + 2]!;
			const nx = result.data.normals[i]!;
			const ny = result.data.normals[i + 1]!;
			const nz = result.data.normals[i + 2]!;
			if (Math.abs(nz) > 0.999) {
				expect(nz * (z < 0 ? -1 : 1)).toBeGreaterThan(0);
				continue;
			}
			const dx = x - 1;
			const dy = y - 1;
			if (Math.max(Math.abs(dx), Math.abs(dy)) > 0.6) {
				expect(nx * dx + ny * dy).toBeGreaterThan(0);
			} else {
				expect(nx * -dx + ny * -dy).toBeGreaterThan(0);
			}
		}
		// Hole wall and cap vertices sit on the expanded hole outline (0.7 - 0.15 .. 1.3 + 0.15).
		let holeCapVertices = 0;
		for (let i = 0; i < result.data.normals.length; i += 3) {
			if (Math.abs(result.data.normals[i + 2]!) <= 0.999) continue;
			const x = result.data.positions[i]!;
			const y = result.data.positions[i + 1]!;
			if (Math.abs(x - 0.7 + bevel) < 1e-5 || Math.abs(x - 1.3 - bevel) < 1e-5) holeCapVertices++;
			if (Math.abs(y - 0.7 + bevel) < 1e-5 || Math.abs(y - 1.3 - bevel) < 1e-5) holeCapVertices++;
		}
		expect(holeCapVertices).toBeGreaterThan(0);
		// The chamfer removes material from the sharp ring prism: area (4 - 0.36) x 2.
		const volume = meshVolume(result.data);
		expect(volume).toBeLessThan((4 - 0.36) * 2);
		expect(volume).toBeGreaterThan(0);

		const tooLarge = extrudeProfiles([{ outer: square, holes: [hole] }], 0.5, 0.3);
		expect(tooLarge.ok).toBe(false);
		if (!tooLarge.ok) expect(tooLarge.issues[0]?.code).toBe('GEOM_DEGENERATE');

		// A narrow but positive ring wall (0.08 on each side) is valid.
		const narrow = extrudeProfiles([{ outer: square, holes: [hole] }], 2, 0.31);
		expect(narrow.ok).toBe(true);
		if (narrow.ok) {
			expectClosedManifold(narrow.data);
			expectUnitNormals(narrow.data);
		}
		// At bevel 0.36 the hole cap (0.34..1.66) crosses the inset outer cap (0.36..1.64).
		const crossing = extrudeProfiles([{ outer: square, holes: [hole] }], 2, 0.36);
		expect(crossing.ok).toBe(false);
		if (!crossing.ok) {
			expect(crossing.issues[0]?.code).toBe('GEOM_DEGENERATE');
			expect(crossing.issues[0]?.path).toBe('profiles/0/holes/0');
		}
	});

	it('rejects beveled holes that touch the inset outer contour', () => {
		// Bevel 0.2: inset outer is [0.2, 1.8]^2. Hole [0.4, 1.4]^2 expands to
		// [0.2, 1.6]^2, so its left edge lies along the inset outer left edge.
		const edgeTouchHole = [
			[0.4, 0.8],
			[0.4, 1.2],
			[1.4, 1.2],
			[1.4, 0.8]
		] as Array<[number, number]>;
		const edgeTouch = extrudeProfiles([{ outer: square, holes: [edgeTouchHole] }], 2, 0.2);
		expect(edgeTouch.ok).toBe(false);
		if (!edgeTouch.ok) {
			expect(edgeTouch.issues[0]?.code).toBe('GEOM_DEGENERATE');
			expect(edgeTouch.issues[0]?.path).toBe('profiles/0/holes/0');
		}

		// Hole [0.4, 1.4]^2 expands to [0.2, 1.6]^2: only its corner (0.2, 0.2)
		// touches the inset outer corner.
		const cornerTouchHole = [
			[0.4, 0.4],
			[0.4, 1.4],
			[1.4, 1.4],
			[1.4, 0.4]
		] as Array<[number, number]>;
		const cornerTouch = extrudeProfiles([{ outer: square, holes: [cornerTouchHole] }], 2, 0.2);
		expect(cornerTouch.ok).toBe(false);
		if (!cornerTouch.ok) {
			expect(cornerTouch.issues[0]?.code).toBe('GEOM_DEGENERATE');
			expect(cornerTouch.issues[0]?.path).toBe('profiles/0/holes/0');
		}
	});

	it('rejects beveled holes that touch each other', () => {
		const bigOuter = [
			[0, 0],
			[4, 0],
			[4, 4],
			[0, 4]
		] as Array<[number, number]>;
		// Bevel 0.1: hole A [0.5, 1.5]^2 expands to [0.4, 1.6]^2.
		const holeA = [
			[0.5, 0.5],
			[0.5, 1.5],
			[1.5, 1.5],
			[1.5, 0.5]
		] as Array<[number, number]>;
		// Edge touch: hole B expands to [1.6, 2.8] x [0.8, 2.0] and shares x = 1.6.
		const edgeHoleB = [
			[1.7, 0.9],
			[1.7, 1.9],
			[2.7, 1.9],
			[2.7, 0.9]
		] as Array<[number, number]>;
		const edgeTouch = extrudeProfiles([{ outer: bigOuter, holes: [holeA, edgeHoleB] }], 2, 0.1);
		expect(edgeTouch.ok).toBe(false);
		if (!edgeTouch.ok) {
			expect(edgeTouch.issues[0]?.code).toBe('GEOM_DEGENERATE');
			expect(edgeTouch.issues[0]?.path).toBe('profiles/0/holes/0');
		}

		// Vertex touch: hole B [1.7, 2.7]^2 expands to [1.6, 2.8]^2 and touches
		// hole A at the corner (1.6, 1.6).
		const cornerHoleB = [
			[1.7, 1.7],
			[1.7, 2.7],
			[2.7, 2.7],
			[2.7, 1.7]
		] as Array<[number, number]>;
		const cornerTouch = extrudeProfiles([{ outer: bigOuter, holes: [holeA, cornerHoleB] }], 2, 0.1);
		expect(cornerTouch.ok).toBe(false);
		if (!cornerTouch.ok) {
			expect(cornerTouch.issues[0]?.code).toBe('GEOM_DEGENERATE');
			expect(cornerTouch.issues[0]?.path).toBe('profiles/0/holes/0');
		}
	});
});
