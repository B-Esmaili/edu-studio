// AI-001 tests: the /api/ai/chat proxy route keeps the key on the server and
// forwards chat completions to the configured OpenAI-compatible endpoint.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { POST } from '../../../src/routes/api/ai/chat/+server.ts';

const originalFetch = globalThis.fetch;
let savedEnv: { AI_API_KEY?: string; AI_BASE_URL?: string; AI_MODEL?: string };

function makeEvent(body: string): RequestEvent {
	return {
		request: new Request('http://localhost/api/ai/chat', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body
		})
	} as unknown as RequestEvent;
}

const VALID_BODY = JSON.stringify({
	system: 'SYSTEM',
	messages: [{ role: 'user', content: 'Hi' }],
	tools: []
});

beforeEach(() => {
	savedEnv = {
		AI_API_KEY: process.env.AI_API_KEY,
		AI_BASE_URL: process.env.AI_BASE_URL,
		AI_MODEL: process.env.AI_MODEL
	};
	delete process.env.AI_API_KEY;
	delete process.env.AI_BASE_URL;
	delete process.env.AI_MODEL;
	globalThis.fetch = originalFetch;
});

afterEach(() => {
	if (savedEnv.AI_API_KEY === undefined) delete process.env.AI_API_KEY;
	else process.env.AI_API_KEY = savedEnv.AI_API_KEY;
	if (savedEnv.AI_BASE_URL === undefined) delete process.env.AI_BASE_URL;
	else process.env.AI_BASE_URL = savedEnv.AI_BASE_URL;
	if (savedEnv.AI_MODEL === undefined) delete process.env.AI_MODEL;
	else process.env.AI_MODEL = savedEnv.AI_MODEL;
	globalThis.fetch = originalFetch;
});

describe('/api/ai/chat', () => {
	it('returns 500 AI_NOT_CONFIGURED when AI_API_KEY is missing', async () => {
		const response = await POST(makeEvent(VALID_BODY));
		expect(response.status).toBe(500);
		const body = (await response.json()) as { error: string };
		expect(body.error).toBe('AI_NOT_CONFIGURED');
	});

	it('rejects invalid JSON and wrong body shapes with 400', async () => {
		process.env.AI_API_KEY = 'key';
		const badJson = await POST(makeEvent('{not json'));
		expect(badJson.status).toBe(400);
		expect(((await badJson.json()) as { error: string }).error).toBe('AI_BAD_REQUEST');

		const wrongShape = await POST(makeEvent(JSON.stringify({ system: 's' })));
		expect(wrongShape.status).toBe(400);
	});

	it('rejects bodies over the size limit with 413', async () => {
		process.env.AI_API_KEY = 'key';
		const huge = `{"pad":"${'x'.repeat(512 * 1024)}"}`;
		const response = await POST(makeEvent(huge));
		expect(response.status).toBe(413);
	});

	it('forwards valid requests and streams the upstream response', async () => {
		process.env.AI_API_KEY = 'server-key';
		process.env.AI_BASE_URL = 'https://upstream.example/v1/';
		process.env.AI_MODEL = 'test-model';
		const sse = 'data: {"choices":[{"delta":{"content":"Hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
		let calledUrl = '';
		let calledInit: RequestInit | undefined;
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			calledUrl = String(input);
			calledInit = init;
			return new Response(sse, {
				status: 200,
				headers: { 'content-type': 'text/event-stream' }
			});
		}) as typeof fetch;

		const response = await POST(makeEvent(VALID_BODY));
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain('text/event-stream');
		expect(await response.text()).toBe(sse);
		expect(calledUrl).toBe('https://upstream.example/v1/chat/completions');
		expect(calledInit?.method).toBe('POST');
		expect((calledInit?.headers as Record<string, string>).authorization).toBe('Bearer server-key');
		const sent = JSON.parse(String(calledInit?.body)) as {
			model: string;
			stream: boolean;
			messages: Array<{ role: string; content: string }>;
		};
		expect(sent.model).toBe('test-model');
		expect(sent.stream).toBe(true);
		expect(sent.messages[0]).toEqual({ role: 'system', content: 'SYSTEM' });
		expect(sent.messages[1]).toEqual({ role: 'user', content: 'Hi' });
	});

	it('returns 502 when the upstream answers with an error status or is unreachable', async () => {
		process.env.AI_API_KEY = 'key';
		globalThis.fetch = (async () => new Response('bad gateway', { status: 500 })) as typeof fetch;
		const upstreamError = await POST(makeEvent(VALID_BODY));
		expect(upstreamError.status).toBe(502);
		expect(((await upstreamError.json()) as { error: string }).error).toBe('AI_UPSTREAM_ERROR');

		globalThis.fetch = (async () => {
			throw new Error('network down');
		}) as typeof fetch;
		const unreachable = await POST(makeEvent(VALID_BODY));
		expect(unreachable.status).toBe(502);
		expect(((await unreachable.json()) as { error: string }).error).toBe('AI_UPSTREAM_UNREACHABLE');
	});
});
