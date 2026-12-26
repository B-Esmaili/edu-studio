// Neutral matrix transform helpers (GEOM-005, docs sections 7.3 and 8.4).
//
// Matrices are 16 numbers in column-major order (same as the scene IR `matrix`
// field and Three.js). Rotation is XYZ Euler radians, matching the runtime.

import type { Vec3 } from '../curves.ts';

export interface MeshBuffers {
	positions: Float32Array;
	normals: Float32Array;
	indices: Uint32Array;
	bounds: { min: Vec3; max: Vec3 };
}

export interface LineBuffers {
	points: Float32Array;
	closed: boolean;
}

export interface TrsInput {
	position?: readonly number[];
	rotation?: readonly number[];
	scale?: number | readonly number[];
}

function vec3Of(value: readonly number[] | undefined): Vec3 {
	if (!value || value.length !== 3) return [0, 0, 0];
	return [
		Number.isFinite(value[0]) ? value[0]! : 0,
		Number.isFinite(value[1]) ? value[1]! : 0,
		Number.isFinite(value[2]) ? value[2]! : 0
	];
}

/** Column-major 4x4 matrix from position, XYZ Euler rotation and scale. */
export function composeMatrix(trs: TrsInput = {}): Float32Array {
	const [px, py, pz] = vec3Of(trs.position);
	const [rx, ry, rz] = vec3Of(trs.rotation);
	const rawScale = trs.scale ?? 1;
	const sx = typeof rawScale === 'number' ? rawScale : (rawScale[0] ?? 1);
	const sy = typeof rawScale === 'number' ? rawScale : (rawScale[1] ?? 1);
	const sz = typeof rawScale === 'number' ? rawScale : (rawScale[2] ?? 1);
	const x = Number.isFinite(rx) ? rx : 0;
	const y = Number.isFinite(ry) ? ry : 0;
	const z = Number.isFinite(rz) ? rz : 0;
	const c1 = Math.cos(x / 2);
	const c2 = Math.cos(y / 2);
	const c3 = Math.cos(z / 2);
	const s1 = Math.sin(x / 2);
	const s2 = Math.sin(y / 2);
	const s3 = Math.sin(z / 2);
	const qx = s1 * c2 * c3 + c1 * s2 * s3;
	const qy = c1 * s2 * c3 - s1 * c2 * s3;
	const qz = c1 * c2 * s3 + s1 * s2 * c3;
	const qw = c1 * c2 * c3 - s1 * s2 * s3;
	const x2 = qx + qx;
	const y2 = qy + qy;
	const z2 = qz + qz;
	const xx = qx * x2;
	const xy = qx * y2;
	const xz = qx * z2;
	const yy = qy * y2;
	const yz = qy * z2;
	const zz = qz * z2;
	const wx = qw * x2;
	const wy = qw * y2;
	const wz = qw * z2;
	const m = new Float32Array(16);
	m[0] = (1 - (yy + zz)) * (Number.isFinite(sx) ? sx : 1);
	m[1] = (xy + wz) * (Number.isFinite(sx) ? sx : 1);
	m[2] = (xz - wy) * (Number.isFinite(sx) ? sx : 1);
	m[3] = 0;
	m[4] = (xy - wz) * (Number.isFinite(sy) ? sy : 1);
	m[5] = (1 - (xx + zz)) * (Number.isFinite(sy) ? sy : 1);
	m[6] = (yz + wx) * (Number.isFinite(sy) ? sy : 1);
	m[7] = 0;
	m[8] = (xz + wy) * (Number.isFinite(sz) ? sz : 1);
	m[9] = (yz - wx) * (Number.isFinite(sz) ? sz : 1);
	m[10] = (1 - (xx + yy)) * (Number.isFinite(sz) ? sz : 1);
	m[11] = 0;
	m[12] = Number.isFinite(px) ? px : 0;
	m[13] = Number.isFinite(py) ? py : 0;
	m[14] = Number.isFinite(pz) ? pz : 0;
	m[15] = 1;
	return m;
}

/** Column-major product `a * b` (apply `b`, then `a`). */
export function multiplyMatrix4(a: Float32Array, b: Float32Array): Float32Array {
	const out = new Float32Array(16);
	for (let col = 0; col < 4; col++) {
		for (let row = 0; row < 4; row++) {
			let sum = 0;
			for (let k = 0; k < 4; k++) sum += a[k * 4 + row]! * b[col * 4 + k]!;
			out[col * 4 + row] = sum;
		}
	}
	return out;
}

function finiteMatrix(matrix: ArrayLike<number>): Float32Array | null {
	if (matrix.length !== 16) return null;
	for (let i = 0; i < 16; i++) {
		if (!Number.isFinite(matrix[i])) return null;
	}
	return new Float32Array(matrix);
}

function boundsOf(positions: Float32Array): { min: Vec3; max: Vec3 } {
	const min: Vec3 = [Infinity, Infinity, Infinity];
	const max: Vec3 = [-Infinity, -Infinity, -Infinity];
	for (let i = 0; i < positions.length; i += 3) {
		const x = positions[i]!;
		const y = positions[i + 1]!;
		const z = positions[i + 2]!;
		if (x < min[0]) min[0] = x;
		if (y < min[1]) min[1] = y;
		if (z < min[2]) min[2] = z;
		if (x > max[0]) max[0] = x;
		if (y > max[1]) max[1] = y;
		if (z > max[2]) max[2] = z;
	}
	if (!Number.isFinite(min[0])) {
		min[0] = min[1] = min[2] = 0;
		max[0] = max[1] = max[2] = 0;
	}
	return { min, max };
}

/** Bake a 4x4 matrix into positions and normals (normals use the inverse transpose). */
export function bakeMeshMatrix(data: MeshBuffers, matrix: ArrayLike<number>): MeshBuffers | null {
	const m = finiteMatrix(matrix);
	if (!m) return null;
	const count = data.positions.length / 3;
	const positions = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) {
		const x = data.positions[i * 3]!;
		const y = data.positions[i * 3 + 1]!;
		const z = data.positions[i * 3 + 2]!;
		positions[i * 3] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
		positions[i * 3 + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
		positions[i * 3 + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
	}
	// Linear part A[row][col] = m[col * 4 + row].
	const a00 = m[0]!;
	const a01 = m[4]!;
	const a02 = m[8]!;
	const a10 = m[1]!;
	const a11 = m[5]!;
	const a12 = m[9]!;
	const a20 = m[2]!;
	const a21 = m[6]!;
	const a22 = m[10]!;
	const c00 = a11 * a22 - a12 * a21;
	const c01 = -(a10 * a22 - a12 * a20);
	const c02 = a10 * a21 - a11 * a20;
	const c10 = -(a01 * a22 - a02 * a21);
	const c11 = a00 * a22 - a02 * a20;
	const c12 = -(a00 * a21 - a01 * a20);
	const c20 = a01 * a12 - a02 * a11;
	const c21 = -(a00 * a12 - a02 * a10);
	const c22 = a00 * a11 - a01 * a10;
	const det = a00 * c00 + a01 * c01 + a02 * c02;
	const normals = new Float32Array(count * 3);
	const invertible = Math.abs(det) > 1e-12;
	for (let i = 0; i < count; i++) {
		const nx = data.normals[i * 3]!;
		const ny = data.normals[i * 3 + 1]!;
		const nz = data.normals[i * 3 + 2]!;
		let ox = nx;
		let oy = ny;
		let oz = nz;
		if (invertible) {
			ox = (c00 * nx + c01 * ny + c02 * nz) / det;
			oy = (c10 * nx + c11 * ny + c12 * nz) / det;
			oz = (c20 * nx + c21 * ny + c22 * nz) / det;
		}
		const length = Math.hypot(ox, oy, oz);
		if (length > 1e-12) {
			ox /= length;
			oy /= length;
			oz /= length;
		}
		normals[i * 3] = ox;
		normals[i * 3 + 1] = oy;
		normals[i * 3 + 2] = oz;
	}
	return {
		positions,
		normals,
		indices: new Uint32Array(data.indices),
		bounds: boundsOf(positions)
	};
}

/** Bake a 4x4 matrix into polyline points. */
export function bakeLineMatrix(data: LineBuffers, matrix: ArrayLike<number>): LineBuffers | null {
	const m = finiteMatrix(matrix);
	if (!m) return null;
	const count = data.points.length / 3;
	const points = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) {
		const x = data.points[i * 3]!;
		const y = data.points[i * 3 + 1]!;
		const z = data.points[i * 3 + 2]!;
		points[i * 3] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
		points[i * 3 + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
		points[i * 3 + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
	}
	return { points, closed: data.closed };
}
