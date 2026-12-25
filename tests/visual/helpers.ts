// Browser helpers for visual tests: scene capture and PNG decode in the page.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Page } from '@playwright/test';
import { diffPixels, type PixelImage } from '../helpers/pixelDiff.ts';

export const GOLDEN_DIR = join(process.cwd(), 'tests', 'visual', '__goldens__');

export async function waitForStudio(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(
		() => {
			const win = window as unknown as { __eduStudio?: { getState: () => unknown } };
			return win.__eduStudio !== undefined && win.__eduStudio.getState() !== null;
		},
		undefined,
		{ timeout: 45_000 }
	);
}

/** Capture the composed scene (WebGL + overlay) as a base64 PNG. */
export async function captureScene(page: Page, time?: number): Promise<string> {
	return page.evaluate((t) => {
		const win = window as unknown as {
			__eduStudio: {
				renderAt: (time: number) => void;
				capture: () => HTMLCanvasElement | null;
				getState: () => { time: number };
			};
		};
		if (t !== undefined) win.__eduStudio.renderAt(t);
		const state = win.__eduStudio.getState();
		if (t === undefined) win.__eduStudio.renderAt(state.time);
		const canvas = win.__eduStudio.capture();
		if (!canvas) throw new Error('Scene capture is not available.');
		return canvas.toDataURL('image/png').split(',')[1] ?? '';
	}, time);
}

/** Capture the overlay text layer only as a base64 PNG. */
export async function captureOverlay(page: Page, time?: number): Promise<string> {
	return page.evaluate((t) => {
		const win = window as unknown as {
			__eduStudio: { renderAt: (time: number) => void; getState: () => { time: number } };
		};
		if (t !== undefined) win.__eduStudio.renderAt(t);
		else win.__eduStudio.renderAt(win.__eduStudio.getState().time);
		const overlay = document.querySelector('canvas.overlay') as HTMLCanvasElement | null;
		if (!overlay) throw new Error('Overlay canvas is not present.');
		return overlay.toDataURL('image/png').split(',')[1] ?? '';
	}, time);
}

/** Decode a PNG (base64) into RGBA pixels inside the browser page. */
export async function decodePng(page: Page, pngBase64: string): Promise<PixelImage> {
	const result = await page.evaluate(async (base64) => {
		const binary = atob(base64);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
		const blob = new Blob([bytes], { type: 'image/png' });
		const bitmap = await createImageBitmap(blob);
		const canvas = document.createElement('canvas');
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas2D is not available.');
		ctx.drawImage(bitmap, 0, 0);
		const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
		return { width: canvas.width, height: canvas.height, data: Array.from(data) };
	}, pngBase64);
	return { width: result.width, height: result.height, data: new Uint8Array(result.data) };
}

export interface GoldenCompareResult {
	name: string;
	ok: boolean;
	differingPixels: number;
	ratio: number;
	maxDelta: number;
	updated: boolean;
}

/**
 * Compare a captured PNG with a stored golden PNG. Set UPDATE_GOLDENS=1 to
 * write or replace the golden (intentional visual change review).
 */
export async function compareGolden(
	page: Page,
	name: string,
	pngBase64: string,
	options: { channelThreshold?: number; maxRatio?: number } = {}
): Promise<GoldenCompareResult> {
	const path = join(GOLDEN_DIR, `${name}.png`);
	const actual = await decodePng(page, pngBase64);
	if (!existsSync(path) || process.env.UPDATE_GOLDENS === '1') {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, Buffer.from(pngBase64, 'base64'));
		return { name, ok: true, differingPixels: 0, ratio: 0, maxDelta: 0, updated: true };
	}
	const baseline = await decodePng(page, readFileSync(path).toString('base64'));
	const diff = diffPixels(baseline, actual, options);
	return {
		name,
		ok: diff.ok,
		differingPixels: diff.differingPixels,
		ratio: diff.ratio,
		maxDelta: diff.maxDelta,
		updated: false
	};
}
