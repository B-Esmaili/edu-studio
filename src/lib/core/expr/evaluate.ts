// Pure AST evaluator for scene expressions (EXPR-002).
// No eval, no Function, no mutation of the environment. Same AST + env
// always produces the same value.

import type { AstNode, BinaryOperator, UnaryOperator } from './ast.ts';
import { BUILTIN_FUNCTIONS, EXPR_CONSTANTS } from './builtins.ts';
import { functionCallName } from './typecheck.ts';
import type { ExprFunction, ExprValue } from './types.ts';

export interface EvalEnv {
	params?: Readonly<Record<string, unknown>>;
	time?: number;
	duration?: number;
	value?: number;
	/** Repeat index for `core.repeat` transforms (GEOM-004). */
	index?: number;
	/** Extra number variables for parametric expressions (u, v) and other helpers. */
	vars?: Readonly<Record<string, number>>;
	/** Read-only owner node inside expanded derived nodes (EXPR-003). */
	self?: unknown;
	/** Cross-node lookup table: { [nodeId]: { props: ..., ... } }. */
	node?: unknown;
	/** Simulation outputs keyed by simulation id (EXPR-003). */
	sim?: unknown;
	functions?: Readonly<Record<string, ExprFunction>>;
	functionLookup?: (name: string) => ExprFunction | undefined;
}

const asNumber = (value: unknown): number => (typeof value === 'number' ? value : Number.NaN);

function asVector(value: unknown): number[] | null {
	if (!Array.isArray(value)) return null;
	return value.every((part) => typeof part === 'number') ? (value as number[]) : null;
}

function readProperty(target: unknown, key: unknown): unknown {
	if (typeof key !== 'string' && typeof key !== 'number') return undefined;
	if (Array.isArray(target) && typeof key === 'number') return target[key];
	if (target !== null && typeof target === 'object') {
		return (target as Record<string, unknown>)[String(key)];
	}
	return undefined;
}

function deepEqual(a: unknown, b: unknown): boolean {
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((value, i) => deepEqual(value, b[i]));
	}
	return a === b;
}

function evalNode(node: AstNode, env: EvalEnv): unknown {
	switch (node.kind) {
		case 'NumberLiteral':
		case 'BooleanLiteral':
		case 'StringLiteral':
			return node.value;
		case 'ListLiteral':
			return node.elements.map((element) => asNumber(evalNode(element, env)));
		case 'Identifier': {
			const name = node.name;
			if (name in EXPR_CONSTANTS) return EXPR_CONSTANTS[name];
			switch (name) {
				case 'parameter':
					return env.params ?? {};
				case 'time':
					return env.time ?? 0;
				case 'duration':
					return env.duration ?? 0;
				case 'value':
					return env.value ?? 0;
				case 'index':
					return env.index ?? 0;
				case 'self':
					return env.self;
				case 'node':
					return env.node ?? {};
				case 'sim':
					return env.sim ?? {};
				default:
					if (env.vars && name in env.vars) return env.vars[name];
					return Number.NaN;
			}
		}
		case 'Member':
			return readProperty(evalNode(node.object, env), node.property);
		case 'Index':
			return readProperty(evalNode(node.object, env), evalNode(node.index, env));
		case 'Unary':
			return evalUnary(node.operator, evalNode(node.argument, env));
		case 'Binary': {
			if (node.operator === '&&' || node.operator === '||') {
				const left = evalNode(node.left, env) === true;
				if (node.operator === '&&') return left ? evalNode(node.right, env) === true : false;
				return left ? true : evalNode(node.right, env) === true;
			}
			return evalBinary(node.operator, evalNode(node.left, env), evalNode(node.right, env));
		}
		case 'Conditional':
			return evalNode(node.test, env) === true
				? evalNode(node.consequent, env)
				: evalNode(node.alternate, env);
		case 'Call': {
			const name = functionCallName(node.callee);
			if (name === null) return Number.NaN;
			const fn =
				BUILTIN_FUNCTIONS[name] ?? env.functions?.[name] ?? env.functionLookup?.(name);
			if (!fn) return Number.NaN;
			const args = node.args.map((arg) => evalNode(arg, env) as ExprValue);
			return fn.evaluate(args);
		}
	}
}

function evalUnary(operator: UnaryOperator, value: unknown): unknown {
	if (operator === '!') return value !== true;
	if (Array.isArray(value)) {
		return (value as number[]).map((part) => -asNumber(part));
	}
	return -asNumber(value);
}

function evalBinary(operator: BinaryOperator, left: unknown, right: unknown): unknown {
	switch (operator) {
		case '+':
		case '-': {
			const a = asVector(left);
			const b = asVector(right);
			if (a && b && a.length === b.length) {
				return a.map((value, i) => (operator === '+' ? value + b[i]! : value - b[i]!));
			}
			const x = asNumber(left);
			const y = asNumber(right);
			return operator === '+' ? x + y : x - y;
		}
		case '*': {
			const vector = asVector(left) ?? asVector(right);
			if (vector) {
				const scalar = asVector(left) ? asNumber(right) : asNumber(left);
				return vector.map((value) => value * scalar);
			}
			return asNumber(left) * asNumber(right);
		}
		case '/': {
			const vector = asVector(left);
			if (vector) {
				const scalar = asNumber(right);
				return vector.map((value) => value / scalar);
			}
			return asNumber(left) / asNumber(right);
		}
		case '%':
			return asNumber(left) % asNumber(right);
		case '^':
			return Math.pow(asNumber(left), asNumber(right));
		case '<':
			return asNumber(left) < asNumber(right);
		case '<=':
			return asNumber(left) <= asNumber(right);
		case '>':
			return asNumber(left) > asNumber(right);
		case '>=':
			return asNumber(left) >= asNumber(right);
		case '==':
			return deepEqual(left, right);
		case '!=':
			return !deepEqual(left, right);
	}
}

/** Evaluate a parsed expression. */
export function evaluateExpression(ast: AstNode, env: EvalEnv = {}): ExprValue {
	return evalNode(ast, env) as ExprValue;
}
