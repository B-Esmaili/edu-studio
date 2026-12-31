// Phase 10 unit tests (EXPORT-002..006): presets, deterministic frame timing,
// preflight rules, retry helper, PNG-sequence ZIP writer and i18n messages.

import { describe, expect, it } from 'vitest';
import {
	DEFAULT_EXPORT_PRESET,
	EXPORT_PRESETS,
	getExportPreset,
	resolveExportPreset
} from '../../../src/lib/core/export/presets.ts';
import {
	KEYFRAME_INTERVAL_SECONDS,
	LONG_EXPORT_SECONDS,
	createExportPlan,
	frameCountFor,
	frameDurationUs,
	frameTime,
	frameTimestampUs,
	isKeyFrame,
	keyFrameIntervalFrames
} from '../../../src/lib/core/export/timing.ts';
import { checkExportPreflight } from '../../../src/lib/core/export/preflight.ts';
import { MAX_EXPORT_RETRIES, runExportAttempts } from '../../../src/lib/core/export/retry.ts';
import { crc32, createZip, pngSequenceName } from '../../../src/lib/core/export/zip.ts';
import { t } from '../../../src/lib/core/i18n/t.ts';

const standard = getExportPreset('standard')!;
const okCapabilities = { browserSupported: true, codecSupported: true, canvas2d: true };

describe('export presets (EXPORT-003)', () => {
	it('defines the documented presets and resolves them by id', () => {
		expect(EXPORT_PRESETS.map((preset) => `${preset.id}:${preset.width}x${preset.height}@${preset.fps}`)).toEqual([
			'standard:1920x1080@30',
			'smooth:1920x1080@60',
			'cinema:1920x1080@24',
			'qhd:2560x1440@30',
			'qhd60:2560x1440@60'
		]);
		expect(DEFAULT_EXPORT_PRESET).toBe('standard');
		expect(resolveExportPreset('cinema')).toMatchObject({ width: 1920, height: 1080, fps: 24 });
		expect(resolveExportPreset(EXPORT_PRESETS[3]!).id).toBe('qhd');
		expect(getExportPreset('missing' as never)).toBeUndefined();
		expect(() => resolveExportPreset('missing' as never)).toThrow('Unknown export preset');
	});
});

describe('deterministic export timing (EXPORT-002)', () => {
	it('rounds frame counts and steps frames at t = i / fps', () => {
		expect(frameCountFor(3, 30)).toBe(90);
		expect(frameCountFor(3, 60)).toBe(180);
		expect(frameCountFor(3, 24)).toBe(72);
		expect(frameCountFor(0, 30)).toBe(1);
		expect(frameCountFor(-1, 30)).toBe(0);
		expect(frameCountFor(Number.NaN, 30)).toBe(0);
		expect(frameCountFor(3, 0)).toBe(0);
		expect(frameTime(0, 30)).toBe(0);
		expect(frameTime(89, 30)).toBeCloseTo(2.9666666667, 9);
		expect(frameTime(90, 30)).toBe(3);
	});

	it('computes integer microsecond timestamps and durations', () => {
		expect(frameTimestampUs(0, 30)).toBe(0);
		expect(frameTimestampUs(1, 30)).toBe(33333);
		expect(frameTimestampUs(2, 30)).toBe(66667);
		expect(frameDurationUs(30)).toBe(33333);
		expect(frameDurationUs(60)).toBe(16667);
	});

	it('places a keyframe every two seconds', () => {
		expect(KEYFRAME_INTERVAL_SECONDS).toBe(2);
		expect(keyFrameIntervalFrames(30)).toBe(60);
		expect(keyFrameIntervalFrames(60)).toBe(120);
		expect(keyFrameIntervalFrames(24)).toBe(48);
		expect(isKeyFrame(0, 30)).toBe(true);
		expect(isKeyFrame(59, 30)).toBe(false);
		expect(isKeyFrame(60, 30)).toBe(true);
		expect(isKeyFrame(120, 30)).toBe(true);
	});

	it('builds an exact plan and flags very long exports', () => {
		const plan = createExportPlan(standard, 3);
		expect(plan).toMatchObject({
			width: 1920,
			height: 1080,
			fps: 30,
			frameCount: 90,
			duration: 3,
			keyFrameIntervalFrames: 60,
			longWarning: false
		});
		const rounded = createExportPlan(standard, 1.01);
		expect(rounded.frameCount).toBe(30);
		expect(rounded.duration).toBe(1);
		const long = createExportPlan(getExportPreset('smooth')!, LONG_EXPORT_SECONDS + 2);
		expect(long.longWarning).toBe(true);
		const invalid = createExportPlan(standard, -3);
		expect(invalid.frameCount).toBe(0);
		expect(invalid.duration).toBe(0);
	});
});

describe('export preflight (EXPORT-003/005)', () => {
	const base = { preset: standard, duration: 3, capabilities: okCapabilities };

	it('passes a supported scene and returns the plan', () => {
		const result = checkExportPreflight(base);
		expect(result.ok).toBe(true);
		expect(result.issues).toEqual([]);
		expect(result.plan.frameCount).toBe(90);
		expect(result.mode).toBe('video');
	});

	it('blocks unsupported codecs, browsers, canvas and invalid durations', () => {
		const codec = checkExportPreflight({
			...base,
			capabilities: { ...okCapabilities, codecSupported: false }
		});
		expect(codec.ok).toBe(false);
		expect(codec.issues.map((item) => item.code)).toEqual(['EXPORT_CODEC_UNSUPPORTED']);
		expect(t('en', codec.issues[0]!.messageKey)).toContain('No supported video encoder');

		const browser = checkExportPreflight({
			...base,
			capabilities: { ...okCapabilities, browserSupported: false }
		});
		expect(browser.issues.map((item) => item.code)).toEqual(['EXPORT_BROWSER_UNSUPPORTED']);

		const canvas = checkExportPreflight({
			...base,
			capabilities: { ...okCapabilities, canvas2d: false }
		});
		expect(canvas.ok).toBe(false);
		expect(canvas.issues.map((item) => item.code)).toContain('EXPORT_CANVAS_UNAVAILABLE');

		const noFrames = checkExportPreflight({ ...base, duration: Number.NaN });
		expect(noFrames.ok).toBe(false);
		expect(noFrames.issues.map((item) => item.code)).toContain('EXPORT_NO_FRAMES');
	});

	it('blocks scene errors and missing glyphs with localized messages', () => {
		const result = checkExportPreflight({
			...base,
			sceneIssues: [
				{ severity: 'error', code: 'IR_SCHEMA' },
				{ severity: 'error', code: 'TEXT_GLYPH_MISSING' },
				{ severity: 'warning', code: 'LIMIT_NODES' }
			],
			missingGlyphs: 2
		});
		expect(result.ok).toBe(false);
		const codes = result.issues.map((item) => item.code);
		expect(codes).toContain('EXPORT_SCENE_ERRORS');
		expect(codes).toContain('EXPORT_MISSING_GLYPHS');
		const glyph = result.issues.find((item) => item.code === 'EXPORT_MISSING_GLYPHS')!;
		expect(t('en', glyph.messageKey, glyph.params)).toContain('2 character(s)');
		expect(t('fa', glyph.messageKey, glyph.params)).not.toBe(glyph.messageKey);
	});

	it('keeps long-export warnings non-blocking', () => {
		const result = checkExportPreflight({
			...base,
			duration: LONG_EXPORT_SECONDS + 60
		});
		expect(result.ok).toBe(true);
		expect(result.issues.map((item) => `${item.code}:${item.severity}`)).toEqual([
			'EXPORT_LONG:warning'
		]);
	});
});

describe('export retries (EXPORT-004)', () => {
	it('restarts the attempt and reports progress until success', async () => {
		const retries: number[] = [];
		const result = await runExportAttempts(
			async (attempt) => {
				if (attempt < 3) throw new Error(`fail ${attempt}`);
				return `ok ${attempt}`;
			},
			2,
			(failed) => retries.push(failed)
		);
		expect(result).toEqual({ value: 'ok 3', attempts: 3 });
		expect(retries).toEqual([1, 2]);
	});

	it('stops after the retry limit, clamps the limit and honors shouldRetry', async () => {
		expect(MAX_EXPORT_RETRIES).toBe(2);
		let calls = 0;
		await expect(
			runExportAttempts(async () => {
				calls++;
				throw new Error('always');
			}, 5)
		).rejects.toThrow('always');
		expect(calls).toBe(MAX_EXPORT_RETRIES + 1);

		let single = 0;
		await expect(
			runExportAttempts(
				async () => {
					single++;
					throw new Error('cancel');
				},
				2,
				undefined,
				() => false
			)
		).rejects.toThrow('cancel');
		expect(single).toBe(1);
	});
});

describe('PNG sequence ZIP writer (EXPORT-004)', () => {
	it('computes CRC32 and writes a deterministic store archive', () => {
		expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
		const entries = [
			{ name: 'frame-00001.png', data: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) },
			{ name: 'frame-00002.png', data: new Uint8Array([137, 80, 78, 71, 4, 5, 6]) }
		];
		const zip = createZip(entries);
		const again = createZip(entries);
		expect(Array.from(zip)).toEqual(Array.from(again));
		const view = new DataView(zip.buffer);
		expect(view.getUint32(0, true)).toBe(0x04034b50);
		const bytes = new TextDecoder('latin1').decode(zip);
		expect(bytes).toContain('frame-00001.png');
		expect(bytes).toContain('frame-00002.png');
		// End of central directory: entry count = 2, central directory offset > 0.
		const eocd = zip.length - 22;
		expect(view.getUint32(eocd, true)).toBe(0x06054b50);
		expect(view.getUint16(eocd + 10, true)).toBe(2);
		expect(view.getUint32(eocd + 16, true)).toBeGreaterThan(0);
	});

	it('creates stable 1-based PNG frame names', () => {
		expect(pngSequenceName(0, 90)).toBe('frame-00001.png');
		expect(pngSequenceName(89, 90)).toBe('frame-00090.png');
		expect(pngSequenceName(9999, 10000)).toBe('frame-10000.png');
	});
});
