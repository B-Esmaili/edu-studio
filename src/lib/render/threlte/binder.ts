// Imperative scene binder (RENDER-001/002, docs section 17.3). It diffs
// FrameState.items by stable key: creates missing objects, updates existing
// ones in place, removes objects that left the frame, shares geometry and
// materials through refcounted caches, and reports per-item failures without
// stopping the frame. A failed item leaves no stale object behind.

import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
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

/** World objects built by the binder: meshes and Line2 lines (RENDER-006). */
type BoundObject = THREE.Mesh | Line2;

interface Entry {
	object: BoundObject;
	geometryKey: string;
	materialKey: string;
	kind: BuiltGeometryKind;
}

/** Object kind a RenderItem will build, known before building. */
function expectedKind(item: RenderItem): BuiltGeometryKind {
	if (item.text) return 'mesh';
	const kind = (item.geometry as { kind?: string } | undefined)?.kind;
	return kind === 'line' || kind === 'polyline' ? 'line' : 'mesh';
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
		this.materials.setResolution(frame.width, frame.height);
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
			try {
				this.applyWorldItem(item);
				seen.add(item.key);
			} catch (error) {
				// A failed item must not keep stale content from an earlier frame.
				const stale = this.entries.get(item.key);
				if (stale) this.removeEntry(item.key, stale);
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
				...(text.align !== undefined ? { align: text.align } : {}),
				...(text.lineHeight !== undefined ? { lineHeight: text.lineHeight } : {})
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

		// Fast path: same geometry content and object kind. Keep the object and
		// its geometry; only swap the material when the resolved material changed.
		if (existing && existing.geometryKey === key && existing.kind === expectedKind(item)) {
			const materialKey = materialCacheKey(resolved, existing.kind);
			if (existing.materialKey !== materialKey) {
				const material = this.materials.acquire(materialKey, resolved, existing.kind);
				this.materials.release(existing.materialKey);
				existing.object.material = material;
				existing.materialKey = materialKey;
			}
			this.updateObject(existing.object, item, item.visible && resolved.opacity > 0);
			return;
		}

		// Slow path: drop the old object (and its cache refs) first, so the new
		// object acquires clean refcounts. A shared geometry stays alive through
		// the other objects that still reference it.
		if (existing) this.removeEntry(item.key, existing);

		const built = this.geometries.acquire(key, build);
		let materialKey: string;
		let material: THREE.Material;
		try {
			materialKey = materialCacheKey(resolved, built.kind);
			material = this.materials.acquire(materialKey, resolved, built.kind);
		} catch (error) {
			this.geometries.release(key);
			throw error;
		}

		let object: BoundObject;
		try {
			if (built.kind === 'line') {
				if (!(material instanceof LineMaterial)) {
					throw new Error('Line items need a LineMaterial');
				}
				const line = new Line2(built.geometry as LineGeometry, material);
				// Line2 needs segment distances for dashed rendering.
				line.computeLineDistances();
				object = line;
			} else {
				object = new THREE.Mesh(built.geometry, material);
			}
			this.scene.add(object);
		} catch (error) {
			this.geometries.release(key);
			this.materials.release(materialKey);
			throw error;
		}
		this.entries.set(item.key, { object, geometryKey: key, materialKey, kind: built.kind });
		this.updateObject(object, item, item.visible && resolved.opacity > 0);
	}

	private updateObject(object: BoundObject, item: RenderItem, visible: boolean): void {
		object.visible = visible;
		object.renderOrder = item.order ?? 0;
		object.userData.nodeId = item.nodeId;
		object.matrixAutoUpdate = false;
		if (item.world && item.world.length === 16) {
			object.matrix.fromArray(item.world as number[]);
		} else {
			object.matrix.identity();
		}
		object.matrixWorldNeedsUpdate = true;
	}

	get overlayFrame(): OverlayFrame {
		return this.lastOverlay;
	}

	/** The scene object bound to an item key, if present. */
	getObject(key: string): BoundObject | undefined {
		return this.entries.get(key)?.object;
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
