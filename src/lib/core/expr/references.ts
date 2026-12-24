// Static reference extraction for scene expressions (EXPR-003).
// Finds `self.<path>`, `node["id"].<path>` and `sim["id"].<path>` chains.
// Pure: no diagnostics here, only shapes consumed by the type checker and the
// validator (for reference checks and cycle detection).

import { childNodes, type AstNode } from './ast.ts';
import type { PathSegment } from './types.ts';

export interface StaticChain {
	root: string;
	segments: PathSegment[];
}

export interface NodeReference {
	nodeId: string;
	path: PathSegment[];
	/** Normalized text, e.g. node["vec-a"].props.end. */
	text: string;
}

export interface SelfReference {
	path: PathSegment[];
	/** Normalized text, e.g. self.props.end. */
	text: string;
}

export interface SimReference {
	simId: string;
	path: PathSegment[];
	/** Normalized text, e.g. sim["sim1"].body.position. */
	text: string;
}

export interface ExprReferences {
	selfPaths: SelfReference[];
	nodeRefs: NodeReference[];
	simRefs: SimReference[];
}

function isLiteralIndex(node: AstNode): node is Extract<AstNode, { kind: 'StringLiteral' | 'NumberLiteral' }> {
	if (node.kind === 'StringLiteral') return true;
	return node.kind === 'NumberLiteral' && Number.isInteger(node.value) && node.value >= 0;
}

/**
 * Flatten a postfix chain (Member / Index with literal keys) into a root
 * identifier and path segments. Returns null when the chain has a dynamic index.
 */
export function staticChain(node: AstNode): StaticChain | null {
	if (node.kind === 'Identifier') return { root: node.name, segments: [] };
	if (node.kind === 'Member') {
		const base = staticChain(node.object);
		if (!base) return null;
		return { root: base.root, segments: [...base.segments, node.property] };
	}
	if (node.kind === 'Index') {
		const base = staticChain(node.object);
		if (!base) return null;
		const index = node.index;
		if (!isLiteralIndex(index)) return null;
		return { root: base.root, segments: [...base.segments, index.value] };
	}
	return null;
}

/** Format path segments after the id: ["props", "end", 0] -> "props.end[0]". */
export function formatPathSegments(segments: readonly PathSegment[]): string {
	let text = '';
	for (const segment of segments) {
		if (typeof segment === 'number') text += `[${segment}]`;
		else text += text.length === 0 ? segment : `.${segment}`;
	}
	return text;
}

export function formatReference(root: 'node' | 'sim' | 'self', segments: readonly PathSegment[]): string {
	if (root === 'self') {
		const path = formatPathSegments(segments);
		return path ? `self.${path}` : 'self';
	}
	const [id, ...rest] = segments;
	const head = `${root}["${typeof id === 'string' ? id : ''}"]`;
	if (rest.length === 0) return head;
	const path = formatPathSegments(rest);
	return path.startsWith('[') ? `${head}${path}` : `${head}.${path}`;
}

/** Collect all static dynamic-root references in an expression AST. */
export function collectReferences(ast: AstNode): ExprReferences {
	const selfPaths: SelfReference[] = [];
	const nodeRefs: NodeReference[] = [];
	const simRefs: SimReference[] = [];
	const seen = new Set<string>();

	const record = (root: string, segments: readonly PathSegment[]): void => {
		if (segments.length === 0) return;
		if (root === 'self') {
			const text = formatReference('self', segments);
			if (seen.has(text)) return;
			seen.add(text);
			selfPaths.push({ path: [...segments], text });
			return;
		}
		if (root === 'node' || root === 'sim') {
			const [id, ...rest] = segments;
			if (typeof id !== 'string') return;
			const text = formatReference(root, segments);
			if (seen.has(text)) return;
			seen.add(text);
			if (root === 'node') nodeRefs.push({ nodeId: id, path: [...rest], text });
			else simRefs.push({ simId: id, path: [...rest], text });
		}
	};

	/** Visit index expressions that are not part of the static chain. */
	const visitDynamicIndexes = (node: AstNode): void => {
		if (node.kind === 'Member') {
			visitDynamicIndexes(node.object);
			return;
		}
		if (node.kind === 'Index') {
			visitDynamicIndexes(node.object);
			if (!isLiteralIndex(node.index)) visit(node.index);
		}
	};

	const visit = (node: AstNode): void => {
		if (node.kind === 'Member' || node.kind === 'Index') {
			const chain = staticChain(node);
			if (
				chain &&
				(chain.root === 'self' || chain.root === 'node' || chain.root === 'sim') &&
				chain.segments.length > 0
			) {
				record(chain.root, chain.segments);
				visitDynamicIndexes(node);
				return;
			}
		}
		for (const child of childNodes(node)) visit(child);
	};

	visit(ast);
	return { selfPaths, nodeRefs, simRefs };
}
