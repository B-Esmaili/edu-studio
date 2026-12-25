// Golden scene harness (TEST-002): scene files, frame summaries with rounded
// numbers, and golden file paths. Used by the unit golden test and by
// scripts/update-goldens.ts. Pixel comparison is in tests/support/pixelDiff.ts
// and tests/visual/goldens.spec.ts.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileScene } from '../../src/lib/core/scene/compile.ts';
import { evaluateFrame } from '../../src/lib/core/scene/evaluate.ts';
import type { FrameState, TextItemData } from '../../src/lib/core/scene/frame.ts';
import type { SceneDocument } from '../../src/lib/core/ir/types.ts';
import type { FontProvider } from '../../src/lib/core/text/index.ts';
import { createCoreRegistry } from '../../src/lib/modules/core/registry.ts';

export interface GoldenSceneDef {
	name: string;
	/** Path from the project root. */
	file: string;
	/** Evaluation times in seconds. */
	times: readonly number[];
}

export const GOLDEN_SCENES: readonly GoldenSceneDef[] = [
	{ name: 'phase1-slice', file: 'tests/fixtures/scenes/phase1-slice.eduscene.json', times: [0] },
	{ name: 'golden-lines', file: 'tests/fixtures/scenes/golden-lines.eduscene.json', times: [0, 1.5] }
];

export const GOLDEN_DIR = join(process.cwd(), 'tests', 'fixtures', 'goldens');

export function goldenFile(name: string): string {
	return join(GOLDEN_DIR, `${name}.golden.json`);
}

export function loadGoldenScene(def: GoldenSceneDef): SceneDocument {
	return JSON.parse(readFileSync(join(process.cwd(), def.file), 'utf8')) as SceneDocument;
}

function round(value: number): number {
	return Number.isFinite(value) ? Math.round(value * 1e6) / 1e6 : Number.NaN;
}

/** Sort keys, drop undefined and round every number to 6 decimals. */
function normalize(value: unknown): unknown {
	if (typeof value === 'number') return Number.isFinite(value) ? round(value) : String(value);
	if (Array.isArray(value)) return value.map(normalize);
	if (value !== null && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(record).sort()) {
			const entry = record[key];
			if (entry !== undefined) out[key] = normalize(entry);
		}
		return out;
	}
	return value;
}

interface LayoutSummary {
	width: number;
	height: number;
	overflows: unknown[];
	lines: { x: number; y: number; width: number; text?: string }[];
}

function textSummary(text: TextItemData): unknown {
	const layout = text.layout as unknown as LayoutSummary;
	return {
		fontId: text.fontId,
		weight: text.weight,
		size: text.size,
		color: text.color,
		opacity: text.opacity,
		align: text.align ?? null,
		lineHeight: text.lineHeight ?? null,
		anchor: text.anchor ?? null,
		depth: text.depth ?? null,
		layout: {
			width: layout.width,
			height: layout.height,
			overflows: layout.overflows,
			lines: layout.lines.map((line) => ({
				x: line.x,
				y: line.y,
				width: line.width,
				...(line.text !== undefined ? { text: line.text } : {})
			}))
		}
	};
}

/** Compact, deterministic summary of a FrameState for golden compare. */
export function frameSummary(frame: FrameState): unknown {
	return normalize({
		time: frame.time,
		width: frame.width,
		height: frame.height,
		background: frame.background,
		params: frame.params,
		camera: frame.camera,
		lights: frame.lights,
		stats: frame.stats,
		items: frame.items.map((item) => ({
			key: item.key,
			nodeId: item.nodeId,
			space: item.space,
			order: item.order ?? 0,
			opacity: item.opacity,
			visible: item.visible,
			...(item.world ? { world: item.world } : {}),
			...(item.geometry ? { geometry: item.geometry } : {}),
			material: item.material ?? null,
			...(item.text ? { text: textSummary(item.text) } : {})
		}))
	});
}

/**
 * Compile and evaluate a golden scene at its times. Throws when the document
 * has errors so a broken fixture never produces a golden.
 */
export function buildGolden(def: GoldenSceneDef, fonts: FontProvider): unknown {
	const doc = loadGoldenScene(def);
	const registry = createCoreRegistry();
	const result = compileScene(doc, { fonts, registry });
	if (!result.ok || !result.compiled) {
		const codes = result.issues.map((issue) => `${issue.code}${issue.path ? `@${issue.path}` : ''}`);
		throw new Error(`Golden scene "${def.name}" failed to compile: ${codes.join(', ')}`);
	}
	const compiled = result.compiled;
	return normalize({
		name: def.name,
		duration: compiled.duration,
		tracks: compiled.tracks,
		resources: compiled.resources,
		frames: def.times.map((time) => ({
			time,
			summary: frameSummary(evaluateFrame(compiled, time))
		}))
	});
}
