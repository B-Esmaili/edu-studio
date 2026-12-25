// Material mapping (RENDER-006, docs section 17.4). Unlit nodes use
// MeshBasicMaterial; lit nodes use MeshStandardMaterial. Colors are sRGB hex.

import * as THREE from 'three';
import type { ResolvedMaterial } from '../../core/scene/frame.ts';

export function threeSide(side: ResolvedMaterial['side']): THREE.Side {
	if (side === 'back') return THREE.BackSide;
	if (side === 'double') return THREE.DoubleSide;
	return THREE.FrontSide;
}

export function createMeshMaterial(material: ResolvedMaterial, opacity: number): THREE.MeshBasicMaterial | THREE.MeshStandardMaterial {
	const common = {
		color: new THREE.Color(material.color),
		transparent: opacity < 1 || material.opacity < 1,
		opacity: Math.max(0, Math.min(1, opacity)),
		side: threeSide(material.side),
		depthTest: material.depthTest,
		depthWrite: opacity >= 1 && material.depthTest
	};
	if (material.unlit) return new THREE.MeshBasicMaterial(common);
	const standard = new THREE.MeshStandardMaterial({
		...common,
		metalness: material.metalness,
		roughness: material.roughness
	});
	if (material.emissive) standard.emissive = new THREE.Color(material.emissive);
	return standard;
}

export function updateMeshMaterial(
	material: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial,
	spec: ResolvedMaterial,
	opacity: number
): void {
	material.color.set(spec.color);
	material.opacity = Math.max(0, Math.min(1, opacity));
	material.transparent = opacity < 1 || spec.opacity < 1;
	material.depthTest = spec.depthTest;
	material.depthWrite = opacity >= 1 && spec.depthTest;
	material.side = threeSide(spec.side);
	if (material instanceof THREE.MeshStandardMaterial) {
		material.metalness = spec.metalness;
		material.roughness = spec.roughness;
		if (spec.emissive) material.emissive.set(spec.emissive);
		else material.emissive.set('#000000');
	}
}
