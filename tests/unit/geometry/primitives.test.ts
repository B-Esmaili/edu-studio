// Geometry primitive builder tests (Phase 1 adapter path, docs section 7.2).

import { describe, expect, it } from 'vitest';
import {
	buildArrow,
	buildBox,
	buildCircle,
	buildGeometrySpec,
	buildPlane,
	buildPolyline,
	buildSphere,
	geometryHash,
	type BuiltGeometry
} from '../../../src/lib/core/geometry/primitives.ts';

function allFinite(built: BuiltGeometry): boolean {
	if (built.kind === 'line') return Array.from(built.data.points).every(Number.isFinite);
	return (
		Array.from(built.data.positions).every(Number.isFinite) &&
		Array.from(built.data.normals).every(Number.isFinite) &&
		Array.from(built.data.indices).every((index) => index < built.data.positions.length / 3)
	);
}

describe('neutral primitive builders', () => {
	it('builds a unit sphere with expected bounds', () => {
		const built = buildSphere();
		expect(built.kind).toBe('mesh');
		if (built.kind !== 'mesh') return;
		expect(allFinite(built)).toBe(true);
		expect(built.data.bounds.min[0]).toBeCloseTo(-1, 1);
		expect(built.data.bounds.max[1]).toBeCloseTo(1, 3);
		expect(built.data.indices.length % 3).toBe(0);
	});

	it('builds boxes, planes and circles with their default sizes', () => {
		const box = buildBox();
		if (box.kind === 'mesh') {
			expect(box.data.bounds.min).toEqual([-0.5, -0.5, -0.5]);
			expect(box.data.bounds.max).toEqual([0.5, 0.5, 0.5]);
			expect(box.data.indices.length).toBe(36);
		}
		const plane = buildPlane(2, 3);
		if (plane.kind === 'mesh') {
			expect(plane.data.bounds.max[0]).toBeCloseTo(1, 5);
			expect(plane.data.bounds.max[1]).toBeCloseTo(1.5, 5);
		}
		const circle = buildCircle(2, 0, Math.PI * 2, 24, true);
		if (circle.kind === 'mesh') expect(circle.data.bounds.max[1]).toBeCloseTo(2, 1);
		const arc = buildCircle(2, 0, Math.PI, 24, false);
		expect(arc.kind).toBe('line');
	});

	it('builds an arrow with a finite mesh and handles zero length', () => {
		const arrow = buildArrow([0, 0, 0], [2, 1, 0]);
		expect(arrow.kind).toBe('mesh');
		expect(allFinite(arrow)).toBe(true);
		if (arrow.kind === 'mesh') {
			expect(arrow.data.bounds.max[0]).toBeGreaterThan(1.5);
			expect(arrow.data.bounds.max[1]).toBeGreaterThan(0.5);
		}
		const zero = buildArrow([1, 1, 1], [1, 1, 1]);
		expect(zero.kind).toBe('line');
	});

	it('builds polylines and resolves refs', () => {
		const line = buildPolyline([[0, 0, 0], [1, 0, 0], [1, 1, 0]]);
		expect(line.kind).toBe('line');
		if (line.kind === 'line') expect(line.data.points.length).toBe(9);
		const spec = buildGeometrySpec(
			{ kind: 'ref', ref: 'base' },
			(key) => (key === 'base' ? { kind: 'sphere', params: { radius: 2 } } : undefined)
		);
		expect(spec?.kind).toBe('mesh');
		if (spec?.kind === 'mesh') expect(spec.data.bounds.max[0]).toBeCloseTo(2, 1);
		// Unknown spec kinds still return null; torus is built since Phase 4 (GEOM-001).
		expect(buildGeometrySpec({ kind: 'torus' })).not.toBeNull();
		expect(
			buildGeometrySpec({
				kind: 'parametric',
				position: { $expr: 'vec(0,0,0)' },
				u: [0, 1],
				segments: [2, 2]
			})
		).toBeNull();
	});

	it('hashes geometry specs deterministically', () => {
		const a = geometryHash({ kind: 'sphere', params: { radius: 1, widthSegments: 32 } });
		const b = geometryHash({ params: { widthSegments: 32, radius: 1 }, kind: 'sphere' });
		expect(a).toBe(b);
		expect(a).toMatch(/^[0-9a-f]{8}$/);
	});
});
