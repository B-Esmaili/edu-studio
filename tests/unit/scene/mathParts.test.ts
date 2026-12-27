// MathLayout part selectors for reveal and highlight animations (section 13.6).

import { describe, expect, it } from 'vitest';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { compileScene } from '../../../src/lib/core/scene/compile.ts';
import { createCoreRegistry, createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import { pathMatchesPart, resolvePartEffect } from '../../../src/lib/core/math/index.ts';
import { highlightColor } from '../../../src/lib/render/overlay/canvasMath.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

const REGISTRY = createCoreRegistry();

function scene(overrides: Record<string, unknown>): SceneDocument {
	const base = createDemoDocument() as unknown as Record<string, unknown>;
	return {
		...base,
		nodes: [],
		animations: [],
		timelineGroups: [],
		definitions: {},
		...overrides
	} as unknown as SceneDocument;
}

const mathNode = {
	id: 'eq',
	type: 'core.math',
	space: 'screen',
	props: { tex: 'x + \\frac{a}{b}', box: { anchor: [0.5, 0.4] } }
};

describe('part selector matching', () => {
	it('matches exact parts, prefixes and declared child parts', () => {
		expect(pathMatchesPart('frac:numerator', ['frac', 'frac:numerator'])).toBe(true);
		expect(pathMatchesPart('frac', ['frac', 'frac:numerator'])).toBe(true);
		expect(pathMatchesPart('frac', ['frac', 'frac:denominator'])).toBe(true);
		expect(pathMatchesPart('frac:numerator', ['frac', 'frac:denominator'])).toBe(false);
		expect(pathMatchesPart('frac:bar', ['frac', 'frac:bar'])).toBe(true);
		expect(pathMatchesPart('sqrt', ['sqrt:radicand'])).toBe(true);
		expect(pathMatchesPart('sup:base', ['sup:base'])).toBe(true);
		expect(pathMatchesPart('sup', ['sup:base'])).toBe(true);
		expect(pathMatchesPart('sub', ['sup:base'])).toBe(false);
	});

	it('multiplies reveal and takes the max highlight for matching selectors', () => {
		const effect = resolvePartEffect(
			{
				frac: { reveal: 0.5, highlight: 0.2 },
				'frac:numerator': { reveal: 0.5, highlight: 0.8 },
				'frac:denominator': { reveal: 0 }
			},
			['frac', 'frac:numerator']
		);
		expect(effect.reveal).toBeCloseTo(0.25, 6);
		expect(effect.highlight).toBeCloseTo(0.8, 6);
		expect(resolvePartEffect({ 'frac:bar': { reveal: 0 } }, ['frac', 'frac:numerator'])).toEqual({
			reveal: 1,
			highlight: 0
		});
		expect(resolvePartEffect(undefined, ['frac'])).toEqual({ reveal: 1, highlight: 0 });
	});

	it('blends highlight color toward white', () => {
		expect(highlightColor('#000000', 1)).toBe('rgb(102, 102, 102)');
		expect(highlightColor('#ffffff', 1)).toBe('rgb(255, 255, 255)');
		expect(highlightColor('#60a5fa', 0)).toBe('#60a5fa');
	});
});

describe('part selectors in the animation pipeline', () => {
	it('compiles part selectors on reveal and highlight tracks', () => {
		const result = compileScene(
			scene({
				nodes: [mathNode],
				animations: [
					{ id: 'rev', target: 'eq', kind: 'reveal', part: 'frac:numerator', start: 0, duration: 1 },
					{ id: 'hl', target: 'eq', kind: 'highlight', part: 'frac:bar', start: 0, duration: 1 }
				]
			}),
			{ registry: REGISTRY }
		);
		expect(result.ok).toBe(true);
		expect(result.compiled!.tracks.map((track) => track.part)).toEqual(['frac:numerator', 'frac:bar']);
	});

	it('puts reveal and highlight part progress on the math placement', () => {
		const rt = createSceneRuntime(
			scene({
				nodes: [mathNode],
				animations: [
					{ id: 'rev', target: 'eq', kind: 'reveal', part: 'frac:numerator', start: 0, duration: 1 },
					{ id: 'hl', target: 'eq', kind: 'highlight', part: 'frac:bar', start: 0, duration: 1 }
				]
			}),
			{ registry: REGISTRY }
		);
		const mid = rt.evaluate(0.5).items.find((item) => item.key === 'eq')!;
		expect(mid.math?.partEffects).toEqual({
			'frac:numerator': { reveal: 0.5 },
			'frac:bar': { highlight: 0.5 }
		});
		expect(mid.reveal).toBeUndefined();
		expect(mid.highlight).toBeUndefined();
		// Unrelated parts are unaffected (no effect entry).
		expect(mid.math?.partEffects?.['frac:denominator']).toBeUndefined();

		const end = rt.evaluate(1).items.find((item) => item.key === 'eq')!;
		expect(end.math?.partEffects?.['frac:numerator']?.reveal).toBe(1);
		expect(end.math?.partEffects?.['frac:bar']?.highlight).toBe(1);
	});

	it('combines reveal and highlight on the same part and keeps whole-node operations separate', () => {
		const rt = createSceneRuntime(
			scene({
				nodes: [mathNode],
				animations: [
					{ id: 'rev', target: 'eq', kind: 'reveal', part: 'frac:denominator', start: 0, duration: 2 },
					{ id: 'hl', target: 'eq', kind: 'highlight', part: 'frac:denominator', start: 0, duration: 2 },
					{ id: 'hl-all', target: 'eq', kind: 'highlight', start: 0, duration: 2 },
					{ id: 'rev-all', target: 'eq', kind: 'reveal', start: 0, duration: 2 }
				]
			}),
			{ registry: REGISTRY }
		);
		const mid = rt.evaluate(1).items.find((item) => item.key === 'eq')!;
		expect(mid.math?.partEffects?.['frac:denominator']).toEqual({ reveal: 0.5, highlight: 0.5 });
		expect(mid.highlight).toBeCloseTo(0.5, 6);
		expect(mid.reveal).toBeCloseTo(0.5, 6);
		expect(mid.revealUnit).toBe('word');
	});

	it('works on world math nodes too', () => {
		const rt = createSceneRuntime(
			scene({
				nodes: [
					{
						id: 'eq3d',
						type: 'core.math',
						props: { tex: '\\sqrt{x} + \\text{speed}', typography: { size: 0.4 } }
					}
				],
				animations: [
					{ id: 'rev', target: 'eq3d', kind: 'reveal', part: 'sqrt', start: 0, duration: 1 },
					{ id: 'hl', target: 'eq3d', kind: 'highlight', part: 'text', start: 0, duration: 1 }
				]
			}),
			{ registry: REGISTRY }
		);
		const mid = rt.evaluate(0.5).items.find((item) => item.key === 'eq3d')!;
		expect(mid.space).toBe('world');
		expect(mid.math?.partEffects).toEqual({
			sqrt: { reveal: 0.5 },
			text: { highlight: 0.5 }
		});
	});
});
