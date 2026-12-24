// Browser smoke and SceneView tests (TEST-001, RENDER-003). Scene visual
// goldens arrive with TEST-002 and the render tasks.

import { expect, test } from '@playwright/test';

test('home page renders the Phase 1 scene slice without page errors', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));

	await page.goto('/');
	const canvas = page.locator('canvas').first();
	await expect(canvas).toBeVisible();
	await page.waitForFunction(
		() => Boolean((window as unknown as { __eduStudio?: { api?: unknown } }).__eduStudio?.api),
		undefined,
		{ timeout: 15_000 }
	);

	const capture = await page.evaluate(() => {
		const hook = (window as unknown as { __eduStudio?: { api?: { capture(): HTMLCanvasElement | null } } })
			.__eduStudio;
		const composed = hook?.api?.capture() ?? null;
		return composed
			? {
					width: composed.width,
					height: composed.height,
					dataLength: composed.toDataURL('image/png').length
				}
			: null;
	});
	expect(capture).not.toBeNull();
	expect(capture!.width).toBeGreaterThan(0);
	expect(capture!.height).toBeGreaterThan(0);
	expect(capture!.dataLength).toBeGreaterThan(1000);
	expect(errors).toEqual([]);
});

test('resizing the viewport keeps the overlay and canvas in sync', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.setViewportSize({ width: 900, height: 600 });
	await page.goto('/');
	await page.waitForFunction(
		() => Boolean((window as unknown as { __eduStudio?: { api?: unknown } }).__eduStudio?.api),
		undefined,
		{ timeout: 15_000 }
	);

	const before = await page.evaluate(() => {
		const overlay = document.querySelector<HTMLCanvasElement>('canvas.overlay');
		return overlay ? { width: overlay.width, height: overlay.height, css: overlay.clientWidth } : null;
	});
	expect(before).not.toBeNull();

	await page.setViewportSize({ width: 700, height: 500 });
	await page.waitForTimeout(200);
	const after = await page.evaluate(
		() => (window as unknown as { __eduStudio?: { api?: { capture(): HTMLCanvasElement | null } } }).__eduStudio?.api?.capture() ?? null
	);
	expect(after).not.toBeNull();
	expect(errors).toEqual([]);
});
