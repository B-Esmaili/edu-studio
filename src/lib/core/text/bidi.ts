// Bidi stage (docs sections 11.2 and 11.4, TEXT-001). Wraps bidi-js (UAX #9):
// embedding levels, logical runs, mirrored characters and visual run order.

import bidiFactory from 'bidi-js';
import type { TextDirection } from './types.ts';

const bidi = bidiFactory();

export interface BidiRun {
	start: number;
	end: number;
	level: number;
	dir: TextDirection;
}

export interface BidiAnalysis {
	baseDir: TextDirection;
	levels: readonly number[];
	logicalRuns: BidiRun[];
	/** Indices into logicalRuns, in visual (left-to-right) order. */
	visualOrder: number[];
	/** Text with brackets mirrored for odd levels (same length as input). */
	mirroredText: string;
}

export function resolveDirection(dir: 'auto' | TextDirection | undefined, lang: string, segments: readonly { kind: string; text?: string }[] = []): TextDirection {
	if (dir === 'ltr' || dir === 'rtl') return dir;
	const base = lang.trim().toLowerCase().split('-')[0] ?? '';
	if (base === 'fa' || base === 'ar' || base === 'he' || base === 'ur') return 'rtl';
	if (dir === 'auto') {
		const firstStrong = segments.find((segment) => segment.kind === 'text' && /[A-Za-z\u0600-\u06FF]/.test(segment.text ?? ''));
		if (firstStrong?.text && /[\u0600-\u06FF]/.test(firstStrong.text)) return 'rtl';
	}
	return 'ltr';
}

export function analyzeBidi(text: string, baseDir: TextDirection): BidiAnalysis {
	if (text.length === 0) {
		return { baseDir, levels: [], logicalRuns: [], visualOrder: [], mirroredText: '' };
	}
	const embedding = bidi.getEmbeddingLevels(text, baseDir);
	const levelArray = Array.from(embedding.levels as ArrayLike<number>);

	let mirroredText = '';
	for (let i = 0; i < text.length; i++) {
		const ch = text[i] ?? '';
		const level = levelArray[i] ?? 0;
		mirroredText += level % 2 === 1 ? (bidi.getMirroredCharacter(ch) ?? ch) : ch;
	}

	const logicalRuns: BidiRun[] = [];
	let i = 0;
	while (i < text.length) {
		const level = levelArray[i] ?? 0;
		let j = i + 1;
		while (j < text.length && (levelArray[j] ?? 0) === level) j++;
		logicalRuns.push({ start: i, end: j, level, dir: level % 2 === 0 ? 'ltr' : 'rtl' });
		i = j;
	}

	// Visual run order: apply the bidi reorder flips (rule L2) to the run list.
	const ordered = logicalRuns.map((_, index) => index);
	const flips = bidi.getReorderSegments(text, embedding, 0, text.length - 1);
	for (const [flipStart, flipEnd] of flips) {
		const inside = logicalRuns
			.map((run, index) => ({ run, index }))
			.filter(({ run }) => run.start >= flipStart && run.end - 1 <= flipEnd)
			.map(({ index }) => index);
		if (inside.length < 2) continue;
		const reversed = inside.map((index) => ordered[index]!).reverse();
		inside.forEach((index, k) => {
			ordered[index] = reversed[k]!;
		});
	}

	return { baseDir, levels: levelArray, logicalRuns, visualOrder: ordered, mirroredText };
}
