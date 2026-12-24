// Imperative scene binder v0 (RENDER-001, docs section 17.3). It diffs
// FrameState.items by stable key, shares geometry and materials through
// caches, and reports per-item failures without stopping the frame.

import * as THREE from 'three';
import { createDiagnostic, type Diagnostic } from '../../core/ir/diagnostics.ts';
import type { FrameState, OverlayFrame, RenderItem, ScreenItem } from '../../core/scene/frame.ts';
import type { FontProvider } from '../../core/text/index.ts';
import { buildGeometry, geometryKey, type BuiltGeometryKind } from './geometryBridge.ts';
import { MaterialCache, materialCacheKey, resolveMaterial } from './materials.ts';
import { buildTextMeshGeometry, textMeshKey } from './textMesh.ts';

export interface BinderOptions {
	/** Called after every apply with the screen items for the overlay canvas. */
	onOverlay?: (frame: OverlayFrame) => void;
	/** Called for each item that fails to apply (RENDER_ITEM_FAILED). */
	onError?: (diagnostic: Diagnostic) => void;
}

interface Entry {
	object: THREE.Mesh | THREE.Line;
	geometryKey: string;
	materialKey: string;
	kind: BuiltGeometryKind;
}

interface CachedGeometry {
	geometry: THREE.BufferGeometry;
	kind: BuiltGeometryKind;
	refs: number;
}

class GeometryCache {
	private readonly entries = new Map<string, CachedGeometry>();

	acquire(
		key: string,
		create: () => { geometry: THREE.BufferGeometry; kind: BuiltGeometryKind }
	): { geometry: THREE.BufferGeometry; kind: BuiltGeometryKind } {
		let entry = this.entries.get(key);
		if (!entry) {
			const built = create();
			entry = { geometry: built.geometry, kind: built.kind, refs: 0 };
			this.entries.set(key, entry);
		}
		entry.refs++;
		return { geometry: entry.geometry, kind: entry.kind };
	}

	release(key: string): void {
		const entry = this.entries.get(key);
		if (!entry) return;
		entry.refs--;
		if (entry.refs <= 0) {
			entry.geometry.dispose();
			this.entries.delete(key);
		}
	}

	get size(): number {
		return this.entries.size;
	}

	dispose(): void {
		for (const entry of this.entries.values()) entry.geometry.dispose();
		this.entries.clear();
	}
}

export class SceneBinder {
	private readonly entries = new Map<string, Entry>();
	private readonly geometries = new GeometryCache();
	private readonly materials = new MaterialCache();
	private lastOverlay: OverlayFrame = { width: 0, height: 0, background: '#000000', items: [] };

	constructor(
		private readonly scene: THREE.Scene,
		private readonly fonts: FontProvider,
		private readonly options: BinderOptions = {}
	) {}

	apply(frame: FrameState): void {
		const seen = new Set<string>();
		const screen: { item: ScreenItem; index: number }[] = [];
		let screenIndex = 0;

		for (const item of frame.items) {
			if (item.space === 'screen') {
				if (item.visible && item.text) {
					screen.push({
						item: {
							key: item.key,
							nodeId: item.nodeId,
							order: item.order ?? 0,
							text: {
								...item.text,
								opacity: item.text.opacity * item.opacity
							}
						},
						index: screenIndex++
					});
				}
				continue;
			}
			seen.add(item.key);
			try {
				this.applyWorldItem(item);
			} catch (error) {
				const detail = error instanceof Error ? error.message : String(error);
				this.options.onError?.(
					createDiagnostic('RENDER_ITEM_FAILED', {
						params: { id: item.key, detail },
						nodeId: item.nodeId,
						path: `items/${item.key}`
					})
				);
			}
		}

		// Remove world objects that are no longer in the frame.
		for (const [key, entry] of [...this.entries]) {
			if (seen.has(key)) continue;
			this.removeEntry(key, entry);
		}

		screen.sort((a, b) => a.item.order - b.item.order || a.index - b.index);
		this.lastOverlay = {
			width: frame.width,
			height: frame.height,
			background: frame.background,
			items: screen.map((entry) => entry.item)
		};
		this.options.onOverlay?.(this.lastOverlay);
	}

	private removeEntry(key: string, entry: Entry): void {
		this.scene.remove(entry.object);
		this.geometries.release(entry.geometryKey);
		this.materials.release(entry.materialKey);
		this.entries.delete(key);
	}

	private applyWorldItem(item: RenderItem): void {
		const resolved = resolveMaterial(item.material, item.opacity);
		const existing = this.entries.get(item.key);

		let key: string;
		let build: () => { geometry: THREE.BufferGeometry; kind: BuiltGeometryKind };

		if (item.text) {
			const text = item.text;
			const font = this.fonts.getFont(text.fontId, text.weight);
			if (!font) throw new Error(`Font "${text.fontId}" is not loaded`);
			const depth = text.depth ?? 0.04 * text.size;
			const options = {
				size: text.size,
				depth,
				...(text.align !== undefined ? { align: text.align } : {})
			};
			key = `text:${textMeshKey(text.layout, options)}`;
			build = () => ({
				geometry: buildTextMeshGeometry(font, text.layout, options).geometry,
				kind: 'mesh'
			});
		} else if (item.geometry) {
			key = geometryKey(item.geometry);
			const spec = item.geometry;
			build = () => buildGeometry(spec);
		} else {
			throw new Error('Item has neither geometry nor text');
		}

		// Fast path: same geometry content and object kind, only update the
		// material when the resolved material changed.
		if (existing && existing.geometryKey === key) {
			const materialKey = materialCacheKey(resolved, existing.kind);
			if (existing.materialKey !== materialKey) {
				const material = this.materials.acquire(materialKey, resolved, existing.kind);
				this.materials.release(existing.materialKey);
				existing.object.material = material;
				existing.materialKey = materialKey;
			}
			this.updateObject(existing.object, item);
			return;
		}

		const built = this.geometries.acquire(key, build);
		const materialKey = materialCacheKey(resolved, built.kind);
		const material = this.materials.acquire(materialKey, resolved, built.kind);

		if (existing && existing.kind === built.kind) {
			const object = existing.object;
			this.geometries.release(existing.geometryKey);
			this.materials.release(existing.materialKey);
			object.geometry = built.geometry;
			object.material = material;
			existing.geometryKey = key;
			existing.materialKey = materialKey;
			this.updateObject(object, item);
			return;
		}

		if (existing) this.removeEntry(item.key, existing);
		const object: THREE.Mesh | THREE.Line =
			built.kind === 'line'
				? new THREE.Line(built.geometry, material)
				: new THREE.Mesh(built.geometry, material);
		this.scene.add(object);
		this.entries.set(item.key, { object, geometryKey: key, materialKey, kind: built.kind });
		this.updateObject(object, item);
	}

	private updateObject(object: THREE.Mesh | THREE.Line, item: RenderItem): void {
		object.visible = item.visible;
		object.renderOrder = item.order ?? 0;
		object.userData.nodeId = item.nodeId;
		object.matrixAutoUpdate = false;
		if (item.matrix && item.matrix.length === 16) {
			object.matrix.fromArray(item.matrix as number[]);
		} else {
			object.matrix.identity();
		}
		object.matrixWorldNeedsUpdate = true;
	}

	get overlayFrame(): OverlayFrame {
		return this.lastOverlay;
	}

	get objectCount(): number {
		return this.entries.size;
	}

	get geometryCount(): number {
		return this.geometries.size;
	}

	get materialCount(): number {
		return this.materials.size;
	}

	dispose(): void {
		for (const [key, entry] of [...this.entries]) {
			this.removeEntry(key, entry);
		}
		this.geometries.dispose();
		this.materials.dispose();
	}
}
