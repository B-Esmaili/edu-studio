// Frame evaluation (IR-006, docs section 9.3). Pure and deterministic: the
// same compiled scene, time and parameter overrides always produce the same
// FrameState. Animation tracks (ANIM-001) and simulations (P9) plug into the
// same steps later; for now base values, bindings, hierarchy, expansion,
// cameras, lights and text layout are resolved.

import { evaluateExpression, type EvalEnv } from '../expr/evaluate.ts';
import type { NodeEvalInput, SimValue } from '../module/sdk.ts';
import type { NodeTypeId, SceneId, Space } from '../ir/ids.ts';
import type { GeometrySpec, MaterialSpec, ParameterDef, SceneNode } from '../ir/types.ts';
import type { TextLayoutData } from '../text/index.ts';
import {
	composeMatrix,
	identityMatrix,
	multiplyMatrices,
	type Mat4,
	type Vec3Tuple
} from '../util/mat4.ts';
import {
	DEFAULT_MATERIAL_COLOR,
	type CompiledMaterial,
	type CompiledNode,
	type CompiledScene,
	type CompiledText,
	type CompiledValue
} from './compile.ts';
import {
	DEFAULT_CAMERA,
	type CameraState,
	type FrameState,
	type LightType,
	type RenderItem,
	type RenderSpace,
	type ResolvedLight,
	type ResolvedMaterial,
	type SimSnapshot,
	type TextItemData
} from './frame.ts';

export type ParamOverrides = Readonly<Record<string, unknown>>;

export interface EvaluateOptions {
	params?: ParamOverrides;
	/** Wall-clock time from tools; never used for scene math. */
	now?: number;
}

/** Resolved semantic node value; readable through `self` and `node[id]`. */
export interface NodeValues {
	id: SceneId;
	type: NodeTypeId;
	space: Space;
	props: Record<string, unknown>;
	transform: {
		position: Vec3Tuple;
		rotation: Vec3Tuple;
		scale: Vec3Tuple;
	};
	material: ResolvedMaterial;
	opacity: number;
	visible: boolean;
}

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
	return typeof value === 'boolean' ? value : fallback;
}

function asColor(value: unknown, fallback: string): string {
	return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function asVec3(value: unknown, fallback: Vec3Tuple): Vec3Tuple {
	if (
		Array.isArray(value) &&
		value.length >= 3 &&
		typeof value[0] === 'number' &&
		Number.isFinite(value[0]) &&
		typeof value[1] === 'number' &&
		Number.isFinite(value[1]) &&
		typeof value[2] === 'number' &&
		Number.isFinite(value[2])
	) {
		return [value[0], value[1], value[2]];
	}
	return fallback;
}

function asScale(value: unknown): Vec3Tuple {
	if (typeof value === 'number' && Number.isFinite(value)) return [value, value, value];
	return asVec3(value, [1, 1, 1]);
}

function readSimPath(root: unknown, path: string): unknown {
	let current: unknown = root;
	const segments = path.match(/[A-Za-z_][A-Za-z0-9_]*|\[\d+\]/g) ?? [];
	for (const segment of segments) {
		if (current === null || current === undefined) return undefined;
		if (segment.startsWith('[')) {
			const index = Number(segment.slice(1, -1));
			current = Array.isArray(current) ? current[index] : undefined;
		} else if (typeof current === 'object') {
			current = (current as Record<string, unknown>)[segment];
		} else {
			return undefined;
		}
	}
	return current;
}

/** Evaluate a compiled value with the expression environment. */
export function evaluateCompiledValue(value: CompiledValue, env: EvalEnv): unknown {
	switch (value.kind) {
		case 'literal':
			return value.value;
		case 'expr':
			return value.ast ? evaluateExpression(value.ast, env) : undefined;
		case 'sim': {
			const sims = env.sim;
			if (!isRecord(sims)) return undefined;
			return readSimPath(sims[value.simId], value.path);
		}
		case 'array':
			return value.items.map((item) => evaluateCompiledValue(item, env));
		case 'object': {
			const out: Record<string, unknown> = {};
			for (const [key, entry] of value.entries) out[key] = evaluateCompiledValue(entry, env);
			return out;
		}
	}
}

function resolveCompiledMaterial(material: CompiledMaterial, env: EvalEnv): ResolvedMaterial {
	return {
		color: asColor(evaluateCompiledValue(material.color, env), DEFAULT_MATERIAL_COLOR),
		opacity: asNumber(evaluateCompiledValue(material.opacity, env), 1),
		unlit: material.unlit,
		side: material.side,
		depthTest: material.depthTest,
		...(material.metalness !== undefined ? { metalness: material.metalness } : {}),
		...(material.roughness !== undefined ? { roughness: material.roughness } : {}),
		...(material.emissive !== undefined ? { emissive: material.emissive } : {}),
		...(material.line !== undefined ? { line: { ...material.line } } : {})
	};
}

function evaluateNodeValues(node: CompiledNode, env: EvalEnv): NodeValues {
	return {
		id: node.id,
		type: node.type,
		space: node.space,
		props: (() => {
			const props = evaluateCompiledValue(node.props, env);
			return isRecord(props) ? props : {};
		})(),
		transform: {
			position: asVec3(evaluateCompiledValue(node.transform.position, env), [0, 0, 0]),
			rotation: asVec3(evaluateCompiledValue(node.transform.rotation, env), [0, 0, 0]),
			scale: asScale(evaluateCompiledValue(node.transform.scale, env))
		},
		material: resolveCompiledMaterial(node.material, env),
		opacity: asNumber(evaluateCompiledValue(node.opacity, env), 1),
		visible: asBoolean(evaluateCompiledValue(node.visible, env), true)
	};
}

function resolveParams(
	parameters: readonly ParameterDef[],
	overrides: ParamOverrides | undefined
): Record<string, unknown> {
	const params: Record<string, unknown> = {};
	for (const parameter of parameters) params[parameter.id] = parameter.default;
	if (overrides) {
		for (const parameter of parameters) {
			const value = overrides[parameter.id];
			if (value !== undefined) params[parameter.id] = value;
		}
	}
	return params;
}

function countGlyphs(layout: TextLayoutData): number {
	let count = 0;
	for (const line of layout.lines) {
		for (const run of line.runs) count += run.glyphs.length;
	}
	return count;
}

function defaultCamera(): CameraState {
	return {
		...DEFAULT_CAMERA,
		position: [...DEFAULT_CAMERA.position] as Vec3Tuple,
		target: [...DEFAULT_CAMERA.target] as Vec3Tuple,
		up: [...DEFAULT_CAMERA.up] as Vec3Tuple
	};
}

function resolveCamera(values: NodeValues, world: Mat4): CameraState {
	const props = values.props;
	const projection = props.projection === 'orthographic' ? 'orthographic' : 'perspective';
	const position: Vec3Tuple =
		props.position !== undefined
			? asVec3(props.position, [0, 0, 0])
			: [world[12] ?? 0, world[13] ?? 0, world[14] ?? 0];
	return {
		projection,
		position,
		target: asVec3(props.target, [0, 0, 0]),
		up: asVec3(props.up, [0, 1, 0]),
		fov: asNumber(props.fov, DEFAULT_CAMERA.fov),
		near: asNumber(props.near, DEFAULT_CAMERA.near),
		far: asNumber(props.far, DEFAULT_CAMERA.far),
		zoom: asNumber(props.zoom, DEFAULT_CAMERA.zoom)
	};
}

function resolveLight(nodeId: SceneId, values: NodeValues, world: Mat4): ResolvedLight {
	const props = values.props;
	const rawType = props.lightType;
	const lightType: LightType =
		rawType === 'directional' || rawType === 'hemisphere' || rawType === 'point' || rawType === 'ambient'
			? rawType
			: 'ambient';
	const position: Vec3Tuple =
		props.position !== undefined
			? asVec3(props.position, [0, 0, 0])
			: [world[12] ?? 0, world[13] ?? 0, world[14] ?? 0];
	const target = props.target !== undefined ? asVec3(props.target, [0, 0, 0]) : undefined;
	return {
		key: nodeId,
		nodeId,
		lightType,
		color: asColor(props.color, '#ffffff'),
		intensity: asNumber(props.intensity, 1),
		...(lightType === 'ambient' ? {} : { position }),
		...(target !== undefined ? { target } : {})
	};
}

function resolveDerivedItemMaterial(
	owner: ResolvedMaterial,
	spec: MaterialSpec | undefined
): ResolvedMaterial {
	if (!spec) return owner;
	const color = typeof spec.color === 'string' ? spec.color : owner.color;
	const opacity = typeof spec.opacity === 'number' ? spec.opacity : 1;
	return {
		...owner,
		color,
		opacity: owner.opacity * opacity,
		unlit: spec.unlit ?? owner.unlit,
		side: spec.side ?? owner.side,
		depthTest: spec.depthTest ?? owner.depthTest,
		...(spec.metalness !== undefined ? { metalness: spec.metalness } : {}),
		...(spec.roughness !== undefined ? { roughness: spec.roughness } : {}),
		...(spec.emissive !== undefined ? { emissive: spec.emissive } : {})
	};
}

function isGeometrySpec(value: unknown): value is GeometrySpec {
	return isRecord(value) && typeof value.kind === 'string';
}

/** Resolve `{ kind: "ref" }` geometry to its definition (top-level refs). */
function resolveGeometry(
	spec: GeometrySpec,
	definitions: Record<string, GeometrySpec>,
	depth = 0
): GeometrySpec {
	if (spec.kind !== 'ref' || depth > 8) return spec;
	const target = definitions[spec.ref];
	return target ? resolveGeometry(target, definitions, depth + 1) : spec;
}

// ---------------------------------------------------------------------------
// Frame evaluation
// ---------------------------------------------------------------------------

/** Evaluate a compiled scene at `time` into a FrameState. */
export function evaluateFrame(
	compiled: CompiledScene,
	time: number,
	opts: EvaluateOptions = {}
): FrameState {
	const params = resolveParams(compiled.document.parameters, opts.params);
	const duration = compiled.duration;
	const simSnapshots: Record<SceneId, SimSnapshot> = {};
	const simOutputs: Record<string, unknown> = {};
	for (const [id, snapshot] of Object.entries(simSnapshots)) simOutputs[id] = snapshot.outputs;

	const nodeValues: Record<string, NodeValues> = {};
	const functionLookup = (name: string) => compiled.registry.getExpressionFunction(name);
	const baseEnv = (extra: Partial<EvalEnv> = {}): EvalEnv => ({
		params,
		time,
		duration,
		node: nodeValues,
		sim: simOutputs,
		functionLookup,
		...extra
	});

	// Step 2-3: base values without animation tracks (ANIM-001), in dependency order.
	for (const id of compiled.evalOrder) {
		const node = compiled.nodeById.get(id);
		if (!node) continue;
		nodeValues[id] = evaluateNodeValues(node, baseEnv());
	}

	const items: RenderItem[] = [];
	let order = 0;
	let glyphs = 0;
	let camera: CameraState | undefined;
	const lights: ResolvedLight[] = [];
	const definitions = compiled.document.definitions.geometries ?? {};

	const emitText = (
		text: CompiledText,
		key: string,
		nodeId: SceneId,
		space: RenderSpace,
		world: Mat4 | undefined,
		material: ResolvedMaterial,
		opacity: number,
		visible: boolean
	): void => {
		if (!text.layout) return;
		const data: TextItemData = {
			layout: text.layout,
			fontId: text.fontId,
			weight: text.weight,
			size: text.size,
			color: material.color,
			opacity: material.opacity,
			align: text.align,
			lineHeight: text.lineHeight
		};
		if (space === 'screen') data.anchor = [text.anchor[0], text.anchor[1]];
		items.push({
			key,
			nodeId,
			space,
			...(space === 'world' && world !== undefined ? { world } : {}),
			material,
			opacity,
			visible,
			order: order++,
			text: data
		});
		glyphs += countGlyphs(text.layout);
	};

	const visit = (
		nodeId: SceneId,
		parentWorld: Mat4,
		parentOpacity: number,
		parentVisible: boolean
	): void => {
		const node = compiled.nodeById.get(nodeId);
		const values = nodeValues[nodeId];
		if (!node || !values) return;
		const local = composeMatrix(
			values.transform.position,
			values.transform.rotation,
			values.transform.scale
		);
		const world = multiplyMatrices(parentWorld, local);
		const opacity = parentOpacity * values.opacity;
		const visible = parentVisible && values.visible;

		if (node.type === 'core.text' && node.text) {
			emitText(node.text, node.id, node.id, node.space, world, values.material, opacity, visible);
		} else if (node.type === 'core.mesh') {
			const geometry = values.props.geometry;
			if (isGeometrySpec(geometry)) {
				items.push({
					key: node.id,
					nodeId: node.id,
					space: 'world',
					world,
					geometry: resolveGeometry(geometry, definitions),
					material: values.material,
					opacity,
					visible,
					order: order++
				});
			}
		} else if (node.type === 'core.camera') {
			if (!camera) camera = resolveCamera(values, world);
		} else if (node.type === 'core.light') {
			lights.push(resolveLight(node.id, values, world));
		}

		// Step 6: expanded derived nodes in the owner's local space.
		for (const derived of node.derived) {
			const env = baseEnv({ self: values });
			const rawProps = evaluateCompiledValue(derived.props, env);
			const props = isRecord(rawProps) ? rawProps : {};
			const derivedWorld = multiplyMatrices(
				world,
				composeMatrix(
					asVec3(evaluateCompiledValue(derived.transform.position, env), [0, 0, 0]),
					asVec3(evaluateCompiledValue(derived.transform.rotation, env), [0, 0, 0]),
					asScale(evaluateCompiledValue(derived.transform.scale, env))
				)
			);
			const derivedOpacity =
				opacity * asNumber(evaluateCompiledValue(derived.opacity, env), 1);
			const derivedVisible =
				visible && asBoolean(evaluateCompiledValue(derived.visible, env), true);
			const derivedMaterial = derived.material
				? resolveCompiledMaterial(derived.material, env)
				: values.material;

			if (derived.type === 'core.text' && derived.text) {
				emitText(
					derived.text,
					derived.id,
					node.id,
					derived.space,
					derivedWorld,
					derivedMaterial,
					derivedOpacity,
					derivedVisible
				);
			} else if (derived.type === 'core.mesh') {
				const geometry = props.geometry;
				if (isGeometrySpec(geometry)) {
					items.push({
						key: derived.id,
						nodeId: node.id,
						space: 'world',
						world: derivedWorld,
						geometry: resolveGeometry(geometry, definitions),
						material: derivedMaterial,
						opacity: derivedOpacity,
						visible: derivedVisible,
						order: order++
					});
				}
			}
		}

		// Evaluator-backed node types: derived items per frame (SDK contract).
		if (node.evaluator) {
			const input: NodeEvalInput = {
				time,
				duration,
				props: values.props,
				params,
				sim: (simId, path) => readSimPath(simOutputs[simId], path) as SimValue | undefined
			};
			const snapshot = {
				id: values.id,
				type: values.type,
				props: values.props,
				transform: values.transform,
				material: values.material,
				visible: values.visible,
				opacity: values.opacity,
				space: values.space
			} as unknown as SceneNode;
			const derivedItems = node.evaluator(snapshot, input) ?? [];
			for (const derived of derivedItems) {
				if (!derived.geometry) continue;
				const transform = derived.transform;
				const itemWorld = multiplyMatrices(
					world,
					composeMatrix(
						transform?.position ?? [0, 0, 0],
						transform?.rotation ?? [0, 0, 0],
						asScale(transform?.scale ?? [1, 1, 1])
					)
				);
				items.push({
					key: `${node.id}/${derived.slot}`,
					nodeId: node.id,
					space: 'world',
					world: itemWorld,
					geometry: resolveGeometry(derived.geometry, definitions),
					material: resolveDerivedItemMaterial(values.material, derived.material),
					opacity: opacity * (derived.opacity ?? 1),
					visible: visible && (derived.visible ?? true),
					order: order++
				});
			}
		}

		for (const childId of node.children) visit(childId, world, opacity, visible);
	};

	for (const rootId of compiled.roots) visit(rootId, identityMatrix(), 1, true);

	const resolvedLights: ResolvedLight[] =
		lights.length > 0
			? lights
			: [
					{ key: 'default/ambient', lightType: 'ambient', color: '#ffffff', intensity: 1 },
					{
						key: 'default/directional',
						lightType: 'directional',
						color: '#ffffff',
						intensity: 1,
						position: [4, 6, 8],
						target: [0, 0, 0]
					}
				];

	return {
		time,
		width: compiled.settings.width,
		height: compiled.settings.height,
		background: compiled.settings.background,
		params: { ...params },
		camera: camera ?? defaultCamera(),
		lights: resolvedLights,
		items,
		sim: simSnapshots,
		stats: { items: items.length, glyphs, instances: 0 }
	};
}
