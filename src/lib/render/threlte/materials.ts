// Material cache for the binder (RENDER-001): unlit diagrams use
// MeshBasicMaterial, lit items use MeshStandardMaterial, lines use
// LineMaterial for Line2 (RENDER-006: width in pixels, dashes). Materials
// are shared by resolved key and refcounted.

import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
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
		emissive: material.emissive ?? '#000000',
		line: {
			width: material.line?.width ?? 1,
			dashed: material.line?.dashed ?? false,
			dashSize: material.line?.dashSize ?? 0.06,
			gapSize: material.line?.gapSize ?? 0.02
		}
	});
}

const SIDES: Record<ResolvedMaterial['side'], THREE.Side> = {
	front: THREE.FrontSide,
	back: THREE.BackSide,
	double: THREE.DoubleSide
};

export interface MaterialResolution {
	width: number;
	height: number;
}

function createMaterial(
	material: ResolvedMaterial,
	kind: BuiltGeometryKind,
	resolution: MaterialResolution
): THREE.Material {
	const transparent = material.opacity < 1;
	if (kind === 'line') {
		const lineMaterial = new LineMaterial({
			color: material.color,
			opacity: material.opacity,
			transparent,
			depthTest: material.depthTest,
			linewidth: material.line?.width ?? 1,
			dashed: material.line?.dashed ?? false,
			dashSize: material.line?.dashSize ?? 0.06,
			gapSize: material.line?.gapSize ?? 0.02,
			worldUnits: false
		});
		lineMaterial.resolution.set(resolution.width, resolution.height);
		return lineMaterial;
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
	private resolution: MaterialResolution = { width: 1, height: 1 };

	/** LineMaterial sizes its width in pixels relative to this resolution. */
	setResolution(width: number, height: number): void {
		if (width <= 0 || height <= 0) return;
		if (this.resolution.width === width && this.resolution.height === height) return;
		this.resolution = { width, height };
		for (const entry of this.entries.values()) {
			if (entry.material instanceof LineMaterial) {
				entry.material.resolution.set(width, height);
			}
		}
	}

	acquire(key: string, material: ResolvedMaterial, kind: BuiltGeometryKind): THREE.Material {
		let entry = this.entries.get(key);
		if (!entry) {
			entry = { material: createMaterial(material, kind, this.resolution), refs: 0 };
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
