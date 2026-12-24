// Material cache for the binder (RENDER-001): unlit diagrams use
// MeshBasicMaterial, lit items use MeshStandardMaterial, lines use
// LineBasicMaterial. Materials are shared by resolved key and refcounted.

import * as THREE from 'three';
import type { ResolvedMaterial } from '../../core/scene/frame.ts';
import type { BuiltGeometryKind } from './geometryBridge.ts';

export const DEFAULT_MATERIAL: ResolvedMaterial = {
	color: '#93c5fd',
	opacity: 1,
	unlit: true,
	side: 'front',
	depthTest: true
};

/** Merge an item's material with defaults and multiply opacity by the item opacity. */
export function resolveMaterial(
	material: ResolvedMaterial | undefined,
	itemOpacity: number
): ResolvedMaterial {
	const base = material ?? DEFAULT_MATERIAL;
	return {
		...DEFAULT_MATERIAL,
		...base,
		opacity: (base.opacity ?? 1) * itemOpacity
	};
}

export function materialCacheKey(material: ResolvedMaterial, kind: BuiltGeometryKind): string {
	return JSON.stringify({
		kind,
		color: material.color,
		opacity: material.opacity,
		unlit: material.unlit,
		side: material.side,
		depthTest: material.depthTest,
		metalness: material.metalness ?? 0,
		roughness: material.roughness ?? 0.5,
		emissive: material.emissive ?? '#000000'
	});
}

const SIDES: Record<ResolvedMaterial['side'], THREE.Side> = {
	front: THREE.FrontSide,
	back: THREE.BackSide,
	double: THREE.DoubleSide
};

function createMaterial(
	material: ResolvedMaterial,
	kind: BuiltGeometryKind
): THREE.Material {
	const transparent = material.opacity < 1;
	if (kind === 'line') {
		return new THREE.LineBasicMaterial({
			color: material.color,
			opacity: material.opacity,
			transparent,
			depthTest: material.depthTest
		});
	}
	if (material.unlit) {
		return new THREE.MeshBasicMaterial({
			color: material.color,
			opacity: material.opacity,
			transparent,
			side: SIDES[material.side],
			depthTest: material.depthTest
		});
	}
	return new THREE.MeshStandardMaterial({
		color: material.color,
		opacity: material.opacity,
		transparent,
		side: SIDES[material.side],
		depthTest: material.depthTest,
		metalness: material.metalness ?? 0,
		roughness: material.roughness ?? 0.5,
		emissive: material.emissive ?? '#000000'
	});
}

interface CacheEntry {
	material: THREE.Material;
	refs: number;
}

export class MaterialCache {
	private readonly entries = new Map<string, CacheEntry>();

	acquire(key: string, material: ResolvedMaterial, kind: BuiltGeometryKind): THREE.Material {
		let entry = this.entries.get(key);
		if (!entry) {
			entry = { material: createMaterial(material, kind), refs: 0 };
			this.entries.set(key, entry);
		}
		entry.refs++;
		return entry.material;
	}

	release(key: string): void {
		const entry = this.entries.get(key);
		if (!entry) return;
		entry.refs--;
		if (entry.refs <= 0) {
			entry.material.dispose();
			this.entries.delete(key);
		}
	}

	get size(): number {
		return this.entries.size;
	}

	dispose(): void {
		for (const entry of this.entries.values()) entry.material.dispose();
		this.entries.clear();
	}
}
