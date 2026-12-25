// Determinism test suite scaffolding (TEST-003). Reused by ANIM, GEOM, SIM
// and EXPORT tests: repeated runs, key-order independence, time-order
// independence and canonical JSON compare.

import { expect } from 'vitest';

export function deepClone<T>(value: T): T {
	return structuredClone(value);
}

/** Sort object keys recursively and serialize; arrays keep their order. */
export function canonicalJson(value: unknown): string {
	return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(sortValue);
	if (value !== null && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(record).sort()) {
			const entry = record[key];
			if (entry !== undefined) out[key] = sortValue(entry);
		}
		return out;
	}
	return value;
}

/** Reverse the key order of every plain object (arrays keep their order). */
export function reverseKeys<T>(value: T): T {
	if (Array.isArray(value)) return value.map((entry) => reverseKeys(entry)) as unknown as T;
	if (value !== null && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(record).reverse()) {
			out[key] = reverseKeys(record[key]);
		}
		return out as T;
	}
	return value;
}

/**
 * Run fn several times and assert each result deep-equals the first.
 * Returns the first result.
 */
export function expectStable<T>(fn: () => T, options: { runs?: number } = {}): T {
	const runs = options.runs ?? 3;
	expect(runs).toBeGreaterThanOrEqual(1);
	const first = fn();
	const firstJson = canonicalJson(first);
	for (let run = 1; run < runs; run++) {
		const next = fn();
		expect(canonicalJson(next)).toBe(firstJson);
		expect(next).toEqual(first);
	}
	return first;
}

/** fn(input) and fn(reverseKeys(input)) must produce the same result. */
export function expectKeyOrderInvariant<T, R>(input: T, fn: (value: T) => R): R {
	const baseline = fn(deepClone(input));
	const reversed = fn(reverseKeys(deepClone(input)));
	expect(canonicalJson(reversed)).toBe(canonicalJson(baseline));
	expect(reversed).toEqual(baseline);
	return baseline;
}

/**
 * Evaluate at each time in a forward pass, then again in reversed and
 * repeated order. Every time must give the same result it gave before.
 */
export function expectTimeOrderIndependent<T>(
	times: readonly number[],
	fn: (time: number) => T
): void {
	const baseline = new Map<number, T>();
	for (const time of times) baseline.set(time, fn(time));

	const order = [...times].reverse().concat(times);
	for (const time of order) {
		const expected = baseline.get(time)!;
		const actual = fn(time);
		expect(canonicalJson(actual)).toBe(canonicalJson(expected));
	}
}
