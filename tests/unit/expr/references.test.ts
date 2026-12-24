// EXPR-003 tests: self, node[id] and sim[id] references, reference typing and
// cycle detection (EXPR_CYCLE).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
	checkExpression,
	collectReferences,
	evaluateExpression,
	parseExpression,
	staticChain,
	type ReferenceContext
} from '../../../src/lib/core/expr/index.ts';
import { validateDocument, type ValidationRegistry } from '../../../src/lib/core/scene/validate.ts';

function parse(source: string) {
	const result = parseExpression(source);
	expect(result.issues, `parse failed for ${source}`).toEqual([]);
	return result.ast!;
}

function refsOf(source: string) {
	return collectReferences(parse(source));
}

describe('reference extraction', () => {
	it('flattens static chains and rejects dynamic indexes', () => {
		expect(staticChain(parse('node["vec-a"].props.end'))).toEqual({
			root: 'node',
			segments: ['vec-a', 'props', 'end']
		});
		expect(staticChain(parse('self.transform.position[0]'))).toEqual({
			root: 'self',
			segments: ['transform', 'position', 0]
		});
		expect(staticChain(parse('node[parameter.id].props.end'))).toBeNull();
	});

	it('collects self, node and sim references with normalized text', () => {
		const refs = refsOf(
			'self.props.end + node["vec-a"].props.end[1] * sim["sim1"].body.position.x'
		);
		expect(refs.selfPaths).toEqual([{ path: ['props', 'end'], text: 'self.props.end' }]);
		expect(refs.nodeRefs).toEqual([
			{ nodeId: 'vec-a', path: ['props', 'end', 1], text: 'node["vec-a"].props.end[1]' }
		]);
		expect(refs.simRefs).toEqual([
			{ simId: 'sim1', path: ['body', 'position', 'x'], text: 'sim["sim1"].body.position.x' }
		]);
	});

	it('dedupes repeated references and ignores other roots', () => {
		const refs = refsOf('node["a"].opacity + node["a"].opacity + parameter.k + time');
		expect(refs.nodeRefs).toHaveLength(1);
		expect(refs.selfPaths).toEqual([]);
		expect(refs.simRefs).toEqual([]);
	});

	it('finds references inside dynamic index expressions', () => {
		const refs = refsOf('node["a"].props.list[node["b"].props.index]');
		expect(refs.nodeRefs.map((ref) => ref.nodeId)).toEqual(['a', 'b']);
	});
});

describe('reference type checking and evaluation', () => {
	const references: ReferenceContext = {
		nodeIds: new Set(['vec-a', 'vec-b']),
		nodePathType: (nodeId, path) => {
			if (nodeId === 'vec-a' && path.length === 2 && path[0] === 'props' && path[1] === 'end') {
				return 'vec3';
			}
			if (nodeId === 'vec-b' && path.length === 1 && path[0] === 'opacity') return 'number';
			if (nodeId === 'vec-b' && path.length === 2 && path[0] === 'transform' && path[1] === 'position') {
				return 'vec3';
			}
			return undefined;
		},
		selfPathType: (path) => {
			if (path.length === 2 && path[0] === 'props' && path[1] === 'start') return 'vec3';
			return undefined;
		},
		sims: new Map([['sim1', { outputs: ['body.position'] }]])
	};

	it('types node references and rejects missing ids and paths', () => {
		const ok = checkExpression(parse('node["vec-a"].props.end'), { references, expected: 'vec3' });
		expect(ok.issues).toEqual([]);
		expect(ok.type).toBe('vec3');

		const mismatch = checkExpression(parse('node["vec-a"].props.end'), {
			references,
			expected: 'number'
		});
		expect(mismatch.issues[0]?.code).toBe('EXPR_TYPE');

		const missingNode = checkExpression(parse('node["ghost"].props.end'), { references });
		expect(missingNode.issues[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(missingNode.issues[0]?.params).toEqual({ name: 'node["ghost"]' });

		const missingPath = checkExpression(parse('node["vec-a"].props.nope'), { references });
		expect(missingPath.issues[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(missingPath.issues[0]?.params).toEqual({ name: 'node["vec-a"].props.nope' });
	});

	it('types self paths', () => {
		const ok = checkExpression(parse('self.props.start + [1, 2, 3]'), { references });
		expect(ok.issues).toEqual([]);
		expect(ok.type).toBe('vec3');

		const missing = checkExpression(parse('self.props.nope'), { references });
		expect(missing.issues[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(missing.issues[0]?.params).toEqual({ name: 'self.props.nope' });
	});

	it('checks sim references and output paths', () => {
		const ok = checkExpression(parse('sim["sim1"].body.position.x'), { references });
		expect(ok.issues).toEqual([]);
		expect(ok.type).toBe('unknown');

		const missingSim = checkExpression(parse('sim["ghost"].body.x'), { references });
		expect(missingSim.issues[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(missingSim.issues[0]?.params).toEqual({ name: 'sim["ghost"]' });

		const missingOutput = checkExpression(parse('sim["sim1"].other.x'), { references });
		expect(missingOutput.issues[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(missingOutput.issues[0]?.params).toEqual({ name: 'sim["sim1"].other.x' });
	});

	it('keeps unknown results permissive when no context is given', () => {
		expect(checkExpression(parse('node["ghost"].props.end'), {}).issues).toEqual([]);
	});

	it('evaluates self, node and sim references', () => {
		const env = {
			self: { props: { end: [1, 2, 3] } },
			node: { 'vec-a': { props: { end: [3, 2, 0] }, opacity: 0.5 } },
			sim: { sim1: { body: { position: [4, 5, 6] } } }
		};
		expect(evaluateExpression(parse('node["vec-a"].props.end[1]'), env)).toBe(2);
		expect(evaluateExpression(parse('self.props.end[0] + node["vec-a"].opacity'), env)).toBe(1.5);
		expect(evaluateExpression(parse('sim["sim1"].body.position[2]'), env)).toBe(6);
	});
});

// ---------------------------------------------------------------------------
// Validation integration: references, simulation outputs, cycles
// ---------------------------------------------------------------------------

type Mutable = Record<string, any>;

const FIXTURE_PATH = join(process.cwd(), 'tests', 'fixtures', 'ir', 'rotation-scene.json');

function loadDoc(): Mutable {
	return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as Mutable;
}

const vectorSchema = z
	.object({
		start: z.unknown().optional(),
		end: z.unknown(),
		color: z.string().optional(),
		label: z.string().optional(),
		flat: z.boolean().optional()
	})
	.strict();

function makeRegistry(overrides: Partial<ValidationRegistry> = {}): ValidationRegistry {
	const nodes = new Map<string, { container?: boolean; animatable?: string[]; schema: z.ZodType }>([
		['math.vector', { container: false, animatable: ['props.start', 'props.end'], schema: vectorSchema }],
		[
			'math.axes',
			{
				container: false,
				animatable: [],
				schema: z
					.object({
						rangeX: z.tuple([z.number(), z.number()]),
						rangeY: z.tuple([z.number(), z.number()]),
						step: z.number(),
						labels: z.boolean().optional()
					})
					.strict()
			}
		],
		['core.text', { container: false, animatable: [], schema: z.object({ text: z.unknown(), typography: z.unknown(), box: z.unknown().optional() }).strict() }]
	]);
	return {
		resolve: () => ({ issues: [] }),
		getNodeType: (id) => nodes.get(id),
		listNodeTypes: () => [...nodes.keys()],
		...overrides
	};
}

const REGISTRY = makeRegistry();

function run(mutate: (doc: Mutable) => void = () => {}, registry = REGISTRY) {
	const doc = loadDoc();
	mutate(doc);
	return validateDocument(doc, { registry });
}

function find(result: ReturnType<typeof validateDocument>, code: string) {
	return result.issues.find((issue) => issue.code === code);
}

describe('validateDocument - expression references and cycles', () => {
	it('types node references and rejects unknown nodes and paths', () => {
		const ok = run((doc) => {
			doc.nodes[2].transform = {
				position: { $expr: 'node["vec-a"].props.end' }
			};
		});
		expect(ok.issues).toEqual([]);

		const selfOk = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'self.props.end[0] / 3' };
			doc.nodes[1].visible = { $expr: 'self.props.end[1] > 1' };
			doc.nodes[1].material = { color: { $expr: 'self.props.color' } };
		});
		expect(selfOk.issues).toEqual([]);

		const mismatch = run((doc) => {
			doc.nodes[2].transform = { position: { $expr: 'node["vec-a"].props.end[0]' } };
		});
		expect(find(mismatch, 'EXPR_TYPE')?.path).toBe('nodes/2/transform/position');

		const missingNode = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["ghost"].opacity' };
		});
		expect(find(missingNode, 'EXPR_UNKNOWN_REF')?.params).toEqual({ name: 'node["ghost"]' });

		const missingPath = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["vec-a"].bogus' };
		});
		expect(find(missingPath, 'EXPR_UNKNOWN_REF')?.params).toEqual({
			name: 'node["vec-a"].bogus'
		});

		const selfPath = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'self.bogus' };
		});
		expect(find(selfPath, 'EXPR_UNKNOWN_REF')?.params).toEqual({ name: 'self.bogus' });

		// Missing optional props are accepted with an unknown type.
		const selfOptional = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'self.props.optional' };
		});
		expect(selfOptional.issues).toEqual([]);
	});

	it('checks sim references and output paths inside expressions', () => {
		const registry = makeRegistry({
			getSimulationType: (id) =>
				id === 'core.particles' ? { outputs: ['body.position'] } : undefined
		});
		const ok = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $expr: 'sim["sim1"].body.position.x' };
		}, registry);
		expect(ok.issues).toEqual([]);

		const missingSim = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'sim["ghost"].body.x' };
		}, registry);
		expect(find(missingSim, 'EXPR_UNKNOWN_REF')?.params).toEqual({ name: 'sim["ghost"]' });

		const unknownOutput = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $expr: 'sim["sim1"].other.x' };
		}, registry);
		expect(find(unknownOutput, 'EXPR_UNKNOWN_REF')?.params).toEqual({
			name: 'sim["sim1"].other.x'
		});
	});

	it('reports expression cycles between nodes with deterministic paths', () => {
		const twoNodes = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["title"].opacity' };
			doc.nodes[2].opacity = { $expr: 'node["vec-a"].opacity' };
		});
		const cycle = find(twoNodes, 'EXPR_CYCLE');
		expect(cycle?.params).toEqual({ cycle: 'vec-a -> title -> vec-a' });
		expect(cycle?.path).toBe('nodes/2/opacity');
		expect(cycle?.nodeId).toBe('title');
		expect(twoNodes.ok).toBe(false);

		const selfLoop = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["vec-a"].opacity + 1' };
		});
		expect(find(selfLoop, 'EXPR_CYCLE')?.params).toEqual({ cycle: 'vec-a -> vec-a' });
		expect(find(selfLoop, 'EXPR_CYCLE')?.path).toBe('nodes/1/opacity');

		const threeNodes = run((doc) => {
			doc.nodes[0].opacity = { $expr: 'node["vec-a"].opacity' };
			doc.nodes[1].opacity = { $expr: 'node["title"].opacity' };
			doc.nodes[2].opacity = { $expr: 'node["axes"].opacity' };
		});
		expect(find(threeNodes, 'EXPR_CYCLE')?.params).toEqual({
			cycle: 'axes -> vec-a -> title -> axes'
		});

		const acyclic = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'node["title"].opacity' };
			doc.nodes[2].opacity = { $expr: 'node["axes"].opacity' };
		});
		expect(acyclic.issues).toEqual([]);
	});

	it('does not report a cycle for self references', () => {
		const result = run((doc) => {
			doc.nodes[1].opacity = { $expr: 'self.opacity * 0.5' };
		});
		expect(result.issues).toEqual([]);
	});

	it('accepts simulation outputs from the real SDK shape (objects with path)', () => {
		const registry = makeRegistry({
			getSimulationType: (id) =>
				id === 'core.particles'
					? { outputs: [{ path: 'body.position' }] }
					: undefined
		});
		const result = run((doc) => {
			doc.simulations = [{ id: 'sim1', type: 'core.particles' }];
			doc.nodes[1].opacity = { $sim: { sim: 'sim1', path: 'body.position.x' } };
		}, registry);
		expect(result.issues).toEqual([]);
	});
});
