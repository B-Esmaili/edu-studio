// Golden pixel tests (TEST-002). The home preview renders the Phase 1 scene
// slice; the composed WebGL + overlay view must match the committed baseline.
// Update baselines with `bunx playwright test --update-snapshots`.
// Frame-level goldens and the pure pixel diff live in tests/support.

import { expect, test } from '@playwright/test';

test('golden: home scene matches its pixel baseline (TEST-002)', async ({ page }) => {
	await page.setViewportSize({ width: 1400, height: 900 });
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));

	await page.goto('/');
	await page.waitForFunction(
		() => Boolean((window as unknown as { __eduStudio?: { api?: unknown } }).__eduStudio?.api),
		undefined,
		{ timeout: 15_000 }
	);
	// Render the t = 0 frame synchronously so the capture is deterministic.
	await page.evaluate(() => {
		(window as unknown as { __eduStudio?: { api?: { renderAt(t: number): unknown } } }).__eduStudio?.api?.renderAt(0);
	});
	await page.waitForTimeout(100);

	await expect(page.locator('.scene-view')).toHaveScreenshot('phase1-slice.png', {
		maxDiffPixelRatio: 0.01
	});
	expect(errors).toEqual([]);
});
