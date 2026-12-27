// Phase 6 presentation tests: core.label world projection (RENDER-009),
// core.caption, core.callout, core.measure, core.legend, core.math and reveal
// wiring (ANIM-008), in English and Persian.

import { describe, expect, it } from 'vitest';
import { createSceneRuntime } from '../../../src/lib/core/scene/runtime.ts';
import { createCoreRegistry, createDemoDocument } from '../../../src/lib/modules/core/index.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

const REGISTRY = createCoreRegistry();

function scene(overrides: Record<string, unknown>): SceneDocument {
	const base = createDemoDocument() as unknown as Record<string, unknown>;
	const baseSettings = (base.settings ?? {}) as Record<string, unknown>;
	return {
		...base,
		nodes: [],
		animations: [],
		timelineGroups: [],
		definitions: {},
		...overrides,
		settings: { ...baseSettings, ...((overrides.settings ?? {}) as Record<string, unknown>) }
	} as unknown as SceneDocument;
}

function runtimeFor(overrides: Record<string, unknown>) {
	return createSceneRuntime(scene(overrides), { registry: REGISTRY });
}

const localized = (en: string, fa: string) => ({ localized: { en: { text: en }, fa: { text: fa } } });

describe('labels and world projection (RENDER-009)', () => {
	const ball = { id: 'ball', type: 'primitive.box', props: { size: [1, 1, 1] } };

	it('projects a label at a target node to the overlay and flips the offset in RTL', () => {
		const doc = {
			nodes: [
				ball,
				{
					id: 'lab',
					type: 'core.label',
					props: {
						text: localized('ball', 'کره'),
						target: 'ball',
						offset: [20, -10],
						leader: true
					}
				}
			]
		};
		const en = runtimeFor(doc).evaluate(0).items.find((item) => item.key === 'lab')!;
		expect(en.space).toBe('screen');
		expect(en.text?.text).toBe('ball');
		expect(en.text!.typography.size).toBe(16);
		// World origin is the view target, so it projects to the stage center.
		expect(en.text!.box.anchor![0]).toBeCloseTo((640 + 20) / 1280, 4);
		expect(en.text!.box.anchor![1]).toBeCloseTo((360 - 10) / 720, 4);
		expect(en.text!.box.anchorX).toBe('center');
		expect(en.leader).toBeDefined();
		expect(en.leader!.x1).toBeCloseTo(0.5, 4);
		expect(en.leader!.y1).toBeCloseTo(0.5, 4);
		expect(en.leader!.x2).toBeCloseTo(en.text!.box.anchor![0], 4);
		expect(en.leader!.y2).toBeCloseTo(en.text!.box.anchor![1], 4);

		const fa = runtimeFor({ ...doc, settings: { contentLocale: 'fa' } }).evaluate(0)
			.items.find((item) => item.key === 'lab')!;
		expect(fa.text?.text).toBe('کره');
		expect(fa.text!.dir).toBe('rtl');
		expect(fa.text!.box.anchor![0]).toBeCloseTo((640 - 20) / 1280, 4);
	});

	it('hides labels whose anchor point is behind the camera', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'behind',
					type: 'core.label',
					props: { text: 'behind' },
					transform: { position: [0, 4, 20] }
				}
			]
		});
		expect(rt.evaluate(0).items.find((item) => item.key === 'behind')).toBeUndefined();
	});

	it('anchors a label at its own node position and applies a local point', () => {
		const origin = runtimeFor({
			nodes: [{ id: 'lab', type: 'core.label', props: { text: 'origin' } }]
		}).evaluate(0).items.find((item) => item.key === 'lab')!;
		expect(origin.text!.box.anchor![0]).toBeCloseTo(0.5, 4);
		expect(origin.text!.box.anchor![1]).toBeCloseTo((360 - 24) / 720, 4);

		const shifted = runtimeFor({
			nodes: [
				{
					id: 'lab',
					type: 'core.label',
					props: { text: 'a', point: [2, 2, 0], offset: [0, 0] },
					transform: { position: [0, 0, 0] }
				}
			]
		}).evaluate(0).items.find((item) => item.key === 'lab')!;
		// Point [2, 2, 0] is right of and above the origin target.
		expect(shifted.text!.box.anchor![0]).toBeGreaterThan(0.5);
		expect(shifted.text!.box.anchor![1]).toBeLessThan(0.5);
	});
});

describe('captions, callouts, measurements and legends (EN/FA)', () => {
	it('expands a caption to a wrapping centered screen text', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'cap',
					type: 'core.caption',
					props: { text: localized('Two lines of narration', 'توضیح دو خطی') }
				}
			]
		});
		const item = rt.evaluate(0).items.find((entry) => entry.key === 'cap/text')!;
		expect(item.space).toBe('screen');
		expect(item.text!.typography.align).toBe('center');
		expect(item.text!.typography.wrap).toBe(true);
		expect(item.text!.box.anchor).toEqual([0.5, 0.93]);
		expect(item.text!.box.anchorX).toBe('center');
		expect(item.text!.box.anchorY).toBe('bottom');
	});

	it('renders a callout panel and connector to its target', () => {
		const rt = runtimeFor({
			nodes: [
				{ id: 'ball', type: 'primitive.box', props: {} },
				{
					id: 'note',
					type: 'core.callout',
					props: {
						text: localized('Watch the box', 'به مکعب نگاه کن'),
						target: 'ball',
						anchor: [0.8, 0.3],
						padding: 12
					},
					material: { color: '#facc15' }
				}
			]
		});
		const item = rt.evaluate(0).items.find((entry) => entry.key === 'note')!;
		expect(item.space).toBe('screen');
		expect(item.panel).toEqual({ padding: 12, color: '#facc15', fill: 'rgba(15, 23, 42, 0.86)' });
		expect(item.text!.box.anchor).toEqual([0.8, 0.3]);
		expect(item.text!.typography.size).toBe(18);
		expect(item.leader).toBeDefined();
		expect(item.leader!.x1).toBeCloseTo(0.5, 4);
		expect(item.leader!.y1).toBeCloseTo(0.5, 4);
		expect(item.leader!.x2).toBeCloseTo(0.8, 4);
		expect(item.leader!.y2).toBeCloseTo(0.3, 4);
	});

	it('expands a measurement with localized digits in Persian', () => {
		const nodes = [
			{
				id: 'm',
				type: 'core.measure',
				props: { from: [0, 0], to: [3, 4], value: 5, decimals: 1, unit: 'cm' }
			}
		];
		const en = runtimeFor({ nodes }).evaluate(0);
		const enKeys = en.items.map((item) => item.key);
		expect(enKeys).toEqual(
			expect.arrayContaining(['m/line', 'm/tick-a', 'm/tick-b', 'm/value'])
		);
		const enLine = en.items.find((item) => item.key === 'm/line')!;
		expect(enLine.geometry).toEqual({
			kind: 'line',
			params: { from: [0, 0, 0], to: [3, 4, 0] }
		});
		const enValue = en.items.find((item) => item.key === 'm/value')!;
		expect(enValue.text!.text).toBe('5.0 cm');
		// Label sits above the midpoint offset along the normal.
		expect(enValue.world[12]).toBeCloseTo(1.5 - 0.8 * 0.22, 3);
		expect(enValue.world[13]).toBeCloseTo(2 + 0.6 * 0.22, 3);

		const fa = runtimeFor({
			nodes,
			settings: { digits: 'native', contentLocale: 'fa' }
		}).evaluate(0, { contentLocale: 'fa' });
		expect(fa.items.find((item) => item.key === 'm/value')!.text!.text).toBe('۵.۰ cm');
	});

	it('lays out legend rows with swatches, right aligned in RTL', () => {
		const items = [
			{ label: localized('Speed', 'سرعت'), color: '#60a5fa' },
			{ label: localized('Height', 'ارتفاع'), color: '#f87171' }
		];
		const en = runtimeFor({
			nodes: [{ id: 'leg', type: 'core.legend', props: { items } }]
		}).evaluate(0);
		const row0 = en.items.find((item) => item.key === 'leg/row-0')!;
		const row1 = en.items.find((item) => item.key === 'leg/row-1')!;
		expect(row0.swatch).toBe('#60a5fa');
		expect(row1.swatch).toBe('#f87171');
		expect(row0.text!.box.anchorX).toBe('start');
		expect(row0.text!.box.anchorY).toBe('top');
		expect(row0.text!.box.anchor![1]).toBeLessThan(row1.text!.box.anchor![1]);

		const fa = runtimeFor({
			nodes: [{ id: 'leg', type: 'core.legend', props: { items } }],
			settings: { contentLocale: 'fa' }
		}).evaluate(0, { contentLocale: 'fa' });
		const faRow = fa.items.find((item) => item.key === 'leg/row-0')!;
		expect(faRow.text!.text).toBe('سرعت');
		expect(faRow.text!.dir).toBe('rtl');
		expect(faRow.text!.box.anchorX).toBe('end');
	});
});

describe('core.math placement', () => {
	it('places screen math on the overlay and world math for a 3D mesh', () => {
		const rt = runtimeFor({
			nodes: [
				{
					id: 'eq',
					type: 'core.math',
					space: 'screen',
					props: { tex: 'x^2 + \\frac{a}{b}', box: { anchor: [0.5, 0.35] } }
				},
				{
					id: 'eq3d',
					type: 'core.math',
					props: { tex: 'E = mc^2', typography: { size: 0.4 } },
					transform: { position: [0, 1, 0] }
				}
			]
		});
		const state = rt.evaluate(0);
		const eq = state.items.find((item) => item.key === 'eq')!;
		expect(eq.space).toBe('screen');
		expect(eq.math?.source.tex).toBe('x^2 + \\frac{a}{b}');
		expect(eq.math?.align).toBe('center');
		expect(eq.math?.size).toBe(32);
		expect(eq.math?.anchor).toEqual([0.5, 0.35]);
		expect(eq.geometry).toBeUndefined();

		const eq3d = state.items.find((item) => item.key === 'eq3d')!;
		expect(eq3d.space).toBe('world');
		expect(eq3d.math?.source.tex).toBe('E = mc^2');
		expect(eq3d.math?.size).toBe(0.4);
		expect(eq3d.geometry).toBeUndefined();
	});
});

describe('reveal animation wiring (ANIM-008)', () => {
	it('carries word and grapheme reveal progress and units to the frame', () => {
		const rt = runtimeFor({
			nodes: [{ id: 'label', type: 'core.text', props: { text: 'سلام دنیای قشنگ' } }],
			animations: [
				{ id: 'rev', target: 'label', kind: 'reveal', unit: 'grapheme', start: 0, duration: 1 }
			]
		});
		const mid = rt.evaluate(0.5).items.find((item) => item.key === 'label')!;
		expect(mid.reveal).toBeCloseTo(0.5, 5);
		expect(mid.revealUnit).toBe('grapheme');
	});
});
