// Browser integration and visual tests (TEST-002, P1-P3 exit criteria).
// Renders the demo scene in Threlte + overlay in English and Persian, checks
// playback/scrub determinism, save/load round trip and language switching.

import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentRatio, diffPixels } from '../helpers/pixelDiff.ts';
import { createSlopeFieldDocument } from '../../src/lib/modules/math/example.ts';
import { createPendulumDocument } from '../../src/lib/modules/physics/example.ts';
import { createDemoDocument, createOscillatorDemoDocument } from '../../src/lib/modules/core/index.ts';
import {
	captureOverlay,
	captureScene,
	compareGolden,
	decodePng,
	waitForStudio
} from './helpers.ts';

interface StudioState {
	time: number;
	items: Array<{
		key: string;
		space: string;
		world: number[];
		opacity: number;
		visible: boolean;
		text?: { text: string; lang: string; dir: string };
	}>;
	camera: { position: number[]; target: number[] };
	contentLocale: string;
	stats: { items: number; glyphs: number };
}

async function getState(page: import('@playwright/test').Page, time?: number): Promise<StudioState> {
	return page.evaluate((t) => {
		const win = window as unknown as {
			__eduStudio: {
				renderAt: (time: number) => void;
				getState: () => StudioState;
			};
		};
		if (t !== undefined) win.__eduStudio.renderAt(t);
		return win.__eduStudio.getState();
	}, time);
}

test.describe('studio scene rendering', () => {
	test('renders the demo scene with native 3D, overlay text and Persian', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);

		const state = await getState(page, 1.6);
		expect(state.stats.items).toBe(7);
		expect(state.contentLocale).toBe('en');
		const title = state.items.find((item) => item.key === 'title')!;
		expect(title.text?.text).toBe('Vectors on the plane');
		expect(title.space).toBe('screen');
		const arrow = state.items.find((item) => item.key === 'vec-a')!;
		expect(arrow.space).toBe('world');

		// The captured frame has real drawn content (3D objects and overlay text).
		const png = await captureScene(page, 1.6);
		const image = await decodePng(page, png);
		expect(image.width).toBeGreaterThan(600);
		expect(contentRatio(image)).toBeGreaterThan(0.01);

		const overlayPng = await captureOverlay(page, 1.6);
		const overlay = await decodePng(page, overlayPng);
		expect(contentRatio(overlay, [0, 0, 0])).toBeGreaterThan(0.001);

		const golden = await compareGolden(page, 'studio-en-t1.6', png);
		expect(golden.ok, JSON.stringify(golden)).toBe(true);
		expect(errors).toEqual([]);
	});

	test('switches content language to Persian and UI language to RTL without reload', async ({
		page
	}) => {
		await waitForStudio(page);
		const before = await captureScene(page, 1.6);

		await page.selectOption('select', 'fa');
		await page.waitForFunction(() => {
			const win = window as unknown as { __eduStudio?: { getState: () => StudioState } };
			return win.__eduStudio?.getState().contentLocale === 'fa';
		});
		const fa = await getState(page, 1.6);
		const title = fa.items.find((item) => item.key === 'title')!;
		expect(title.text?.text).toBe('بردارها روی صفحه');
		expect(title.text?.dir).toBe('rtl');
		const caption = fa.items.find((item) => item.key === 'caption')!;
		expect(caption.text?.text).toContain('سال ۱۴۰۵');
		const faPng = await captureScene(page, 1.6);
		expect(faPng).not.toBe(before);
		const golden = await compareGolden(page, 'studio-fa-t1.6', faPng);
		expect(golden.ok, JSON.stringify(golden)).toBe(true);

		// UI language switch: html lang/dir update at runtime.
		await page.getByRole('button', { name: 'فارسی' }).click();
		await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
		await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('ادو استودیو');
		// The scene itself is not mirrored: content language unchanged.
		expect((await getState(page)).contentLocale).toBe('fa');

		await page.getByRole('button', { name: 'English' }).click();
		await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
		expect((await getState(page)).contentLocale).toBe('fa');
	});

	test('seek and step give the same frame (determinism)', async ({ page }) => {
		await waitForStudio(page);
		const a = await getState(page, 1.25);
		const b = await getState(page, 2.6);
		const c = await getState(page, 1.25);
		expect(c.items.map((i) => i.world)).toEqual(a.items.map((i) => i.world));
		expect(b.time).toBe(2.6);

		// Scrub with the range input to 1.25 s and compare the captured pixels.
		const direct = await captureScene(page, 1.25);
		await page.locator('input[type="range"]').evaluate((element) => {
			const input = element as HTMLInputElement;
			input.value = '1.25';
			input.dispatchEvent(new Event('input', { bubbles: true }));
		});
		await page.waitForFunction(() => {
			const win = window as unknown as { __eduStudio?: { getState: () => { time: number } } };
			return Math.abs((win.__eduStudio?.getState().time ?? -1) - 1.25) < 0.02;
		});
		const scrubbed = await captureScene(page);
		const diff = diffPixels(await decodePng(page, direct), await decodePng(page, scrubbed));
		expect(diff.ok, JSON.stringify(diff)).toBe(true);
		expect(direct.length).toBeGreaterThan(0);
	});

	test('saves and reloads the scene with identical frames', async ({ page }) => {
		await waitForStudio(page);
		const original = await getState(page, 1.5);

		const downloadPromise = page.waitForEvent('download');
		await page.getByRole('button', { name: 'Save JSON' }).click();
		const download = await downloadPromise;
		const path = await download.path();
		expect(path).toBeTruthy();
		const fs = await import('node:fs/promises');
		const text = await fs.readFile(path!, 'utf8');
		expect(JSON.parse(text).format).toBe('edu-scene');

		// Restart and scrub to another time, then load the saved file back.
		await page.getByRole('button', { name: 'Restart' }).click();
		await page.locator('input[type="file"]').setInputFiles({
			name: 'scene.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(text, 'utf8')
		});
		await page.waitForTimeout(300);
		const reloaded = await getState(page, 1.5);
		expect(reloaded.items.map((item) => item.key)).toEqual(original.items.map((item) => item.key));
		expect(reloaded.items.map((item) => item.world)).toEqual(original.items.map((item) => item.world));
		expect(reloaded.items.map((item) => item.opacity)).toEqual(original.items.map((item) => item.opacity));
	});

	test('AI panel reports a clear error when the provider is not configured', async ({ page }) => {
		await waitForStudio(page);
		await page.getByPlaceholder('Describe the scene you want…').fill('Draw a sphere');
		await page.getByRole('button', { name: 'Send' }).click();
		await expect(page.getByRole('alert')).toContainText('AI provider is not configured');
	});

	test('AI provider is wired to the tool loop with a mocked proxy (en + fa)', async ({ page }) => {
		await page.route('**/api/ai/chat', async (route) => {
			const body = JSON.parse(route.request().postData() ?? '{}') as {
				messages: Array<{ role: string; content?: string }>;
			};
			const toolCount = body.messages.filter((message) => message.role === 'tool').length;
			const reply = (payload: Record<string, unknown>) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(payload)
				});
			if (toolCount === 0) {
				await reply({
					choices: [
						{
							finish_reason: 'tool_calls',
							message: {
								content: null,
								tool_calls: [
									{ id: 'c1', type: 'function', function: { name: 'validate_scene', arguments: '{}' } },
									{
										id: 'c2',
										type: 'function',
										function: { name: 'render_preview', arguments: '{"time":1}' }
									}
								]
							}
						}
					]
				});
				return;
			}
			const toolMessages = body.messages.filter((message) => message.role === 'tool');
			const preview = toolMessages.find((message) => message.content?.includes('"image"'));
			const parsedPreview = preview ? JSON.parse(preview.content ?? '{}') : null;
			const text =
				parsedPreview?.ok === true && parsedPreview.image?.ref?.startsWith('data:image/png;base64,')
					? 'Scene is valid and the preview was rendered.'
					: 'Preview was not rendered.';
			await reply({ choices: [{ finish_reason: 'stop', message: { content: text } }] });
		});

		await waitForStudio(page);
		await page.getByPlaceholder('Describe the scene you want…').fill('Draw a sphere');
		await page.getByRole('button', { name: 'Send' }).click();
		await expect(page.locator('.ai-panel .status')).toHaveText(
			'Scene is valid and the preview was rendered.',
			{ timeout: 30_000 }
		);
		const preview = page.locator('.ai-panel img');
		await expect(preview).toBeVisible();
		expect(await preview.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
	});

	test('AI builds an interactive oscillator scene with parameters and interactions end to end', async ({
		page
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const fixture = JSON.parse(
			readFileSync(
				join(process.cwd(), 'src', 'lib', 'ai', 'evals', 'fixtures', 'en-oscillator-interactive.json'),
				'utf8'
			)
		) as {
			prompt: string;
			script: Array<
				Array<
					| { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> }
					| { type: 'text'; delta: string }
					| { type: 'done'; stopReason: string }
				>
			>;
		};
		const firstTurn = fixture.script[0] ?? [];
		const finalText = (fixture.script[1] ?? [])
			.filter((event): event is { type: 'text'; delta: string } => event.type === 'text')
			.map((event) => event.delta)
			.join('');
		expect(finalText.length).toBeGreaterThan(0);

		// Replay the eval fixture script through the real browser tool loop and preview proxy.
		await page.route('**/api/ai/chat', async (route) => {
			const body = JSON.parse(route.request().postData() ?? '{}') as {
				messages: Array<{ role: string; content?: string }>;
			};
			const toolCount = body.messages.filter((message) => message.role === 'tool').length;
			const reply = (payload: Record<string, unknown>) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(payload)
				});
			if (toolCount === 0) {
				const calls = firstTurn.filter(
					(event): event is { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> } =>
						event.type === 'toolCall'
				);
				await reply({
					choices: [
						{
							finish_reason: 'tool_calls',
							message: {
								content: null,
								tool_calls: calls.map((call) => ({
									id: call.id,
									type: 'function',
									function: { name: call.name, arguments: JSON.stringify(call.arguments) }
								}))
							}
						}
					]
				});
				return;
			}
			await reply({ choices: [{ finish_reason: 'stop', message: { content: finalText } }] });
		});

		await waitForStudio(page);
		// The fixture patches a blank revision-1 scene, like the eval runner's base document.
		const base = createDemoDocument();
		await page.locator('input[type="file"]').setInputFiles({
			name: 'blank.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(
				JSON.stringify({
					...base,
					revision: 1,
					defaultLocale: 'en',
					settings: { ...base.settings, contentLocale: 'en' },
					parameters: [],
					nodes: [],
					simulations: [],
					animations: [],
					interactions: [],
					assets: []
				}),
				'utf8'
			)
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: unknown[] } };
				};
				return win.__eduStudio?.getState().items.length === 0;
			},
			undefined,
			{ timeout: 15_000 }
		);

		await page.getByPlaceholder('Describe the scene you want…').fill(fixture.prompt);
		await page.getByRole('button', { name: 'Send' }).click();
		await expect(page.locator('.ai-panel .status')).toHaveText(finalText, { timeout: 30_000 });
		await expect(page.locator('.ai-panel .log [data-tool="apply_patch"]')).toHaveAttribute(
			'data-ok',
			'true'
		);
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return keys.includes('ball') && keys.includes('spring') && keys.includes('caption') && !keys.includes('cube');
			},
			undefined,
			{ timeout: 15_000 }
		);
		await expect(page.getByText('No diagnostics.')).toBeVisible();

		// The new parameters and interactions drive the DOM controls panel.
		await expect(page.getByRole('heading', { name: 'Controls' })).toBeVisible();
		await expect(page.locator('#control-start')).toHaveValue('1');
		await expect(page.locator('#control-damping')).not.toBeChecked();
		const panel = page.locator('aside');
		await expect(panel.getByRole('button', { name: 'Reset simulation', exact: true })).toBeVisible();
		await expect(page.locator('#pointer-hint')).toHaveText(
			'Drag the highlighted object on the canvas.'
		);

		// The core.oscillator simulation moves the ball; t = 0 and t = 1 differ.
		const ballX = (items: StudioState['items']) => items.find((item) => item.key === 'ball')!.world[12];
		expect(ballX((await getState(page, 0)).items)).toBeCloseTo(1, 4);
		expect(ballX((await getState(page, 1)).items)).toBeCloseTo(Math.cos(2), 1);

		// Slider override and canvas drag both change the shared Start position parameter.
		await page.locator('#control-start').evaluate((element) => {
			const input = element as HTMLInputElement;
			input.value = '0';
			input.dispatchEvent(new Event('input', { bubbles: true }));
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { renderAt: (time: number) => void; getState: () => { items: Array<{ key: string; world: number[] }> } };
				};
				win.__eduStudio?.renderAt(0);
				const ball = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ball !== undefined && Math.abs(ball.world[12]) < 0.01;
			},
			undefined,
			{ timeout: 5_000 }
		);
		const canvas = page.locator('.scene-view canvas').first();
		const box2d = await canvas.boundingBox();
		expect(box2d).not.toBeNull();
		const cx = box2d!.x + box2d!.width / 2;
		const cy = box2d!.y + box2d!.height / 2;
		await page.mouse.move(cx, cy);
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string; highlight?: number }> } };
				};
				const ball = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ball !== undefined && (ball.highlight ?? 0) >= 1;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await expect(page.locator('#pointer-hint')).toHaveText('Drag to change Start position');
		await page.mouse.down();
		await page.mouse.move(cx + 14, cy, { steps: 4 });
		await page.mouse.move(cx + 28, cy, { steps: 4 });
		await page.mouse.up();
		await expect(page.locator('#control-start')).not.toHaveValue('0');
		const dragged = await getState(page, 0);
		expect(ballX(dragged.items)).toBeGreaterThan(0.2);
		expect(errors).toEqual([]);
	});

	test('renders a composed geometry scene (bevel extrude, helix tube, parametric surface, repeat grid, curve draw)', async ({
		page
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);

		const scene = {
			format: 'edu-scene',
			irVersion: 1,
			id: '3c2d9b5e-6f4a-4c1e-9b10-1f2e3d4c5b6a',
			revision: 1,
			defaultLocale: 'en',
			meta: { title: { localized: { en: { text: 'Composed geometry' }, fa: { text: 'هندسه ترکیبی' } } } },
			modules: [{ id: 'core', range: '^1.0.0' }],
			settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
			parameters: [],
			definitions: {},
			simulations: [],
			timelineGroups: [],
			interactions: [],
			assets: [],
			nodes: [
				{
					id: 'camera',
					type: 'core.camera',
					props: { position: [0, 1.4, 8.6], target: [0, 0, 0], fov: 40, active: true }
				},
				{
					id: 'gear',
					type: 'core.mesh',
					props: {
						geometry: {
							kind: 'extrude',
							of: { kind: 'ring', params: { innerRadius: 0.42, outerRadius: 0.85, segments: 36 } },
							depth: 0.42,
							bevel: 0.06
						}
					},
					transform: { position: [-2.25, 0, 0], rotation: [0.35, 0.55, 0] },
					material: { color: '#60a5fa', unlit: false, roughness: 0.4 }
				},
				{
					id: 'spring',
					type: 'core.mesh',
					props: {
						geometry: {
							kind: 'tube',
							params: {
								curve: { kind: 'helix', radius: 0.55, pitch: 0.5, turns: 3, axis: 'y' },
								radius: 0.07,
								radialSegments: 10
							}
						}
					},
					transform: { position: [-0.35, -0.85, 0.1], rotation: [0, 0, 0.3] },
					material: { color: '#f87171', unlit: false, roughness: 0.45 }
				},
				{
					id: 'wave',
					type: 'core.mesh',
					props: {
						geometry: {
							kind: 'parametricSurface',
							params: {
								position: { $expr: 'vec(u, 0.24 * sin(u * 5), v)' },
								uRange: [-1, 1],
								vRange: [-0.9, 0.9],
								segments: [28, 10]
							}
						}
					},
					transform: { position: [0.75, -0.35, 0.35], rotation: [0.35, 0.2, 0] },
					material: { color: '#34d399', unlit: false, roughness: 0.5 }
				},
				{
					id: 'loop',
					type: 'core.mesh',
					props: {
						geometry: {
							kind: 'curve',
							params: {
								curve: {
									kind: 'arc',
									center: [0, 0, 0],
									radius: 0.85,
									startAngle: 0,
									endAngle: Math.PI * 1.5
								},
								as: 'line'
							}
						}
					},
					transform: { position: [1.9, 1.05, -0.6], rotation: [0.2, -0.4, 0] },
					material: { color: '#fbbf24', line: { width: 4 } }
				},
				{
					id: 'row',
					type: 'core.repeat',
					props: {
						geometry: { kind: 'box', params: { size: [0.3, 0.3, 0.3] } },
						count: 6,
						layout: 'grid',
						columns: 3,
						step: [0.48, 0, 0.48],
						transform: { position: [0, 0, 0], rotation: [0, 0.5, 0] }
					},
					transform: { position: [1.75, -0.9, -0.55], rotation: [0.25, 0.35, 0] },
					material: { color: '#c084fc', unlit: false, roughness: 0.4 }
				}
			],
			animations: [
				{
					id: 'loop-draw',
					target: 'loop',
					kind: 'draw',
					start: 0,
					duration: 1,
					ease: { name: 'easeInOutCubic' }
				}
			]
		};

		await page.locator('input[type="file"]').setInputFiles({
			name: 'composed.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(scene), 'utf8')
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return keys.includes('gear') && keys.includes('row') && !keys.includes('ball');
			},
			undefined,
			{ timeout: 15_000 }
		);
		const state = await getState(page, 1.2);
		expect(state.items.map((item) => item.key).sort()).toEqual(['gear', 'loop', 'row', 'spring', 'wave']);
		expect(state.items.every((item) => item.visible)).toBe(true);

		const png = await captureScene(page, 1.2);
		const image = await decodePng(page, png);
		expect(contentRatio(image)).toBeGreaterThan(0.02);
		const golden = await compareGolden(page, 'composed-t1.2', png);
		expect(golden.ok, JSON.stringify(golden)).toBe(true);
		expect(errors).toEqual([]);
	});

	test('renders the Phase 6 Persian gallery (math, label, caption, callout, measure, legend, reveal)', async ({
		page
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);

		const fa = (text: string) => ({ localized: { en: { text }, fa: { text } } });
		const scene = {
			format: 'edu-scene',
			irVersion: 1,
			id: '4d3eac6f-7a5b-4d2f-8c21-2f3e4d5c6b7a',
			revision: 1,
			defaultLocale: 'fa',
			meta: { title: { localized: { en: { text: 'Phase 6 gallery' }, fa: { text: 'گالری مرحله ۶' } } } },
			modules: [{ id: 'core', range: '^1.0.0' }],
			settings: { width: 1280, height: 720, fps: 30, background: '#0f172a', digits: 'native', contentLocale: 'fa' },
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
						text: fa('Phase 6'),
						typography: { size: 34, weight: 600 },
						box: { anchor: [0.06, 0.08], anchorX: 'start' }
					},
					material: { color: '#f8fafc' }
				},
				{
					id: 'ball',
					type: 'primitive.box',
					props: { size: [1.2, 1.2, 1.2] },
					transform: { position: [0, 0.3, 0], rotation: [0.2, 0.5, 0] },
					material: { color: '#60a5fa', unlit: false, roughness: 0.4 }
				},
				{
					id: 'label',
					type: 'core.label',
					props: { text: fa('مکعب'), target: 'ball', offset: [100, -78], leader: true, typography: { size: 22, weight: 600 } },
					material: { color: '#facc15' }
				},
				{
					id: 'eq',
					type: 'core.math',
					space: 'screen',
					props: { tex: 'x^2 + \\frac{a}{b} = \\sqrt{c}', box: { anchor: [0.5, 0.18] }, typography: { size: 34, lang: 'fa' } },
					material: { color: '#e2e8f0' }
				},
				{
					id: 'eq3d',
					type: 'core.math',
					props: { tex: 'E = mc^2', typography: { size: 0.34, lang: 'fa' } },
					transform: { position: [-2.7, -1.5, 0] },
					material: { color: '#34d399' }
				},
				{
					id: 'cap',
					type: 'core.caption',
					props: { text: fa('معادله و شکل با جهت درست نمایش داده می‌شوند'), typography: { size: 22 } },
					material: { color: '#cbd5e1' }
				},
				{
					id: 'note',
					type: 'core.callout',
					props: { text: fa('مکعب آبی'), target: 'ball', anchor: [0.8, 0.3], padding: 14, typography: { size: 20 } },
					material: { color: '#f472b6' }
				},
				{
					id: 'm',
					type: 'core.measure',
					props: { from: [-1.4, -1.9], to: [1.4, -1.9], value: 2.8, unit: 'cm', decimals: 1, offset: 0.28 },
					transform: { position: [0, 0, 0] },
					material: { color: '#94a3b8' }
				},
				{
					id: 'leg',
					type: 'core.legend',
					props: {
						items: [
							{ label: fa('طول'), color: '#60a5fa' },
							{ label: fa('مساحت'), color: '#34d399' }
						],
						anchor: [0.94, 0.18]
					},
					material: { color: '#e2e8f0' }
				}
			],
			animations: [
				{ id: 'cap-reveal', target: 'cap', kind: 'reveal', unit: 'word', start: 0, duration: 2 }
			]
		};

		await page.locator('input[type="file"]').setInputFiles({
			name: 'phase6-gallery.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(scene), 'utf8')
		});
		await page.selectOption('select', 'fa');
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return keys.includes('eq') && keys.includes('eq3d') && keys.includes('label') && keys.includes('leg/row-0');
			},
			undefined,
			{ timeout: 15_000 }
		);
		const state = await getState(page, 1.2);
		const keys = state.items.map((item) => item.key);
		expect(keys).toEqual(
			expect.arrayContaining([
				'ball',
				'eq',
				'eq3d',
				'label',
				'cap/text',
				'note',
				'm/line',
				'm/value',
				'leg/row-0',
				'leg/row-1'
			])
		);
		expect(state.contentLocale).toBe('fa');

		const png = await captureScene(page, 1.2);
		const image = await decodePng(page, png);
		expect(contentRatio(image)).toBeGreaterThan(0.02);
		const overlayPng = await captureOverlay(page, 1.2);
		const overlay = await decodePng(page, overlayPng);
		expect(contentRatio(overlay, [0, 0, 0])).toBeGreaterThan(0.005);
		const golden = await compareGolden(page, 'phase6-fa-t1.2', png);
		expect(golden.ok, JSON.stringify(golden)).toBe(true);
		expect(errors).toEqual([]);
	});

	test('renders the slope-field example in English and Persian', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);

		const example = createSlopeFieldDocument();
		const enScene = {
			...example,
			defaultLocale: 'en',
			settings: { ...example.settings, contentLocale: 'en' }
		};
		await page.locator('input[type="file"]').setInputFiles({
			name: 'slope-field-en.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(enScene), 'utf8')
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return (
					keys.includes('field/arrow-8-8') &&
					keys.includes('field/point') &&
					keys.includes('axes/axis-x') &&
					keys.includes('caption/text') &&
					!keys.includes('ball')
				);
			},
			undefined,
			{ timeout: 15_000 }
		);

		const start = await getState(page, 0);
		expect(start.contentLocale).toBe('en');
		const arrows = start.items.filter((item) => item.key.startsWith('field/arrow-'));
		// 11 x 11 cells minus the zero vector at the origin.
		expect(arrows).toHaveLength(120);
		expect(arrows.every((item) => item.visible)).toBe(true);
		const caption = start.items.find((item) => item.key === 'caption/text')!;
		expect(caption.text?.text).toContain('RK4 solution');
		expect(caption.text?.dir).toBe('ltr');
		const pointAt = (time: number, items: StudioState['items']) =>
			items.find((item) => item.key === 'field/point')!.world;
		const pointStart = pointAt(0, start.items);
		expect(pointStart[12]).toBeCloseTo(2, 4);
		expect(pointStart[13]).toBeCloseTo(0, 4);
		const atOne = await getState(page, 1);
		const pointLater = pointAt(1, atOne.items);
		expect(pointLater[12]).toBeCloseTo(2 * Math.cos(1), 4);
		expect(pointLater[13]).toBeCloseTo(2 * Math.sin(1), 4);

		const pngEn0 = await captureScene(page, 0);
		const pngEn1 = await captureScene(page, 1);
		const imageEn = await decodePng(page, pngEn1);
		expect(contentRatio(imageEn)).toBeGreaterThan(0.01);
		const moved = diffPixels(await decodePng(page, pngEn0), imageEn);
		expect(moved.differingPixels).toBeGreaterThan(0);
		const goldenEn = await compareGolden(page, 'slope-field-en-t1', pngEn1);
		expect(goldenEn.ok, JSON.stringify(goldenEn)).toBe(true);

		const faScene = {
			...example,
			defaultLocale: 'fa',
			settings: { ...example.settings, contentLocale: 'fa', digits: 'native' }
		};
		await page.locator('input[type="file"]').setInputFiles({
			name: 'slope-field-fa.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(faScene), 'utf8')
		});
		await page.selectOption('select', 'fa');
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => {
							contentLocale: string;
							items: Array<{ key: string; text?: { text: string } }>;
						};
					};
				};
				const state = win.__eduStudio?.getState();
				const caption = state?.items.find((item) => item.key === 'caption/text');
				return (
					state?.contentLocale === 'fa' &&
					(caption?.text?.text.includes('رانگ') ?? false)
				);
			},
			undefined,
			{ timeout: 15_000 }
		);
		const fa = await getState(page, 1);
		const faCaption = fa.items.find((item) => item.key === 'caption/text')!;
		expect(faCaption.text?.dir).toBe('rtl');
		expect(faCaption.text?.text).toContain('نقطه');
		const faPoint = pointAt(1, fa.items);
		expect(faPoint[12]).toBeCloseTo(2 * Math.cos(1), 4);
		expect(faPoint[13]).toBeCloseTo(2 * Math.sin(1), 4);
		const pngFa = await captureScene(page, 1);
		const imageFa = await decodePng(page, pngFa);
		expect(contentRatio(imageFa)).toBeGreaterThan(0.01);
		const goldenFa = await compareGolden(page, 'slope-field-fa-t1', pngFa);
		expect(goldenFa.ok, JSON.stringify(goldenFa)).toBe(true);
		expect(errors).toEqual([]);
	});

	test('controls panel, visibility button and pointer drag drive session parameters', async ({
		page
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);

		const base = createDemoDocument();
		const scene = {
			...base,
			defaultLocale: 'en',
			settings: { ...base.settings, contentLocale: 'en' },
			parameters: [
				{
					id: 'h',
					type: 'number',
					label: { localized: { en: { text: 'Height' }, fa: { text: 'ارتفاع' } } },
					default: 1,
					min: 0,
					max: 4,
					step: 0.5
				}
			],
			nodes: [
				{
					id: 'ball',
					type: 'primitive.sphere',
					props: { radius: 0.4 },
					transform: { position: { $expr: 'vec(0, parameter.h, 0)' } },
					material: { color: '#60a5fa' }
				},
				{
					id: 'box',
					type: 'primitive.box',
					props: { size: [0.5, 0.5, 0.5] },
					transform: { position: [2, 0, 0] },
					material: { color: '#f472b6' }
				}
			],
			simulations: [],
			animations: [],
			interactions: [
				{
					id: 'height',
					control: 'slider',
					parameter: 'h',
					label: { localized: { en: { text: 'Ball height' }, fa: { text: 'بلندی توپ' } } }
				},
				{
					id: 'hide-box',
					control: 'button',
					label: { localized: { en: { text: 'Hide box' }, fa: { text: 'پنهان کردن جعبه' } } },
					actions: [{ action: 'toggleVisibility', node: 'box' }]
				},
				{
					id: 'drag-ball',
					control: 'drag',
					target: 'ball',
					parameter: 'h',
					plane: 'xy'
				},
				{ id: 'hover-ball', control: 'hover', target: 'ball' }
			]
		};

		await page.locator('input[type="file"]').setInputFiles({
			name: 'phase9-controls.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(scene), 'utf8')
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return keys.includes('ball') && keys.includes('box') && !keys.includes('title');
			},
			undefined,
			{ timeout: 15_000 }
		);

		// INTERACT-002: controls panel is built from parameters and interactions.
		await expect(page.getByRole('heading', { name: 'Controls' })).toBeVisible();
		const slider = page.locator('#control-h');
		await expect(slider).toHaveValue('1');
		await slider.evaluate((element) => {
			const input = element as HTMLInputElement;
			input.value = '3';
			input.dispatchEvent(new Event('input', { bubbles: true }));
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string; world: number[] }> } };
				};
				const ball = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ball ? Math.abs(ball.world[13] - 3) < 0.01 : false;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await expect(page.locator('output[for="control-h"]')).toHaveText('3');

		// Button action: toggleVisibility hides and shows the box in the frame.
		const hideButton = page.getByRole('button', { name: 'Hide box' });
		await hideButton.click();
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => { items: Array<{ key: string; visible: boolean }> };
					};
				};
				const box = win.__eduStudio?.getState().items.find((item) => item.key === 'box');
				return box !== undefined && box.visible === false;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await hideButton.click();
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => { items: Array<{ key: string; visible: boolean }> };
					};
				};
				const box = win.__eduStudio?.getState().items.find((item) => item.key === 'box');
				return box !== undefined && box.visible === true;
			},
			undefined,
			{ timeout: 5_000 }
		);

		// INTERACT-003: raycast pick and drag plane update the same session parameter.
		await slider.evaluate((element) => {
			const input = element as HTMLInputElement;
			input.value = '0';
			input.dispatchEvent(new Event('input', { bubbles: true }));
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string; world: number[] }> } };
				};
				const ball = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ball ? Math.abs(ball.world[13]) < 0.01 : false;
			},
			undefined,
			{ timeout: 5_000 }
		);
		const canvas = page.locator('.scene-view canvas').first();
		const box2d = await canvas.boundingBox();
		expect(box2d).not.toBeNull();
		const cx = box2d!.x + box2d!.width / 2;
		const cy = box2d!.y + box2d!.height / 2;
		await page.mouse.move(cx, cy);
		// INTERACT-003: hover on a target with a hover interaction highlights it.
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => { items: Array<{ key: string; highlight?: number }> };
					};
				};
				const ready = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ready !== undefined && (ready.highlight ?? 0) >= 1;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await page.mouse.down();
		await page.mouse.move(cx + 14, cy, { steps: 4 });
		await page.mouse.move(cx + 28, cy, { steps: 4 });
		await page.mouse.up();
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string; world: number[] }> } };
				};
				const ball = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ball !== undefined && ball.world[13] > 0.2;
			},
			undefined,
			{ timeout: 5_000 }
		);
		const dragged = await getState(page);
		const ball = dragged.items.find((item) => item.key === 'ball')!;
		expect(ball.world[13]).toBeGreaterThan(0.2);
		await expect(slider).not.toHaveValue('0');
		await 		expect(page.getByRole('heading', { name: 'Controls' })).toBeVisible();
		expect(errors).toEqual([]);
	});

	test('highlights drag and click targets on hover and explains them with a pointer hint', async ({
		page
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);
		const base = createDemoDocument();
		const settings = { ...base.settings, contentLocale: 'en' };

		// A click target with a label: hovering shows a pointer cursor and the action hint.
		const clickScene = {
			...base,
			defaultLocale: 'en',
			settings,
			parameters: [],
			nodes: [
				{
					id: 'button',
					type: 'primitive.sphere',
					props: { radius: 0.5 },
					transform: { position: [0, 0, 0] },
					material: { color: '#60a5fa' }
				},
				{
					id: 'other',
					type: 'primitive.box',
					props: { size: [0.5, 0.5, 0.5] },
					transform: { position: [2, 0, 0] },
					material: { color: '#f472b6' }
				}
			],
			simulations: [],
			animations: [],
			interactions: [
				{
					id: 'click-button',
					control: 'click',
					target: 'button',
					label: {
						localized: { en: { text: 'Hide box' }, fa: { text: 'پنهان کردن جعبه' } }
					},
					actions: [{ action: 'toggleVisibility', node: 'other' }]
				}
			]
		};
		await page.locator('input[type="file"]').setInputFiles({
			name: 'click-target.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(clickScene), 'utf8')
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return keys.includes('button') && keys.includes('other') && !keys.includes('ball');
			},
			undefined,
			{ timeout: 15_000 }
		);

		const host = page.locator('.scene-host');
		const hint = page.locator('#pointer-hint');
		await expect(host).toHaveAttribute('aria-describedby', 'pointer-hint');
		await expect(hint).toHaveText('Click the highlighted object on the canvas.');
		const canvas = page.locator('.scene-view canvas').first();
		const box2d = await canvas.boundingBox();
		expect(box2d).not.toBeNull();
		const cx = box2d!.x + box2d!.width / 2;
		const cy = box2d!.y + box2d!.height / 2;
		const cornerX = box2d!.x + 3;
		const cornerY = box2d!.y + 3;

		await page.mouse.move(cx, cy);
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => { items: Array<{ key: string; highlight?: number }> };
					};
				};
				const button = win.__eduStudio?.getState().items.find((item) => item.key === 'button');
				return button !== undefined && (button.highlight ?? 0) >= 1;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await expect(host).toHaveClass(/interactive/);
		expect(await host.evaluate((element) => getComputedStyle(element).cursor)).toBe('pointer');
		await expect(hint).toHaveText('Click: Hide box');

		// Clicking the highlighted target runs its click action.
		await page.mouse.click(cx, cy);
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => { items: Array<{ key: string; visible: boolean }> };
					};
				};
				const other = win.__eduStudio?.getState().items.find((item) => item.key === 'other');
				return other !== undefined && other.visible === false;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await page.mouse.move(cornerX, cornerY);
		await expect(hint).toHaveText('Click the highlighted object on the canvas.');

		// A drag target without a hover interaction still gets a hover highlight, a grab
		// cursor and a label hint. The ball starts at the origin so the canvas centre hits it.
		const dragScene = {
			...base,
			defaultLocale: 'en',
			settings,
			parameters: [
				{
					id: 'h',
					type: 'number',
					label: { localized: { en: { text: 'Height' }, fa: { text: 'ارتفاع' } } },
					default: 0,
					min: 0,
					max: 4,
					step: 0.5
				}
			],
			nodes: [
				{
					id: 'ball',
					type: 'primitive.sphere',
					props: { radius: 0.5 },
					transform: { position: { $expr: 'vec(0, parameter.h, 0)' } },
					material: { color: '#60a5fa' }
				}
			],
			simulations: [],
			animations: [],
			interactions: [
				{
					id: 'height',
					control: 'slider',
					parameter: 'h',
					label: { localized: { en: { text: 'Ball height' }, fa: { text: 'بلندی توپ' } } }
				},
				{
					id: 'drag-ball',
					control: 'drag',
					target: 'ball',
					parameter: 'h',
					plane: 'xy'
				}
			]
		};
		await page.locator('input[type="file"]').setInputFiles({
			name: 'drag-target.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(dragScene), 'utf8')
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return keys.includes('ball') && !keys.includes('button') && !keys.includes('other');
			},
			undefined,
			{ timeout: 15_000 }
		);
		await expect(hint).toHaveText('Drag the highlighted object on the canvas.');

		await page.mouse.move(cx, cy);
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => { items: Array<{ key: string; highlight?: number }> };
					};
				};
				const ball = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ball !== undefined && (ball.highlight ?? 0) >= 1;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await expect(host).toHaveClass(/can-drag/);
		expect(await host.evaluate((element) => getComputedStyle(element).cursor)).toBe('grab');
		await expect(hint).toHaveText('Drag to change Ball height');

		await page.mouse.down();
		await expect(host).toHaveClass(/dragging/);
		expect(await host.evaluate((element) => getComputedStyle(element).cursor)).toBe('grabbing');
		await page.mouse.up();
		await expect(host).not.toHaveClass(/dragging/);

		await page.mouse.move(cornerX, cornerY);
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => { items: Array<{ key: string; highlight?: number }> };
					};
				};
				const ball = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ball !== undefined && (ball.highlight ?? 0) === 0;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await expect(host).not.toHaveClass(/interactive/);
		await expect(hint).toHaveText('Drag the highlighted object on the canvas.');
		expect(errors).toEqual([]);
	});

	test('opens built-in examples from the example picker without loading files', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);

		const picker = page.getByRole('combobox', { name: 'Examples' });
		const values = await picker
			.locator('option')
			.evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
		expect(values).toContain('core.oscillator-demo');
		expect(values).toContain('math.unit-circle');
		expect(values).toContain('math.slope-field');
		expect(values).toContain('physics.pendulum-demo');

		// Core example: opens the interactive oscillator with its controls panel.
		await picker.selectOption('core.oscillator-demo');
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return (
					keys.includes('ball') &&
					keys.includes('spring') &&
					keys.includes('anchor') &&
					!keys.includes('cube')
				);
			},
			undefined,
			{ timeout: 15_000 }
		);
		await expect(page.getByRole('heading', { name: 'Controls' })).toBeVisible();
		await expect(page.locator('#control-start')).toHaveValue('1');
		await expect(page.locator('#control-damped')).not.toBeChecked();
		await expect(picker).toHaveValue('core.oscillator-demo');

		// Math example: opens from the same picker and has no controls.
		await picker.selectOption('math.slope-field');
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return (
					keys.includes('field/arrow-8-8') &&
					keys.includes('field/point') &&
					keys.includes('caption/text') &&
					!keys.includes('ball')
				);
			},
			undefined,
			{ timeout: 15_000 }
		);
		await expect(page.getByText('This scene has no controls.')).toBeVisible();
		await expect(picker).toHaveValue('math.slope-field');

		// The picker label and placeholder follow the UI language (RTL).
		await page.getByRole('button', { name: 'فارسی' }).click();
		await expect(page.getByRole('combobox', { name: 'نمونه‌ها' })).toBeVisible();
		expect(errors).toEqual([]);
	});

	test('renders the interactive oscillator example in English and Persian', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);

		const example = createOscillatorDemoDocument();
		const enScene = {
			...example,
			defaultLocale: 'en',
			settings: { ...example.settings, contentLocale: 'en' }
		};
		await page.locator('input[type="file"]').setInputFiles({
			name: 'oscillator-demo-en.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(enScene), 'utf8')
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return (
					keys.includes('ball') &&
					keys.includes('spring') &&
					keys.includes('anchor') &&
					keys.includes('title') &&
					keys.includes('caption') &&
					!keys.includes('cube')
				);
			},
			undefined,
			{ timeout: 15_000 }
		);

		// INTERACT-002: the controls panel comes from the example parameters and interactions.
		await expect(page.getByRole('heading', { name: 'Controls' })).toBeVisible();
		await expect(page.locator('#control-start')).toHaveValue('1');
		await expect(page.locator('#control-stiffness')).toHaveValue('4');
		await expect(page.locator('#control-damped')).not.toBeChecked();
		const panel = page.locator('aside');
		for (const name of ['Play', 'Pause', 'Reset simulation', 'Hide spring']) {
			await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
		}

		const ballAt = (items: StudioState['items']) => items.find((item) => item.key === 'ball')!.world;
		const start = await getState(page, 0);
		expect(start.contentLocale).toBe('en');
		expect(start.items.find((item) => item.key === 'title')!.text?.text).toBe('Spring oscillator');
		expect(start.items.find((item) => item.key === 'caption')!.text?.text).toContain('Move the sliders');
		expect(ballAt(start.items)[12]).toBeCloseTo(1, 4);
		expect(ballAt(start.items)[13]).toBeCloseTo(0, 4);

		// The core.oscillator simulation moves the ball; t = 0 and t = 1 differ.
		const atOne = await getState(page, 1);
		expect(ballAt(atOne.items)[12]).toBeCloseTo(Math.cos(2), 1);
		const pngEn0 = await captureScene(page, 0);
		const pngEn1 = await captureScene(page, 1);
		const moved = diffPixels(await decodePng(page, pngEn0), await decodePng(page, pngEn1));
		expect(moved.differingPixels).toBeGreaterThan(0);
		expect(contentRatio(await decodePng(page, pngEn1))).toBeGreaterThan(0.01);
		const goldenEn = await compareGolden(page, 'oscillator-demo-en-t1', pngEn1);
		expect(goldenEn.ok, JSON.stringify(goldenEn)).toBe(true);

		// INTERACT-001: changing the start slider drives the simulation parameter.
		await page.locator('#control-start').evaluate((element) => {
			const input = element as HTMLInputElement;
			input.value = '0';
			input.dispatchEvent(new Event('input', { bubbles: true }));
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string; world: number[] }> } };
				};
				const ball = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ball ? Math.abs(ball.world[12]) < 0.01 : false;
			},
			undefined,
			{ timeout: 5_000 }
		);

		// Button action: Hide spring toggles the spring arrow visibility.
		const hideButton = panel.getByRole('button', { name: 'Hide spring', exact: true });
		await hideButton.click();
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => { items: Array<{ key: string; visible: boolean }> };
					};
				};
				const spring = win.__eduStudio?.getState().items.find((item) => item.key === 'spring');
				return spring !== undefined && spring.visible === false;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await hideButton.click();
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => { items: Array<{ key: string; visible: boolean }> };
					};
				};
				const spring = win.__eduStudio?.getState().items.find((item) => item.key === 'spring');
				return spring !== undefined && spring.visible === true;
			},
			undefined,
			{ timeout: 5_000 }
		);

		// INTERACT-003: drag the ball at the centre; the drag interaction updates the start parameter.
		await getState(page, 0);
		const canvas = page.locator('.scene-view canvas').first();
		const canvasBox = await canvas.boundingBox();
		expect(canvasBox).not.toBeNull();
		const cx = canvasBox!.x + canvasBox!.width / 2;
		const cy = canvasBox!.y + canvasBox!.height / 2;
		await page.mouse.move(cx, cy);
		await page.mouse.down();
		await page.mouse.move(cx + 14, cy, { steps: 4 });
		await page.mouse.move(cx + 28, cy, { steps: 4 });
		await page.mouse.up();
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string; world: number[] }> } };
				};
				const ball = win.__eduStudio?.getState().items.find((item) => item.key === 'ball');
				return ball !== undefined && ball.world[12] > 0.2;
			},
			undefined,
			{ timeout: 5_000 }
		);
		await expect(page.locator('#control-start')).not.toHaveValue('0');

		// Persian variant: localized title, caption, controls and RTL UI.
		const faScene = {
			...example,
			defaultLocale: 'fa',
			settings: { ...example.settings, contentLocale: 'fa', digits: 'native' }
		};
		await page.locator('input[type="file"]').setInputFiles({
			name: 'oscillator-demo-fa.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(faScene), 'utf8')
		});
		await page.selectOption('select', 'fa');
		await page.getByRole('button', { name: 'فارسی' }).click();
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => {
							contentLocale: string;
							items: Array<{ key: string; text?: { text: string } }>;
						};
					};
				};
				const state = win.__eduStudio?.getState();
				const title = state?.items.find((item) => item.key === 'title');
				return state?.contentLocale === 'fa' && title?.text?.text === 'نوسان‌گر فنر';
			},
			undefined,
			{ timeout: 15_000 }
		);
		await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
		await expect(page.getByRole('heading', { name: 'کنترل‌ها' })).toBeVisible();
		await expect(page.locator('label[for="control-start"]')).toHaveText('جایگاه آغازین');
		await expect(page.locator('label[for="control-stiffness"]')).toHaveText('سختی فنر');
		await expect(page.locator('aside').getByRole('button', { name: 'بازنشانی شبیه‌سازی', exact: true })).toBeVisible();
		const faStart = await getState(page, 0);
		const faCaption = faStart.items.find((item) => item.key === 'caption')!;
		expect(faCaption.text?.dir).toBe('rtl');
		expect(faCaption.text?.text).toContain('لغزنده‌ها');
		const faAtOne = await getState(page, 1);
		expect(ballAt(faAtOne.items)[12]).toBeCloseTo(Math.cos(2), 1);
		const pngFa = await captureScene(page, 1);
		expect(contentRatio(await decodePng(page, pngFa))).toBeGreaterThan(0.01);
		const goldenFa = await compareGolden(page, 'oscillator-demo-fa-t1', pngFa);
		expect(goldenFa.ok, JSON.stringify(goldenFa)).toBe(true);
		expect(errors).toEqual([]);
	});

	test('renders the pendulum example in English and Persian', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await waitForStudio(page);

		const example = createPendulumDocument();
		const enScene = {
			...example,
			defaultLocale: 'en',
			settings: { ...example.settings, contentLocale: 'en' }
		};
		await page.locator('input[type="file"]').setInputFiles({
			name: 'physics-pendulum-en.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(enScene), 'utf8')
		});
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: { getState: () => { items: Array<{ key: string }> } };
				};
				const keys = win.__eduStudio?.getState().items.map((item) => item.key) ?? [];
				return (
					keys.includes('pendulum-view/bob') &&
					keys.includes('pendulum-view/rod') &&
					keys.includes('pendulum-view/pivot') &&
					keys.includes('pendulum-caption/text') &&
					keys.includes('support') &&
					!keys.includes('ball')
				);
			},
			undefined,
			{ timeout: 15_000 }
		);

		const bobAt = (items: StudioState['items']) =>
			items.find((item) => item.key === 'pendulum-view/bob')!.world;
		const start = await getState(page, 0);
		expect(start.contentLocale).toBe('en');
		const caption = start.items.find((item) => item.key === 'pendulum-caption/text')!;
		expect(caption.text?.text).toContain('Pendulum');
		expect(caption.text?.dir).toBe('ltr');
		const bobStart = bobAt(start.items);
		expect(bobStart[12]).toBeCloseTo(2 * Math.sin(1), 4);
		expect(bobStart[13]).toBeCloseTo(2.4 - 2 * Math.cos(1), 4);
		const atOne = await getState(page, 1);
		const bobLater = bobAt(atOne.items);
		expect(Math.abs(bobLater[12] - bobStart[12])).toBeGreaterThan(0.5);
		expect(bobLater[13]).toBeGreaterThan(2.4 - 2);
		expect(bobLater[13]).toBeLessThan(2.4);

		const pngEn0 = await captureScene(page, 0);
		const pngEn1 = await captureScene(page, 1);
		const imageEn = await decodePng(page, pngEn1);
		expect(contentRatio(imageEn)).toBeGreaterThan(0.005);
		const moved = diffPixels(await decodePng(page, pngEn0), imageEn);
		expect(moved.differingPixels).toBeGreaterThan(0);
		const goldenEn = await compareGolden(page, 'physics-pendulum-en-t1', pngEn1);
		expect(goldenEn.ok, JSON.stringify(goldenEn)).toBe(true);

		const faScene = {
			...example,
			defaultLocale: 'fa',
			settings: { ...example.settings, contentLocale: 'fa', digits: 'native' }
		};
		await page.locator('input[type="file"]').setInputFiles({
			name: 'physics-pendulum-fa.eduscene.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(faScene), 'utf8')
		});
		await page.selectOption('select', 'fa');
		await page.getByRole('button', { name: 'فارسی' }).click();
		await page.waitForFunction(
			() => {
				const win = window as unknown as {
					__eduStudio?: {
						getState: () => {
							contentLocale: string;
							items: Array<{ key: string; text?: { text: string } }>;
						};
					};
				};
				const state = win.__eduStudio?.getState();
				const caption = state?.items.find((item) => item.key === 'pendulum-caption/text');
				return state?.contentLocale === 'fa' && (caption?.text?.text.includes('آونگ') ?? false);
			},
			undefined,
			{ timeout: 15_000 }
		);
		await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
		await expect(page.getByText('این صحنه کنترل ندارد.')).toBeVisible();
		const fa = await getState(page, 1);
		const faCaption = fa.items.find((item) => item.key === 'pendulum-caption/text')!;
		expect(faCaption.text?.dir).toBe('rtl');
		const faBob = bobAt(fa.items);
		expect(faBob[12]).toBeCloseTo(bobLater[12], 3);
		expect(faBob[13]).toBeCloseTo(bobLater[13], 3);
		const pngFa = await captureScene(page, 1);
		const imageFa = await decodePng(page, pngFa);
		expect(contentRatio(imageFa)).toBeGreaterThan(0.005);
		const goldenFa = await compareGolden(page, 'physics-pendulum-fa-t1', pngFa);
		expect(goldenFa.ok, JSON.stringify(goldenFa)).toBe(true);
		expect(errors).toEqual([]);
	});
});
