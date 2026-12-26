// GEOM-005 geometry diagnostics, vertex budget and triangle warning tests.

import { describe, expect, it } from 'vitest';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { createCoreRegistry, createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import { checkGeometrySpec } from '../../../src/lib/core/geometry/checks.ts';
import { createGeometryBuildOptions } from '../../../src/lib/core/scene/geometryEval.ts';
import type { GeometrySpec } from '../../../src/lib/core/ir/types.ts';

const REGISTRY = createCoreRegistry();

function sceneWithGeometry(geometry: GeometrySpec) {
	return {
		...createDemoDocument(),
		nodes: [{ id: 'shape', type: 'core.mesh', props: { geometry } }],
		animations: []
	} as never;
}

describe('geometry diagnostics (GEOM-005)', () => {
	it('reports degenerate extrude geometry through the runtime', () => {
		const rt = createSceneRuntime(
			sceneWithGeometry({
				kind: 'extrude',
				of: { kind: 'polygon', params: { points: [[0, 0], [1, 0], [2, 0]] } },
				depth: 1
			}),
			{ registry: REGISTRY }
		);
		const issues = rt.geometryDiagnostics();
		const issue = issues.find((item) => item.code === 'GEOM_DEGENERATE');
		expect(issue).toBeDefined();
		expect(issue!.nodeId).toBe('shape');
		expect(issue!.path).toBe('nodes/0/props/geometry/profiles/0');
		expect(issue!.params?.id).toBe('shape');

		const ok = createSceneRuntime(sceneWithGeometry({ kind: 'box' }), { registry: REGISTRY });
		expect(ok.geometryDiagnostics()).toEqual([]);
	});

	it('reports self-intersection warnings and bad bevel errors', () => {
		const bowtie = createSceneRuntime(
			sceneWithGeometry({
				kind: 'extrude',
				of: {
					kind: 'polygon',
					params: { points: [[0, 0], [3, 3], [3, 0], [0, 2]] }
				},
				depth: 1
			}),
			{ registry: REGISTRY }
		);
		const warning = bowtie.geometryDiagnostics().find((item) => item.code === 'GEOM_SELF_INTERSECTION');
		expect(warning).toBeDefined();
		expect(warning!.severity).toBe('warning');

		const badBevel = createSceneRuntime(
			sceneWithGeometry({
				kind: 'extrude',
				of: { kind: 'polygon', params: { points: [[0, 0], [2, 0], [2, 2], [0, 2]] } },
				depth: 1,
				bevel: 0.6
			}),
			{ registry: REGISTRY }
		);
		expect(badBevel.geometryDiagnostics().some((item) => item.code === 'GEOM_DEGENERATE')).toBe(true);
	});

	it('checks function curves and parametric expressions with injected evaluators', () => {
		const badCurve = createSceneRuntime(
			sceneWithGeometry({
				kind: 'curve',
				params: { curve: { kind: 'function', of: 'sin(x)', range: [1, 1], component: 'x' } }
			}),
			{ registry: REGISTRY }
		);
		expect(badCurve.geometryDiagnostics().some((item) => item.code === 'GEOM_DEGENERATE')).toBe(true);

		const goodSurface = createSceneRuntime(
			sceneWithGeometry({
				kind: 'parametricSurface',
				params: { position: { $expr: 'vec(u, v, 0)' }, segments: [4, 4] }
			}),
			{ registry: REGISTRY }
		);
		expect(goodSurface.geometryDiagnostics()).toEqual([]);

		const nonVec = createSceneRuntime(
			sceneWithGeometry({
				kind: 'parametricSurface',
				params: { position: { $expr: 'vec(u, v, 1 / u)' }, segments: [4, 4] }
			}),
			{ registry: REGISTRY }
		);
		expect(nonVec.geometryDiagnostics().some((item) => item.code === 'GEOM_DEGENERATE')).toBe(true);
	});

	it('reports geometry refs missing from node props during validation', () => {
		const result = compileScene(
			sceneWithGeometry({ kind: 'ref', ref: 'ghost' }),
			{ registry: REGISTRY }
		);
		expect(result.ok).toBe(false);
		const issue = result.issues.find((item) => item.code === 'GEOM_REF_MISSING');
		expect(issue).toBeDefined();
		expect(issue!.path).toBe('nodes/0/props/geometry/ref');
		expect(issue!.params).toEqual({ id: 'ghost' });
	});

	it('reports the per-spec vertex limit as LIMIT_VERTICES', () => {
		const spec: GeometrySpec = {
			kind: 'parametricSurface',
			params: { position: { $expr: 'vec(u, v, 0)' }, segments: [256, 200] }
		};
		const issues = checkGeometrySpec(spec, undefined, createGeometryBuildOptions(), 'nodes/0/props/geometry');
		const limit = issues.find((item) => item.code === 'LIMIT_VERTICES');
		expect(limit).toBeDefined();
		expect(limit!.severity).toBe('error');
		expect(limit!.params?.limit).toBe(50000);
		expect(Number(limit!.params?.count)).toBeGreaterThan(50000);

		const rt = createSceneRuntime(sceneWithGeometry(spec), { registry: REGISTRY });
		const runtimeIssues = rt.geometryDiagnostics();
		expect(runtimeIssues.some((item) => item.code === 'LIMIT_VERTICES')).toBe(true);
		expect(runtimeIssues.find((item) => item.code === 'LIMIT_VERTICES')!.params?.id).toBe('shape');
	});
});

describe('compile triangle budget warning and defaults', () => {
	it('uses the 300k scene triangle default and warns near the limit', () => {
		const doc = createDemoDocument() as unknown as Record<string, unknown>;
		const 			nodes = Array.from({ length: 160 }, (_, i) => ({
			id: `s${i}`,
			type: 'core.mesh',
			props: { geometry: { kind: 'sphere' } }
		}));
		const result = compileScene({ ...doc, nodes, animations: [] } as never, { registry: REGISTRY });
		expect(result.ok).toBe(true);
		expect(result.compiled!.budget.limits.triangles).toBe(300000);
		expect(result.compiled!.budget.usage.estTriangles).toBeGreaterThan(150000);
		const warning = result.issues.find((issue) => issue.code === 'LIMIT_TRIANGLES');
		expect(warning).toBeDefined();
		expect(warning!.severity).toBe('warning');
	});
});
