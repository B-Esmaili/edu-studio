// Phase 10 browser tests (EXPORT-002..006): deterministic 1080p30 and 60 fps
// exports through the studio dialog, decoded with mediabunny and (when on PATH)
// ffmpeg/ffprobe, frame compare against the preview at t = 0.5, 1.0 and 2.0 s,
// the section 18.6 Persian scene with a golden from the export, cancel at 40 %,
// VP9 WebM fallback, missing-glyph preflight block, PNG sequence and
// MediaRecorder fallback, and the unsupported-encoder error path.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createDemoDocument } from '../../src/lib/modules/core/example.ts';
import { compareGolden, waitForStudio } from './helpers.ts';

// Fixed comparison thresholds (section 18.6): a pixel differs when the RGB
// channel sum delta is above 72; the mean absolute per-channel difference
// (0..255) must stay under the fixed limit.
const MAX_DIFF_RATIO = 0.12;
const MAX_MEAN_ABS = 8;
const PIXEL_DELTA = 72;

function exportScene(duration = 3) {
	const scene = createDemoDocument();
	return {
		...scene,
		settings: {
			...scene.settings,
			width: 1280,
			height: 720,
			fps: 30,
			background: '#0f172a',
			timeline: { duration }
		}
	};
}

/** Section 18.6 scene: Persian 3D text, overlay title with an English term, inline math, a moving vector and a reveal. */
function persianExportScene() {
	const fa = (text: string) => ({ localized: { en: { text }, fa: { text } } });
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '9a7c2f4e-1b6d-4e83-a5c2-7d1f3b8e6a10',
		revision: 1,
		defaultLocale: 'fa',
		meta: { title: fa('صحنه خروجی فارسی') },
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: {
			width: 1280,
			height: 720,
			fps: 30,
			background: '#0f172a',
			digits: 'native',
			contentLocale: 'fa',
			timeline: { duration: 3 }
		},
		parameters: [],
		definitions: {},
		simulations: [],
		timelineGroups: [],
		interactions: [],
		assets: [],
		nodes: [
			{
				id: 'title',
				type: 'core.text',
				space: 'screen',
				props: {
					text: fa('بردارها: Vectors روی صفحه'),
					typography: { size: 34, weight: 600, align: 'start' },
					box: { anchor: [0.06, 0.09], anchorX: 'start' }
				},
				material: { color: '#f8fafc' }
			},
			{
				id: 'inline',
				type: 'core.text',
				space: 'screen',
				props: {
					text: fa('معادله \\(E = mc^2\\) و بردار یکه'),
					typography: { size: 24, weight: 500, align: 'start' },
					box: { anchor: [0.06, 0.2], anchorX: 'start' }
				},
				material: { color: '#e2e8f0' }
			},
			{
				id: 'vec',
				type: 'primitive.arrow',
				props: { from: [0, 0, 0], to: [2.2, 1.3, 0], shaftRadius: 0.04, headRadius: 0.11, headLength: 0.28 },
				transform: { position: [-1.6, 0, 0] },
				material: { color: '#f87171' }
			},
			{
				id: 'word3d',
				type: 'core.text',
				props: {
					text: fa('بردار'),
					typography: { size: 0.42, weight: 600, align: 'start' },
					box: { billboard: true }
				},
				transform: { position: [0.5, 1.7, 0] },
				material: { color: '#fca5a5' }
			},
			{
				id: 'ball',
				type: 'primitive.sphere',
				props: { radius: 0.4 },
				transform: { position: [-1.6, 0, 0] },
				material: { color: '#60a5fa', unlit: false, roughness: 0.4 }
			},
			{
				id: 'caption',
				type: 'core.text',
				space: 'screen',
				props: {
					text: fa('جمع بردارها و تصویر آن'),
					typography: { size: 22, weight: 400, align: 'start' },
					box: { anchor: [0.06, 0.9], anchorX: 'start' }
				},
				material: { color: '#cbd5e1' }
			}
		],
		animations: [
			{
				id: 'title-reveal',
				target: 'title',
				kind: 'reveal',
				unit: 'word',
				start: 0,
				duration: 2
			},
			{
				id: 'vec-move',
				target: 'vec',
				kind: 'keys',
				property: 'transform.position',
				start: 0,
				duration: 3,
				keys: [
					{ at: 0, to: [-1.6, 0, 0] },
					{ at: 1, to: [0.4, 0.6, 0] }
				]
			},
			{
				id: 'vec-draw',
				target: 'vec',
				kind: 'draw',
				start: 0.2,
				duration: 1.2
			}
		]
	};
}

async function loadScene(page: Page, duration = 3): Promise<void> {
	await waitForStudio(page);
	await page.locator('input[type="file"]').setInputFiles({
		name: `export-${duration}s.eduscene.json`,
		mimeType: 'application/json',
		buffer: Buffer.from(JSON.stringify(exportScene(duration)), 'utf8')
	});
	await page.waitForFunction(
		() => {
			const win = window as unknown as { __eduStudio?: { getState: () => { items: unknown[] } | null } };
			return win.__eduStudio?.getState()?.items.length === 7;
		},
		undefined,
		{ timeout: 30_000 }
	);
}

async function openDialog(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Export video' }).click();
	await expect(page.locator('[data-testid="export-preflight"]')).toContainText('Ready to export.', {
		timeout: 30_000
	});
}

async function readBlob(page: Page, href: string): Promise<Buffer> {
	const base64 = await page.evaluate(async (blobUrl) => {
		const blob = await (await fetch(blobUrl)).blob();
		const bytes = new Uint8Array(await blob.arrayBuffer());
		let binary = '';
		const chunk = 0x8000;
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
		}
		return btoa(binary);
	}, href);
	return Buffer.from(base64, 'base64');
}

interface FrameComparison {
	ratio: number;
	meanAbs: number;
	content: number;
	png?: string;
}

/** Compare mediabunny-decoded export frames with preview captures at the same times. */
async function compareDecodedFrames(
	page: Page,
	blobUrl: string,
	times: number[],
	keepPngAt?: number
): Promise<Record<string, FrameComparison>> {
	return page.evaluate(
		async ({ blobUrl: url, times: list, keepPngAt: keepAt, pixelDelta }) => {
			const blob = await (await fetch(url)).blob();
			const verifyUrl = '/src/lib/render/export/verify.ts';
			const verify = (await import(verifyUrl)) as typeof import('../../src/lib/render/export/verify.ts');
			const win = window as unknown as {
				__eduStudio: {
					renderAt: (t: number) => void;
					capture: () => HTMLCanvasElement | null;
				};
			};
			const size = { w: 320, h: 180 };
			const downscale = (source: CanvasImageSource): ImageData => {
				const canvas = document.createElement('canvas');
				canvas.width = size.w;
				canvas.height = size.h;
				const ctx = canvas.getContext('2d')!;
				ctx.drawImage(source, 0, 0, size.w, size.h);
				return ctx.getImageData(0, 0, size.w, size.h);
			};
			const compare = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
				let different = 0;
				let content = 0;
				let sum = 0;
				const total = size.w * size.h;
				for (let i = 0; i < a.length; i += 4) {
					const dr = Math.abs(a[i]! - b[i]!);
					const dg = Math.abs(a[i + 1]! - b[i + 1]!);
					const db = Math.abs(a[i + 2]! - b[i + 2]!);
					sum += dr + dg + db;
					if (dr + dg + db > pixelDelta) different++;
					if (Math.abs(b[i]! - 15) + Math.abs(b[i + 1]! - 23) + Math.abs(b[i + 2]! - 42) > 30) {
						content++;
					}
				}
				return {
					ratio: different / total,
					meanAbs: sum / (total * 3),
					content: content / total
				};
			};
			const frames: Record<string, { ratio: number; meanAbs: number; content: number; png?: string }> = {};
			for (const time of list) {
				win.__eduStudio.renderAt(time);
				const previewCanvas = win.__eduStudio.capture();
				if (!previewCanvas) throw new Error('Preview capture unavailable');
				const png = await verify.decodeExportFrame(blob, time);
				if (!png) throw new Error(`No decoded frame at ${time}`);
				const bitmap = await createImageBitmap(await (await fetch(png)).blob());
				const stats = compare(downscale(previewCanvas).data, downscale(bitmap).data);
				bitmap.close();
				frames[String(time)] = {
					...stats,
					...(keepAt !== undefined && Math.abs(time - keepAt) < 1e-6 ? { png } : {})
				};
			}
			return frames;
		},
		{ blobUrl, times, keepPngAt, pixelDelta: PIXEL_DELTA }
	);
}

/** Compare an ffmpeg-decoded frame (PNG bytes) with the preview capture at the same time. */
async function compareExternalFrame(
	page: Page,
	png: Buffer,
	time: number
): Promise<{ ratio: number; meanAbs: number }> {
	return page.evaluate(
		async ({ base64, t, pixelDelta }) => {
			const binary = atob(base64);
			const bytes = new Uint8Array(binary.length);
			for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
			const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
			const win = window as unknown as {
				__eduStudio: {
					renderAt: (t: number) => void;
					capture: () => HTMLCanvasElement | null;
				};
			};
			win.__eduStudio.renderAt(t);
			const previewCanvas = win.__eduStudio.capture();
			if (!previewCanvas) throw new Error('Preview capture unavailable');
			const size = { w: 320, h: 180 };
			const downscale = (source: CanvasImageSource): ImageData => {
				const canvas = document.createElement('canvas');
				canvas.width = size.w;
				canvas.height = size.h;
				const ctx = canvas.getContext('2d')!;
				ctx.drawImage(source, 0, 0, size.w, size.h);
				return ctx.getImageData(0, 0, size.w, size.h);
			};
			const a = downscale(previewCanvas).data;
			const b = downscale(bitmap).data;
			bitmap.close();
			let different = 0;
			let sum = 0;
			const total = size.w * size.h;
			for (let i = 0; i < a.length; i += 4) {
				const dr = Math.abs(a[i]! - b[i]!);
				const dg = Math.abs(a[i + 1]! - b[i + 1]!);
				const db = Math.abs(a[i + 2]! - b[i + 2]!);
				sum += dr + dg + db;
				if (dr + dg + db > pixelDelta) different++;
			}
			return { ratio: different / total, meanAbs: sum / (total * 3) };
		},
		{ base64: png.toString('base64'), t: time, pixelDelta: PIXEL_DELTA }
	);
}

function hasFfmpeg(): boolean {
	return (
		spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0 &&
		spawnSync('ffprobe', ['-version'], { encoding: 'utf8' }).status === 0
	);
}

interface ProbeInfo {
	codec: string;
	width: number;
	height: number;
	frames: number;
	duration: number;
	fps: number;
	format: string;
}

/** Independent check with ffprobe (only when ffmpeg/ffprobe are on PATH). */
function probeWithFfmpeg(path: string): ProbeInfo | null {
	const probe = spawnSync(
		'ffprobe',
		[
			'-v',
			'error',
			'-select_streams',
			'v:0',
			'-count_frames',
			'-show_entries',
			'stream=codec_name,width,height,nb_read_frames,avg_frame_rate:format=duration,format_name',
			'-of',
			'json',
			path
		],
		{ encoding: 'utf8' }
	);
	if (probe.status !== 0) throw new Error(`ffprobe failed: ${probe.stderr}`);
	const parsed = JSON.parse(probe.stdout) as {
		streams?: Array<{
			codec_name?: string;
			width?: number;
			height?: number;
			nb_read_frames?: string;
			avg_frame_rate?: string;
		}>;
		format?: { duration?: string; format_name?: string };
	};
	const stream = parsed.streams?.[0];
	if (!stream) throw new Error('ffprobe found no video stream');
	const [num, den] = (stream.avg_frame_rate ?? '0/1').split('/').map(Number);
	return {
		codec: stream.codec_name ?? '',
		width: stream.width ?? 0,
		height: stream.height ?? 0,
		frames: Number(stream.nb_read_frames ?? 0),
		duration: Number(parsed.format?.duration ?? 0),
		fps: den ? (num ?? 0) / den : 0,
		format: parsed.format?.format_name ?? ''
	};
}

/** Full independent decode with ffmpeg; returns the decoded frame count. */
function decodeWithFfmpeg(path: string): number {
	const run = spawnSync('ffmpeg', ['-hide_banner', '-i', path, '-map', '0:v:0', '-f', 'null', '-'], {
		encoding: 'utf8'
	});
	if (run.status !== 0) throw new Error(`ffmpeg decode failed: ${run.stderr}`);
	if (/\b(?:Error|Invalid data)\b/i.test(run.stderr)) {
		throw new Error(`ffmpeg reported errors: ${run.stderr}`);
	}
	let frames = 0;
	for (const match of run.stderr.matchAll(/frame=\s*(\d+)/g)) {
		frames = Math.max(frames, Number(match[1]));
	}
	return frames;
}

/** Extract one decoded frame as PNG bytes with ffmpeg. */
function extractWithFfmpeg(path: string, time: number): Buffer {
	const run = spawnSync(
		'ffmpeg',
		['-v', 'error', '-i', path, '-ss', String(time), '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'],
		{ maxBuffer: 16 * 1024 * 1024 }
	);
	if (run.status !== 0 || !run.stdout || run.stdout.length === 0) {
		throw new Error(`ffmpeg frame extract failed: ${String(run.stderr)}`);
	}
	return run.stdout;
}

test.describe('deterministic video export (Phase 10)', () => {
	test('exports a 1080p30 H.264 MP4 and decoded frames match the preview', async ({ page }, testInfo) => {
		test.setTimeout(180_000);
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await loadScene(page, 3);
		await openDialog(page);
		const preflightText = await page.locator('[data-testid="export-preflight"]').textContent();
		expect(preflightText).toContain('1,920×1,080');
		expect(preflightText).toContain('30 fps');
		expect(preflightText).toContain('90 frames');

		const startedAt = Date.now();
		page.on('console', (message) => {
			if (message.type() === 'error' || message.type() === 'warning') {
				console.log(`[browser ${message.type()}]`, message.text());
			}
		});
		await page.getByRole('button', { name: 'Start export' }).click();
		await expect(page.locator('[data-testid="export-status"]')).toContainText('Export complete', {
			timeout: 150_000
		});
		const wallMs = Date.now() - startedAt;
		const statusText = (await page.locator('[data-testid="export-status"]').textContent()) ?? '';
		expect(statusText).toContain('90 frames');
		expect(statusText).toContain('3.00 s');
		expect(statusText).toContain('avc');

		const link = page.locator('[data-testid="export-download"]');
		await expect(link).toHaveAttribute('download', 'scene.mp4');
		const href = await link.getAttribute('href');
		expect(href).toBeTruthy();

		const verification = await page.evaluate(async (blobUrl) => {
			const blob = await (await fetch(blobUrl)).blob();
			const verifyUrl = '/src/lib/render/export/verify.ts';
			const verify = (await import(verifyUrl)) as typeof import('../../src/lib/render/export/verify.ts');
			const info = await verify.decodeExport(blob);
			return { info, bytes: blob.size, mime: blob.type };
		}, href!);
		const frames = await compareDecodedFrames(page, href!, [0.5, 1.0, 2.0]);

		expect(verification.mime).toBe('video/mp4');
		expect(verification.info.codec).toBe('avc');
		expect(verification.info.width).toBe(1920);
		expect(verification.info.height).toBe(1080);
		expect(verification.info.frames).toBe(90);
		expect(Math.abs(verification.info.duration - 3)).toBeLessThan(0.06);
		expect(verification.bytes).toBeGreaterThan(10_000);
		for (const time of ['0.5', '1', '2']) {
			const frame = frames[time]!;
			expect(frame.content, `decoded frame at ${time} has scene content`).toBeGreaterThan(0.01);
			expect(frame.ratio, `decoded frame at ${time} matches preview`).toBeLessThan(MAX_DIFF_RATIO);
			expect(frame.meanAbs, `decoded frame at ${time} mean absolute difference`).toBeLessThan(MAX_MEAN_ABS);
		}

		// Independent check with ffmpeg/ffprobe when they are on PATH.
		if (hasFfmpeg()) {
			const dir = mkdtempSync(join(tmpdir(), 'edu-export-'));
			try {
				const file = join(dir, 'scene.mp4');
				writeFileSync(file, await readBlob(page, href!));
				const probe = probeWithFfmpeg(file)!;
				expect(probe.codec).toBe('h264');
				expect(probe.width).toBe(1920);
				expect(probe.height).toBe(1080);
				expect(probe.frames).toBe(90);
				expect(probe.fps).toBeCloseTo(30, 3);
				expect(Math.abs(probe.duration - probe.frames / probe.fps)).toBeLessThanOrEqual(1 / probe.fps + 0.01);
				expect(probe.format).toContain('mp4');
				expect(decodeWithFfmpeg(file)).toBe(90);
				const extracted = extractWithFfmpeg(file, 2.0);
				const external = await compareExternalFrame(page, extracted, 2.0);
				expect(external.ratio, 'ffmpeg-decoded frame at 2.0 s matches preview').toBeLessThan(MAX_DIFF_RATIO);
				expect(external.meanAbs).toBeLessThan(MAX_MEAN_ABS);
				console.log(
					`ffmpeg check: codec ${probe.codec}, ${probe.width}x${probe.height}, ${probe.frames} frames, ${probe.duration} s; frame@2.0 ratio ${external.ratio.toFixed(4)}, meanAbs ${external.meanAbs.toFixed(2)}`
				);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		} else {
			testInfo.annotations.push({ type: 'ffmpeg', description: 'ffmpeg/ffprobe not found; external decode skipped' });
		}

		// eslint-disable-next-line no-console
		console.log(
			`export 1080p30 3s: wall ${wallMs} ms, ${verification.bytes} bytes, diff ${JSON.stringify(frames)}`
		);
		expect(wallMs).toBeLessThan(15_000);
		expect(errors).toEqual([]);
	});

	test('exports the Persian scene (3D text, inline math, moving vector, reveal) and matches preview frames', async ({
		page
	}, testInfo) => {
		test.setTimeout(240_000);
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);
		await page.locator('input[type="file"]').setInputFiles({
			name: 'export-fa-3s.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(persianExportScene()), 'utf8')
		});
		// Persian content and UI (RTL), like the studio gallery test.
		await page.selectOption('select', 'fa');
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { contentLocale: string; items: Array<{ key: string }> } };
				};
				const state = win.__eduStudio?.getState();
				const keys = state?.items.map((item) => item.key) ?? [];
				return state?.contentLocale === 'fa' && keys.includes('title') && keys.includes('inline') && keys.includes('word3d');
			},
			undefined,
			{ timeout: 30_000 }
		);
		await page.getByRole('button', { name: 'Export video' }).click();
		await expect(page.locator('[data-testid="export-preflight"]')).toContainText('1,920×1,080', {
			timeout: 30_000
		});
		await expect(page.locator('[data-testid="export-preflight"]')).toContainText('90 frames');
		await page.getByRole('button', { name: 'Start export' }).click();
		await expect(page.locator('[data-testid="export-status"]')).toContainText('90 frames', { timeout: 200_000 });

		const link = page.locator('[data-testid="export-download"]');
		await expect(link).toHaveAttribute('download', 'scene.mp4');
		const href = (await link.getAttribute('href'))!;
		const verification = await page.evaluate(async (blobUrl) => {
			const blob = await (await fetch(blobUrl)).blob();
			const verifyUrl = '/src/lib/render/export/verify.ts';
			const verify = (await import(verifyUrl)) as typeof import('../../src/lib/render/export/verify.ts');
			return { info: await verify.decodeExport(blob), bytes: blob.size, mime: blob.type };
		}, href);
		const frames = await compareDecodedFrames(page, href, [0.5, 1.0, 2.0], 1.0);

		expect(verification.mime).toBe('video/mp4');
		expect(verification.info.codec).toBe('avc');
		expect(verification.info.width).toBe(1920);
		expect(verification.info.height).toBe(1080);
		expect(verification.info.frames).toBe(90);
		expect(Math.abs(verification.info.duration - 3)).toBeLessThan(0.06);
		expect(verification.bytes).toBeGreaterThan(10_000);
		for (const time of ['0.5', '1', '2']) {
			const frame = frames[time]!;
			expect(frame.content, `Persian frame at ${time} has scene content`).toBeGreaterThan(0.01);
			expect(frame.ratio, `Persian frame at ${time} matches preview`).toBeLessThan(MAX_DIFF_RATIO);
			expect(frame.meanAbs, `Persian frame at ${time} mean absolute difference`).toBeLessThan(MAX_MEAN_ABS);
		}

		// The visual golden for the Persian scene is stored from the export (decoded frame at t = 1.0).
		const pngDataUrl = frames['1']!.png;
		expect(pngDataUrl).toBeTruthy();
		const goldenPng = pngDataUrl!.split(',')[1] ?? '';
		const golden = await compareGolden(page, 'export-fa-t1.0', goldenPng, {
			channelThreshold: 32,
			maxRatio: 0.06
		});
		expect(golden.ok, JSON.stringify(golden)).toBe(true);

		if (hasFfmpeg()) {
			const dir = mkdtempSync(join(tmpdir(), 'edu-export-fa-'));
			try {
				const file = join(dir, 'scene-fa.mp4');
				writeFileSync(file, await readBlob(page, href));
				const probe = probeWithFfmpeg(file)!;
				expect(probe.codec).toBe('h264');
				expect(probe.width).toBe(1920);
				expect(probe.height).toBe(1080);
				expect(probe.frames).toBe(90);
				expect(Math.abs(probe.duration - probe.frames / probe.fps)).toBeLessThanOrEqual(1 / probe.fps + 0.01);
				expect(decodeWithFfmpeg(file)).toBe(90);
				const stats = Object.fromEntries(
					Object.entries(frames).map(([time, frame]) => [
						time,
						{ ratio: frame.ratio, meanAbs: frame.meanAbs, content: frame.content }
					])
				);
				console.log(
					`ffmpeg Persian check: codec ${probe.codec}, ${probe.frames} frames, ${probe.duration} s; diff ${JSON.stringify(stats)}`
				);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		} else {
			testInfo.annotations.push({ type: 'ffmpeg', description: 'ffmpeg/ffprobe not found; external decode skipped' });
		}
		expect(errors).toEqual([]);
	});

	test('works at the 60 fps preset and shows the unsupported-encoder error', async ({ page }) => {
		test.setTimeout(180_000);
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await loadScene(page, 1);
		await openDialog(page);
		await page.getByLabel('Preset').selectOption('smooth');
		await expect(page.locator('[data-testid="export-preflight"]')).toContainText('60 fps', {
			timeout: 30_000
		});
		await expect(page.locator('[data-testid="export-preflight"]')).toContainText('60 frames');
		await page.getByRole('button', { name: 'Start export' }).click();
		await expect(page.locator('[data-testid="export-status"]')).toContainText('Export complete', {
			timeout: 150_000
		});
		const statusText = (await page.locator('[data-testid="export-status"]').textContent()) ?? '';
		expect(statusText).toContain('60 frames');
		const href = await page.locator('[data-testid="export-download"]').getAttribute('href');
		const decoded = await page.evaluate(async (blobUrl) => {
			const blob = await (await fetch(blobUrl)).blob();
			const verifyUrl = '/src/lib/render/export/verify.ts';
			const verify = (await import(verifyUrl)) as typeof import('../../src/lib/render/export/verify.ts');
			return verify.decodeExport(blob);
		}, href!);
		expect(decoded.frames).toBe(60);
		expect(decoded.width).toBe(1920);
		expect(decoded.height).toBe(1080);
		expect(Math.abs(decoded.duration - 1)).toBeLessThan(0.06);
		await page.getByRole('button', { name: 'Close' }).click();

		// Unsupported config: no WebCodecs video encoder in this browser.
		await page.evaluate(() => {
			(window as unknown as { VideoEncoder?: unknown }).VideoEncoder = undefined;
		});
		await page.getByRole('button', { name: 'Export video' }).click();
		await expect(page.locator('[data-testid="export-preflight"]')).toContainText(
			'This browser does not support this export mode.',
			{ timeout: 30_000 }
		);
		await expect(page.locator('[data-testid="export-preflight"]')).toContainText('60 fps');
		await expect(page.getByRole('button', { name: 'Start export' })).toBeDisabled();
		await page.getByRole('button', { name: 'Close' }).click();
		expect(errors).toEqual([]);
	});

	test('falls back to VP9 WebM when AVC is not supported', async ({ page }, testInfo) => {
		test.setTimeout(180_000);
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		// Simulate a browser without an H.264 encoder before any app script runs.
		await page.addInitScript(() => {
			const original = VideoEncoder.isConfigSupported.bind(VideoEncoder);
			VideoEncoder.isConfigSupported = async (config: VideoEncoderConfig) => {
				if (typeof config.codec === 'string' && config.codec.startsWith('avc')) {
					return { supported: false, config };
				}
				return original(config);
			};
		});
		await loadScene(page, 1);
		await openDialog(page);
		await page.getByRole('button', { name: 'Start export' }).click();
		await expect(page.locator('[data-testid="export-status"]')).toContainText('Export complete', {
			timeout: 150_000
		});
		const statusText = (await page.locator('[data-testid="export-status"]').textContent()) ?? '';
		expect(statusText).toContain('vp9');
		const link = page.locator('[data-testid="export-download"]');
		await expect(link).toHaveAttribute('download', 'scene.webm');
		const href = (await link.getAttribute('href'))!;
		const verification = await page.evaluate(async (blobUrl) => {
			const blob = await (await fetch(blobUrl)).blob();
			const verifyUrl = '/src/lib/render/export/verify.ts';
			const verify = (await import(verifyUrl)) as typeof import('../../src/lib/render/export/verify.ts');
			return { info: await verify.decodeExport(blob), bytes: blob.size, mime: blob.type };
		}, href);
		expect(verification.mime).toBe('video/webm');
		expect(verification.info.codec).toBe('vp9');
		expect(verification.info.width).toBe(1920);
		expect(verification.info.height).toBe(1080);
		expect(verification.info.frames).toBe(30);
		expect(Math.abs(verification.info.duration - 1)).toBeLessThan(0.06);
		expect(verification.bytes).toBeGreaterThan(5_000);

		if (hasFfmpeg()) {
			const dir = mkdtempSync(join(tmpdir(), 'edu-export-webm-'));
			try {
				const file = join(dir, 'scene.webm');
				writeFileSync(file, await readBlob(page, href));
				const probe = probeWithFfmpeg(file)!;
				expect(probe.codec).toBe('vp9');
				expect(probe.width).toBe(1920);
				expect(probe.height).toBe(1080);
				expect(probe.frames).toBe(30);
				expect(probe.format).toContain('webm');
				expect(decodeWithFfmpeg(file)).toBe(30);
				console.log(`ffmpeg WebM check: codec ${probe.codec}, ${probe.frames} frames, ${probe.duration} s`);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		} else {
			testInfo.annotations.push({ type: 'ffmpeg', description: 'ffmpeg/ffprobe not found; external decode skipped' });
		}
		expect(errors).toEqual([]);
	});

	test('blocks export with a localized error when text has missing glyphs', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);
		const scene = exportScene(1);
		const nodes = (scene.nodes ?? []).map((node) =>
			node.id === 'title'
				? {
						...node,
						props: {
							...node.props,
							text: { localized: { en: { text: '漢字' }, fa: { text: '漢字' } } }
						}
					}
				: node
		);
		await page.locator('input[type="file"]').setInputFiles({
			name: 'export-missing-glyph.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify({ ...scene, nodes }), 'utf8')
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as { __eduStudio?: { getState: () => { items: unknown[] } | null } };
				return win.__eduStudio?.getState()?.items.length === 7;
			},
			undefined,
			{ timeout: 30_000 }
		);
		await page.getByRole('button', { name: 'Export video' }).click();
		const error = page.locator('[data-testid="export-preflight"] [data-code="EXPORT_MISSING_GLYPHS"]');
		await expect(error).toContainText('Export blocked:', { timeout: 30_000 });
		await expect(error).toContainText('character(s) have no glyph in the loaded fonts.');
		await expect(page.locator('[data-testid="export-preflight"]')).not.toContainText('Ready to export.');
		await expect(page.getByRole('button', { name: 'Start export' })).toBeDisabled();
		await page.getByRole('button', { name: 'Close' }).click();
		expect(errors).toEqual([]);
	});

	test('cancel at 40 % leaves no output and restores the preview', async ({ page }) => {
		test.setTimeout(180_000);
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await loadScene(page, 3);
		await openDialog(page);
		await page.getByRole('button', { name: 'Start export' }).click();
		await page.waitForFunction(
			() => {
				const text = document.querySelector('[data-testid="export-progress"]')?.textContent ?? '';
				const match = /\((\d+)%\)/.exec(text);
				return match !== null && Number(match[1]) >= 40;
			},
			undefined,
			{ timeout: 30_000 }
		);
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect(page.locator('[data-testid="export-status"]')).toContainText('Export cancelled.', {
			timeout: 30_000
		});
		await expect(page.locator('[data-testid="export-download"]')).toHaveCount(0);
		await expect(page.locator('[data-testid="export-progress"]')).toHaveCount(0);
		await page.getByRole('button', { name: 'Close' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		const preview = await page.evaluate(() => {
			const win = window as unknown as {
				__eduStudio: {
					renderAt: (t: number) => void;
					capture: () => HTMLCanvasElement | null;
					getState: () => { time: number; stats: { items: number } };
				};
			};
			win.__eduStudio.renderAt(1);
			const canvas = win.__eduStudio.capture();
			const state = win.__eduStudio.getState();
			return {
				width: canvas?.width ?? 0,
				height: canvas?.height ?? 0,
				items: state.stats.items
			};
		});
		expect(preview.items).toBe(7);
		expect(preview.width).toBeGreaterThan(200);
		expect(preview.height).toBeGreaterThan(100);
		expect(errors).toEqual([]);
	});

	test('writes a PNG sequence ZIP and supports the MediaRecorder fallback', async ({ page }) => {
		test.setTimeout(180_000);
		await loadScene(page, 1);
		await openDialog(page);
		await page.getByLabel('Format').selectOption('png');
		await expect(page.locator('[data-testid="export-preflight"]')).toContainText('Ready to export.', {
			timeout: 30_000
		});
		await page.getByRole('button', { name: 'Start export' }).click();
		await expect(page.locator('[data-testid="export-status"]')).toContainText('PNG frames', {
			timeout: 150_000
		});
		const zipLink = page.locator('[data-testid="export-download"]');
		await expect(zipLink).toHaveAttribute('download', 'scene.zip');
		const zipInfo = await page.evaluate(async (blobUrl) => {
			const blob = await (await fetch(blobUrl)).blob();
			const bytes = new Uint8Array(await blob.arrayBuffer());
			const text = new TextDecoder('latin1').decode(bytes);
			return {
				size: blob.size,
				type: blob.type,
				name1: text.includes('frame-00001.png'),
				name30: text.includes('frame-00030.png')
			};
		}, (await zipLink.getAttribute('href'))!);
		expect(zipInfo.type).toBe('application/zip');
		expect(zipInfo.size).toBeGreaterThan(1000);
		expect(zipInfo.name1).toBe(true);
		expect(zipInfo.name30).toBe(true);

		// MediaRecorder fallback records in real time from the export canvas.
		await page.getByRole('button', { name: 'Close' }).click();
		await openDialog(page);
		await page.getByLabel('Format').selectOption('recorder');
		await expect(page.locator('[data-testid="export-preflight"]')).toContainText('Ready to export.', {
			timeout: 30_000
		});
		await page.getByRole('button', { name: 'Start export' }).click();
		await expect(page.locator('[data-testid="export-status"]')).toContainText('Export complete', {
			timeout: 150_000
		});
		const recorderLink = page.locator('[data-testid="export-download"]');
		const recorderInfo = await page.evaluate(async (blobUrl) => {
			const blob = await (await fetch(blobUrl)).blob();
			return { size: blob.size, type: blob.type };
		}, (await recorderLink.getAttribute('href'))!);
		expect(recorderInfo.type).toMatch(/^video\//);
		expect(recorderInfo.size).toBeGreaterThan(500);
	});
});
