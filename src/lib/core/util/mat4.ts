// Pure 4x4 matrix helpers (docs section 5.4 core/util). Matrices are
// column-major with 16 numbers, the same layout as THREE.Matrix4, so render
// adapters can copy them without conversion. No dependencies.

export type Mat4 = number[];
export type Vec3Tuple = [number, number, number];

/** Identity matrix. */
export function identityMatrix(): Mat4 {
	return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

/**
 * Compose a local matrix from position, XYZ Euler rotation (radians) and scale.
 * The rotation order matches THREE.Euler order "XYZ" (R = Rx * Ry * Rz).
 */
export function composeMatrix(
	position: readonly number[],
	rotation: readonly number[],
	scale: readonly number[]
): Mat4 {
	const px = position[0] ?? 0;
	const py = position[1] ?? 0;
	const pz = position[2] ?? 0;
	const rx = rotation[0] ?? 0;
	const ry = rotation[1] ?? 0;
	const rz = rotation[2] ?? 0;
	const sx = scale[0] ?? 1;
	const sy = scale[1] ?? 1;
	const sz = scale[2] ?? 1;

	const sinX = Math.sin(rx);
	const cosX = Math.cos(rx);
	const sinY = Math.sin(ry);
	const cosY = Math.cos(ry);
	const sinZ = Math.sin(rz);
	const cosZ = Math.cos(rz);

	// Rotation matrix R = Rx * Ry * Rz in row-major math notation.
	const r00 = cosY * cosZ;
	const r01 = -cosY * sinZ;
	const r02 = sinY;
	const r10 = cosX * sinZ + sinX * sinY * cosZ;
	const r11 = cosX * cosZ - sinX * sinY * sinZ;
	const r12 = -sinX * cosY;
	const r20 = sinX * sinZ - cosX * sinY * cosZ;
	const r21 = sinX * cosZ + cosX * sinY * sinZ;
	const r22 = cosX * cosY;

	// Columns are the scaled axes; the last column is the translation.
	return [
		r00 * sx,
		r10 * sx,
		r20 * sx,
		0,
		r01 * sy,
		r11 * sy,
		r21 * sy,
		0,
		r02 * sz,
		r12 * sz,
		r22 * sz,
		0,
		px,
		py,
		pz,
		1
	];
}

/** Multiply two column-major matrices: result = a * b. */
export function multiplyMatrices(a: readonly number[], b: readonly number[]): Mat4 {
	const out = new Array<number>(16).fill(0);
	for (let col = 0; col < 4; col++) {
		for (let row = 0; row < 4; row++) {
			let sum = 0;
			for (let k = 0; k < 4; k++) {
				sum += (a[k * 4 + row] ?? 0) * (b[col * 4 + k] ?? 0);
			}
			out[col * 4 + row] = sum;
		}
	}
	return out;
}

/** Transform a point by a matrix (w = 1) and divide by w when needed. */
export function transformPoint(matrix: readonly number[], point: readonly number[]): Vec3Tuple {
	const x = point[0] ?? 0;
	const y = point[1] ?? 0;
	const z = point[2] ?? 0;
	const w = (matrix[3] ?? 0) * x + (matrix[7] ?? 0) * y + (matrix[11] ?? 0) * z + (matrix[15] ?? 1);
	const tx = (matrix[0] ?? 1) * x + (matrix[4] ?? 0) * y + (matrix[8] ?? 0) * z + (matrix[12] ?? 0);
	const ty = (matrix[1] ?? 0) * x + (matrix[5] ?? 1) * y + (matrix[9] ?? 0) * z + (matrix[13] ?? 0);
	const tz = (matrix[2] ?? 0) * x + (matrix[6] ?? 0) * y + (matrix[10] ?? 1) * z + (matrix[14] ?? 0);
	if (w !== 0 && w !== 1) return [tx / w, ty / w, tz / w];
	return [tx, ty, tz];
}
