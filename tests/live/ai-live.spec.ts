// Real-provider AI live run (P3 exit criterion: the app builds a scene through
// tools in EN and FA, renders a preview with the real renderer, and repairs one
// injected error). See docs/development/ai-live-run.md.
//
// These tests call a real model through /api/ai/chat, so they are skipped when
// AI_API_KEY is not set. They drive the real studio UI in headless Edge.

import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { waitForStudio } from '../visual/helpers.ts';
import { injectBadPatch } from '../helpers/liveInject.ts';

const HAS_KEY = (process.env.AI_API_KEY ?? '').trim().length > 0;
const TURN_TIMEOUT = 280_000;

const EN_PROMPT =
	'Build a scene from scratch: add a blue sphere named ball, an arrow named pointer from the origin (0, 0, 0) to (2, 1, 0), a text label "a" near the arrow tip, and animate the arrow tip (props.to) from (2, 1, 0) to (3, 1, 0) over 2 seconds. Then render a preview at time 1 second and stop. If a patch is rejected, read the diagnostics and fix the patch.';

const FA_PROMPT =
	'از ابتدا یک صحنه بساز: یک کره آبی به نام ball، یک بردار به نام pointer از مبدأ (0, 0, 0) تا (2, 1, 0)، یک برچسب متنی «a» نزدیک نوک بردار، و نوک بردار (props.to) را در ۲ ثانیه از (2, 1, 0) به (3, 1, 0) حرکت بده. سپس در زمان ۱ ثانیه پیش‌نمایش بگیر و تمام کن. اگر وصله‌ای رد شد، پیام‌های تشخیص را بخوان و آن را درست کن.';

interface SavedDoc {
	revision?: number;
	nodes?: Array<{ type: string; props?: Record<string, unknown> }>;
	animations?: unknown[];
}

function blankDocument(locale: 'en' | 'fa'): Record<string, unknown> {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: '11111111-2222-4333-8444-555555555555',
		revision: 1,
		defaultLocale: locale,
		meta: { title: 'AI live run' },
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [],
		simulations: [],
		animations: [],
		interactions: [],
		assets: []
	};
}

async function loadBlankDocument(page: Page, locale: 'en' | 'fa'): Promise<void> {
	await page.locator('input[type="file"]').setInputFiles({
		name: 'blank.eduscene.json',
		mimeType: 'application/json',
		buffer: Buffer.from(JSON.stringify(blankDocument(locale)), 'utf8')
	});
	await page.waitForFunction(() => {
		const win = window as unknown as {
			__eduStudio?: { getState: () => { items: unknown[] } | null };
		};
		return win.__eduStudio?.getState()?.items.length === 0;
	});
}

async function sendTurn(page: Page, prompt: string): Promise<void> {
	const panel = page.locator('.ai-panel');
	const before = Number((await panel.getAttribute('data-turns')) ?? '0');
	await panel.locator('textarea').fill(prompt);
	await panel.locator('button[type="submit"]').click();
	await page.waitForFunction(
		(previous) => {
			const el = document.querySelector('.ai-panel');
			if (el === null) return false;
			const turns = Number(el.getAttribute('data-turns') ?? '0');
			return el.getAttribute('data-busy') === 'false' && turns >= previous + 1;
		},
		before,
		{ timeout: TURN_TIMEOUT }
	);
	const alert = panel.locator('[role="alert"]');
	if ((await alert.count()) > 0) {
		throw new Error(`AI turn failed: ${(await alert.first().innerText()).trim()}`);
	}
}

async function savedDocument(page: Page): Promise<SavedDoc> {
	const wait = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Save JSON' }).click();
	const download = await wait;
	const path = await download.path();
	if (!path) throw new Error('The saved file is not available.');
	return JSON.parse(await readFile(path, 'utf8')) as SavedDoc;
}

function expectBuiltScene(doc: SavedDoc, label: string): void {
	const types = (doc.nodes ?? []).map((node) => node.type);
	expect(types.filter((type) => type === 'primitive.sphere').length, `${label}: sphere`).toBeGreaterThanOrEqual(1);
	expect(types.filter((type) => type === 'primitive.arrow').length, `${label}: arrow`).toBeGreaterThanOrEqual(1);
	expect(types.filter((type) => type === 'core.text').length, `${label}: text label`).toBeGreaterThanOrEqual(1);
	expect((doc.animations ?? []).length, `${label}: animation`).toBeGreaterThanOrEqual(1);
}

async function expectPreview(page: Page): Promise<void> {
	const image = page.locator('.ai-panel img');
	await expect(image).toBeVisible();
	const src = await image.getAttribute('src');
	expect(src?.startsWith('data:image/png;base64,')).toBe(true);
	expect((src ?? '').length).toBeGreaterThan(2000);
}

test.describe('AI live run (real provider)', () => {
	test.skip(
		!HAS_KEY,
		'Set AI_API_KEY to run the live provider tests (see docs/development/ai-live-run.md).'
	);

	test('EN: builds a scene through tools and renders a preview', async ({ page }) => {
		test.setTimeout(TURN_TIMEOUT + 60_000);
		await waitForStudio(page);
		await loadBlankDocument(page, 'en');
		await sendTurn(page, EN_PROMPT);
		await expectPreview(page);
		const doc = await savedDocument(page);
		expectBuiltScene(doc, 'EN');
		await expect(page.locator('.panel ul.issues li.error')).toHaveCount(0);
	});

	test('FA: builds a scene and renders a preview with content locale fa', async ({ page }) => {
		test.setTimeout(TURN_TIMEOUT + 60_000);
		await waitForStudio(page);
		await page.locator('.language-switch select').selectOption('fa');
		await loadBlankDocument(page, 'fa');
		await sendTurn(page, FA_PROMPT);
		await expectPreview(page);
		const doc = await savedDocument(page);
		expectBuiltScene(doc, 'FA');
		await expect(page.locator('.language-switch select')).toHaveValue('fa');
		await expect(page.locator('.panel ul.issues li.error')).toHaveCount(0);
	});

	test('EN: repairs one injected bad patch and still renders the preview', async ({ page }) => {
		test.setTimeout(TURN_TIMEOUT + 60_000);
		await waitForStudio(page);
		await loadBlankDocument(page, 'en');

		let armed = true;
		let injected = false;
		await page.route('**/api/ai/chat', async (route) => {
			const response = await route.fetch();
			if (!armed) {
				await route.fulfill({ response });
				return;
			}
			const body = await response.text();
			const contentType = response.headers()['content-type'] ?? '';
			const result = injectBadPatch(body, contentType);
			if (!result.injected || !response.ok()) {
				await route.fulfill({ response, body });
				return;
			}
			armed = false;
			injected = true;
			await route.fulfill({
				status: 200,
				headers: { 'content-type': contentType || 'text/event-stream; charset=utf-8' },
				body: result.body
			});
		});

		await sendTurn(page, EN_PROMPT);
		expect(injected, 'the model did not call apply_patch in the first response').toBe(true);
		const panel = page.locator('.ai-panel');
		await expect(panel.locator('.log li[data-tool="apply_patch"][data-ok="false"]').first()).toBeVisible();
		await expect(panel.locator('.log li[data-tool="apply_patch"][data-ok="true"]').first()).toBeVisible();
		await expectPreview(page);
		const doc = await savedDocument(page);
		expectBuiltScene(doc, 'repair');
		await expect(page.locator('.panel ul.issues li.error')).toHaveCount(0);
	});
});
