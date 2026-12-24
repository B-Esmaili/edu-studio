// Static type checker for scene expressions (EXPR-002).
// Types: number, boolean, string, vec2, vec3, color. "unknown" comes from
// dynamic lookups such as node[...] or self[...] and is compatible with all.

import { createDiagnostic, type Diagnostic } from '../ir/diagnostics.ts';
import type { ParameterDef } from '../ir/types.ts';
import { COLOR_PATTERN } from '../ir/ids.ts';
import { childNodes, type AstNode, type Identifier } from './ast.ts';
import { BUILTIN_FUNCTIONS, EXPR_CONSTANTS } from './builtins.ts';
import type { ExprType, FunctionSignature } from './types.ts';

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
	/** Resolve `self.<path>` for the current node. Missing = unchecked. */
	selfLookup?: (path: string) => ExprType | undefined;
	/** Whether a node id exists for `node[id]` reads. */
	nodeExists?: (id: string) => boolean;
	/** Type of a readable node path such as "opacity" or "props.end". */
	nodePathType?: (id: string, path: string) => ExprType | undefined;
	/** Whether a simulation id exists for `sim[id]` reads. */
	simExists?: (id: string) => boolean;
	/** Type of a simulation output path such as "body.position". */
	simPathType?: (id: string, path: string) => ExprType | undefined;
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

const GLOBAL_NUMBER_IDENTIFIERS = new Set(['time', 'duration', 'value']);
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

export interface ExpressionReferences {
	/** Node ids read with node[id]. */
	nodes: string[];
	/** Simulation ids read with sim[id]. */
	sims: string[];
	/** True when the expression reads self. */
	usesSelf: boolean;
}

interface RefSegment {
	/** Property name or string-literal key. */
	key?: string;
	/** Non-negative integer index for simulation output paths. */
	index?: number;
	/** Dynamic index expression. */
	expr?: AstNode;
}

interface RefChain {
	root: Identifier;
	segments: RefSegment[];
}

/** Flatten a member/index chain such as node["a"].props.end into a root and keys. */
function refChain(node: AstNode): RefChain | null {
	const segments: RefSegment[] = [];
	let current: AstNode = node;
	while (current.kind === 'Member' || current.kind === 'Index') {
		if (current.kind === 'Member') {
			segments.unshift({ key: current.property });
			current = current.object;
		} else {
			const index = current.index;
			if (index.kind === 'StringLiteral') segments.unshift({ key: index.value });
			else if (
				index.kind === 'NumberLiteral' &&
				Number.isInteger(index.value) &&
				index.value >= 0
			) {
				segments.unshift({ index: index.value });
			} else {
				segments.unshift({ expr: index });
			}
			current = current.object;
		}
	}
	if (current.kind !== 'Identifier') return null;
	return { root: current, segments };
}

/** Static path prefixes with the number of segments each one consumes. */
function prefixPaths(
	segments: readonly RefSegment[],
	style: 'dot' | 'sim'
): { path: string; consumed: number }[] {
	const results: { path: string; consumed: number }[] = [];
	let text = '';
	for (let i = 0; i < segments.length; i++) {
		const segment = segments[i]!;
		if (style === 'sim' && segment.index !== undefined) {
			text += `[${segment.index}]`;
		} else if (segment.key !== undefined) {
			text += text.length > 0 ? `.${segment.key}` : segment.key;
		} else {
			break;
		}
		results.push({ path: text, consumed: i + 1 });
	}
	return results;
}

/** Collect node and simulation references from a parsed expression. */
export function collectExpressionReferences(ast: AstNode): ExpressionReferences {
	const nodes = new Set<string>();
	const sims = new Set<string>();
	let usesSelf = false;
	const visit = (node: AstNode): void => {
		if (node.kind === 'Member' || node.kind === 'Index') {
			const chain = refChain(node);
			if (chain) {
				const root = chain.root.name;
				const first = chain.segments[0];
				if (root === 'node' && first?.key !== undefined) nodes.add(first.key);
				else if (root === 'sim' && first?.key !== undefined) sims.add(first.key);
				else if (root === 'self') usesSelf = true;
			}
		}
		for (const child of childNodes(node)) visit(child);
	};
	visit(ast);
	return { nodes: [...nodes], sims: [...sims], usesSelf };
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

	const simOutputError = (id: string, outputPath: string): void => {
		const fields: Parameters<typeof createDiagnostic>[1] = { params: { id, path: outputPath } };
		if (path !== undefined) fields.path = path;
		issues.push(createDiagnostic('SIM_OUTPUT_UNKNOWN', fields));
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

	const applySegments = (baseType: ExprType, segments: readonly RefSegment[]): ExprType => {
		let type = baseType;
		for (const segment of segments) {
			if (segment.expr !== undefined) {
				const indexType = checkNode(segment.expr);
				if (isVecType(type) || type === 'string') {
					if (indexType !== 'number' && indexType !== 'unknown') {
						typeError(indexType, 'number', 'Index must be a number.');
					}
					type = type === 'string' ? 'string' : 'number';
				} else if (type !== 'unknown') {
					typeError(type, 'indexable value');
					type = 'unknown';
				}
				continue;
			}
			if (segment.index !== undefined) {
				if (isVecType(type) || type === 'string') type = type === 'string' ? 'string' : 'number';
				else if (type !== 'unknown') {
					typeError(type, 'indexable value');
					type = 'unknown';
				}
				continue;
			}
			if (type === 'unknown') continue;
			typeError(type, 'object', `Cannot read property "${segment.key ?? ''}" from ${type}.`);
			type = 'unknown';
		}
		return type;
	};

	const dynamicIndexErrors = (segments: readonly RefSegment[]): void => {
		for (const segment of segments) {
			if (segment.expr !== undefined) checkNode(segment.expr);
		}
	};

	const checkRefChain = (chain: RefChain): ExprType => {
		const root = chain.root.name;
		const segments = chain.segments;

		if (root === 'parameter') {
			const first = segments[0];
			if (first?.key === undefined) {
				if (first) dynamicIndexErrors([first]);
				return 'unknown';
			}
			const parameters = options.parameters ?? {};
			if (!(first.key in parameters)) {
				diagnostic(
					'EXPR_UNKNOWN_REF',
					{ name: `parameter.${first.key}` },
					`Unknown parameter "${first.key}".`
				);
				return 'unknown';
			}
			return applySegments(parameters[first.key]!, segments.slice(1));
		}

		if (root === 'self') {
			if (!options.selfLookup) return 'unknown';
			if (segments.length === 0) return 'unknown';
			const candidates = prefixPaths(segments, 'dot');
			for (let i = candidates.length - 1; i >= 0; i--) {
				const candidate = candidates[i]!;
				const type = options.selfLookup(candidate.path);
				if (type !== undefined) return applySegments(type, segments.slice(candidate.consumed));
			}
			if (candidates.length === 0) dynamicIndexErrors(segments);
			const last = candidates[candidates.length - 1];
			const name = last ? `self.${last.path}` : 'self';
			diagnostic(
				'EXPR_UNKNOWN_REF',
				{ name },
				'self can read only paths of the current node, such as self.props.end.'
			);
			return 'unknown';
		}

		if (root === 'node') {
			if (!options.nodeExists && !options.nodePathType) return 'unknown';
			const idSegment = segments[0];
			if (idSegment?.key === undefined) {
				diagnostic(
					'EXPR_UNKNOWN_REF',
					{ name: 'node[...]' },
					'Use a literal node id, for example node["vec-a"].opacity.'
				);
				if (idSegment) dynamicIndexErrors([idSegment]);
				return 'unknown';
			}
			const id = idSegment.key;
			if (options.nodeExists && !options.nodeExists(id)) {
				diagnostic('EXPR_UNKNOWN_REF', { name: `node.${id}` }, `Unknown node "${id}".`);
				return 'unknown';
			}
			const rest = segments.slice(1);
			if (rest.length === 0) return 'unknown';
			const candidates = prefixPaths(rest, 'dot');
			for (let i = candidates.length - 1; i >= 0; i--) {
				const candidate = candidates[i]!;
				const type = options.nodePathType?.(id, candidate.path);
				if (type !== undefined) return applySegments(type, rest.slice(candidate.consumed));
			}
			if (candidates.length === 0) dynamicIndexErrors(rest);
			const last = candidates[candidates.length - 1];
			const name = last ? `node.${id}.${last.path}` : `node.${id}`;
			diagnostic(
				'EXPR_UNKNOWN_REF',
				{ name },
				`Node "${id}" has no readable path "${last?.path ?? ''}".`
			);
			return 'unknown';
		}

		if (root === 'sim') {
			if (!options.simExists && !options.simPathType) return 'unknown';
			const idSegment = segments[0];
			if (idSegment?.key === undefined) {
				diagnostic(
					'EXPR_UNKNOWN_REF',
					{ name: 'sim[...]' },
					'Use a literal simulation id, for example sim["sim1"].body.position.'
				);
				if (idSegment) dynamicIndexErrors([idSegment]);
				return 'unknown';
			}
			const id = idSegment.key;
			if (options.simExists && !options.simExists(id)) {
				diagnostic('EXPR_UNKNOWN_REF', { name: `sim.${id}` }, `Unknown simulation "${id}".`);
				return 'unknown';
			}
			const rest = segments.slice(1);
			if (rest.length === 0) return 'unknown';
			const candidates = prefixPaths(rest, 'sim');
			for (let i = candidates.length - 1; i >= 0; i--) {
				const candidate = candidates[i]!;
				const type = options.simPathType?.(id, candidate.path);
				if (type !== undefined) return applySegments(type, rest.slice(candidate.consumed));
			}
			if (candidates.length === 0) {
				dynamicIndexErrors(rest);
				diagnostic('EXPR_UNKNOWN_REF', { name: `sim.${id}` }, `Simulation "${id}" has no readable output.`);
				return 'unknown';
			}
			simOutputError(id, candidates[candidates.length - 1]!.path);
			return 'unknown';
		}

		return 'unknown';
	};

	const checkNode = (node: AstNode): ExprType => {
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
			case 'Member':
			case 'Index': {
				const chain = refChain(node);
				if (chain && DYNAMIC_ROOTS.has(chain.root.name)) return checkRefChain(chain);
				if (node.kind === 'Member') {
					const objectType = checkNode(node.object);
					if (objectType === 'unknown') return 'unknown';
					typeError(objectType, 'object', `Cannot read property "${node.property}" from ${objectType}.`);
					return 'unknown';
				}
				const objectType = checkNode(node.object);
				const indexType = checkNode(node.index);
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
