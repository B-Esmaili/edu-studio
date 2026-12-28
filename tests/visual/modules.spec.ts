// SDK-003 browser smoke render gate: every built-in module example loads into
// the studio, shows no issues and produces a non-empty captured frame.

import { expect, test } from '@playwright/test';
import { BUILTIN_MODULES } from '../../src/lib/modules/index.ts';

const EXAMPLES = BUILTIN_MODULES.flatMap((module) =>
	(module.examples ?? []).map((example) => ({
		key: `${module.manifest.id}.${example.id}`,
		document: example.document
	}))
);

for (const example of EXAMPLES) {
	test(`module example ${example.key} loads and renders`, async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto('/');
		await page.waitForFunction(
			() => Boolean((window as unknown as { __eduStudio?: { api?: unknown } }).__eduStudio?.api),
			undefined,
			{ timeout: 20_000 }
		);

		await page.locator('input[type=file]').setInputFiles({
			name: `${example.key}.eduscene.json`,
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(example.document))
		});

		const firstNodeId = example.document.nodes[0]?.id ?? '';
		await expect(page.locator('.tree')).toContainText(firstNodeId);
		await expect(page.locator('.ok')).toBeVisible();

		const capture = await page.evaluate(() => {
			const hook = (
				window as unknown as {
					__eduStudio?: { api?: { capture(): HTMLCanvasElement | null } };
				}
			).__eduStudio;
			const composed = hook?.api?.capture() ?? null;
			return composed ? composed.toDataURL('image/png').length : 0;
		});
		expect(capture).toBeGreaterThan(1000);
		expect(errors).toEqual([]);
	});
}
