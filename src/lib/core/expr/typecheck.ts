// Static type checker for scene expressions (EXPR-002, references in EXPR-003).
// Types: number, boolean, string, vec2, vec3, color. "unknown" comes from
// valid lookups whose type cannot be resolved statically and is compatible
// with all.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import type { ParameterDef } from '../ir/types.ts';
import { COLOR_PATTERN } from '../ir/ids.ts';
import type { AstNode } from './ast.ts';
import { BUILTIN_FUNCTIONS, EXPR_CONSTANTS } from './builtins.ts';
import { formatPathSegments, formatReference, staticChain } from './references.ts';
import type { ExprType, FunctionSignature, PathSegment, ReferenceContext } from './types.ts';

export interface TypeCheckOptions {
	/** Document path for diagnostics, e.g. "nodes/0/props/end". */
	path?: string;
	/** Required result type(s). Unknown results are accepted. */
	expected?: ExprType | readonly ExprType[];
	/** Parameter types by name, e.g. { a: 'vec3' }. */
	parameters?: Readonly<Record<string, ExprType>>;
	/** Extra scalar variables, e.g. { x: 'number' } for curve functions. */
	variables?: Readonly<Record<string, ExprType>>;
	/** Module functions added to the built-in table. */
	functions?: Readonly<Record<string, FunctionSignature>>;
	/** Registry lookup for namespaced module functions (e.g. "math.cross"). */
	functionLookup?: (name: string) => FunctionSignature | undefined;
	/** Static context for self / node[id] / sim[id] references (EXPR-003). */
	references?: ReferenceContext;
}

export interface TypeCheckResult {
	type: ExprType;
	issues: Diagnostic[];
}

export function parameterExprType(parameter: Pick<ParameterDef, 'type'>): ExprType {
	switch (parameter.type) {
		case 'number':
			return 'number';
		case 'boolean':
			return 'boolean';
		case 'vec3':
			return 'vec3';
		case 'color':
			return 'color';
		case 'enum':
			return 'string';
	}
	return 'unknown';
}

const GLOBAL_NUMBER_IDENTIFIERS = new Set(['time', 'duration', 'value', 'index']);
const DYNAMIC_ROOTS = new Set(['parameter', 'node', 'self', 'sim']);

/** Name of a called function: "sin" or "math.cross". */
export function functionCallName(node: AstNode): string | null {
	if (node.kind === 'Identifier') return node.name;
	if (node.kind === 'Member') {
		const base = functionCallName(node.object);
		return base === null ? null : `${base}.${node.property}`;
	}
	return null;
}

function describeArity(args: FunctionSignature['args']): string {
	if (typeof args === 'number') return `${args} argument${args === 1 ? '' : 's'}`;
	if (args.max === undefined) return `at least ${args.min} arguments`;
	return `${args.min} to ${args.max} arguments`;
}

export function checkExpression(
	ast: AstNode,
	options: TypeCheckOptions = {}
): TypeCheckResult {
	const issues: Diagnostic[] = [];
	const path = options.path;
	const pathParam = path ?? '';

	const diagnostic = (
		code: 'EXPR_TYPE' | 'EXPR_UNKNOWN_FUNCTION' | 'EXPR_UNKNOWN_REF',
		params: Record<string, string | number>,
		hint?: string
	): void => {
		const fields: Parameters<typeof createDiagnostic>[1] = { params };
		if (path !== undefined) fields.path = path;
		if (hint !== undefined) fields.hint = hint;
		issues.push(createDiagnostic(code, fields));
	};

	const typeError = (actual: string, expected: string, hint?: string): void => {
		diagnostic('EXPR_TYPE', { path: pathParam, actual, expected }, hint);
	};

	const lookupFunction = (name: string): FunctionSignature | undefined =>
		BUILTIN_FUNCTIONS[name] ?? options.functions?.[name] ?? options.functionLookup?.(name);

	const isVecType = (type: ExprType): type is 'vec2' | 'vec3' =>
		type === 'vec2' || type === 'vec3';

	const vectorOperand = (left: ExprType, right: ExprType): ExprType => {
		if (left === 'number' && right === 'number') return 'number';
		if (isVecType(left) && left === right) return left;
		if (left === 'unknown' || right === 'unknown') return 'unknown';
		typeError(`${left} and ${right}`, 'two numbers or two vectors of the same size');
		return 'unknown';
	};

	/** Checks the built-in polymorphic functions; returns null for the generic path. */
	const checkBuiltin = (name: string, argTypes: ExprType[]): ExprType | null => {
		const expectVecArg = (type: ExprType, index: number): void => {
			if (!isVecType(type) && type !== 'unknown') {
				typeError(type, 'vec2 or vec3', `Argument ${index + 1} of ${name} must be a vector.`);
			}
		};

		switch (name) {
			case 'vec': {
				const allNumbers = argTypes.every((t) => t === 'number' || t === 'unknown');
				if (!allNumbers) {
					typeError(argTypes.join(', '), 'number arguments');
					return 'unknown';
				}
				if (argTypes.includes('unknown')) return 'unknown';
				return argTypes.length === 2 ? 'vec2' : 'vec3';
			}
			case 'add':
			case 'sub':
			case 'dot':
			case 'project': {
				const [left, right] = argTypes as [ExprType, ExprType];
				if (left === 'unknown' || right === 'unknown') return 'unknown';
				if (!isVecType(left) || left !== right) {
					typeError(`${left} and ${right}`, 'two vectors of the same size');
					return 'unknown';
				}
				return name === 'dot' ? 'number' : left;
			}
			case 'scale': {
				const [vector, scalar] = argTypes as [ExprType, ExprType];
				expectVecArg(vector, 0);
				if (scalar !== 'number' && scalar !== 'unknown') {
					typeError(scalar, 'number', 'The second argument of scale must be a number.');
				}
				if (vector === 'unknown' || scalar === 'unknown') return 'unknown';
				return vector;
			}
			case 'cross': {
				const [left, right] = argTypes as [ExprType, ExprType];
				if (left === 'unknown' || right === 'unknown') return 'unknown';
				if (left !== 'vec3' || right !== 'vec3') {
					typeError(`${left} and ${right}`, 'two vec3 values');
					return 'unknown';
				}
				return 'vec3';
			}
			case 'length':
			case 'normalize': {
				const [vector] = argTypes as [ExprType];
				expectVecArg(vector, 0);
				if (vector === 'unknown') return 'unknown';
				return name === 'length' ? 'number' : vector;
			}
			default:
				return null;
		}
	};

	const checkReference = (
		root: 'node' | 'self' | 'sim',
		segments: readonly PathSegment[]
	): ExprType => {
		const references = options.references;
		const name = formatReference(root, segments);

		if (root === 'self') {
			if (!references?.selfPathType) return 'unknown';
			const type = references.selfPathType(segments);
			if (type === undefined) {
				diagnostic('EXPR_UNKNOWN_REF', { name }, `Unknown path on self: "${name}".`);
				return 'unknown';
			}
			return type;
		}

		const [idSegment, ...rest] = segments;
		if (typeof idSegment !== 'string') {
			diagnostic('EXPR_UNKNOWN_REF', { name }, `The ${root} id must be a string.`);
			return 'unknown';
		}

		if (root === 'node') {
			if (references?.nodeIds && !references.nodeIds.has(idSegment)) {
				diagnostic(
					'EXPR_UNKNOWN_REF',
					{ name: `node["${idSegment}"]` },
					`Unknown node "${idSegment}".`
				);
				return 'unknown';
			}
			if (rest.length === 0) return 'unknown';
			if (!references?.nodePathType) return 'unknown';
			const type = references.nodePathType(idSegment, rest);
			if (type === undefined) {
				diagnostic(
					'EXPR_UNKNOWN_REF',
					{ name },
					`Node "${idSegment}" has no path "${formatPathSegments(rest)}".`
				);
				return 'unknown';
			}
			return type;
		}

		// sim["id"].<output path>
		const sim = references?.sims?.get(idSegment);
		if (references?.sims && !sim) {
			diagnostic(
				'EXPR_UNKNOWN_REF',
				{ name: `sim["${idSegment}"]` },
				`Unknown simulation "${idSegment}".`
			);
			return 'unknown';
		}
		if (rest.length === 0) return 'unknown';
		if (sim?.outputs) {
			const output = formatPathSegments(rest);
			const known = sim.outputs.some(
				(entry) =>
					output === entry ||
					output.startsWith(`${entry}.`) ||
					output.startsWith(`${entry}[`)
			);
			if (!known) {
				diagnostic(
					'EXPR_UNKNOWN_REF',
					{ name },
					`Simulation "${idSegment}" has no output "${output}".`
				);
				return 'unknown';
			}
		}
		return references?.simPathType?.(idSegment, rest) ?? 'unknown';
	};

	const checkNode = (node: AstNode): ExprType => {
		if (node.kind === 'Member' || node.kind === 'Index') {
			const chain = staticChain(node);
			if (
				chain &&
				(chain.root === 'node' || chain.root === 'self' || chain.root === 'sim') &&
				chain.segments.length > 0
			) {
				return checkReference(chain.root, chain.segments);
			}
		}
		switch (node.kind) {
			case 'NumberLiteral':
				return 'number';
			case 'BooleanLiteral':
				return 'boolean';
			case 'StringLiteral':
				return COLOR_PATTERN.test(node.value) ? 'color' : 'string';
			case 'ListLiteral': {
				const elementTypes = node.elements.map(checkNode);
				const allNumbers = elementTypes.every((t) => t === 'number' || t === 'unknown');
				if (!allNumbers) {
					typeError(elementTypes.join(', '), 'number', 'List elements must be numbers.');
					return 'unknown';
				}
				if (elementTypes.length !== 2 && elementTypes.length !== 3) {
					typeError(`list of ${elementTypes.length} items`, 'vec2 or vec3');
					return 'unknown';
				}
				if (elementTypes.includes('unknown')) return 'unknown';
				return elementTypes.length === 2 ? 'vec2' : 'vec3';
			}
			case 'Identifier': {
				const name = node.name;
				if (options.variables && name in options.variables) return options.variables[name]!;
				if (GLOBAL_NUMBER_IDENTIFIERS.has(name)) return 'number';
				if (name in EXPR_CONSTANTS) return 'number';
				if (DYNAMIC_ROOTS.has(name)) return 'unknown';
				diagnostic('EXPR_UNKNOWN_REF', { name }, `Unknown name "${name}".`);
				return 'unknown';
			}
			case 'Member': {
				if (
					node.object.kind === 'Identifier' &&
					(node.object.name === 'parameter' || node.object.name === 'node' || node.object.name === 'self' || node.object.name === 'sim')
				) {
					return checkRootMember(node.object.name, node.property);
				}
				const objectType = checkNode(node.object);
				if (objectType === 'unknown') return 'unknown';
				typeError(objectType, 'object', `Cannot read property "${node.property}" from ${objectType}.`);
				return 'unknown';
			}
			case 'Index': {
				const objectType = checkNode(node.object);
				const indexType = checkNode(node.index);
				if (
					node.object.kind === 'Identifier' &&
					(node.object.name === 'parameter' ||
						node.object.name === 'node' ||
						node.object.name === 'self' ||
						node.object.name === 'sim')
				) {
					if (node.index.kind === 'StringLiteral') {
						return checkRootMember(node.object.name, node.index.value);
					}
					if (node.index.kind === 'Identifier' && node.object.name !== 'parameter') {
						return 'unknown';
					}
					return 'unknown';
				}
				if (isVecType(objectType) || objectType === 'string') {
					if (indexType !== 'number' && indexType !== 'unknown') {
						typeError(indexType, 'number', 'Index must be a number.');
					}
					return objectType === 'string' ? 'string' : 'number';
				}
				if (objectType === 'unknown') return 'unknown';
				typeError(objectType, 'indexable value');
				return 'unknown';
			}
			case 'Unary': {
				const argument = checkNode(node.argument);
				if (node.operator === '!') {
					if (argument !== 'boolean' && argument !== 'unknown') {
						typeError(argument, 'boolean', '"!" needs a boolean operand.');
					}
					return 'boolean';
				}
				if (argument === 'number' || isVecType(argument)) return argument;
				if (argument === 'unknown') return 'unknown';
				typeError(argument, 'number or vector', '"-" needs a number or vector operand.');
				return 'unknown';
			}
			case 'Binary': {
				const left = checkNode(node.left);
				const right = checkNode(node.right);
				switch (node.operator) {
					case '+':
					case '-':
						return vectorOperand(left, right);
					case '*': {
						if (left === 'number' && right === 'number') return 'number';
						if (left === 'number' && isVecType(right)) return right;
						if (isVecType(left) && right === 'number') return left;
						if (left === 'unknown' || right === 'unknown') return 'unknown';
						typeError(`${left} * ${right}`, 'numbers or a vector and a number');
						return 'unknown';
					}
					case '/': {
						if (left === 'number' && right === 'number') return 'number';
						if (isVecType(left) && right === 'number') return left;
						if (left === 'unknown' || right === 'unknown') return 'unknown';
						typeError(`${left} / ${right}`, 'numbers or a vector and a number');
						return 'unknown';
					}
					case '%':
					case '^':
						if (
							(left === 'number' || left === 'unknown') &&
							(right === 'number' || right === 'unknown')
						) {
							return left === 'unknown' || right === 'unknown' ? 'unknown' : 'number';
						}
						typeError(`${left} ${node.operator} ${right}`, 'numbers');
						return 'unknown';
					case '<':
					case '<=':
					case '>':
					case '>=':
						if (
							(left !== 'number' && left !== 'unknown') ||
							(right !== 'number' && right !== 'unknown')
						) {
							typeError(`${left} ${node.operator} ${right}`, 'numbers');
						}
						return 'boolean';
					case '==':
					case '!=':
						if (
							left !== 'unknown' &&
							right !== 'unknown' &&
							left !== right
						) {
							typeError(`${left} ${node.operator} ${right}`, 'values of the same type');
						}
						return 'boolean';
					case '&&':
					case '||':
						if (left !== 'boolean' && left !== 'unknown') {
							typeError(left, 'boolean', `The left side of "${node.operator}" must be a boolean.`);
						}
						if (right !== 'boolean' && right !== 'unknown') {
							typeError(right, 'boolean', `The right side of "${node.operator}" must be a boolean.`);
						}
						return 'boolean';
				}
				break;
			}
			case 'Conditional': {
				const test = checkNode(node.test);
				if (test !== 'boolean' && test !== 'unknown') {
					typeError(test, 'boolean', 'The condition of "?:" must be a boolean.');
				}
				const consequent = checkNode(node.consequent);
				const alternate = checkNode(node.alternate);
				if (consequent === alternate) return consequent;
				if (consequent === 'unknown' || alternate === 'unknown') return 'unknown';
				typeError(`${consequent} and ${alternate}`, 'matching branch types');
				return 'unknown';
			}
			case 'Call': {
				const name = functionCallName(node.callee);
				const argTypes = node.args.map(checkNode);
				if (name === null) {
					diagnostic('EXPR_UNKNOWN_FUNCTION', { name: '<expression>' }, 'Only named functions can be called.');
					return 'unknown';
				}
				const fn = lookupFunction(name);
				if (!fn) {
					diagnostic('EXPR_UNKNOWN_FUNCTION', { name }, `Unknown function "${name}".`);
					return 'unknown';
				}
				const arity = fn.args;
				const tooFew = typeof arity === 'number' ? argTypes.length !== arity : argTypes.length < arity.min;
				const tooMany =
					typeof arity === 'number'
						? argTypes.length !== arity
						: arity.max !== undefined && argTypes.length > arity.max;
				if (tooFew || tooMany) {
					typeError(`${argTypes.length} arguments to ${name}`, describeArity(arity));
				}
				if (node.callee.kind === 'Identifier') {
					const builtin = checkBuiltin(name, argTypes);
					if (builtin !== null) return builtin;
					if (name in BUILTIN_FUNCTIONS) {
						for (const type of argTypes) {
							if (type !== 'number' && type !== 'unknown') {
								typeError(type, 'number', `Arguments of ${name} must be numbers.`);
							}
						}
						return fn.returns;
					}
				}
				return fn.returns;
			}
		}
		return 'unknown';
	};

	const checkRootMember = (root: string, property: string): ExprType => {
		if (root === 'parameter') {
			const parameters = options.parameters ?? {};
			if (property in parameters) return parameters[property]!;
			diagnostic('EXPR_UNKNOWN_REF', { name: `parameter.${property}` }, `Unknown parameter "${property}".`);
			return 'unknown';
		}
		// node[id], self.path and sim[id] chains are handled by checkReference.
		return 'unknown';
	};

	const resultType = checkNode(ast);

	if (options.expected !== undefined) {
		const expectedList: readonly ExprType[] = Array.isArray(options.expected)
			? options.expected
			: [options.expected as ExprType];
		const accepted =
			resultType === 'unknown' || expectedList.includes('unknown') || expectedList.includes(resultType);
		if (!accepted) {
			typeError(resultType, expectedList.join(' | '));
		}
	}

	return { type: resultType, issues };
}
