// Phase 1 renderer slice: map the hand-written slice document (group, sphere,
// arrow, English and Persian text) to a FrameState for <SceneView>. This is a
// temporary adapter until the full compile/evaluate pipeline (IR-006) exists.

import * as THREE from 'three';
import type { GeometrySpec, SceneDocument, SceneNode } from '../../core/ir/types.ts';
import type { FrameState, RenderItem, ResolvedMaterial } from '../../core/scene/frame.ts';
import {
	DEFAULT_FONT_ID,
	layoutText,
	type FontProvider,
	type LayoutSegment
} from '../../core/text/index.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function vec3Or(value: unknown, fallback: [number, number, number]): [number, number, number] {
	if (
		Array.isArray(value) &&
		value.length === 3 &&
		value.every((entry) => typeof entry === 'number')
	) {
		return [value[0], value[1], value[2]];
	}
	return fallback;
}

function colorOr(value: unknown, fallback: string): string {
	return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function localMatrix(node: SceneNode): THREE.Matrix4 {
	const transform = node.transform;
	const position = vec3Or(transform?.position, [0, 0, 0]);
	const rotation = vec3Or(transform?.rotation, [0, 0, 0]);
	const scaleValue: unknown = transform?.scale;
	const scale: [number, number, number] =
		typeof scaleValue === 'number'
			? [scaleValue, scaleValue, scaleValue]
			: vec3Or(scaleValue, [1, 1, 1]);
	const quaternion = new THREE.Quaternion().setFromEuler(
		new THREE.Euler(rotation[0], rotation[1], rotation[2], 'XYZ')
	);
	return new THREE.Matrix4().compose(
		new THREE.Vector3(position[0], position[1], position[2]),
		quaternion,
		new THREE.Vector3(scale[0], scale[1], scale[2])
	);
}

function resolveMaterial(node: SceneNode, fallbackColor: string): ResolvedMaterial {
	const material = node.material;
	const color = colorOr(material?.color, fallbackColor);
	const opacity = numberOr(node.opacity, 1) * numberOr(material?.opacity, 1);
	return {
		color,
		opacity,
		unlit: material?.unlit ?? true,
		side: material?.side ?? 'front',
		depthTest: material?.depthTest ?? true,
		...(material?.metalness !== undefined ? { metalness: material.metalness } : {}),
		...(material?.roughness !== undefined ? { roughness: material.roughness } : {}),
		...(material?.emissive !== undefined ? { emissive: material.emissive } : {})
	};
}

function resolveText(
	value: unknown,
	contentLocale: string,
	fallbackLocale: string
): { text: string; lang?: string; dir?: 'auto' | 'ltr' | 'rtl' } | undefined {
	if (typeof value === 'string') return { text: value };
	if (!isRecord(value)) return undefined;
	if (isRecord(value.localized)) {
		const chosen = value.localized[contentLocale] ?? value.localized[fallbackLocale];
		return resolveText(chosen, contentLocale, fallbackLocale);
	}
	if (typeof value.text !== 'string') return undefined;
	return {
		text: value.text,
		...(typeof value.lang === 'string' ? { lang: value.lang } : {}),
		...(value.dir === 'auto' || value.dir === 'ltr' || value.dir === 'rtl'
			? { dir: value.dir }
			: {})
	};
}

function directiveGeometry(node: SceneNode): { geometry: GeometrySpec; line?: boolean } | null {
	const props = isRecord(node.props) ? node.props : {};
	if (node.type === 'primitive.sphere') {
		const radius = numberOr(props.radius, 1);
		const widthSegments = numberOr(props.widthSegments, 32);
		const heightSegments = numberOr(props.heightSegments, 16);
		return {
			geometry: {
				kind: 'sphere',
				params: { radius, widthSegments, heightSegments }
			} as GeometrySpec
		};
	}
	if (node.type === 'primitive.arrow') {
		return {
			geometry: {
				kind: 'arrow',
				params: {
					from: vec3Or(props.from, [0, 0, 0]),
					to: vec3Or(props.to, [1, 0, 0]),
					...(typeof props.shaftRadius === 'number' ? { shaftRadius: props.shaftRadius } : {}),
					...(typeof props.headRadius === 'number' ? { headRadius: props.headRadius } : {}),
					...(typeof props.headLength === 'number' ? { headLength: props.headLength } : {})
				}
			} as GeometrySpec
		};
	}
	return null;
}

/**
 * Build a FrameState from the Phase 1 slice document. Pure and deterministic.
 */
export function buildSliceFrame(
	doc: SceneDocument,
	fonts: FontProvider,
	time = 0
): FrameState {
	const width = doc.settings.width ?? 1280;
	const height = doc.settings.height ?? 720;
	const background = doc.settings.background ?? '#0f172a';
	const contentLocale = doc.settings.contentLocale ?? doc.defaultLocale;
	const items: RenderItem[] = [];
	let order = 0;

	const visit = (node: SceneNode, parentMatrix: THREE.Matrix4): void => {
		const worldMatrix = parentMatrix.clone().multiply(localMatrix(node));
		const matrix = worldMatrix.toArray();

		if (node.type === 'core.text') {
			const props = isRecord(node.props) ? node.props : {};
			const typography = isRecord(props.typography) ? props.typography : {};
			const resolved = resolveText(props.text, contentLocale, doc.defaultLocale);
			if (resolved) {
				const lang = resolved.lang ?? (typeof typography.lang === 'string' ? typography.lang : doc.defaultLocale);
				const weight = numberOr(typography.weight, 400);
				const fontId =
					typeof typography.fontFamily === 'string' && typography.fontFamily.length > 0
						? typography.fontFamily
						: DEFAULT_FONT_ID;
				const layout = layoutText(fonts, resolved.text, {
					lang,
					dir: resolved.dir ?? (typography.dir === 'auto' || typography.dir === 'ltr' || typography.dir === 'rtl' ? typography.dir : 'auto'),
					fontId,
					weight,
					...(Array.isArray(typography.segments)
						? { segments: typography.segments as LayoutSegment[] }
						: {})
				});
				const material = resolveMaterial(node, '#e2e8f0');
				const size = numberOr(typography.size, node.space === 'screen' ? 32 : 0.4);
				const align: 'start' | 'center' | 'end' =
					typography.align === 'center' || typography.align === 'end'
						? typography.align
						: 'start';
				const box = isRecord(props.box) ? props.box : {};
				const anchorValue = box.anchor;
				const anchor: [number, number] =
					Array.isArray(anchorValue) &&
					anchorValue.length === 2 &&
					typeof anchorValue[0] === 'number' &&
					typeof anchorValue[1] === 'number'
						? [anchorValue[0], anchorValue[1]]
						: [0.5, 0.5];
				const text = {
					layout,
					fontId,
					weight,
					size,
					color: material.color,
					opacity: material.opacity,
					align
				};
				if (node.space === 'screen') {
					items.push({
						key: node.id,
						nodeId: node.id,
						space: 'screen',
						opacity: 1,
						visible: node.visible !== false,
						order: order++,
						text: { ...text, anchor }
					});
				} else {
					items.push({
						key: node.id,
						nodeId: node.id,
						space: 'world',
						matrix,
						opacity: 1,
						visible: node.visible !== false,
						order: order++,
						text
					});
				}
			}
			return;
		}

		const built = directiveGeometry(node);
		if (built) {
			const material = resolveMaterial(node, '#93c5fd');
			items.push({
				key: node.id,
				nodeId: node.id,
				space: 'world',
				matrix,
				geometry: built.geometry,
				material: { ...material, opacity: 1 },
				opacity: material.opacity,
				visible: node.visible !== false,
				order: order++
			});
		}

		for (const child of node.children ?? []) visit(child, worldMatrix);
	};

	const root = new THREE.Matrix4();
	for (const node of doc.nodes) visit(node, root);

	return { time, width, height, background, items };
}
