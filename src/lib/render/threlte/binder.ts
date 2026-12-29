// Imperative Three.js binder (RENDER-001/RENDER-002/RENDER-007, docs sections
// 17.2-17.3 and 8.6). Diffs FrameState items by stable key against a Three.js
// scene: creates, updates, hides and disposes objects. Geometry is cached by
// hash with refcounts, so repeated patches do not grow GPU resources. It never
// reads the scene document and never computes transforms, animation or text layout.

import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import {
	geometryHash,
	type BuiltGeometry,
	type GeometryResolver
} from '../../core/geometry/primitives.ts';
import { buildGeometrySpecCached, createGeometryBuildCache, type GeometryBuildCache } from '../../core/geometry/cache.ts';
import type { GeometrySpec } from '../../core/ir/types.ts';
import type { FrameState, RenderItem } from '../../core/scene/frame.ts';
import type { FontProvider } from '../../core/text/types.ts';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import { createGeometryBuildOptions } from '../../core/scene/geometryEval.ts';
import type { BuildGeometryOptions } from '../../core/geometry/primitives.ts';
import { LayoutCache } from '../../core/text/cache.ts';
import { OverlayRenderer, type OverlaySize, type OverlayStats } from '../overlay/overlayRenderer.ts';
import { buildMathMeshGeometry, buildTextMeshGeometry, toThreeGeometry } from './geometryBridge.ts';
import { createMeshMaterial, updateMeshMaterial } from './materials.ts';

type EntryKind = 'mesh' | 'line' | 'line2' | 'text' | 'math' | 'instanced' | 'morph';

interface Entry {
	kind: EntryKind;
	/** Semantic scene node id for pointer picking (INTERACT-003). */
	nodeId?: string;
	object: THREE.Object3D;
	geometry: THREE.BufferGeometry;
	material: THREE.Material;
	geometryKey: string;
	segments?: number;
	vertexCount?: number;
	/** Local matrices for InstancedMesh (column-major, 16 per instance). */
	matrices?: Float32Array;
	instanceCount?: number;
	/** Part split for math entries: selector null is the base mesh. */
	mathParts?: Array<{
		selector: string | null;
		mesh: THREE.Mesh;
		material: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
	}>;
	/** All cache keys held by a split math entry. */
	geometryKeys?: string[];
	/** Morph buffers for per-frame vertex interpolation (ANIM-006). */
	morph?: {
		fromPositions: Float32Array;
		toPositions: Float32Array;
		fromNormals: Float32Array;
		toNormals: Float32Array;
		position: THREE.BufferAttribute;
		normal: THREE.BufferAttribute;
	};
}

interface CachedGeometry {
	geometry: THREE.BufferGeometry;
	refs: number;
	bytes: number;
	lastUsed: number;
}

/** Default geometry cache cap: 64 MB of GPU-bound buffers (docs section 8.6). */
export const DEFAULT_GEOMETRY_CACHE_BYTES = 64 * 1024 * 1024;

function geometryBytes(geometry: THREE.BufferGeometry): number {
	let bytes = geometry.index?.array?.byteLength ?? 0;
	for (const attribute of Object.values(geometry.attributes)) {
		bytes += attribute?.array?.byteLength ?? 0;
	}
	return bytes;
}

export interface SceneBinderOptions {
	fonts: FontProvider;
	layoutCache?: LayoutCache;
	/** Geometry definitions for `ref` specs. */
	definitions?: Record<string, GeometrySpec>;
	/** Module registry for geometry expression functions. */
	registry?: ModuleRegistry;
	/** Geometry cache byte limit (LRU, default 64 MB). */
	maxGeometryCacheBytes?: number;
	/** Optional shared neutral geometry build cache (shared with diagnostics). */
	geometryBuildCache?: GeometryBuildCache;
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
	private definitions: Record<string, GeometrySpec> | undefined;
	private readonly buildOptions: BuildGeometryOptions;
	private readonly geometryBuildCache: GeometryBuildCache;
	private readonly geometryCache = new Map<string, CachedGeometry>();
	private readonly maxGeometryCacheBytes: number;
	private cacheBytes = 0;
	private cacheTick = 0;
	private resolution = new THREE.Vector2(1280, 720);

	constructor(scene: THREE.Scene, options: SceneBinderOptions) {
		this.scene = scene;
		this.fonts = options.fonts;
		this.overlay = new OverlayRenderer(options.fonts, options.layoutCache ?? new LayoutCache());
		this.definitions = options.definitions;
		this.buildOptions = createGeometryBuildOptions(options.registry);
		this.geometryBuildCache = options.geometryBuildCache ?? createGeometryBuildCache();
		this.maxGeometryCacheBytes = Math.max(
			1,
			options.maxGeometryCacheBytes ?? DEFAULT_GEOMETRY_CACHE_BYTES
		);
		this.lightGroup.name = 'edu-lights';
		scene.add(this.lightGroup);
	}

	get size(): number {
		return this.entries.size;
	}

	/** Number of cached geometries (shared buffers held by entries). */
	get geometryCacheSize(): number {
		return this.geometryCache.size;
	}

	/** Replace the geometry definitions used for `ref` specs. */
	setDefinitions(definitions: Record<string, GeometrySpec> | undefined): void {
		this.definitions = definitions;
	}

	has(key: string): boolean {
		return this.entries.has(key);
	}

	private acquireGeometry(key: string, create: () => THREE.BufferGeometry): THREE.BufferGeometry {
		const cached = this.geometryCache.get(key);
		if (cached) {
			cached.refs++;
			cached.lastUsed = ++this.cacheTick;
			return cached.geometry;
		}
		const geometry = create();
		const bytes = geometryBytes(geometry);
		this.geometryCache.set(key, { geometry, refs: 1, bytes, lastUsed: ++this.cacheTick });
		this.cacheBytes += bytes;
		this.evictGeometryCache();
		return geometry;
	}

	/** Evict least-recently-used entries with refcount 0 until under the byte cap. */
	private evictGeometryCache(): void {
		while (this.cacheBytes > this.maxGeometryCacheBytes) {
			let victimKey: string | null = null;
			let victim: CachedGeometry | null = null;
			for (const [key, entry] of this.geometryCache) {
				if (entry.refs > 0) continue;
				if (!victim || entry.lastUsed < victim.lastUsed) {
					victimKey = key;
					victim = entry;
				}
			}
			if (!victimKey || !victim) break;
			victim.geometry.dispose();
			this.cacheBytes -= victim.bytes;
			this.geometryCache.delete(victimKey);
		}
	}

	private releaseGeometry(key: string): void {
		const cached = this.geometryCache.get(key);
		if (!cached) return;
		cached.refs = Math.max(0, cached.refs - 1);
		cached.lastUsed = ++this.cacheTick;
	}

	/** Apply one FrameState: sync lights, create/update/remove items. */
	apply(state: FrameState, options: ApplyOptions = {}): void {
		if (options.width !== undefined && options.height !== undefined) {
			this.resolution.set(options.width, options.height);
		}
		this.syncLights(state);
		const seen = new Set<string>();

		for (const item of state.items) {
			if (item.space === 'screen' && (item.text !== undefined || item.math !== undefined || item.leader !== undefined)) continue;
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
		let matrices: Float32Array | undefined;
		let morphSource: {
			from: Float32Array;
			to: Float32Array;
			fromNormals: Float32Array;
			toNormals: Float32Array;
			indices: Uint32Array;
		} | null = null;

		if (item.text !== undefined) {
			desiredKind = 'text';
			geometryKey = `text:${item.text.text}:${item.text.dir}:${item.text.typography.size}:${item.text.typography.fontFamily}:${item.text.typography.weight}`;
		} else if (item.math !== undefined) {
			desiredKind = 'math';
			const selectors = item.math.partEffects ? Object.keys(item.math.partEffects).sort() : [];
			geometryKey = `math:${item.math.source.tex}:${item.math.source.fallback ?? ''}:${item.math.size}:${item.math.fontFamily}:${item.math.weight}:${item.math.lang}${selectors.length > 0 ? `:parts:${selectors.join('|')}` : ''}`;
		} else if (item.morph !== undefined) {
			const resolver: GeometryResolver | undefined = this.definitions
				? (key: string) => this.definitions?.[key]
				: undefined;
			const fromBuilt = buildGeometrySpecCached(item.morph.from, resolver, this.buildOptions, this.geometryBuildCache);
			const toBuilt = buildGeometrySpecCached(item.morph.to, resolver, this.buildOptions, this.geometryBuildCache);
			if (!fromBuilt || !toBuilt || fromBuilt.kind !== 'mesh' || toBuilt.kind !== 'mesh') return;
			if (
				fromBuilt.data.positions.length !== toBuilt.data.positions.length ||
				fromBuilt.data.indices.length !== toBuilt.data.indices.length
			) {
				return;
			}
			desiredKind = 'morph';
			geometryKey = `morph:${geometryHash(item.morph.from)}:${geometryHash(item.morph.to)}`;
			morphSource = {
				from: fromBuilt.data.positions,
				to: toBuilt.data.positions,
				fromNormals: fromBuilt.data.normals,
				toNormals: toBuilt.data.normals,
				indices: fromBuilt.data.indices
			};
		} else if (item.geometry !== undefined) {
			const resolver: GeometryResolver | undefined = this.definitions
				? (key: string) => this.definitions?.[key]
				: undefined;
			built = buildGeometrySpecCached(item.geometry, resolver, this.buildOptions, this.geometryBuildCache);
			if (!built) return;
			const specMatrices = built.kind === 'instanced' ? built.matrices : item.instances;
			const lineWidth = item.material.line?.width ?? 1;
			if (specMatrices !== undefined) {
				desiredKind = 'instanced';
				const count = Math.floor(specMatrices.length / 16);
				if (count <= 0) return;
				matrices = specMatrices;
				geometryKey = `${geometryHash(item.geometry)}:instanced:${count}`;
			} else if (built.kind === 'line') {
				desiredKind = lineWidth > 1 ? 'line2' : 'line';
				geometryKey = `${geometryHash(item.geometry)}:false:${desiredKind}`;
			} else {
				desiredKind = 'mesh';
				geometryKey = `${geometryHash(item.geometry)}:${built.kind}:${desiredKind}`;
			}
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
				const textSize = item.text.typography.size;
				const geometry = this.acquireGeometry(geometryKey, () =>
					buildTextMeshGeometry(this.fonts, layout, { size: textSize })
				);
				const material = createMeshMaterial({ ...item.material, unlit: true }, item.opacity);
				const mesh = new THREE.Mesh(geometry, material);
				entry = { kind: 'text', object: mesh, geometry, material, geometryKey };
			} else if (desiredKind === 'math' && item.math) {
				const layout = this.overlay.mathFor(item.math);
				const selectors = item.math.partEffects ? Object.keys(item.math.partEffects).sort() : [];
				if (selectors.length > 0) {
					const group = new THREE.Group();
					const baseKey = `${geometryKey}:base`;
					const baseGeometry = this.acquireGeometry(baseKey, () =>
						buildMathMeshGeometry(this.fonts, layout, {
							size: item.math!.size,
							select: { excludeSelectors: selectors }
						})
					);
					const baseMaterial = createMeshMaterial({ ...item.material, unlit: true }, item.opacity);
					const baseMesh = new THREE.Mesh(baseGeometry, baseMaterial);
					baseMesh.matrixAutoUpdate = false;
					group.add(baseMesh);
					const mathParts: NonNullable<Entry['mathParts']> = [
						{ selector: null, mesh: baseMesh, material: baseMaterial }
					];
					const geometryKeys = [baseKey];
					for (const selector of selectors) {
						const key = `${geometryKey}:${selector}`;
						const geometry = this.acquireGeometry(key, () =>
							buildMathMeshGeometry(this.fonts, layout, {
								size: item.math!.size,
								select: { selector }
							})
						);
						const material = createMeshMaterial({ ...item.material, unlit: true }, item.opacity);
						const mesh = new THREE.Mesh(geometry, material);
						mesh.matrixAutoUpdate = false;
						group.add(mesh);
						mathParts.push({ selector, mesh, material });
						geometryKeys.push(key);
					}
					entry = {
						kind: 'math',
						object: group,
						geometry: baseGeometry,
						material: baseMaterial,
						geometryKey,
						mathParts,
						geometryKeys
					};
				} else {
					const geometry = this.acquireGeometry(geometryKey, () =>
						buildMathMeshGeometry(this.fonts, layout, { size: item.math!.size })
					);
					const material = createMeshMaterial({ ...item.material, unlit: true }, item.opacity);
					const mesh = new THREE.Mesh(geometry, material);
					entry = { kind: 'math', object: mesh, geometry, material, geometryKey };
				}
			} else if (desiredKind === 'morph' && morphSource) {
				const position = new THREE.BufferAttribute(new Float32Array(morphSource.from), 3);
				const normal = new THREE.BufferAttribute(new Float32Array(morphSource.fromNormals), 3);
				const geometry = new THREE.BufferGeometry();
				geometry.setAttribute('position', position);
				geometry.setAttribute('normal', normal);
				geometry.setIndex(new THREE.BufferAttribute(morphSource.indices, 1));
				const material = createMeshMaterial(item.material, item.opacity);
				const mesh = new THREE.Mesh(geometry, material);
				entry = {
					kind: 'morph',
					object: mesh,
					geometry,
					material,
					geometryKey,
					morph: {
						fromPositions: morphSource.from,
						toPositions: morphSource.to,
						fromNormals: morphSource.fromNormals,
						toNormals: morphSource.toNormals,
						position,
						normal
					}
				};
			} else if (built) {
				if (desiredKind === 'instanced' && matrices) {
					const geometry = this.acquireGeometry(geometryKey, () => toThreeGeometry(built));
					const material = createMeshMaterial(item.material, item.opacity);
					const count = Math.floor(matrices.length / 16);
					const mesh = new THREE.InstancedMesh(geometry, material, count);
					mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
					mesh.frustumCulled = false;
					entry = {
						kind: 'instanced',
						object: mesh,
						geometry,
						material,
						geometryKey,
						matrices,
						instanceCount: count
					};
				} else if (desiredKind === 'mesh') {
					const geometry = this.acquireGeometry(geometryKey, () => toThreeGeometry(built));
					const material = createMeshMaterial(item.material, item.opacity);
					const mesh = new THREE.Mesh(geometry, material);
					entry = { kind: 'mesh', object: mesh, geometry, material, geometryKey };
				} else if (desiredKind === 'line2' && built.kind === 'line') {
					const points = built.data.points;
					const vertexCount = points.length / 3;
					const geometry = this.acquireGeometry(geometryKey, () => {
						const lineGeometry = new LineGeometry();
						lineGeometry.setPositions(Array.from(points));
						return lineGeometry;
					});
					const lineMaterial = new LineMaterial({
						color: new THREE.Color(item.material.color),
						linewidth: item.material.line?.width ?? 2,
						resolution: this.resolution.clone(),
						transparent: item.opacity < 1,
						opacity: item.opacity,
						depthTest: item.material.depthTest
					});
					const line = new Line2(geometry as LineGeometry, lineMaterial);
					line.computeLineDistances();
					const segmentCount = Math.max(0, Math.floor(vertexCount) - 1);
					entry = {
						kind: 'line2',
						object: line,
						geometry,
						material: lineMaterial,
						geometryKey,
						segments: segmentCount,
						vertexCount
					};
				} else {
					const geometry = this.acquireGeometry(geometryKey, () => toThreeGeometry(built));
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

		if (entry.kind === 'instanced' && matrices) entry.matrices = matrices;
		this.updateEntry(entry, item);
	}

	/**
	 * Raycast visible entries of the given semantic node ids and return the
	 * nearest node id, or null. Instanced, line and text entries resolve to
	 * their owning node id.
	 */
	pick(raycaster: THREE.Raycaster, nodeIds: ReadonlySet<string>): string | null {
		let best: { nodeId: string; distance: number } | null = null;
		for (const entry of this.entries.values()) {
			if (entry.nodeId === undefined || !nodeIds.has(entry.nodeId)) continue;
			if (!entry.object.visible) continue;
			const hits = raycaster.intersectObject(entry.object, true);
			for (const hit of hits) {
				if (!hit.object.visible || !Number.isFinite(hit.distance)) continue;
				if (!best || hit.distance < best.distance) {
					best = { nodeId: entry.nodeId, distance: hit.distance };
				}
			}
		}
		return best ? best.nodeId : null;
	}

	private updateEntry(entry: Entry, item: RenderItem): void {
		const object = entry.object;
		entry.nodeId = item.nodeId;
		object.matrix.fromArray(Array.from(item.world));
		object.matrixWorldNeedsUpdate = true;
		object.visible = item.visible && item.opacity > 0;
		object.renderOrder = item.order;

		if (entry.kind === 'math' && entry.mathParts && item.math) {
			const math = item.math;
			for (const part of entry.mathParts) {
				const effect = part.selector !== null ? math.partEffects?.[part.selector] : undefined;
				const reveal = effect?.reveal !== undefined ? Math.max(0, Math.min(1, effect.reveal)) : 1;
				const partOpacity = item.opacity * reveal;
				part.mesh.visible = item.visible && partOpacity > 0;
				part.mesh.renderOrder = item.order;
				updateMeshMaterial(part.material, item.material, partOpacity);
				const highlight = Math.max(item.highlight ?? 0, effect?.highlight ?? 0);
				if (highlight > 0) part.material.color.lerp(WHITE, Math.min(1, highlight) * 0.4);
			}
			return;
		}

		if (entry.kind === 'mesh' || entry.kind === 'text' || entry.kind === 'math' || entry.kind === 'instanced' || entry.kind === 'morph') {
			updateMeshMaterial(entry.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial, item.material, item.opacity);
			if (item.highlight !== undefined && item.highlight > 0) {
				(entry.material as THREE.MeshBasicMaterial).color.lerp(WHITE, Math.min(1, item.highlight) * 0.4);
			}
			if (entry.kind === 'morph' && entry.morph && item.morph) {
				const progress = Math.max(0, Math.min(1, item.morph.progress));
				const buffers = entry.morph;
				const positions = buffers.position.array as Float32Array;
				const normals = buffers.normal.array as Float32Array;
				for (let i = 0; i < positions.length; i++) {
					positions[i] = buffers.fromPositions[i]! + (buffers.toPositions[i]! - buffers.fromPositions[i]!) * progress;
				}
				for (let i = 0; i < normals.length; i++) {
					const nx = buffers.fromNormals[i]! + (buffers.toNormals[i]! - buffers.fromNormals[i]!) * progress;
					normals[i] = nx;
				}
				for (let i = 0; i + 2 < normals.length; i += 3) {
					const length = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
					normals[i] = normals[i]! / length;
					normals[i + 1] = normals[i + 1]! / length;
					normals[i + 2] = normals[i + 2]! / length;
				}
				buffers.position.needsUpdate = true;
				buffers.normal.needsUpdate = true;
				entry.geometry.computeBoundingSphere();
			}
			if (entry.kind === 'instanced') {
				const mesh = object as THREE.InstancedMesh;
				const matrices = entry.matrices;
				if (matrices) {
					const count = Math.min(entry.instanceCount ?? mesh.count, Math.floor(matrices.length / 16));
					const scratch = new THREE.Matrix4();
					for (let i = 0; i < count; i++) {
						scratch.fromArray(matrices, i * 16);
						mesh.setMatrixAt(i, scratch);
					}
					mesh.instanceMatrix.needsUpdate = true;
				}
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
		if (entry.geometryKeys) {
			for (const key of entry.geometryKeys) this.releaseGeometry(key);
		} else {
			this.releaseGeometry(entry.geometryKey);
		}
		// Morph geometries are owned by their entry, not by the shared cache.
		if (entry.kind === 'morph') entry.geometry.dispose();
		if (entry.mathParts) {
			for (const part of entry.mathParts) part.material.dispose();
		} else {
			entry.material.dispose();
		}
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
		for (const cached of this.geometryCache.values()) cached.geometry.dispose();
		this.geometryCache.clear();
		this.cacheBytes = 0;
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
