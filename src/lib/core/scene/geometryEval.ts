// Expression evaluators for geometry specs (GEOM-002/GEOM-007). The geometry
// layer cannot import core/expr, so the scene layer injects these evaluators
// for function curves and parametric surfaces.

import { compileExpression, evaluateExpression } from '../expr/index.ts';
import type { Vec3 } from '../geometry/curves.ts';
import type { BuildGeometryOptions } from '../geometry/primitives.ts';
import type { ModuleRegistry } from '../module/sdk.ts';

export function createGeometryBuildOptions(registry?: ModuleRegistry): BuildGeometryOptions {
	const functionLookup = (name: string) => registry?.getExpressionFunction(name);
	const evalFunction = (source: string, x: number): number => {
		const compiled = compileExpression(source, { variables: { x: 'number' }, functionLookup });
		if (compiled.ast === null) return Number.NaN;
		try {
			const result = evaluateExpression(compiled.ast, { value: x, vars: { x }, functionLookup });
			return typeof result === 'number' ? result : Number.NaN;
		} catch {
			return Number.NaN;
		}
	};
	const evalParametric = (source: string, u: number, v: number): Vec3 | null => {
		const compiled = compileExpression(source, {
			variables: { u: 'number', v: 'number' },
			functionLookup
		});
		if (compiled.ast === null) return null;
		try {
			const result = evaluateExpression(compiled.ast, { vars: { u, v }, functionLookup });
			if (Array.isArray(result) && result.length === 3) {
				const [x, y, z] = result as number[];
				if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number') {
					if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) return [x, y, z];
				}
			}
			return null;
		} catch {
			return null;
		}
	};
	return { evalFunction, evalParametric, ...(registry ? { cacheScope: registry } : {}) };
}
