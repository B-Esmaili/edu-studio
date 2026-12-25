// Geometry bridge for the binder v0 (RENDER-001): geometry spec -> Three.js
// BufferGeometry with a content key for caching. Phase 1 uses the adapter
// path for primitives; GEOM-001 replaces the internals with neutral buffers.

import * as THREE from 'three';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GeometrySpec } from '../../core/ir/types.ts';

export type BuiltGeometryKind = 'mesh' | 'line';

export interface BuiltGeometry {
	geometry: THREE.BufferGeometry;
	kind: BuiltGeometryKind;
}

export function geometryKey(spec: GeometrySpec): string {
	return JSON.stringify(spec);
}

type Vec3 = [number, number, number];

function vec3(value: unknown, fallback: Vec3): Vec3 {
	if (Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number')) {
		return [value[0], value[1], value[2]];
	}
	return fallback;
}

function buildArrow(params: Record<string, unknown>): THREE.BufferGeometry {
	const from = vec3(params.from, [0, 0, 0]);
	const to = vec3(params.to, [1, 0, 0]);
	const shaftRadius = typeof params.shaftRadius === 'number' ? params.shaftRadius : 0.03;
	const headRadius = typeof params.headRadius === 'number' ? params.headRadius : 0.09;
	const direction = new THREE.Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
	const length = direction.length();
	if (length <= 0) throw new Error('Arrow has zero length');
	const headLength =
		typeof params.headLength === 'number' && params.headLength > 0
			? Math.min(params.headLength, length)
			: Math.min(0.2, length * 0.25);
	const shaftLength = Math.max(length - headLength, 1e-6);

	const shaft = new THREE.CylinderGeometry(shaftRadius, shaftRadius, shaftLength, 12, 1);
	shaft.translate(0, shaftLength / 2, 0);
	const head = new THREE.ConeGeometry(headRadius, headLength, 16, 1);
	head.translate(0, shaftLength + headLength / 2, 0);

	const merged = mergeGeometries([shaft, head], false) ?? new THREE.BufferGeometry();
	shaft.dispose();
	head.dispose();

	const quaternion = new THREE.Quaternion().setFromUnitVectors(
		new THREE.Vector3(0, 1, 0),
		direction.clone().normalize()
	);
	merged.applyQuaternion(quaternion);
	merged.translate(from[0], from[1], from[2]);
	merged.computeBoundingBox();
	return merged;
}

// RENDER-006: line and polyline primitives use LineGeometry (Line2) so they
// support pixel width and dashes. The closed polyline appends its first point.
function buildLines(points: THREE.Vector3[], closed: boolean): LineGeometry {
	const list = closed ? [...points, points[0]!] : points;
	const flat: number[] = [];
	for (const point of list) flat.push(point.x, point.y, point.z);
	const geometry = new LineGeometry();
	geometry.setPositions(flat);
	return geometry;
}

/** Build a Three.js geometry for a primitive GeometrySpec. */
export function buildGeometry(spec: GeometrySpec): BuiltGeometry {
	const raw = spec as { kind?: string; params?: Record<string, unknown> };
	const kind = raw.kind ?? '';
	const params = raw.params ?? {};

	switch (kind) {
		case 'sphere': {
			const radius = typeof params.radius === 'number' ? params.radius : 1;
			const widthSegments = typeof params.widthSegments === 'number' ? params.widthSegments : 32;
			const heightSegments = typeof params.heightSegments === 'number' ? params.heightSegments : 16;
			return { geometry: new THREE.SphereGeometry(radius, widthSegments, heightSegments), kind: 'mesh' };
		}
		case 'box': {
			const size = vec3(params.size, [1, 1, 1]);
			return { geometry: new THREE.BoxGeometry(size[0], size[1], size[2]), kind: 'mesh' };
		}
		case 'plane': {
			const width = typeof params.width === 'number' ? params.width : 2;
			const height = typeof params.height === 'number' ? params.height : 1;
			const segments = Array.isArray(params.segments) ? params.segments : [1, 1];
			const sx = typeof segments[0] === 'number' ? segments[0] : 1;
			const sy = typeof segments[1] === 'number' ? segments[1] : 1;
			return { geometry: new THREE.PlaneGeometry(width, height, sx, sy), kind: 'mesh' };
		}
		case 'cylinder': {
			const radiusTop = typeof params.radiusTop === 'number' ? params.radiusTop : 1;
			const radiusBottom = typeof params.radiusBottom === 'number' ? params.radiusBottom : 1;
			const height = typeof params.height === 'number' ? params.height : 1;
			const radialSegments = typeof params.radialSegments === 'number' ? params.radialSegments : 32;
			const openEnded = params.openEnded === true;
			return {
				geometry: new THREE.CylinderGeometry(
					radiusTop,
					radiusBottom,
					height,
					radialSegments,
					1,
					openEnded
				),
				kind: 'mesh'
			};
		}
		case 'torus': {
			const radius = typeof params.radius === 'number' ? params.radius : 1;
			const tube = typeof params.tube === 'number' ? params.tube : 0.4;
			const radialSegments = typeof params.radialSegments === 'number' ? params.radialSegments : 16;
			const tubularSegments =
				typeof params.tubularSegments === 'number' ? params.tubularSegments : 48;
			return {
				geometry: new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments),
				kind: 'mesh'
			};
		}
		case 'circle': {
			const radius = typeof params.radius === 'number' ? params.radius : 1;
			const segments = typeof params.segments === 'number' ? params.segments : 32;
			const startAngle = typeof params.startAngle === 'number' ? params.startAngle : 0;
			const endAngle = typeof params.endAngle === 'number' ? params.endAngle : Math.PI * 2;
			return {
				geometry: new THREE.CircleGeometry(radius, segments, startAngle, endAngle - startAngle),
				kind: 'mesh'
			};
		}
		case 'ring': {
			const innerRadius = typeof params.innerRadius === 'number' ? params.innerRadius : 0.5;
			const outerRadius = typeof params.outerRadius === 'number' ? params.outerRadius : 1;
			const segments = typeof params.segments === 'number' ? params.segments : 32;
			return {
				geometry: new THREE.RingGeometry(innerRadius, outerRadius, segments),
				kind: 'mesh'
			};
		}
		case 'polygon': {
			const points = Array.isArray(params.points) ? params.points : [];
			const vectors = points
				.filter((point): point is [number, number] => Array.isArray(point) && point.length >= 2)
				.map((point) => new THREE.Vector2(point[0], point[1]));
			if (vectors.length < 3) throw new Error('Polygon needs at least 3 points');
			return { geometry: new THREE.ShapeGeometry(new THREE.Shape(vectors)), kind: 'mesh' };
		}
		case 'polyline': {
			const points = Array.isArray(params.points) ? params.points : [];
			const vectors = points
				.filter((point): point is Vec3 => Array.isArray(point) && point.length === 3)
				.map((point) => new THREE.Vector3(point[0], point[1], point[2]));
			if (vectors.length < 2) throw new Error('Polyline needs at least 2 points');
			return { geometry: buildLines(vectors, params.closed === true), kind: 'line' };
		}
		case 'line': {
			const from = vec3(params.from, [0, 0, 0]);
			const to = vec3(params.to, [1, 0, 0]);
			return {
				geometry: buildLines(
					[
						new THREE.Vector3(from[0], from[1], from[2]),
						new THREE.Vector3(to[0], to[1], to[2])
					],
					false
				),
				kind: 'line'
			};
		}
		case 'arrow':
			return { geometry: buildArrow(params), kind: 'mesh' };
		default:
			throw new Error(`Geometry kind "${kind}" is not supported by binder v0`);
	}
}
