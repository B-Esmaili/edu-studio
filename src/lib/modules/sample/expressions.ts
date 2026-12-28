// Expression functions of the sample module (SDK-004). Pure and deterministic;
// invalid input returns NaN instead of throwing.

import type { ExpressionFunctionDef, ExpressionValue } from '../../core/module/sdk.ts';

function point3(value: ExpressionValue): [number, number, number] | null {
	if (!Array.isArray(value) || value.length !== 3) return null;
	if (value.some((part) => typeof part !== 'number' || !Number.isFinite(part))) return null;
	return value as [number, number, number];
}

export const sampleExpressions: ExpressionFunctionDef[] = [
	{
		name: 'distance',
		title: 'Distance',
		titleFa: 'فاصله',
		args: 2,
		returns: 'number',
		summary: 'Euclidean distance between two 3D points.',
		tags: ['sample', 'vector', 'distance'],
		evaluate: (args) => {
			const a = point3(args[0] as ExpressionValue);
			const b = point3(args[1] as ExpressionValue);
			if (!a || !b) return Number.NaN;
			return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
		}
	}
];
