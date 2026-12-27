// MathLayout part selectors (section 13.6, MATH-002). Part names come from
// MathLayout.parts (`frac:numerator`, `frac:bar`, `sqrt:radicand`, ...). A
// selector matches a part when it equals the part name or is a prefix of it
// (`frac` selects every `frac:*` part).

export interface PartEffect {
	/** Reveal progress 0..1: 0 hides the part, 1 shows it fully. */
	reveal?: number;
	/** Highlight amount 0..1: blends the part color toward white. */
	highlight?: number;
}

export type PartEffects = Record<string, PartEffect>;

/** True when a selector applies to an item path (ancestor part names + own part). */
export function pathMatchesPart(selector: string, path: readonly string[]): boolean {
	for (const segment of path) {
		if (segment === selector) return true;
		if (segment.startsWith(`${selector}:`)) return true;
	}
	return false;
}

/**
 * Effective reveal (product of matching reveal effects) and highlight (max of
 * matching highlight effects) for an item path. Unmatched parts stay at
 * reveal 1 and highlight 0.
 */
export function resolvePartEffect(
	effects: PartEffects | undefined,
	path: readonly string[]
): { reveal: number; highlight: number } {
	if (!effects) return { reveal: 1, highlight: 0 };
	let reveal = 1;
	let highlight = 0;
	for (const [selector, effect] of Object.entries(effects)) {
		if (!pathMatchesPart(selector, path)) continue;
		if (effect.reveal !== undefined) {
			reveal *= Math.max(0, Math.min(1, effect.reveal));
		}
		if (effect.highlight !== undefined) {
			highlight = Math.max(highlight, Math.max(0, Math.min(1, effect.highlight)));
		}
	}
	return { reveal, highlight };
}

/** Names of the parts declared for an item path, nearest part first. */
export function partSelectorsFor(path: readonly string[]): string[] {
	return [...path].reverse();
}
