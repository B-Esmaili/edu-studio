// AI proxy tests (AI-001): provider settings, SvelteKit private env schema
// and the chat proxy handler (OpenAI-compatible translation).

import { describe, expect, it, vi } from 'vitest';
import { variables } from '../../../src/env.ts';
import {
	DEFAULT_PROVIDER_BASE_URL,
	DEFAULT_PROVIDER_MODEL,
	resolveProviderConfig,
	type ProviderConfig
} from '../../../src/lib/ai/server/providerConfig.ts';
import { handleChatRequest } from '../../../src/lib/ai/server/proxy.ts';

const PROVIDER: ProviderConfig = {
	apiKey: 'test-key',
	baseUrl: 'https://api.example.com/v1',
	model: 'test-model'
};

function chatRequest(body: unknown, raw = false): Request {
	return new Request('http://localhost/api/ai/chat', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: raw ? String(body) : JSON.stringify(body)
	});
}

function jsonResponse(payload: unknown, status = 200): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

describe('provider config (AI-001)', () => {
	it('returns null when no API key is set or the key is blank', () => {
		expect(resolveProviderConfig({})).toBeNull();
		expect(resolveProviderConfig({ AI_API_KEY: '   ', OPENAI_API_KEY: '' })).toBeNull();
	});

	it('prefers AI_API_KEY over OPENAI_API_KEY and trims values', () => {
		expect(resolveProviderConfig({ AI_API_KEY: ' primary ', OPENAI_API_KEY: 'fallback' })).toEqual({
			apiKey: 'primary',
			baseUrl: DEFAULT_PROVIDER_BASE_URL,
			model: DEFAULT_PROVIDER_MODEL
		});
		expect(resolveProviderConfig({ OPENAI_API_KEY: ' fallback ' })?.apiKey).toBe('fallback');
	});

	it('uses AI_BASE_URL or OPENAI_BASE_URL and removes trailing slashes', () => {
		expect(
			resolveProviderConfig({
				AI_API_KEY: 'k',
				AI_BASE_URL: 'https://proxy.example.com/v1///',
				OPENAI_BASE_URL: 'https://ignored.example.com/v1'
			})?.baseUrl
		).toBe('https://proxy.example.com/v1');
		expect(
			resolveProviderConfig({ AI_API_KEY: 'k', OPENAI_BASE_URL: 'https://proxy.example.com' })
				?.baseUrl
		).toBe('https://proxy.example.com');
	});

	it('uses AI_MODEL or the default model', () => {
		expect(resolveProviderConfig({ AI_API_KEY: 'k', AI_MODEL: ' custom-model ' })?.model).toBe(
			'custom-model'
		);
		expect(resolveProviderConfig({ AI_API_KEY: 'k' })?.model).toBe(DEFAULT_PROVIDER_MODEL);
	});
});

describe('SvelteKit private env (src/env.ts)', () => {
	it('declares optional private provider variables; blank values count as not set', () => {
		expect(Object.keys(variables)).toEqual([
			'AI_API_KEY',
			'OPENAI_API_KEY',
			'AI_BASE_URL',
			'OPENAI_BASE_URL',
			'AI_MODEL'
		]);
		for (const config of Object.values(variables)) {
			expect('public' in config).toBe(false);
			const validator = config.schema as {
				'~standard': { validate(value: unknown): { value?: unknown } };
			};
			expect(validator['~standard'].validate('   ')).toEqual({ value: undefined });
			expect(validator['~standard'].validate('  value  ')).toEqual({ value: 'value' });
		}
	});
});

describe('AI chat proxy handler (AI-001)', () => {
	it('rejects invalid request bodies with 400 AI_REQUEST_INVALID', async () => {
		const fetchImpl = vi.fn();
		for (const request of [
			chatRequest('{not json', true),
			chatRequest([]),
			chatRequest({ messages: [] }),
			chatRequest({ system: 's', messages: 'no' })
		]) {
			const response = await handleChatRequest(request, { provider: PROVIDER, fetch: fetchImpl });
			expect(response.status).toBe(400);
			expect((await response.json()).error).toMatch(/^AI_REQUEST_INVALID/);
		}
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it('returns 503 AI_PROVIDER_NOT_CONFIGURED when no key is set', async () => {
		const fetchImpl = vi.fn();
		const response = await handleChatRequest(
			chatRequest({ system: 's', messages: [{ role: 'user', content: 'hi' }] }),
			{ provider: null, fetch: fetchImpl }
		);
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ error: 'AI_PROVIDER_NOT_CONFIGURED' });
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it('forwards system, messages and tools in OpenAI-compatible form', async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse({ choices: [{ message: { content: 'ok' } }] })
		);
		const response = await handleChatRequest(
			chatRequest({
				system: 'system prompt',
				messages: [
					{ role: 'user', content: 'make a scene' },
					{
						role: 'assistant',
						content: null,
						toolCalls: [{ id: 'c1', name: 'read_scene', arguments: { include: ['tree'] } }]
					},
					{ role: 'tool', toolCallId: 'c1', content: '{"ok":true}' }
				],
				tools: [
					{
						name: 'read_scene',
						description: 'Read the scene',
						parameters: { type: 'object', properties: {} }
					},
					{ description: 'missing name' }
				]
			}),
			{ provider: PROVIDER, fetch: fetchImpl as unknown as typeof fetch }
		);
		expect(response.status).toBe(200);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://api.example.com/v1/chat/completions');
		expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
		const body = JSON.parse(String(init.body));
		expect(body.model).toBe('test-model');
		expect(body.stream).toBe(false);
		expect(body.messages).toEqual([
			{ role: 'system', content: 'system prompt' },
			{ role: 'user', content: 'make a scene' },
			{
				role: 'assistant',
				content: null,
				tool_calls: [
					{
						id: 'c1',
						type: 'function',
						function: { name: 'read_scene', arguments: '{"include":["tree"]}' }
					}
				]
			},
			{ role: 'tool', tool_call_id: 'c1', content: '{"ok":true}' }
		]);
		expect(body.tools).toEqual([
			{
				type: 'function',
				function: {
					name: 'read_scene',
					description: 'Read the scene',
					parameters: { type: 'object', properties: {} }
				}
			}
		]);
		expect(body.tool_choice).toBe('auto');
	});

	it('maps the provider reply to text, tool calls and usage', async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse({
				choices: [
					{
						message: {
							content: 'Here you go',
							tool_calls: [
								{
									id: 'a',
									function: { name: 'validate_scene', arguments: '{"time":1}' }
								},
								{ id: 'b', function: { name: 'describe', arguments: 'not json' } },
								{ id: 'c', function: { arguments: '{}' } }
							]
						}
					}
				],
				usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 }
			})
		);
		const response = await handleChatRequest(
			chatRequest({ system: 's', messages: [{ role: 'user', content: 'hi' }] }),
			{ provider: PROVIDER, fetch: fetchImpl as unknown as typeof fetch }
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			text: 'Here you go',
			toolCalls: [
				{ name: 'validate_scene', arguments: { time: 1 } },
				{ name: 'describe', arguments: {} }
			],
			usage: { inputTokens: 10, outputTokens: 4, totalTokens: 14 }
		});
		const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.tools).toBeUndefined();
		expect(body.tool_choice).toBeUndefined();
	});

	it('omits empty content and tools from the reply', async () => {
		const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: '' } }] }));
		const response = await handleChatRequest(
			chatRequest({ system: 's', messages: [{ role: 'user', content: 'hi' }] }),
			{ provider: PROVIDER, fetch: fetchImpl as unknown as typeof fetch }
		);
		expect(await response.json()).toEqual({});
	});

	it('returns 502 AI_PROVIDER_ERROR on provider errors and network failures', async () => {
		const failed = await handleChatRequest(
			chatRequest({ system: 's', messages: [{ role: 'user', content: 'hi' }] }),
			{
				provider: PROVIDER,
				fetch: vi.fn(async () => jsonResponse({}, 500)) as unknown as typeof fetch
			}
		);
		expect(failed.status).toBe(502);
		expect(await failed.json()).toEqual({ error: 'AI_PROVIDER_ERROR: status 500' });

		const thrown = await handleChatRequest(
			chatRequest({ system: 's', messages: [{ role: 'user', content: 'hi' }] }),
			{
				provider: PROVIDER,
				fetch: vi.fn(async () => {
					throw new Error('offline');
				}) as unknown as typeof fetch
			}
		);
		expect(thrown.status).toBe(502);
		expect(await thrown.json()).toEqual({ error: 'AI_PROVIDER_ERROR: offline' });
	});
});
