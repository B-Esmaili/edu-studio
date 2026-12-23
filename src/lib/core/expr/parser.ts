// Recursive-descent parser for the scene expression language (EXPR-001).
// Grammar summary (highest to lowest precedence):
//   primary: literal | identifier | "(" expr ")" | "[" list "]" | call | member | index
//   power:   postfix ("^" unary)?          (right-associative)
//   unary:   ("-" | "!") unary | power     (so -2^2 = -(2^2))
//   * / %  >  + -  >  comparisons  >  == !=  >  &&  >  ||  >  ?:  (right-associative)
//
// Parsing never throws for bad input. Errors are EXPR_SYNTAX or EXPR_LIMIT
// diagnostics with a 1-based column position.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import { childNodes, type AstNode, type BinaryOperator, type UnaryOperator } from './ast.ts';
import { tokenize, type Token } from './lexer.ts';

export const MAX_EXPRESSION_NODES = 256;
export const MAX_EXPRESSION_DEPTH = 32;

export interface ParseOptions {
	/** Document path for diagnostics, e.g. "nodes/2/transform/position". */
	path?: string;
	maxNodes?: number;
	maxDepth?: number;
}

export interface ParseResult {
	ast: AstNode | null;
	issues: Diagnostic[];
}

class ParserError extends Error {
	constructor(
		readonly code: 'EXPR_SYNTAX' | 'EXPR_LIMIT',
		/** 1-based column. */
		readonly position: number,
		detail: string,
		readonly limit?: number
	) {
		super(detail);
	}
}

interface ParserLimits {
	maxNodes: number;
	maxDepth: number;
}

class Parser {
	private index = 0;
	private nodes = 0;
	/** Caps call-stack depth so pathological input cannot overflow the stack. */
	private nesting = 0;

	constructor(
		private readonly tokens: Token[],
		private readonly limits: ParserLimits
	) {}

	parse(): AstNode {
		const ast = this.parseExpression();
		const next = this.peek();
		if (next.kind !== 'eof') {
			throw new ParserError('EXPR_SYNTAX', next.start + 1, `Unexpected token "${next.value}".`);
		}
		this.checkLimits(ast);
		return ast;
	}

	private checkLimits(ast: AstNode): void {
		let count = 0;
		let maxDepth = 0;
		const stack: { node: AstNode; depth: number }[] = [{ node: ast, depth: 1 }];
		while (stack.length > 0) {
			const { node, depth } = stack.pop()!;
			count++;
			if (depth > maxDepth) maxDepth = depth;
			for (const child of childNodes(node)) stack.push({ node: child, depth: depth + 1 });
		}
		if (count > this.limits.maxNodes) {
			throw new ParserError(
				'EXPR_LIMIT',
				1,
				`Expression has ${count} AST nodes; limit is ${this.limits.maxNodes}.`,
				this.limits.maxNodes
			);
		}
		if (maxDepth > this.limits.maxDepth) {
			throw new ParserError(
				'EXPR_LIMIT',
				1,
				`Expression depth is ${maxDepth}; limit is ${this.limits.maxDepth}.`,
				this.limits.maxDepth
			);
		}
	}

	private peek(): Token {
		return this.tokens[this.index]!;
	}

	private advance(): Token {
		const token = this.tokens[this.index]!;
		this.index++;
		return token;
	}

	private match(value: string): Token | null {
		const token = this.peek();
		if (token.kind === 'punct' && token.value === value) {
			this.advance();
			return token;
		}
		return null;
	}

	private expect(value: string, message?: string): Token {
		const token = this.match(value);
		if (!token) {
			const next = this.peek();
			throw new ParserError(
				'EXPR_SYNTAX',
				next.start + 1,
				message ?? `Expected "${value}" but found "${next.value || 'end of expression'}".`
			);
		}
		return token;
	}

	private make<T extends AstNode>(node: T): T {
		this.nodes++;
		if (this.nodes > this.limits.maxNodes) {
			throw new ParserError(
				'EXPR_LIMIT',
				node.start + 1,
				`Expression has more than ${this.limits.maxNodes} AST nodes.`,
				this.limits.maxNodes
			);
		}
		return node;
	}

	private enter(): void {
		this.nesting++;
		if (this.nesting > 256) {
			throw new ParserError(
				'EXPR_LIMIT',
				1,
				'Expression is nested too deeply.',
				this.limits.maxDepth
			);
		}
	}

	private leave(): void {
		this.nesting--;
	}

	private parseExpression(): AstNode {
		this.enter();
		try {
			return this.parseTernary();
		} finally {
			this.leave();
		}
	}

	private parseTernary(): AstNode {
		const test = this.parseLogicalOr();
		if (!this.match('?')) return test;
		const consequent = this.parseExpression();
		this.expect(':');
		const alternate = this.parseExpression();
		return this.make({
			kind: 'Conditional',
			test,
			consequent,
			alternate,
			start: test.start,
			end: alternate.end
		});
	}

	private parseLogicalOr(): AstNode {
		let left = this.parseLogicalAnd();
		while (this.peek().kind === 'punct' && this.peek().value === '||') {
			this.advance();
			const right = this.parseLogicalAnd();
			left = this.make({
				kind: 'Binary',
				operator: '||',
				left,
				right,
				start: left.start,
				end: right.end
			});
		}
		return left;
	}

	private parseLogicalAnd(): AstNode {
		let left = this.parseEquality();
		while (this.peek().kind === 'punct' && this.peek().value === '&&') {
			this.advance();
			const right = this.parseEquality();
			left = this.make({
				kind: 'Binary',
				operator: '&&',
				left,
				right,
				start: left.start,
				end: right.end
			});
		}
		return left;
	}

	private parseEquality(): AstNode {
		let left = this.parseComparison();
		while (this.peek().kind === 'punct' && (this.peek().value === '==' || this.peek().value === '!=')) {
			const operator = this.advance().value as BinaryOperator;
			const right = this.parseComparison();
			left = this.make({
				kind: 'Binary',
				operator,
				left,
				right,
				start: left.start,
				end: right.end
			});
		}
		return left;
	}

	private parseComparison(): AstNode {
		let left = this.parseAdditive();
		while (
			this.peek().kind === 'punct' &&
			['<', '<=', '>', '>='].includes(this.peek().value)
		) {
			const operator = this.advance().value as BinaryOperator;
			const right = this.parseAdditive();
			left = this.make({
				kind: 'Binary',
				operator,
				left,
				right,
				start: left.start,
				end: right.end
			});
		}
		return left;
	}

	private parseAdditive(): AstNode {
		let left = this.parseMultiplicative();
		while (this.peek().kind === 'punct' && (this.peek().value === '+' || this.peek().value === '-')) {
			const operator = this.advance().value as BinaryOperator;
			const right = this.parseMultiplicative();
			left = this.make({
				kind: 'Binary',
				operator,
				left,
				right,
				start: left.start,
				end: right.end
			});
		}
		return left;
	}

	private parseMultiplicative(): AstNode {
		let left = this.parseUnary();
		while (
			this.peek().kind === 'punct' &&
			['*', '/', '%'].includes(this.peek().value)
		) {
			const operator = this.advance().value as BinaryOperator;
			const right = this.parseUnary();
			left = this.make({
				kind: 'Binary',
				operator,
				left,
				right,
				start: left.start,
				end: right.end
			});
		}
		return left;
	}

	private parseUnary(): AstNode {
		const token = this.peek();
		if (token.kind === 'punct' && (token.value === '-' || token.value === '!')) {
			this.advance();
			this.enter();
			try {
				const argument = this.parseUnary();
				return this.make({
					kind: 'Unary',
					operator: token.value as UnaryOperator,
					argument,
					start: token.start,
					end: argument.end
				});
			} finally {
				this.leave();
			}
		}
		return this.parsePower();
	}

	private parsePower(): AstNode {
		const base = this.parsePostfix();
		if (!this.match('^')) return base;
		const exponent = this.parseUnary();
		return this.make({
			kind: 'Binary',
			operator: '^',
			left: base,
			right: exponent,
			start: base.start,
			end: exponent.end
		});
	}

	private parsePostfix(): AstNode {
		let expression = this.parsePrimary();
		for (;;) {
			const token = this.peek();
			if (token.kind !== 'punct') break;

			if (token.value === '.') {
				this.advance();
				const property = this.peek();
				if (property.kind !== 'identifier') {
					throw new ParserError(
						'EXPR_SYNTAX',
						property.start + 1,
						'Expected a property name after ".".'
					);
				}
				this.advance();
				expression = this.make({
					kind: 'Member',
					object: expression,
					property: property.value,
					start: expression.start,
					end: property.end
				});
				continue;
			}

			if (token.value === '[') {
				this.advance();
				const index = this.parseExpression();
				const close = this.expect(']');
				expression = this.make({
					kind: 'Index',
					object: expression,
					index,
					start: expression.start,
					end: close.end
				});
				continue;
			}

			if (token.value === '(') {
				if (expression.kind !== 'Identifier' && expression.kind !== 'Member') {
					throw new ParserError(
						'EXPR_SYNTAX',
						token.start + 1,
						'Only named functions can be called.'
					);
				}
				this.advance();
				const args: AstNode[] = [];
				if (!this.match(')')) {
					for (;;) {
						args.push(this.parseExpression());
						if (this.match(',')) continue;
						this.expect(')', 'Expected ")" or "," in the argument list.');
						break;
					}
				}
				const close = this.tokens[this.index - 1]!;
				expression = this.make({
					kind: 'Call',
					callee: expression,
					args,
					start: expression.start,
					end: close.end
				});
				continue;
			}

			break;
		}
		return expression;
	}

	private parsePrimary(): AstNode {
		const token = this.peek();

		if (token.kind === 'number') {
			this.advance();
			return this.make({
				kind: 'NumberLiteral',
				value: Number(token.value),
				start: token.start,
				end: token.end
			});
		}

		if (token.kind === 'string') {
			this.advance();
			return this.make({
				kind: 'StringLiteral',
				value: token.value,
				start: token.start,
				end: token.end
			});
		}

		if (token.kind === 'identifier') {
			this.advance();
			if (token.value === 'true' || token.value === 'false') {
				return this.make({
					kind: 'BooleanLiteral',
					value: token.value === 'true',
					start: token.start,
					end: token.end
				});
			}
			return this.make({
				kind: 'Identifier',
				name: token.value,
				start: token.start,
				end: token.end
			});
		}

		if (token.kind === 'punct' && token.value === '(') {
			this.advance();
			const inner = this.parseExpression();
			this.expect(')', 'Expected ")" to close the group.');
			return inner;
		}

		if (token.kind === 'punct' && token.value === '[') {
			this.advance();
			const elements: AstNode[] = [];
			if (!this.match(']')) {
				for (;;) {
					elements.push(this.parseExpression());
					if (this.match(',')) continue;
					this.expect(']', 'Expected "]" or "," in the list.');
					break;
				}
			}
			const close = this.tokens[this.index - 1]!;
			return this.make({
				kind: 'ListLiteral',
				elements,
				start: token.start,
				end: close.end
			});
		}

		const found = token.kind === 'eof' ? 'end of expression' : `"${token.value}"`;
		throw new ParserError('EXPR_SYNTAX', token.start + 1, `Unexpected ${found}.`);
	}
}

function toDiagnostic(error: unknown, path: string | undefined): Diagnostic {
	const fields: Parameters<typeof createDiagnostic>[1] = {};
	if (path !== undefined) fields.path = path;

	if (error instanceof ParserError) {
		if (error.code === 'EXPR_LIMIT' && error.limit !== undefined) {
			return createDiagnostic('EXPR_LIMIT', {
				...fields,
				params: { path: path ?? '', limit: error.limit },
				hint: error.message
			});
		}
		return createDiagnostic('EXPR_SYNTAX', {
			...fields,
			params: { position: error.position, detail: error.message },
			hint: `Check the expression at column ${error.position}.`
		});
	}

	// Defensive: parsing should not throw any other error.
	return createDiagnostic('EXPR_SYNTAX', {
		...fields,
		params: { position: 1, detail: 'Expression could not be parsed.' }
	});
}

/** Parse an expression string. Never throws on malformed input. */
export function parseExpression(source: string, options: ParseOptions = {}): ParseResult {
	const lexed = tokenize(source);
	if (lexed.error !== null) {
		const fields: Parameters<typeof createDiagnostic>[1] = {};
		if (options.path !== undefined) fields.path = options.path;
		return {
			ast: null,
			issues: [
				createDiagnostic('EXPR_SYNTAX', {
					...fields,
					params: { position: lexed.error.position, detail: lexed.error.detail },
					hint: `Check the expression at column ${lexed.error.position}.`
				})
			]
		};
	}

	const parser = new Parser(lexed.tokens, {
		maxNodes: options.maxNodes ?? MAX_EXPRESSION_NODES,
		maxDepth: options.maxDepth ?? MAX_EXPRESSION_DEPTH
	});

	try {
		const ast = parser.parse();
		return { ast, issues: [] };
	} catch (error) {
		return { ast: null, issues: [toDiagnostic(error, options.path)] };
	}
}
