// Neutral transform and instancing tests (GEOM-004/GEOM-005).

import { describe, expect, it } from 'vitest';
import { buildGeometrySpec } from '../../../src/lib/core/geometry/primitives.ts';
import {
	bakeMeshMatrix,
	composeMatrix,
	multiplyMatrix4
} from '../../../src/lib/core/geometry/compose/transform.ts';
import { buildBox } from '../../../src/lib/core/geometry/primitives.ts';

describe('neutral transform (GEOM-005)', () => {
	it('bakes translation, rotation and scale into mesh bounds', () => {
		const box = buildBox();
		if (box.kind !== 'mesh') throw new Error('box is not a mesh');
		const matrix = composeMatrix({
			position: [1, 2, 3],
			rotation: [0, 0, Math.PI / 2],
			scale: [2, 1, 1]
		});
		const baked = bakeMeshMatrix(box.data, matrix)!;
		// Unit box scaled x2 (x in [-1,1]), rotated 90 degrees around Z (x in [-0.5,0.5],
		// y in [-1,1]), then translated to (1, 2, 3).
		expect(baked.bounds.min[0]).toBeCloseTo(0.5, 5);
		expect(baked.bounds.max[0]).toBeCloseTo(1.5, 5);
		expect(baked.bounds.min[1]).toBeCloseTo(1, 5);
		expect(baked.bounds.max[1]).toBeCloseTo(3, 5);
		expect(baked.bounds.min[2]).toBeCloseTo(2.5, 5);
		expect(baked.bounds.max[2]).toBeCloseTo(3.5, 5);
	});

	it('keeps normals unit length under non-uniform scale', () => {
		const box = buildBox();
		if (box.kind !== 'mesh') throw new Error('box is not a mesh');
		const baked = bakeMeshMatrix(box.data, composeMatrix({ scale: [3, 0.5, 1] }))!;
		for (let i = 0; i < baked.normals.length; i += 3) {
			expect(Math.hypot(baked.normals[i]!, baked.normals[i + 1]!, baked.normals[i + 2]!)).toBeCloseTo(1, 5);
		}
		// The +X face normal keeps pointing +X after scaling.
		let plusX = 0;
		for (let i = 0; i < baked.normals.length; i += 3) {
			if (baked.normals[i]! > 0.99) plusX++;
		}
		expect(plusX).toBeGreaterThan(0);
	});

	it('multiplies column-major matrices in application order', () => {
		const translate = composeMatrix({ position: [0, 5, 0] });
		const scale = composeMatrix({ scale: 2 });
		const combined = multiplyMatrix4(translate, scale);
		const box = buildBox();
		if (box.kind !== 'mesh') throw new Error('box is not a mesh');
		const baked = bakeMeshMatrix(box.data, combined)!;
		expect(baked.bounds.min[1]).toBeCloseTo(4, 5);
		expect(baked.bounds.max[1]).toBeCloseTo(6, 5);
	});

	it('builds transform and instances specs and rejects bad input', () => {
		const translated = buildGeometrySpec({
			kind: 'transform',
			of: { kind: 'box' },
			matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1]
		});
		expect(translated?.kind).toBe('mesh');
		if (translated?.kind === 'mesh') {
			expect(translated.data.bounds.min[0]).toBeCloseTo(1.5, 5);
			expect(translated.data.bounds.max[0]).toBeCloseTo(2.5, 5);
		}
		const bad = buildGeometrySpec({ kind: 'transform', of: { kind: 'box' }, matrix: [1, 2] });
		expect(bad).toBeNull();

		const instanced = buildGeometrySpec({
			kind: 'instances',
			of: { kind: 'box' },
			transforms: [{ position: [0, 0, 0] }, { position: [3, 0, 0], scale: 2 }]
		});
		expect(instanced?.kind).toBe('instanced');
		if (instanced?.kind === 'instanced') {
			expect(instanced.matrices.length).toBe(32);
			expect(instanced.matrices[12]).toBe(0);
			expect(instanced.matrices[16 + 12]).toBe(3);
			expect(instanced.matrices[16 + 0]).toBe(2);
		}
		const lineInstances = buildGeometrySpec({
			kind: 'instances',
			of: { kind: 'line' },
			transforms: [{ position: [1, 0, 0] }]
		});
		expect(lineInstances).toBeNull();
	});
});
