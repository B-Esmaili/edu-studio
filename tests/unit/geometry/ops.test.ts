// GEOM-007 builder tests: tube, revolve, sweep, loft, parametric surface, points.

import { describe, expect, it } from 'vitest';
import { buildGeometrySpec, type BuiltGeometry } from '../../../src/lib/core/geometry/primitives.ts';
import { createGeometryBuildOptions } from '../../../src/lib/core/scene/geometryEval.ts';

function meshOf(built: BuiltGeometry | null) {
	expect(built?.kind).toBe('mesh');
	if (built?.kind !== 'mesh') throw new Error('not a mesh');
	return built.data;
}

function expectValidMesh(data: { positions: Float32Array; normals: Float32Array; indices: Uint32Array }) {
	expect(Array.from(data.positions).every(Number.isFinite)).toBe(true);
	expect(Array.from(data.normals).every(Number.isFinite)).toBe(true);
	expect(data.indices.length % 3).toBe(0);
	expect(data.indices.length).toBeGreaterThan(0);
	for (let i = 0; i < data.normals.length; i += 3) {
		expect(Math.hypot(data.normals[i]!, data.normals[i + 1]!, data.normals[i + 2]!)).toBeCloseTo(1, 4);
	}
	for (const index of data.indices) {
		expect(index).toBeLessThan(data.positions.length / 3);
	}
}

describe('GEOM-007 builders', () => {
	it('builds a tube along a polyline with end caps', () => {
		const built = buildGeometrySpec({
			kind: 'tube',
			params: { curve: { kind: 'polyline', points: [[0, 0, 0], [2, 0, 0]] }, radius: 0.1, radialSegments: 8 }
		});
		const data = meshOf(built);
		expectValidMesh(data);
		expect(data.bounds.min[0]).toBeCloseTo(0, 5);
		expect(data.bounds.max[0]).toBeCloseTo(2, 5);
		expect(data.bounds.max[1]).toBeCloseTo(0.1, 3);
		expect(data.bounds.min[2]).toBeCloseTo(-0.1, 3);
		// 2 rings x 8 + 2 cap centers + 2 cap rings x 8 = 34 vertices.
		expect(data.positions.length / 3).toBe(34);

		const helix = buildGeometrySpec({
			kind: 'tube',
			params: { curve: { kind: 'helix', radius: 1, pitch: 0.5, turns: 2, axis: 'y' }, radius: 0.05, radialSegments: 6 }
		});
		expectValidMesh(meshOf(helix));
	});

	it('revolves a profile around an axis', () => {
		const built = buildGeometrySpec({
			kind: 'revolve',
			of: { kind: 'polygon', params: { points: [[1, 0], [1.5, 0], [1.5, 1], [1, 1]] } },
			axis: [[0, 0, 0], [0, 1, 0]],
			segments: 16
		});
		const data = meshOf(built);
		expectValidMesh(data);
		expect(data.bounds.min[0]).toBeCloseTo(-1.5, 3);
		expect(data.bounds.max[0]).toBeCloseTo(1.5, 3);
		expect(data.bounds.min[1]).toBeCloseTo(0, 5);
		expect(data.bounds.max[1]).toBeCloseTo(1, 5);
		// 4 profile points x 16 rings.
		expect(data.positions.length / 3).toBe(64);

		const partial = buildGeometrySpec({
			kind: 'revolve',
			of: { kind: 'circle', params: { radius: 0.5 } },
			axis: [[0, 0, 0], [1, 0, 0]],
			angle: Math.PI / 2,
			segments: 8
		});
		expectValidMesh(meshOf(partial));
	});

	it('sweeps a profile along a path and applies twist', () => {
		const straight = buildGeometrySpec({
			kind: 'sweep',
			profile: { kind: 'polygon', params: { points: [[-0.2, -0.1], [0.2, -0.1], [0.2, 0.1], [-0.2, 0.1]] } },
			path: { kind: 'polyline', points: [[0, 0, 0], [0, 2, 0]] }
		});
		const data = meshOf(straight);
		expectValidMesh(data);
		expect(data.bounds.min[1]).toBeCloseTo(0, 5);
		expect(data.bounds.max[1]).toBeCloseTo(2, 5);
		const lateral = Math.max(data.bounds.max[0], -data.bounds.min[0], data.bounds.max[2], -data.bounds.min[2]);
		expect(lateral).toBeCloseTo(0.2, 5);

		const twisted = buildGeometrySpec({
			kind: 'sweep',
			profile: { kind: 'polygon', params: { points: [[-0.2, -0.1], [0.2, -0.1], [0.2, 0.1], [-0.2, 0.1]] } },
			path: { kind: 'polyline', points: [[0, 0, 0], [0, 2, 0]] },
			twist: Math.PI / 2
		});
		const twistedData = meshOf(twisted);
		expectValidMesh(twistedData);
		expect(Array.from(twistedData.positions)).not.toEqual(Array.from(data.positions));
	});

	it('lofts between ordered section loops', () => {
		const built = buildGeometrySpec({
			kind: 'loft',
			sections: [
				{ kind: 'polyline', params: { points: [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], closed: true } },
				{ kind: 'polyline', params: { points: [[-0.5, -0.5, 2], [0.5, -0.5, 2], [0.5, 0.5, 2], [-0.5, 0.5, 2]], closed: true } }
			]
		});
		const data = meshOf(built);
		expectValidMesh(data);
		expect(data.bounds.min[2]).toBeCloseTo(0, 5);
		expect(data.bounds.max[2]).toBeCloseTo(2, 5);
		expect(data.bounds.max[0]).toBeCloseTo(1, 5);

		const tooFew = buildGeometrySpec({ kind: 'loft', sections: [{ kind: 'polygon', params: { points: [[0, 0], [1, 0], [0, 1]] } }] });
		expect(tooFew).toBeNull();
	});

	it('evaluates parametric surface and parametric expressions with the injected evaluator', () => {
		const options = createGeometryBuildOptions();
		const surface = buildGeometrySpec(
			{
				kind: 'parametricSurface',
				params: {
					position: { $expr: 'vec(u, v, 0.25 * sin(u * 3))' },
					uRange: [-1, 1],
					vRange: [-1, 1],
					segments: [8, 4]
				}
			},
			undefined,
			0,
			options
		);
		const data = meshOf(surface);
		expectValidMesh(data);
		expect(data.positions.length / 3).toBe(9 * 5);
		expect(data.indices.length).toBe(8 * 4 * 2 * 3);
		expect(data.bounds.min[0]).toBeCloseTo(-1, 5);
		expect(data.bounds.max[1]).toBeCloseTo(1, 5);
		expect(data.bounds.max[2]).toBeGreaterThan(0.2);

		const noEvaluator = buildGeometrySpec({
			kind: 'parametricSurface',
			params: { position: { $expr: 'vec(u, v, 0)' } }
		});
		expect(noEvaluator).toBeNull();

		const param = buildGeometrySpec(
			{
				kind: 'parametric',
				position: { $expr: 'vec(u, 0, v)' },
				u: [0, 2],
				v: [0, 1],
				segments: [2, 2]
			},
			undefined,
			0,
			options
		);
		const paramData = meshOf(param);
		expectValidMesh(paramData);
		expect(paramData.bounds.max[0]).toBeCloseTo(2, 5);
		expect(paramData.bounds.max[2]).toBeCloseTo(1, 5);

		const badExpr = buildGeometrySpec(
			{ kind: 'parametricSurface', params: { position: { $expr: 'sin(u)' } } },
			undefined,
			0,
			options
		);
		expect(badExpr).toBeNull();
	});

	it('builds point clouds as small cubes and keeps function curves working in tubes', () => {
		const built = buildGeometrySpec({
			kind: 'points',
			params: { points: [[0, 0, 0], [1, 2, 3], [-1, 0.5, 2]], size: 0.1 }
		});
		const data = meshOf(built);
		expect(data.positions.length / 3).toBe(3 * 24);
		expect(data.indices.length).toBe(3 * 36);
		expect(data.bounds.min[0]).toBeCloseTo(-1.05, 5);
		expect(data.bounds.max[0]).toBeCloseTo(1.05, 5);
		expect(data.bounds.max[2]).toBeCloseTo(3.05, 5);

		const options = createGeometryBuildOptions();
		const functionTube = buildGeometrySpec(
			{
				kind: 'tube',
				params: { curve: { kind: 'function', of: 'sin(x)', range: [0, 6], component: 'y' }, radius: 0.03 }
			},
			undefined,
			0,
			options
		);
		expectValidMesh(meshOf(functionTube));

		const deterministicA = meshOf(built);
		const deterministicB = meshOf(buildGeometrySpec({ kind: 'points', params: { points: [[0, 0, 0], [1, 2, 3], [-1, 0.5, 2]], size: 0.1 } }));
		expect(Array.from(deterministicA.positions)).toEqual(Array.from(deterministicB.positions));
	});
});
