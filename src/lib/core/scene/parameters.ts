// Parameter value helpers (INTERACT-001): defaults, sanitizing overrides, step
// snapping and drag mapping. Viewer overrides never change the document.

import type { ParameterDef, Vec3 } from '../ir/types.ts';
import { COLOR_PATTERN } from '../ir/ids.ts';

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

function isVec3(value: unknown): value is Vec3 {
	return (
		Array.isArray(value) &&
		value.length === 3 &&
		value.every((part) => typeof part === 'number' && Number.isFinite(part))
	);
}

export function cloneParameterDefault(def: ParameterDef): unknown {
	if (def.type === 'vec3') return [...def.default];
	return def.default;
}

function clampNumber(def: Extract<ParameterDef, { type: 'number' }>, value: number): number {
	let next = value;
	if (def.min !== undefined) next = Math.max(def.min, next);
	if (def.max !== undefined) next = Math.min(def.max, next);
	return next;
}

/** Snap a number to the parameter step grid (anchored at min, else 0) and clamp it. */
export function snapParameterNumber(
	def: Extract<ParameterDef, { type: 'number' }>,
	value: number
): number {
	if (!isFiniteNumber(value)) return def.default;
	let next = value;
	if (def.step !== undefined && def.step > 0) {
		const anchor = def.min ?? 0;
		next = anchor + Math.round((next - anchor) / def.step) * def.step;
		// Remove floating point dust such as 0.30000000000000004.
		const decimals = Math.max(0, Math.min(12, Math.ceil(-Math.log10(def.step)) + 2));
		next = Number(next.toFixed(decimals));
	}
	return clampNumber(def, next);
}

/** Return a safe value for a parameter: wrong types and out-of-range numbers use defaults or limits. */
export function sanitizeParameterValue(def: ParameterDef, value: unknown): unknown {
	switch (def.type) {
		case 'number':
			return isFiniteNumber(value) ? clampNumber(def, value) : def.default;
		case 'boolean':
			return typeof value === 'boolean' ? value : def.default;
		case 'vec3':
			return isVec3(value) ? ([...value] as Vec3) : [...def.default];
		case 'color':
			return typeof value === 'string' && COLOR_PATTERN.test(value) ? value : def.default;
		case 'enum':
			return typeof value === 'string' && def.options.some((option) => option.value === value)
				? value
				: def.default;
		default:
			return (def as { default?: unknown }).default;
	}
}

/** Sanitize viewer overrides for known parameters; unknown keys are dropped. */
export function sanitizeParameterOverrides(
	parameters: readonly ParameterDef[],
	overrides: Record<string, unknown> = {}
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const def of parameters) {
		if (Object.prototype.hasOwnProperty.call(overrides, def.id)) {
			out[def.id] = sanitizeParameterValue(def, overrides[def.id]);
		}
	}
	return out;
}

/** Full parameter map: defaults with sanitized overrides applied. */
export function resolveParametersFromDefinitions(
	parameters: readonly ParameterDef[],
	overrides: Record<string, unknown> = {}
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const def of parameters) {
		out[def.id] = Object.prototype.hasOwnProperty.call(overrides, def.id)
			? sanitizeParameterValue(def, overrides[def.id])
			: cloneParameterDefault(def);
	}
	return out;
}

/** Add a world-space drag delta to a parameter value, clamped/snapped for numbers. */
export function dragParameterValue(
	def: ParameterDef,
	base: unknown,
	delta: Vec3
): unknown {
	if (def.type === 'number') {
		const current = isFiniteNumber(base) ? clampNumber(def, base) : def.default;
		return snapParameterNumber(def, current + delta[0]);
	}
	if (def.type === 'vec3') {
		const current: Vec3 = isVec3(base) ? [...base] : [...def.default];
		return [
			current[0] + (isFiniteNumber(delta[0]) ? delta[0] : 0),
			current[1] + (isFiniteNumber(delta[1]) ? delta[1] : 0),
			current[2] + (isFiniteNumber(delta[2]) ? delta[2] : 0)
		] as Vec3;
	}
	return sanitizeParameterValue(def, base);
}
