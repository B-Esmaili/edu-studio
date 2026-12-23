// Expression value types and function contracts (docs section 6.4 and 14.4).

export type ExprType = 'number' | 'boolean' | 'string' | 'vec2' | 'vec3' | 'color' | 'unknown';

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
