// Expression engine public entry (docs section 6.4).

import type { AstNode } from './ast.ts';
import { parseExpression, type ParseOptions } from './parser.ts';
import { checkExpression, type TypeCheckOptions } from './typecheck.ts';
import type { Diagnostic } from '../ir/diagnostics.ts';
import type { ExprType } from './types.ts';

export * from './ast.ts';
export * from './builtins.ts';
export * from './evaluate.ts';
export * from './lexer.ts';
export * from './parser.ts';
export * from './references.ts';
export * from './typecheck.ts';
export * from './types.ts';

export interface CompileOptions extends ParseOptions, TypeCheckOptions {}

export interface CompiledExpression {
	ast: AstNode | null;
	type: ExprType | null;
	issues: Diagnostic[];
}

/** Parse and type-check an expression in one call. Never throws on bad input. */
export function compileExpression(source: string, options: CompileOptions = {}): CompiledExpression {
	const parsed = parseExpression(source, options);
	if (parsed.ast === null) return { ast: null, type: null, issues: parsed.issues };
	const checked = checkExpression(parsed.ast, options);
	return { ast: parsed.ast, type: checked.type, issues: checked.issues };
}
