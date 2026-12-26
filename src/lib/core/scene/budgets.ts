// Compile budgets and resource estimates (docs sections 6.10, 8.6, IR-006).
// Estimates are deterministic and conservative. Geometry buffers and glyph
// meshes are built later, so compile uses counts and spec parameters only.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import type { GeometrySpec } from '../ir/types.ts';

export interface BudgetLimits {
	nodes: number;
	glyphs: number;
	triangles: number;
	animations: number;
}

export interface BudgetUsage {
	nodes: number;
	derivedNodes: number;
	glyphs: number;
	/** Estimated triangle count for all node and definition geometry. */
	estTriangles: number;
	animations: number;
	simulationSteps: number;
}

export interface BudgetReport {
	limits: BudgetLimits;
	usage: BudgetUsage;
}

export const DEFAULT_BUDGET_LIMITS: BudgetLimits = {
	nodes: 2000,
	glyphs: 8000,
	triangles: 300000,
	animations: 200
};

/** Count Unicode code points (an upper count for glyphs before shaping). */
export function countGlyphs(text: string): number {
	return Array.from(text).length;
}

function asRecord(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function num(record: Record<string, unknown>, key: string, fallback: number): number {
	const value = record[key];
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function int(record: Record<string, unknown>, key: string, fallback: number): number {
	return Math.max(1, Math.floor(num(record, key, fallback)));
}

function pair(value: unknown, fallback: [number, number]): [number, number] {
	if (Array.isArray(value) && value.length === 2) {
		const [a, b] = value;
		if (typeof a === 'number' && typeof b === 'number') return [Math.max(1, Math.floor(a)), Math.max(1, Math.floor(b))];
	}
	return fallback;
}

/**
 * Rough triangle estimate for a GeometrySpec. Defaults match the documented
 * primitive defaults (section 7.2). Returns 0 for line-like specs.
 */
export function estimateGeometryTriangles(
	spec: GeometrySpec,
	definitions: Record<string, GeometrySpec> = {},
	depth = 0
): number {
	if (depth > 16) return 0;

	if (spec.kind === 'ref') {
		const target = definitions[spec.ref];
		return target ? estimateGeometryTriangles(target, definitions, depth + 1) : 0;
	}

	switch (spec.kind) {
		case 'box':
			return 12;
		case 'sphere': {
			const params = asRecord(spec.params);
			const width = int(params, 'widthSegments', 32);
			const height = int(params, 'heightSegments', 16);
			return 2 * width * Math.max(1, height - 1);
		}
		case 'plane': {
			const [sx, sy] = pair(asRecord(spec.params).segments, [1, 1]);
			return 2 * sx * sy;
		}
		case 'cylinder': {
			const radial = int(asRecord(spec.params), 'radialSegments', 32);
			const open = asRecord(spec.params).openEnded === true;
			return open ? 2 * radial : 4 * radial;
		}
		case 'torus': {
			const params = asRecord(spec.params);
			return 2 * int(params, 'radialSegments', 48) * int(params, 'tubularSegments', 24);
		}
		case 'circle': {
			const params = asRecord(spec.params);
			if (params.filled === false) return 0;
			return int(params, 'segments', 32);
		}
		case 'ring': {
			const params = asRecord(spec.params);
			const segments = int(params, 'segments', 32);
			return params.filled === false ? 0 : 2 * segments;
		}
		case 'polygon': {
			const points = asRecord(spec.params).points;
			const count = Array.isArray(points) ? points.length : 0;
			return Math.max(0, count - 2);
		}
		case 'parametricSurface': {
			const [su, sv] = pair(asRecord(spec.params).segments, [24, 24]);
			return 2 * su * sv;
		}
		case 'polyline':
		case 'line':
		case 'curve':
		case 'arrow':
		case 'tube':
		case 'points':
			return 0;
		case 'extrude': {
			const inner = estimateGeometryTriangles(spec.of, definitions, depth + 1);
			// Front and back caps plus a coarse wall estimate.
			return inner * 2 + 16;
		}
		case 'revolve': {
			const inner = estimateGeometryTriangles(spec.of, definitions, depth + 1);
			const segments = int(asRecord(spec), 'segments', 32);
			return (inner + 1) * segments;
		}
		case 'sweep': {
			const profile = estimateGeometryTriangles(spec.profile, definitions, depth + 1);
			return (profile + 16) * 32;
		}
		case 'loft':
			return (
				spec.sections.reduce(
					(sum, section) => sum + estimateGeometryTriangles(section, definitions, depth + 1),
					0
				) * 2
			);
		case 'merge':
			return spec.of.reduce(
				(sum, item) => sum + estimateGeometryTriangles(item, definitions, depth + 1),
				0
			);
		case 'instances': {
			const inner = estimateGeometryTriangles(spec.of, definitions, depth + 1);
			return inner * Math.max(1, spec.transforms.length);
		}
		case 'transform':
			return estimateGeometryTriangles(spec.of, definitions, depth + 1);
		case 'parametric': {
			const [su, sv] = pair(spec.segments, [24, 24]);
			return 2 * su * sv;
		}
		default:
			return 0;
	}
}

/** Check usage against hard limits. Over-limit items are errors. */
export function checkBudgets(usage: BudgetUsage, limits: BudgetLimits): Diagnostic[] {
	const issues: Diagnostic[] = [];
	const totalNodes = usage.nodes + usage.derivedNodes;
	if (totalNodes > limits.nodes) {
		issues.push(
			createDiagnostic('LIMIT_NODES', {
				path: 'nodes',
				params: { count: totalNodes, limit: limits.nodes }
			})
		);
	}
	if (usage.animations > limits.animations) {
		issues.push(
			createDiagnostic('LIMIT_ANIMATIONS', {
				path: 'animations',
				params: { count: usage.animations, limit: limits.animations }
			})
		);
	}
	if (usage.glyphs > limits.glyphs) {
		issues.push(
			createDiagnostic('LIMIT_GLYPHS', {
				path: 'nodes',
				params: { count: usage.glyphs, limit: limits.glyphs }
			})
		);
	}
	if (usage.estTriangles > limits.triangles) {
		issues.push(
			createDiagnostic('LIMIT_TRIANGLES', {
				path: 'nodes',
				params: { count: usage.estTriangles, limit: limits.triangles }
			})
		);
	} else if (usage.estTriangles > limits.triangles / 2) {
		issues.push(
			createDiagnostic('LIMIT_TRIANGLES', {
				severity: 'warning',
				path: 'nodes',
				params: { count: usage.estTriangles, limit: limits.triangles },
				hint: 'The scene is near the triangle budget. Reduce segment counts if possible.'
			})
		);
	}
	return issues;
}
