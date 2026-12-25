// Browser tests for the debug shell (STUDIO-001), runtime UI language switch
// (I18N-002) and project save/load (STUDIO-005).

import { expect, test } from '@playwright/test';

async function waitForScene(page: import('@playwright/test').Page) {
	await page.goto('/');
	await page.waitForFunction(
		() => Boolean((window as unknown as { __eduStudio?: { api?: unknown } }).__eduStudio?.api),
		undefined,
		{ timeout: 15_000 }
	);
}

test('debug shell shows the tree and switches the UI language at runtime', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await waitForScene(page);

	const tree = page.locator('.tree');
	await expect(tree).toContainText('scene');
	await expect(tree).toContainText('sphere-a');
	await expect(tree).toContainText('title-fa');
	await expect(page.locator('.ok')).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

	const buttons = page.locator('.language-switch button');
	await buttons.nth(1).click();
	await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
	await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
	await expect(page.locator('h1')).toContainText('ادو استودیو');
	await expect(page.locator('.tree')).toContainText('scene');

	await buttons.nth(0).click();
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
	await expect(page.locator('h1')).toContainText('Edu Studio');
	expect(errors).toEqual([]);
});

test('debug shell scrubs, plays, loads a file and saves/loads in the browser', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await waitForScene(page);

	const scrub = page.locator('input.scrub');
	await expect(scrub).toBeDisabled();

	await page
		.locator('input[type=file]')
		.setInputFiles('tests/fixtures/scenes/golden-lines.eduscene.json');
	await expect(page.locator('.tree')).toContainText('face');
	await expect(page.locator('.status')).toBeVisible();
	await expect(scrub).toBeEnabled();
	await expect(scrub).toHaveAttribute('max', '3');

	await scrub.evaluate((element) => {
		const input = element as HTMLInputElement;
		input.value = '1.5';
		input.dispatchEvent(new Event('input', { bubbles: true }));
	});
	await expect(page.locator('output.time')).toContainText('1.50');

	const play = page.locator('.play-button');
	await play.click();
	await expect(play).toContainText('Pause');
	await page.waitForTimeout(200);
	await play.click();
	await expect(play).toContainText('Play');

	const actions = page.locator('.actions button');
	await actions.nth(2).click();
	await expect(page.locator('.status')).toContainText('saved in this browser');
	await actions.nth(3).click();
	await expect(page.locator('.status')).toContainText('loaded from this browser');
	await expect(page.locator('.tree')).toContainText('face');

	await actions.nth(0).click();
	await expect(page.locator('.status')).toContainText('file saved');
	expect(errors).toEqual([]);
});

test('assistant panel runs tool turns, updates the scene and shows the preview', async ({
	page
}) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	let turn = 0;
	await page.route('**/api/ai/chat', async (route) => {
		turn += 1;
		const request = route.request().postDataJSON() as {
			messages: { role: string; content?: string }[];
		};
		if (turn === 1) {
			await route.fulfill({ json: { toolCalls: [{ name: 'read_scene', arguments: {} }] } });
			return;
		}
		if (turn === 2) {
			const lastTool = [...request.messages]
				.reverse()
				.find((message) => message.role === 'tool');
			const scene = JSON.parse(lastTool?.content ?? '{}') as { revision?: number };
			await route.fulfill({
				json: {
					toolCalls: [
						{
							name: 'apply_patch',
							arguments: {
								baseRevision: scene.revision ?? 0,
								ops: [
									{
										op: 'addNode',
										node: {
											id: 'ai-sphere',
											type: 'primitive.sphere',
											props: { radius: 0.4 },
											material: { color: '#34d399', unlit: true }
										}
									}
								]
							}
						}
					]
				}
			});
			return;
		}
		if (turn === 3) {
			await route.fulfill({
				json: { toolCalls: [{ name: 'render_preview', arguments: { time: 0 } }] }
			});
			return;
		}
		await route.fulfill({ json: { text: 'Added the green sphere.' } });
	});

	await waitForScene(page);
	await expect(page.locator('.ai-run')).toBeDisabled();
	await page.locator('.ai-prompt').fill('Add a sphere');
	await expect(page.locator('.ai-run')).toBeEnabled();
	await page.locator('.ai-run').click();

	await expect(page.locator('.tree')).toContainText('ai-sphere');
	await expect(page.locator('.ai-reply')).toContainText('Added the green sphere.');
	const preview = page.locator('.ai-preview');
	await expect(preview).toBeVisible();
	await expect(preview).toHaveAttribute('src', /^data:image\/jpeg/);
	await expect(page.locator('.ai-log')).toContainText('render_preview');
	await expect(page.locator('.ai-status')).toContainText('The assistant finished.');
	expect(errors).toEqual([]);
});

test('assistant panel shows the localized message when no provider is configured', async ({
	page
}) => {
	await page.route('**/api/ai/chat', (route) =>
		route.fulfill({ status: 503, json: { error: 'AI_PROVIDER_NOT_CONFIGURED' } })
	);
	await waitForScene(page);
	await page.locator('.ai-prompt').fill('Add a sphere');
	await page.locator('.ai-run').click();
	await expect(page.locator('.ai-status')).toContainText('No AI provider is configured');
});
