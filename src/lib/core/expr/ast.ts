// Expression AST with source positions (docs section 6.4, EXPR-001).
// Positions are UTF-16 offsets into the expression string.

export type UnaryOperator = '-' | '!';

export type BinaryOperator =
	| '+'
	| '-'
	| '*'
	| '/'
	| '%'
	| '^'
	| '<'
	| '<='
	| '>'
	| '>='
	| '=='
	| '!='
	| '&&'
	| '||';

export interface BaseNode {
	/** Offset of the first character of this node. */
	start: number;
	/** Offset one past the last character of this node. */
	end: number;
}

export interface NumberLiteral extends BaseNode {
	kind: 'NumberLiteral';
	value: number;
}

export interface BooleanLiteral extends BaseNode {
	kind: 'BooleanLiteral';
	value: boolean;
}

export interface StringLiteral extends BaseNode {
	kind: 'StringLiteral';
	value: string;
}

export interface ListLiteral extends BaseNode {
	kind: 'ListLiteral';
	elements: AstNode[];
}

export interface Identifier extends BaseNode {
	kind: 'Identifier';
	name: string;
}

export interface UnaryExpression extends BaseNode {
	kind: 'Unary';
	operator: UnaryOperator;
	argument: AstNode;
}

export interface BinaryExpression extends BaseNode {
	kind: 'Binary';
	operator: BinaryOperator;
	left: AstNode;
	right: AstNode;
}

export interface ConditionalExpression extends BaseNode {
	kind: 'Conditional';
	test: AstNode;
	consequent: AstNode;
	alternate: AstNode;
}

export interface CallExpression extends BaseNode {
	kind: 'Call';
	callee: AstNode;
	args: AstNode[];
}

export interface MemberExpression extends BaseNode {
	kind: 'Member';
	object: AstNode;
	property: string;
}

export interface IndexExpression extends BaseNode {
	kind: 'Index';
	object: AstNode;
	index: AstNode;
}

export type AstNode =
	| NumberLiteral
	| BooleanLiteral
	| StringLiteral
	| ListLiteral
	| Identifier
	| UnaryExpression
	| BinaryExpression
	| ConditionalExpression
	| CallExpression
	| MemberExpression
	| IndexExpression;

/** Direct child nodes of an AST node, in source order. */
export function childNodes(node: AstNode): AstNode[] {
	switch (node.kind) {
		case 'ListLiteral':
			return node.elements;
		case 'Unary':
			return [node.argument];
		case 'Binary':
			return [node.left, node.right];
		case 'Conditional':
			return [node.test, node.consequent, node.alternate];
		case 'Call':
			return [node.callee, ...node.args];
		case 'Member':
			return [node.object];
		case 'Index':
			return [node.object, node.index];
		default:
			return [];
	}
}
