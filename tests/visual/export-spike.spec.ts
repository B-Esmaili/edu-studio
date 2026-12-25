// EXPORT-001 pre-spike verification: encode with WebCodecs + mediabunny and
// decode the output back with mediabunny (frame count + duration) in the same
// browser. Needs WebCodecs (Edge/Chromium). No ffmpeg on this machine.

import { expect, test } from '@playwright/test';

test('export pre-spike encodes and independently decodes all matrix cases', async ({ page }) => {
	test.setTimeout(180_000);
	await page.goto('/spike-export?width=640&height=360&seconds=1&fps=30');
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Encode test matrix' }).click();
	await page.waitForFunction(
		() => {
			const status = document.querySelector('[data-testid="status"]')?.textContent ?? '';
			return status.includes('Done:') || status.includes('Error:');
		},
		undefined,
		{ timeout: 150_000 }
	);

	const status = await page.locator('[data-testid="status"]').textContent();
	expect(status).toContain('Done: 4/4 encodes succeeded');

	const rows = await page.locator('table tbody tr').allTextContents();
	expect(rows).toHaveLength(4);
	for (const row of rows) {
		expect(row).toContain('ok:');
		expect(row).toContain('decoded');
	}
	// MP4 H.264 case: 30 encoded and 30 decoded frames at 1.0 s.
	expect(rows[0]).toContain('30 encoded, 30 decoded, 1.00 s');
	// 60 fps case: 60 encoded and 60 decoded frames.
	expect(rows[1]).toContain('60 encoded, 60 decoded');
	// Fallback WebM VP9 case also round-trips.
	expect(rows[3]).toContain('webm');
	expect(rows[3]).toContain('decoded');
});
