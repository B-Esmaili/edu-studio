// EXPR-002 tests: type checker, evaluator, builtins and determinism.

import { describe, expect, it } from 'vitest';
import {
	checkExpression,
	collectExpressionReferences,
	compileExpression,
	evaluateExpression,
	parseExpression,
	type EvalEnv,
	type ExprType,
	type FunctionSignature
} from '../../../src/lib/core/expr/index.ts';

function typeOf(source: string, options: Parameters<typeof checkExpression>[1] = {}): ExprType {
	const parsed = parseExpression(source, options);
	expect(parsed.ast, `parse failed for ${source}`).not.toBeNull();
	const result = checkExpression(parsed.ast!, options);
	return result.type;
}

function issuesOf(source: string, options: Parameters<typeof checkExpression>[1] = {}) {
	const parsed = parseExpression(source, options);
	expect(parsed.ast, `parse failed for ${source}`).not.toBeNull();
	return checkExpression(parsed.ast!, options).issues;
}

function evalWith(source: string, env: EvalEnv = {}) {
	const parsed = parseExpression(source);
	expect(parsed.issues).toEqual([]);
	return evaluateExpression(parsed.ast!, env);
}

describe('type checker', () => {
	it('infers literal and parameter types', () => {
		expect(typeOf('1')).toBe('number');
		expect(typeOf('true')).toBe('boolean');
		expect(typeOf('"hello"')).toBe('string');
		expect(typeOf('"#f87171"')).toBe('color');
		expect(typeOf('[1, 2]')).toBe('vec2');
		expect(typeOf('[1, 2, 3]')).toBe('vec3');

		const params = { n: 'number', on: 'boolean', v: 'vec3', c: 'color', mode: 'string' } as const;
		expect(typeOf('parameter.n', { parameters: params })).toBe('number');
		expect(typeOf('parameter.on', { parameters: params })).toBe('boolean');
		expect(typeOf('parameter.v', { parameters: params })).toBe('vec3');
		expect(typeOf('parameter.c', { parameters: params })).toBe('color');
		expect(typeOf('parameter.mode', { parameters: params })).toBe('string');
	});

	it('knows globals, constants and extra variables', () => {
		expect(typeOf('time + duration + value')).toBe('number');
		expect(typeOf('pi + tau + e')).toBe('number');
		expect(typeOf('x * 2', { variables: { x: 'number' } })).toBe('number');
		expect(typeOf('u + v', { variables: { u: 'number', v: 'number' } })).toBe('number');
	});

	it('types built-in math and vector functions', () => {
		const params = { a: 'vec3', b: 'vec3', v2: 'vec2', k: 'number' } as const;
		expect(typeOf('dot(parameter.a, parameter.b)', { parameters: params })).toBe('number');
		expect(typeOf('cross(parameter.a, parameter.b)', { parameters: params })).toBe('vec3');
		expect(typeOf('add(parameter.a, parameter.b)', { parameters: params })).toBe('vec3');
		expect(typeOf('add(parameter.v2, parameter.v2)', { parameters: params })).toBe('vec2');
		expect(typeOf('scale(parameter.a, parameter.k)', { parameters: params })).toBe('vec3');
		expect(typeOf('length(parameter.v2)', { parameters: params })).toBe('number');
		expect(typeOf('normalize(parameter.a)', { parameters: params })).toBe('vec3');
		expect(typeOf('project(parameter.a, parameter.b)', { parameters: params })).toBe('vec3');
		expect(typeOf('vec(1, 2)')).toBe('vec2');
		expect(typeOf('vec(1, 2, 3)')).toBe('vec3');
		expect(typeOf('clamp(parameter.k, 0, 1)', { parameters: params })).toBe('number');
		expect(typeOf('min(1, 2, 3) + max(1, 2)')).toBe('number');
		expect(typeOf('noise(3, time)')).toBe('number');
	});

	it('accepts module functions from the lookup', () => {
		const functions: Record<string, FunctionSignature> = {
			'math.angle': { name: 'math.angle', args: 2, returns: 'number' }
		};
		expect(typeOf('math.angle(1, 2)', { functionLookup: (name) => functions[name] })).toBe('number');
	});

	it('checks the expected result type and reports EXPR_TYPE with path', () => {
		const options = { path: 'nodes/1/transform/position', expected: 'vec3' as const };
		expect(issuesOf('parameter.v', { ...options, parameters: { v: 'vec3' } })).toEqual([]);
		const issues = issuesOf('parameter.n', { ...options, parameters: { n: 'number' } });
		expect(issues).toHaveLength(1);
		expect(issues[0]!.code).toBe('EXPR_TYPE');
		expect(issues[0]!.path).toBe('nodes/1/transform/position');
		expect(issues[0]!.params).toMatchObject({
			path: 'nodes/1/transform/position',
			actual: 'number',
			expected: 'vec3'
		});

		// Without node lookup options, node props stay unknown and are accepted.
		expect(issuesOf('node["vec-a"].props.end', options)).toEqual([]);
	});

	it('reports unknown functions and names', () => {
		const fn = issuesOf('mystery(1)');
		expect(fn[0]?.code).toBe('EXPR_UNKNOWN_FUNCTION');
		expect(fn[0]?.params?.name).toBe('mystery');

		const ref = issuesOf('parameter.missing', { parameters: {} });
		expect(ref[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(ref[0]?.params?.name).toBe('parameter.missing');

		const bare = issuesOf('foo + 1');
		expect(bare[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(bare[0]?.params?.name).toBe('foo');
	});

	it('rejects type mismatches in operators, lists and calls', () => {
		const cases: Array<[string, Parameters<typeof checkExpression>[1]?]> = [
			['1 + true', undefined],
			['!1', undefined],
			['1 < vec(1, 2, 3)', undefined],
			['1 == true', undefined],
			['true && 1', undefined],
			['1 ? 2 : 3', undefined],
			['1 ? 2 : false', undefined],
			['[1, 2, true]', undefined],
			['[1]', undefined],
			['[1, 2, 3, 4]', undefined],
			['cross(vec(1, 2), vec(3, 4))', undefined],
			['dot(vec(1, 2), vec(1, 2, 3))', undefined],
			['scale(1, 2)', undefined],
			['sin()', undefined],
			['sin(1, 2)', undefined],
			['sin(true)', undefined],
			['vec(1)', undefined],
			['vec(1, 2, 3, 4)', undefined],
			['parameter.x + 1', { parameters: { x: 'vec2' } }],
			['-parameter.on', { parameters: { on: 'boolean' } }]
		];
		for (const [source, options] of cases) {
			const issues = issuesOf(source, options);
			expect(issues.length, `expected a type error for ${source}`).toBeGreaterThan(0);
			expect(issues[0]!.code).toBe('EXPR_TYPE');
		}
	});

	it('allows matching vector operators and indexing', () => {
		const options = { parameters: { a: 'vec3', b: 'vec3', s: 'string' } } as const;
		expect(typeOf('parameter.a + parameter.b', options)).toBe('vec3');
		expect(typeOf('2 * parameter.a', options)).toBe('vec3');
		expect(typeOf('parameter.a / 2', options)).toBe('vec3');
		expect(typeOf('parameter.a[0]', options)).toBe('number');
		expect(typeOf('parameter.s[0]', options)).toBe('string');
		expect(typeOf('square(3)', { functionLookup: () => ({ name: 'square', args: 1, returns: 'number' }) })).toBe('number');
	});
});

describe('evaluator', () => {
	it('evaluates arithmetic and operator precedence', () => {
		expect(evalWith('1 + 2 * 3')).toBe(7);
		expect(evalWith('(1 + 2) * 3')).toBe(9);
		expect(evalWith('10 - 4 - 3')).toBe(3);
		expect(evalWith('7 % 4')).toBe(3);
		expect(evalWith('2 ^ 3 ^ 2')).toBe(512);
		expect(evalWith('-2 ^ 2')).toBe(-4);
		expect(evalWith('2 ^ -1')).toBe(0.5);
		expect(evalWith('1 / 4')).toBe(0.25);
	});

	it('evaluates comparisons, logic and ternary', () => {
		expect(evalWith('1 + 2 < 4')).toBe(true);
		expect(evalWith('2 >= 2 && 1 != 2')).toBe(true);
		expect(evalWith('true && !false || false')).toBe(true);
		expect(evalWith('false && !true')).toBe(false);
		expect(evalWith('true || 1 / 0 > 0')).toBe(true);
		expect(evalWith('3 > 2 ? 10 : 20')).toBe(10);
		expect(evalWith('1 > 2 ? 10 : 3 > 2 ? 30 : 40')).toBe(30);
		expect(evalWith('[1, 2] == [1, 2]')).toBe(true);
		expect(evalWith('"a" != "b"')).toBe(true);
	});

	it('reads parameters, time, duration, value and node data', () => {
		const env: EvalEnv = {
			params: { a: 2, v: [3, 4, 0] },
			time: 1.5,
			duration: 10,
			value: 0.25,
			node: { 'vec-a': { props: { end: [1, 2, 3] }, opacity: 0.5 } }
		};
		expect(evalWith('parameter.a * 3', env)).toBe(6);
		expect(evalWith('time + duration + value', env)).toBe(11.75);
		expect(evalWith('node["vec-a"].props.end[1]', env)).toBe(2);
		expect(evalWith('node["vec-a"].opacity', env)).toBe(0.5);
		expect(evalWith('pi', env)).toBe(Math.PI);
		expect(evalWith('tau', env)).toBe(Math.PI * 2);
	});

	it('implements math builtins', () => {
		const near = (value: unknown, expected: number, digits = 10) => {
			expect(typeof value).toBe('number');
			expect(value as number).toBeCloseTo(expected, digits);
		};

		near(evalWith('sin(0)'), 0);
		near(evalWith('cos(0)'), 1);
		near(evalWith('tan(0)'), 0);
		near(evalWith('atan2(1, 1)'), Math.PI / 4);
		near(evalWith('asin(0) + acos(0) + atan(0)'), Math.PI / 2);
		near(evalWith('abs(-3)'), 3);
		near(evalWith('sqrt(9) + cbrt(27)'), 6);
		near(evalWith('pow(2, 5) + exp(0)'), 33);
		near(evalWith('log(e) + ln(e)'), 2);
		near(evalWith('floor(1.9) + ceil(1.1) + round(1.5) + sign(-4)'), 4);
		near(evalWith('min(3, 1, 2) + max(3, 1, 2)'), 4);
		near(evalWith('hypot(3, 4)'), 5);
		near(evalWith('clamp(5, 0, 1) + clamp(-2, 0, 1) + clamp(0.5, 0, 1)'), 1.5);
		near(evalWith('lerp(2, 4, 0.25)'), 2.5);
		near(evalWith('smoothstep(0, 1, 0.5)'), 0.5);
		expect(Number.isNaN(evalWith('sqrt(-1)'))).toBe(true);
	});

	it('implements vector builtins', () => {
		expect(evalWith('vec(1, 2)')).toEqual([1, 2]);
		expect(evalWith('vec(1, 2, 3)')).toEqual([1, 2, 3]);
		expect(evalWith('add(vec(1, 2, 3), vec(4, 5, 6))')).toEqual([5, 7, 9]);
		expect(evalWith('sub(vec(1, 2, 3), vec(4, 5, 6))')).toEqual([-3, -3, -3]);
		expect(evalWith('scale(vec(1, 2, 3), 2)')).toEqual([2, 4, 6]);
		expect(evalWith('dot(vec(1, 2, 3), vec(4, 5, 6))')).toBe(32);
		expect(evalWith('cross(vec(1, 0, 0), vec(0, 1, 0))')).toEqual([0, 0, 1]);
		expect(evalWith('length(vec(3, 4, 0))')).toBe(5);
		expect(evalWith('normalize(vec(0, 3, 4))')).toEqual([0, 0.6, 0.8]);
		expect(evalWith('project(vec(2, 3), vec(1, 0))')).toEqual([2, 0]);
		expect(evalWith('vec(1, 2, 3) + vec(1, 1, 1)')).toEqual([2, 3, 4]);
		expect(evalWith('-vec(1, 2, 3) * 2')).toEqual([-2, -4, -6]);

		const zeroNormalize = evalWith('normalize(vec(0, 0, 0))') as number[];
		expect(zeroNormalize.every((part) => Number.isNaN(part))).toBe(true);
		const zeroProject = evalWith('project(vec(1, 1), vec(0, 0))') as number[];
		expect(zeroProject.every((part) => Number.isNaN(part))).toBe(true);
	});

	it('implements deterministic noise', () => {
		expect(evalWith('noise(1, 0.5)')).toBe(evalWith('noise(1, 0.5)'));
		expect(evalWith('noise(1, 1)')).toBe(evalWith('noise(1, 1)'));
		expect(evalWith('noise(1, 0.25)')).toBe(evalWith('noise(1, 0.25)'));
		expect(evalWith('noise(1, 0.5)')).not.toBe(evalWith('noise(2, 0.5)'));

		let previous = -1;
		for (let step = 0; step <= 20; step++) {
			const value = evalWith(`noise(7, ${step * 0.05})`) as number;
			expect(value).toBeGreaterThanOrEqual(0);
			expect(value).toBeLessThan(1);
			previous = value;
		}
		expect(previous).toBeGreaterThanOrEqual(0);

		// Same x in the same cell returns the same value; neighbors are continuous.
		const left = evalWith('noise(3, 1.999)') as number;
		const right = evalWith('noise(3, 2.001)') as number;
		expect(Math.abs(left - right)).toBeLessThan(0.01);
	});

	it('supports module functions from the env and never mutates the env', () => {
		const env: EvalEnv = {
			params: { a: 3 },
			functions: {
				double: {
					name: 'double',
					args: 1,
					returns: 'number',
					evaluate: ([x]) => (typeof x === 'number' ? x * 2 : Number.NaN)
				}
			}
		};
		const before = JSON.stringify(env);
		expect(evalWith('double(parameter.a)', env)).toBe(6);
		expect(evalWith('double(parameter.a)', env)).toBe(6);
		expect(JSON.stringify(env)).toBe(before);
	});

	it('parses and type-checks in one call', () => {
		const good = compileExpression('dot(parameter.a, parameter.b)', {
			path: 'nodes/0/props/x',
			parameters: { a: 'vec3', b: 'vec3' },
			expected: 'number'
		});
		expect(good.issues).toEqual([]);
		expect(good.type).toBe('number');
		expect(good.ast).not.toBeNull();

		const bad = compileExpression('dot(', { path: 'nodes/0/props/x' });
		expect(bad.ast).toBeNull();
		expect(bad.type).toBeNull();
		expect(bad.issues[0]?.code).toBe('EXPR_SYNTAX');
		expect(bad.issues[0]?.path).toBe('nodes/0/props/x');
	});

	it('runs 10k evaluations of a typical binding quickly', () => {
		const compiled = parseExpression('clamp(dot(parameter.a, parameter.b), 0, 1) + sin(time)');
		expect(compiled.issues).toEqual([]);
		const env: EvalEnv = {
			params: { a: [1, 2, 3], b: [3, 2, 1] },
			time: 0.5
		};
		const start = performance.now();
		let checksum = 0;
		for (let i = 0; i < 10_000; i++) {
			checksum += evaluateExpression(compiled.ast!, { ...env, time: i * 0.001 }) as number;
		}
		const elapsed = performance.now() - start;
		expect(Number.isFinite(checksum)).toBe(true);
		expect(elapsed).toBeLessThan(500);
	});
});

describe('references (EXPR-003)', () => {
	const selfLookup = (path: string): ExprType | undefined => {
		switch (path) {
			case 'opacity':
			case 'material.opacity':
				return 'number';
			case 'props.end':
				return 'vec3';
			case 'transform.position':
				return 'vec3';
			case 'props':
				return 'unknown';
			default:
				return undefined;
		}
	};

	const nodeOptions = {
		nodeExists: (id: string) => id === 'vec-a' || id === 'axes',
		nodePathType: (_id: string, path: string): ExprType | undefined => {
			if (path === 'opacity') return 'number';
			if (path === 'visible') return 'boolean';
			if (path === 'transform.position') return 'vec3';
			if (path === 'props' || path.startsWith('props.')) return 'unknown';
			return undefined;
		}
	};

	const simOptions = {
		simExists: (id: string) => id === 'sim1',
		simPathType: (_id: string, path: string): ExprType | undefined => {
			if (path === 'body.position') return 'vec3';
			if (path === 'energy') return 'number';
			return undefined;
		}
	};

	it('types self paths and rejects unknown self paths', () => {
		expect(typeOf('self.opacity * 2', { selfLookup })).toBe('number');
		expect(typeOf('self.props.end', { selfLookup })).toBe('vec3');
		expect(typeOf('self.props.end[1]', { selfLookup })).toBe('number');
		expect(typeOf('self.transform.position[0]', { selfLookup })).toBe('number');
		expect(typeOf('self.anything')).toBe('unknown');

		const unknown = issuesOf('self.missing', { selfLookup });
		expect(unknown).toHaveLength(1);
		expect(unknown[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(unknown[0]?.params?.name).toBe('self.missing');

		const propertyOnScalar = issuesOf('self.opacity.x', { selfLookup });
		expect(propertyOnScalar[0]?.code).toBe('EXPR_TYPE');
	});

	it('checks node[id] existence, paths and types', () => {
		expect(typeOf('node["vec-a"].opacity + 1', nodeOptions)).toBe('number');
		expect(typeOf('node["axes"].transform.position', nodeOptions)).toBe('vec3');
		expect(typeOf('node["axes"].transform.position[0] + 1', nodeOptions)).toBe('number');
		expect(typeOf('node.axes.opacity', nodeOptions)).toBe('number');
		expect(typeOf('node["vec-a"].props.end[1]', nodeOptions)).toBe('unknown');
		expect(typeOf('node["missing"].opacity')).toBe('unknown');

		const unknownNode = issuesOf('node["ghost"].opacity', nodeOptions);
		expect(unknownNode).toHaveLength(1);
		expect(unknownNode[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(unknownNode[0]?.params?.name).toBe('node.ghost');

		const unknownPath = issuesOf('node["vec-a"].bogus', nodeOptions);
		expect(unknownPath[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(unknownPath[0]?.params?.name).toBe('node.vec-a.bogus');

		const typeMismatch = issuesOf('node["vec-a"].visible + 1', nodeOptions);
		expect(typeMismatch[0]?.code).toBe('EXPR_TYPE');

		const dynamicId = issuesOf('node[id].opacity', nodeOptions);
		expect(dynamicId[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(dynamicId[0]?.params?.name).toBe('node[...]');
	});

	it('checks sim[id] existence, outputs and types', () => {
		expect(typeOf('sim["sim1"].body.position', simOptions)).toBe('vec3');
		expect(typeOf('sim["sim1"].energy * 2', simOptions)).toBe('number');
		expect(typeOf('sim["sim1"].body.position[1] + 1', simOptions)).toBe('number');
		expect(typeOf('sim.sim1.energy', simOptions)).toBe('number');
		expect(typeOf('sim["anything"].x')).toBe('unknown');

		const unknownSim = issuesOf('sim["ghost"].energy', simOptions);
		expect(unknownSim).toHaveLength(1);
		expect(unknownSim[0]?.code).toBe('EXPR_UNKNOWN_REF');
		expect(unknownSim[0]?.params?.name).toBe('sim.ghost');

		const unknownOutput = issuesOf('sim["sim1"].other.x', simOptions);
		expect(unknownOutput).toHaveLength(1);
		expect(unknownOutput[0]?.code).toBe('SIM_OUTPUT_UNKNOWN');
		expect(unknownOutput[0]?.params).toEqual({ id: 'sim1', path: 'other.x' });
	});

	it('collects node and simulation references for cycle checks', () => {
		const parsed = parseExpression(
			'node["a"].props.end[0] + node["b"].opacity + sim["s1"].body.x + self.opacity'
		);
		expect(parsed.issues).toEqual([]);
		const references = collectExpressionReferences(parsed.ast!);
		expect(references.nodes).toEqual(['a', 'b']);
		expect(references.sims).toEqual(['s1']);
		expect(references.usesSelf).toBe(true);

		const dynamic = parseExpression('node[id].opacity');
		expect(collectExpressionReferences(dynamic.ast!).nodes).toEqual([]);

		const plain = parseExpression('parameter.a + time');
		expect(collectExpressionReferences(plain.ast!)).toEqual({
			nodes: [],
			sims: [],
			usesSelf: false
		});
	});

	it('evaluates self, node and sim references', () => {
		const env: EvalEnv = {
			self: { props: { end: [1, 2, 3] }, opacity: 0.4 },
			node: { axes: { visible: false, opacity: 1 } },
			sim: { sim1: { body: { position: [4, 5, 6] } } }
		};
		expect(evalWith('self.props.end[1] + self.opacity', env)).toBeCloseTo(2.4, 10);
		expect(evalWith('node["axes"].visible', env)).toBe(false);
		expect(evalWith('sim["sim1"].body.position[2]', env)).toBe(6);
	});
});
