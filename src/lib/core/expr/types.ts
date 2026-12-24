// Expression value types and function contracts (docs section 6.4 and 14.4).

export type ExprType = 'number' | 'boolean' | 'string' | 'vec2' | 'vec3' | 'color' | 'unknown';

/** Path segment in self / node[id] / sim[id] references. */
export type PathSegment = string | number;

/** Static context for references inside expressions (EXPR-003). */
export interface ReferenceContext {
	/** Known node ids. When present, unknown ids are EXPR_UNKNOWN_REF. */
	nodeIds?: ReadonlySet<string>;
	/**
	 * Type at a path inside a node. Return undefined when the path is not valid,
	 * or 'unknown' when the path is valid but untyped.
	 */
	nodePathType?: (nodeId: string, path: readonly PathSegment[]) => ExprType | undefined;
	/** Type at a path inside the owner (self). Same conventions as nodePathType. */
	selfPathType?: (path: readonly PathSegment[]) => ExprType | undefined;
	/** Known simulations and their output paths (string form, e.g. "body.position"). */
	sims?: ReadonlyMap<string, { outputs?: readonly string[] }>;
	/** Optional type resolver for simulation outputs. */
	simPathType?: (simId: string, path: readonly PathSegment[]) => ExprType | undefined;
}

export type ExprVec = [number, number] | [number, number, number];
export type ExprValue = number | boolean | string | ExprVec;

/** Fixed arity, or a range for variadic functions. */
export type FunctionArity = number | { min: number; max?: number };

export interface FunctionSignature {
	name: string;
	args: FunctionArity;
	returns: ExprType;
}

export interface ExprFunction extends FunctionSignature {
	/** Pure and deterministic. Returns NaN on a domain error instead of throwing. */
	evaluate: (args: ExprValue[]) => ExprValue;
}
