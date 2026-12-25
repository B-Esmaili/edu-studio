// Flatten a scene node tree into display rows for the debug shell (STUDIO-001).

import type { SceneNode } from '../../core/ir/types.ts';

export interface SceneTreeRow {
	id: string;
	type: string;
	depth: number;
}

/** Depth-first order; children follow their parent with depth + 1. */
export function flattenSceneTree(nodes: readonly SceneNode[]): SceneTreeRow[] {
	const rows: SceneTreeRow[] = [];
	const visit = (list: readonly SceneNode[], depth: number): void => {
		for (const node of list) {
			rows.push({ id: node.id, type: node.type, depth });
			if (node.children && node.children.length > 0) visit(node.children, depth + 1);
		}
	};
	visit(nodes, 0);
	return rows;
}
