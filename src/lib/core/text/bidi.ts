// Bidi run order and bracket mirroring with bidi-js (UAX #9). The base
// direction is always explicit; the heuristic default is never used.

import bidiFactory from 'bidi-js';
import type { TextDirection } from './types.ts';

const bidi = bidiFactory();

export interface BidiRun {
	/** UTF-16 range in the logical text. */
	start: number;
	end: number;
	level: number;
	dir: TextDirection;
}

export interface BidiResult {
	baseDir: TextDirection;
	levels: number[];
	/**
	 * Logical text with brackets mirrored in odd levels (same length).
	 * Informational only: HarfBuzz mirrors brackets itself when a buffer is
	 * shaped with RTL direction, so shaping uses the logical text to avoid
	 * mirroring twice (spike finding, PERSIAN-002).
	 */
	mirroredText: string;
	/** Level runs in visual order (left to right). */
	visualRuns: BidiRun[];
}

export function resolveBidi(text: string, baseDir: TextDirection): BidiResult {
	if (!text) return { baseDir, levels: [], mirroredText: '', visualRuns: [] };

	const embedding = bidi.getEmbeddingLevels(text, baseDir);
	const sourceLevels = embedding.levels as ArrayLike<number>;
	const levels: number[] = [];
	for (let i = 0; i < text.length; i++) levels.push(sourceLevels[i] ?? 0);

	// Mirror bracket characters in odd (RTL) levels (see mirroredText note).
	let mirroredText = '';
	for (let i = 0; i < text.length; i++) {
		const ch = text[i]!;
		const level = levels[i] ?? 0;
		mirroredText += level % 2 === 1 ? (bidi.getMirroredCharacter(ch) ?? ch) : ch;
	}

	const logicalRuns: BidiRun[] = [];
	let i = 0;
	while (i < text.length) {
		const level = levels[i] ?? 0;
		let j = i + 1;
		while (j < text.length && (levels[j] ?? 0) === level) j++;
		logicalRuns.push({ start: i, end: j, level, dir: level % 2 === 0 ? 'ltr' : 'rtl' });
		i = j;
	}

	// Visual run order: apply the L2 reorder flips to the run list.
	const ordered = logicalRuns.slice();
	const flips = bidi.getReorderSegments(text, embedding, 0, text.length - 1);
	for (const [flipStart, flipEnd] of flips) {
		const inside: number[] = [];
		ordered.forEach((run, index) => {
			if (run.start >= flipStart && run.end - 1 <= flipEnd) inside.push(index);
		});
		if (inside.length < 2) continue;
		const reversed = inside.map((index) => ordered[index]!).reverse();
		inside.forEach((index, k) => {
			ordered[index] = reversed[k]!;
		});
	}

	return { baseDir, levels, mirroredText, visualRuns: ordered };
}
