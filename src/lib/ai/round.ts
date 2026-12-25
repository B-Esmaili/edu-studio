// Small numeric helpers for AI tool output (AI-002): rounded numbers keep
// tool results compact and stable.

export function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function round(value: number, digits = 4): number {
	if (!Number.isFinite(value)) return value;
	const factor = 10 ** digits;
	return Math.round(value * factor) / factor;
}

export function roundDeep<T>(value: T, digits = 4): T {
	if (typeof value === 'number') return round(value, digits) as unknown as T;
	if (Array.isArray(value)) return value.map((entry) => roundDeep(entry, digits)) as unknown as T;
	if (isRecord(value)) {
		const out: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value)) out[key] = roundDeep(entry, digits);
		return out as T;
	}
	return value;
}
