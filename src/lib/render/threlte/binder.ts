// Imperative Three.js binder (RENDER-001/RENDER-002, docs sections 17.2-17.3).
// Diffs FrameState items by stable key against a Three.js scene: creates,
// updates, hides and disposes objects. It never reads the scene document and
// never computes transforms, animation or text layout.

import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import {
	buildGeometrySpec,
	geometryHash,
	type BuiltGeometry,
	type GeometryResolver
} from '../../core/geometry/primitives.ts';
import type { GeometrySpec } from '../../core/ir/types.ts';
import type { FrameState, RenderItem } from '../../core/scene/frame.ts';
import type { FontProvider } from '../../core/text/types.ts';
import { LayoutCache } from '../../core/text/cache.ts';
import { OverlayRenderer, type OverlaySize, type OverlayStats } from '../overlay/overlayRenderer.ts';
import { buildTextMeshGeometry, toThreeGeometry } from './geometryBridge.ts';
import { createMeshMaterial, updateMeshMaterial } from './materials.ts';

type EntryKind = 'mesh' | 'line' | 'line2' | 'text';

interface Entry {
	kind: EntryKind;
	object: THREE.Object3D;
	geometry: THREE.BufferGeometry;
	material: THREE.Material;
	geometryKey: string;
	segments?: number;
	vertexCount?: number;
}

export interface SceneBinderOptions {
	fonts: FontProvider;
	layoutCache?: LayoutCache;
	/** Geometry definitions for `ref` specs. */
	definitions?: Record<string, GeometrySpec>;
}

export interface ApplyOptions {
	/** Render target size in pixels (resolution for thick lines). */
	width?: number;
	height?: number;
}

const WHITE = new THREE.Color('#ffffff');

export class SceneBinder {
	readonly scene: THREE.Scene;
	readonly fonts: FontProvider;
	readonly overlay: OverlayRenderer;
	private readonly entries = new Map<string, Entry>();
	private readonly lightGroup = new THREE.Group();
	private readonly definitions: Record<string, GeometrySpec> | undefined;
	private resolution = new THREE.Vector2(1280, 720);

	constructor(scene: THREE.Scene, options: SceneBinderOptions) {
		this.scene = scene;
		this.fonts = options.fonts;
		this.overlay = new OverlayRenderer(options.fonts, options.layoutCache ?? new LayoutCache());
		this.definitions = options.definitions;
		this.lightGroup.name = 'edu-lights';
		scene.add(this.lightGroup);
	}

	get size(): number {
		return this.entries.size;
	}

	has(key: string): boolean {
		return this.entries.has(key);
	}

	/** Apply one FrameState: sync lights, create/update/remove items. */
	apply(state: FrameState, options: ApplyOptions = {}): void {
		if (options.width !== undefined && options.height !== undefined) {
			this.resolution.set(options.width, options.height);
		}
		this.syncLights(state);
		const seen = new Set<string>();

		for (const item of state.items) {
			if (item.space === 'screen' && item.text !== undefined) continue;
			seen.add(item.key);
			this.applyItem(item);
		}

		for (const [key, entry] of [...this.entries]) {
			if (seen.has(key)) continue;
			this.removeEntry(entry);
			this.entries.delete(key);
		}
	}

	private syncLights(state: FrameState): void {
		for (const child of [...this.lightGroup.children]) this.lightGroup.remove(child);
		for (const light of state.lights) {
			if (light.kind === 'ambient') {
				this.lightGroup.add(new THREE.AmbientLight(light.color, light.intensity));
			} else if (light.kind === 'point') {
				const point = new THREE.PointLight(light.color, light.intensity);
				point.position.set(light.position[0], light.position[1], light.position[2]);
				this.lightGroup.add(point);
			} else {
				const directional = new THREE.DirectionalLight(light.color, light.intensity);
				directional.position.set(light.position[0], light.position[1], light.position[2]);
				directional.target.position.set(light.target[0], light.target[1], light.target[2]);
				this.lightGroup.add(directional);
				this.lightGroup.add(directional.target);
			}
		}
	}

	private applyItem(item: RenderItem): void {
		let desiredKind: EntryKind | null = null;
		let geometryKey = '';
		let built: BuiltGeometry | null = null;
		let textGeometry: THREE.BufferGeometry | null = null;

		if (item.text !== undefined) {
			desiredKind = 'text';
			geometryKey = `text:${item.text.text}:${item.text.dir}:${item.text.typography.size}:${item.text.typography.fontFamily}:${item.text.typography.weight}`;
		} else if (item.geometry !== undefined) {
			const resolver: GeometryResolver | undefined = this.definitions
				? (key: string) => this.definitions?.[key]
				: undefined;
			built = buildGeometrySpec(item.geometry, resolver);
			if (!built) return;
			const lineWidth = item.material.line?.width ?? 1;
			if (built.kind === 'line') {
				desiredKind = lineWidth > 1 ? 'line2' : 'line';
			} else {
				desiredKind = 'mesh';
			}
			geometryKey = `${geometryHash(item.geometry)}:${built.kind}:${desiredKind}`;
		}
		if (desiredKind === null) return;

		let entry = this.entries.get(item.key);
		if (entry && (entry.kind !== desiredKind || entry.geometryKey !== geometryKey)) {
			this.removeEntry(entry);
			this.entries.delete(item.key);
			entry = undefined;
		}

		if (!entry) {
			if (desiredKind === 'text' && item.text) {
				const layout = this.overlay.layoutFor(item.text);
				textGeometry = buildTextMeshGeometry(this.fonts, layout, {
					size: item.text.typography.size
				});
				const material = createMeshMaterial({ ...item.material, unlit: true }, item.opacity);
				const mesh = new THREE.Mesh(textGeometry, material);
				entry = { kind: 'text', object: mesh, geometry: textGeometry, material, geometryKey };
			} else if (built) {
				if (desiredKind === 'mesh') {
					const geometry = toThreeGeometry(built);
					const material = createMeshMaterial(item.material, item.opacity);
					const mesh = new THREE.Mesh(geometry, material);
					entry = { kind: 'mesh', object: mesh, geometry, material, geometryKey };
				} else if (desiredKind === 'line2' && built.kind === 'line') {
					const points = built.data.points;
					const lineGeometry = new LineGeometry();
					lineGeometry.setPositions(Array.from(points));
					const lineMaterial = new LineMaterial({
						color: new THREE.Color(item.material.color),
						linewidth: item.material.line?.width ?? 2,
						resolution: this.resolution.clone(),
						transparent: item.opacity < 1,
						opacity: item.opacity,
						depthTest: item.material.depthTest
					});
					const line = new Line2(lineGeometry, lineMaterial);
					line.computeLineDistances();
					const segmentCount = Math.max(0, Math.floor(points.length / 3) - 1);
					entry = {
						kind: 'line2',
						object: line,
						geometry: lineGeometry,
						material: lineMaterial,
						geometryKey,
						segments: segmentCount,
						vertexCount: points.length / 3
					};
				} else {
					const geometry = toThreeGeometry(built);
					const lineSpec = item.material.line;
					const material = lineSpec?.dashed
						? new THREE.LineDashedMaterial({
								color: new THREE.Color(item.material.color),
								dashSize: lineSpec.dashSize,
								gapSize: lineSpec.gapSize,
								transparent: item.opacity < 1,
								opacity: item.opacity,
								depthTest: item.material.depthTest
							})
						: new THREE.LineBasicMaterial({
								color: new THREE.Color(item.material.color),
								transparent: item.opacity < 1,
								opacity: item.opacity,
								depthTest: item.material.depthTest
							});
					const line = new THREE.Line(geometry, material);
					if (lineSpec?.dashed) line.computeLineDistances();
					entry = {
						kind: 'line',
						object: line,
						geometry,
						material,
						geometryKey,
						vertexCount: built.kind === 'line' ? built.data.points.length / 3 : 0
					};
				}
			}
			if (!entry) return;
			entry.object.matrixAutoUpdate = false;
			this.scene.add(entry.object);
			this.entries.set(item.key, entry);
		}

		this.updateEntry(entry, item);
	}

	private updateEntry(entry: Entry, item: RenderItem): void {
		const object = entry.object;
		object.matrix.fromArray(Array.from(item.world));
		object.matrixWorldNeedsUpdate = true;
		object.visible = item.visible && item.opacity > 0;
		object.renderOrder = item.order;

		if (entry.kind === 'mesh' || entry.kind === 'text') {
			updateMeshMaterial(entry.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial, item.material, item.opacity);
			if (item.highlight !== undefined && item.highlight > 0) {
				(entry.material as THREE.MeshBasicMaterial).color.lerp(WHITE, Math.min(1, item.highlight) * 0.4);
			}
		} else {
			const lineMaterial = entry.material as THREE.LineBasicMaterial | THREE.LineDashedMaterial | LineMaterial;
			lineMaterial.color.set(item.material.color);
			lineMaterial.opacity = Math.max(0, Math.min(1, item.opacity));
			lineMaterial.transparent = item.opacity < 1;
			lineMaterial.depthTest = item.material.depthTest;
			if (lineMaterial instanceof LineMaterial) {
				lineMaterial.linewidth = item.material.line?.width ?? 2;
				lineMaterial.resolution.copy(this.resolution);
			}
			if (item.highlight !== undefined && item.highlight > 0) {
				lineMaterial.color.lerp(WHITE, Math.min(1, item.highlight) * 0.4);
			}
			if (item.drawProgress !== undefined) {
				const progress = Math.max(0, Math.min(1, item.drawProgress));
				if (entry.kind === 'line' && entry.vertexCount !== undefined) {
					const count = Math.max(1, Math.floor(entry.vertexCount * progress));
					entry.geometry.setDrawRange(0, Math.min(entry.vertexCount, count));
				} else if (entry.kind === 'line2' && entry.segments !== undefined) {
					(entry.object as Line2).geometry.instanceCount = Math.max(
						1,
						Math.floor(entry.segments * progress)
					);
				}
			} else if (entry.kind === 'line' && entry.vertexCount !== undefined) {
				entry.geometry.setDrawRange(0, entry.vertexCount);
			} else if (entry.kind === 'line2' && entry.segments !== undefined) {
				(entry.object as Line2).geometry.instanceCount = entry.segments;
			}
		}
	}

	private removeEntry(entry: Entry): void {
		this.scene.remove(entry.object);
		entry.geometry.dispose();
		entry.material.dispose();
	}

	/** Draw screen-space items on the overlay canvas. */
	drawOverlay(
		ctx: CanvasRenderingContext2D,
		state: FrameState,
		size: OverlaySize
	): OverlayStats {
		return this.overlay.draw(ctx, state, size);
	}

	dispose(): void {
		for (const entry of this.entries.values()) this.removeEntry(entry);
		this.entries.clear();
		for (const child of [...this.lightGroup.children]) this.lightGroup.remove(child);
		this.scene.remove(this.lightGroup);
	}
}

/** Apply a FrameState camera to a Three.js PerspectiveCamera. */
export function applyCamera(
	camera: THREE.PerspectiveCamera,
	state: FrameState,
	aspect: number
): void {
	const cam = state.camera;
	camera.position.set(cam.position[0], cam.position[1], cam.position[2]);
	camera.up.set(cam.up[0], cam.up[1], cam.up[2]);
	camera.lookAt(cam.target[0], cam.target[1], cam.target[2]);
	camera.fov = cam.fov;
	camera.aspect = aspect;
	camera.zoom = cam.zoom ?? 1;
	camera.near = 0.01;
	camera.far = 5000;
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld();
}
