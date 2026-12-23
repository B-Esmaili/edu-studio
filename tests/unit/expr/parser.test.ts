// EXPR-001 tests: lexer, parser, AST shape and positions, limits, fuzz.

import { describe, expect, it } from 'vitest';
import {
	MAX_EXPRESSION_DEPTH,
	MAX_EXPRESSION_NODES,
	parseExpression,
	tokenize,
	type AstNode
} from '../../../src/lib/core/expr/index.ts';

/** Compact structural dump of an AST for readable assertions. */
function shape(node: AstNode): unknown {
	switch (node.kind) {
		case 'NumberLiteral':
		case 'BooleanLiteral':
		case 'StringLiteral':
			return node.value;
		case 'Identifier':
			return { id: node.name };
		case 'ListLiteral':
			return { list: node.elements.map(shape) };
		case 'Unary':
			return { unary: node.operator, arg: shape(node.argument) };
		case 'Binary':
			return { binary: node.operator, left: shape(node.left), right: shape(node.right) };
		case 'Conditional':
			return {
				conditional: [shape(node.test), shape(node.consequent), shape(node.alternate)]
			};
		case 'Call':
			return { call: shape(node.callee), args: node.args.map(shape) };
		case 'Member':
			return { member: shape(node.object), property: node.property };
		case 'Index':
			return { index: [shape(node.object), shape(node.index)] };
	}
}

function parseOk(source: string): AstNode {
	const result = parseExpression(source);
	expect(result.issues, `issues for ${source}`).toEqual([]);
	expect(result.ast).not.toBeNull();
	return result.ast!;
}

describe('lexer', () => {
	it('tokenizes numbers, strings, identifiers and operators', () => {
		const result = tokenize('node["vec-a"].props.end + 1.5e2 <= foo && !true');
		expect(result.error).toBeNull();
		const values = result.tokens!.map((token) => `${token.kind}:${token.value}`);
		expect(values).toEqual([
			'identifier:node',
			'punct:[',
			'string:vec-a',
			'punct:]',
			'punct:.',
			'identifier:props',
			'punct:.',
			'identifier:end',
			'punct:+',
			'number:1.5e2',
			'punct:<=',
			'identifier:foo',
			'punct:&&',
			'punct:!',
			'identifier:true',
			'eof:'
		]);
	});

	it('decodes string escapes and reports bad characters with columns', () => {
		const ok = tokenize('"a\\n\\"b\\""');
		expect(ok.error).toBeNull();
		expect(ok.tokens![0]!.value).toBe('a\n"b"');

		const bad = tokenize('1 @ 2');
		expect(bad.error).toEqual({ position: 3, detail: 'Unexpected character "@".' });

		const unterminated = tokenize('"abc');
		expect(unterminated.error?.position).toBe(1);
		expect(unterminated.error?.detail).toContain('Unterminated');
	});
});

describe('parser precedence and AST', () => {
	it('parses literals and lists', () => {
		expect(shape(parseOk('42'))).toBe(42);
		expect(shape(parseOk('true'))).toBe(true);
		expect(shape(parseOk('false'))).toBe(false);
		expect(shape(parseOk('"hi"'))).toBe('hi');
		expect(shape(parseOk('[1, 2, 3]'))).toEqual({ list: [1, 2, 3] });
	});

	it('applies arithmetic precedence', () => {
		expect(shape(parseOk('1 + 2 * 3'))).toEqual({
			binary: '+',
			left: 1,
			right: { binary: '*', left: 2, right: 3 }
		});
		expect(shape(parseOk('(1 + 2) * 3'))).toEqual({
			binary: '*',
			left: { binary: '+', left: 1, right: 2 },
			right: 3
		});
		expect(shape(parseOk('10 - 4 - 3'))).toEqual({
			binary: '-',
			left: { binary: '-', left: 10, right: 4 },
			right: 3
		});
	});

	it('makes ^ right-associative and higher than unary minus', () => {
		expect(shape(parseOk('2 ^ 3 ^ 2'))).toEqual({
			binary: '^',
			left: 2,
			right: { binary: '^', left: 3, right: 2 }
		});
		expect(shape(parseOk('-2 ^ 2'))).toEqual({
			unary: '-',
			arg: { binary: '^', left: 2, right: 2 }
		});
		expect(shape(parseOk('2 ^ -1'))).toEqual({
			binary: '^',
			left: 2,
			right: { unary: '-', arg: 1 }
		});
	});

	it('orders comparisons, equality and logic', () => {
		expect(shape(parseOk('1 + 2 < 4 && !false || true'))).toEqual({
			binary: '||',
			left: {
				binary: '&&',
				left: {
					binary: '<',
					left: { binary: '+', left: 1, right: 2 },
					right: 4
				},
				right: { unary: '!', arg: false }
			},
			right: true
		});
		expect(shape(parseOk('a == b != c'))).toEqual({
			binary: '!=',
			left: { binary: '==', left: { id: 'a' }, right: { id: 'b' } },
			right: { id: 'c' }
		});
	});

	it('parses ?: right-associatively', () => {
		expect(shape(parseOk('a ? b : c ? d : e'))).toEqual({
			conditional: [
				{ id: 'a' },
				{ id: 'b' },
				{ conditional: [{ id: 'c' }, { id: 'd' }, { id: 'e' }] }
			]
		});
	});

	it('parses calls, members and indexes', () => {
		expect(shape(parseOk('dot(parameter.a, parameter.b)'))).toEqual({
			call: { id: 'dot' },
			args: [
				{ member: { id: 'parameter' }, property: 'a' },
				{ member: { id: 'parameter' }, property: 'b' }
			]
		});
		expect(shape(parseOk('math.cross(a, b)'))).toEqual({
			call: { member: { id: 'math' }, property: 'cross' },
			args: [{ id: 'a' }, { id: 'b' }]
		});
		expect(shape(parseOk('node["vec-a"].props.end'))).toEqual({
			member: {
				member: { index: [{ id: 'node' }, 'vec-a'] },
				property: 'props'
			},
			property: 'end'
		});
		expect(shape(parseOk('normalize(parameter.v)[0]'))).toEqual({
			index: [
				{ call: { id: 'normalize' }, args: [{ member: { id: 'parameter' }, property: 'v' }] },
				0
			]
		});
	});

	it('records source positions on every node', () => {
		const ast = parseOk('1 + foo.bar');
		expect(ast.start).toBe(0);
		expect(ast.end).toBe(11);
		expect(ast.kind).toBe('Binary');
		if (ast.kind === 'Binary') {
			expect(ast.left.start).toBe(0);
			expect(ast.left.end).toBe(1);
			expect(ast.right.start).toBe(4);
			expect(ast.right.end).toBe(11);
			if (ast.right.kind === 'Member') {
				expect(ast.right.object.start).toBe(4);
				expect(ast.right.object.end).toBe(7);
			}
		}
	});
});

describe('parser diagnostics', () => {
	it('reports syntax errors with a 1-based column and path', () => {
		const result = parseExpression('1 + *', { path: 'nodes/0/props/end' });
		expect(result.ast).toBeNull();
		expect(result.issues).toHaveLength(1);
		const issue = result.issues[0]!;
		expect(issue.code).toBe('EXPR_SYNTAX');
		expect(issue.path).toBe('nodes/0/props/end');
		expect(issue.params?.position).toBe(5);
		expect(issue.params?.detail).toContain('Unexpected');
	});

	it('rejects empty input, missing closers and trailing tokens', () => {
		for (const source of ['', '   ', '1 +', 'foo(', '[1, 2', 'node["a"', '1 2', '"unterminated']) {
			const result = parseExpression(source);
			expect(result.ast, `expected failure for ${JSON.stringify(source)}`).toBeNull();
			expect(result.issues[0]?.code).toBe('EXPR_SYNTAX');
		}
	});

	it('rejects calling a non-name and a missing property after a dot', () => {
		const call = parseExpression('(1 + 2)(3)');
		expect(call.issues[0]?.code).toBe('EXPR_SYNTAX');
		const member = parseExpression('foo.');
		expect(member.issues[0]?.code).toBe('EXPR_SYNTAX');
	});

	it('never throws and always returns diagnostics for random input', () => {
		const alphabet = ['1', '2', '0', '.', 'a', 'x', '+', '-', '*', '/', '^', '(', ')', '[', ']', '.', ',', '?', ':', '"', "'", '!', '=', '<', '&', '|', ' ', '#', '@'];
		let state = 123456789;
		const next = () => {
			state = (Math.imul(state, 1103515245) + 12345) >>> 0;
			return state;
		};
		for (let i = 0; i < 400; i++) {
			const length = next() % 24;
			let source = '';
			for (let j = 0; j < length; j++) {
				source += alphabet[next() % alphabet.length];
			}
			const result = parseExpression(source);
			expect(Array.isArray(result.issues)).toBe(true);
			if (result.ast === null) {
				expect(result.issues.length).toBeGreaterThan(0);
			} else {
				expect(result.issues).toEqual([]);
			}
		}
	});
});

describe('expression limits', () => {
	it('rejects expressions with more than 256 AST nodes', () => {
		const terms = Array.from({ length: 200 }, (_, i) => String((i % 9) + 1));
		const source = terms.join(' + ');
		const result = parseExpression(source, { path: 'nodes/0/props/x' });
		expect(result.ast).toBeNull();
		const issue = result.issues[0]!;
		expect(issue.code).toBe('EXPR_LIMIT');
		expect(issue.path).toBe('nodes/0/props/x');
		expect(issue.params?.limit).toBe(MAX_EXPRESSION_NODES);

		const smaller = Array.from({ length: 10 }, () => '1').join(' + ');
		expect(parseExpression(smaller).ast).not.toBeNull();
	});

	it('rejects nesting deeper than 32', () => {
		const source = '!'.repeat(MAX_EXPRESSION_DEPTH + 1) + 'true';
		const result = parseExpression(source);
		expect(result.ast).toBeNull();
		const issue = result.issues[0]!;
		expect(issue.code).toBe('EXPR_LIMIT');
		expect(issue.params?.limit).toBe(MAX_EXPRESSION_DEPTH);

		// The literal is depth 1, so 31 unary operators reach depth 32.
		const okSource = '!'.repeat(MAX_EXPRESSION_DEPTH - 1) + 'true';
		expect(parseExpression(okSource).ast).not.toBeNull();
	});

	it('guards pathological parenthesis nesting without a stack overflow', () => {
		const source = '('.repeat(400) + '1' + ')'.repeat(400);
		const result = parseExpression(source);
		expect(result.ast).toBeNull();
		expect(result.issues[0]?.code).toBe('EXPR_LIMIT');
	});
});
