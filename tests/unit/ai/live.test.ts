// Live acceptance runner tests (P3 exit criteria): scenarios pass with
// MockProvider, the injected error repair path works, and the proxy provider
// translates one turn through handleChatRequest with a fake upstream fetch.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FontProvider } from '../../../src/lib/core/text/index.ts';
import type { ScenePatchOp } from '../../../src/lib/core/scene/patch.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import {
	INJECTED_ERROR_CODE,
	LIVE_SCENARIOS,
	createProxyProvider,
	runAcceptanceScenario,
	type LiveScenario
} from '../../../src/lib/ai/evals/live.ts';
import { MockProvider } from '../../../src/lib/ai/providers/mock.ts';
import type { ProviderConfig } from '../../../src/lib/ai/server/providerConfig.ts';
import { loadTestFonts } from '../text/helpers.ts';

const REGISTRY = createCoreRegistry();
let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

function scenario(id: string): LiveScenario {
	const found = LIVE_SCENARIOS.find((entry) => entry.id === id);
	if (!found) throw new Error(`Missing scenario ${id}`);
	return found;
}

function sceneOps(lang: 'en' | 'fa'): ScenePatchOp[] {
	const label = lang === 'fa' ? 'بردار a' : 'Vector a';
	const ops: ScenePatchOp[] = [];
	if (lang === 'fa') ops.push({ op: 'setDefaultLocale', locale: 'fa' });
	ops.push(
		{
			op: 'addNode',
			node: {
				id: 'ai-sphere',
				type: 'primitive.sphere',
				props: { radius: 0.6 },
				material: { color: '#60a5fa', unlit: true }
			}
		},
		{
			op: 'addNode',
			node: {
				id: 'ai-arrow',
				type: 'primitive.arrow',
				props: { from: [0, 0, 0], to: [2, 1, 0] },
				material: { color: '#f59e0b', unlit: true }
			}
		},
		{
			op: 'addNode',
			node: {
				id: 'ai-label',
				type: 'core.text',
				space: 'screen',
				props: {
					text: { text: label, lang },
					typography: { size: 32, weight: 500, align: 'start', lang },
					box: { anchor: [0.08, 0.1] }
				},
				material: { color: '#e2e8f0', unlit: true }
			}
		},
		{
			op: 'addAnimation',
			animation: {
				id: 'ai-fade',
				target: 'ai-sphere',
				kind: 'keys',
				property: 'opacity',
				keys: [
					{ at: 0, to: 0 },
					{ at: 1, to: 1 }
				],
				start: 0,
				duration: 1
			}
		}
	);
	return ops;
}

describe('live acceptance runner (P3)', () => {
	it('lists the English, Persian and repair scenarios', () => {
		expect(LIVE_SCENARIOS.map((entry) => entry.id)).toEqual([
			'en-scene',
			'fa-scene',
			'repair-injected-error'
		]);
	});

	it('passes the English scene build with a preview', async () => {
		const provider = new MockProvider([
			{
				toolCalls: [
					{ name: 'apply_patch', arguments: { baseRevision: 0, ops: sceneOps('en') } }
				]
			},
			{ toolCalls: [{ name: 'render_preview', arguments: { time: 0 } }] },
			{ text: 'Built the scene.' }
		]);
		const result = await runAcceptanceScenario(scenario('en-scene'), {
			fonts,
			registry: REGISTRY,
			provider
		});
		expect(result.failures).toEqual([]);
		expect(result.passed).toBe(true);
		expect(result.revision).toBe(1);
		expect(result.previews).toBe(1);
		expect(result.toolCalls).toBe(2);
	});

	it('passes the Persian scene build with a Persian label', async () => {
		const provider = new MockProvider([
			{
				toolCalls: [
					{ name: 'apply_patch', arguments: { baseRevision: 0, ops: sceneOps('fa') } }
				]
			},
			{ toolCalls: [{ name: 'render_preview', arguments: { time: 0 } }] },
			{ text: 'صحنه ساخته شد.' }
		]);
		const result = await runAcceptanceScenario(scenario('fa-scene'), {
			fonts,
			registry: REGISTRY,
			provider
		});
		expect(result.failures).toEqual([]);
		expect(result.passed).toBe(true);
	});

	it('rejects the first patch and accepts the repaired patch', async () => {
		const ops = sceneOps('en');
		const provider = new MockProvider([
			{ toolCalls: [{ name: 'apply_patch', arguments: { baseRevision: 0, ops } }] },
			{ toolCalls: [{ name: 'apply_patch', arguments: { baseRevision: 0, ops } }] },
			{ toolCalls: [{ name: 'render_preview', arguments: { time: 0 } }] },
			{ text: 'Repaired the patch.' }
		]);
		const result = await runAcceptanceScenario(scenario('repair-injected-error'), {
			fonts,
			registry: REGISTRY,
			provider
		});
		expect(result.failures).toEqual([]);
		expect(result.passed).toBe(true);
		const patches = result.toolLog.filter((entry) => entry.name === 'apply_patch');
		expect(patches.map((entry) => entry.ok)).toEqual([false, true]);
		expect(patches[0]!.errorCode).toBe(INJECTED_ERROR_CODE);
		expect(result.revision).toBe(1);
	});

	it('reports failed assertions when the scene stays empty', async () => {
		const provider = new MockProvider([{ text: 'Nothing to do.' }]);
		const result = await runAcceptanceScenario(scenario('en-scene'), {
			fonts,
			registry: REGISTRY,
			provider
		});
		expect(result.passed).toBe(false);
		expect(result.failures.some((failure) => failure.includes('missing node type'))).toBe(true);
		expect(result.failures.some((failure) => failure.includes('expected at least 1 previews'))).toBe(
			true
		);
	});
});

describe('proxy provider (P3)', () => {
	it('sends a turn through handleChatRequest and maps the reply', async () => {
		const config: ProviderConfig = {
			apiKey: 'test-key',
			baseUrl: 'https://api.example.com/v1',
			model: 'test-model'
		};
		const upstreamFetch = vi.fn(async () =>
			new Response(
				JSON.stringify({
					choices: [
						{
							message: {
								content: 'Here you go',
								tool_calls: [
									{ id: 'a', function: { name: 'validate_scene', arguments: '{"time":1}' } }
								]
							}
						}
					]
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			)
		);
		const provider = createProxyProvider(config, upstreamFetch as unknown as typeof fetch);
		const events = [];
		for await (const event of provider.chat({
			system: 'system',
			messages: [{ role: 'user', content: 'hi' }],
			tools: [],
			signal: new AbortController().signal
		})) {
			events.push(event);
		}
		expect(events.map((event) => event.type)).toEqual(['text', 'toolCall', 'done']);
		expect(events[1]).toMatchObject({
			type: 'toolCall',
			call: { name: 'validate_scene', arguments: { time: 1 } }
		});
		expect(upstreamFetch).toHaveBeenCalledTimes(1);
		const [url, init] = upstreamFetch.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://api.example.com/v1/chat/completions');
		expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
	});

	it('throws a clear error when the proxy returns 503', async () => {
		const upstreamFetch = vi.fn();
		const provider = createProxyProvider(null, upstreamFetch as unknown as typeof fetch);
		await expect(async () => {
			for await (const event of provider.chat({
				system: 'system',
				messages: [{ role: 'user', content: 'hi' }],
				tools: [],
				signal: new AbortController().signal
			})) {
				void event;
			}
		}).rejects.toThrow(/status 503.*AI_PROVIDER_NOT_CONFIGURED/);
		expect(upstreamFetch).not.toHaveBeenCalled();
	});
});
