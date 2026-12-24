// AI-001 tests: mock provider, OpenAI-compatible request/response mapping.

import { describe, expect, it } from 'vitest';
import type { AiChatRequest, ModelEvent } from '../../../src/lib/ai/providers/provider.ts';
import { MockProvider, mockTextTurn } from '../../../src/lib/ai/providers/mockProvider.ts';
import {
	buildChatBody,
	chatCompletionsUrl,
	createHttpProvider,
	parseChatCompletionStream,
	toOpenAiMessages,
	toOpenAiTools
} from '../../../src/lib/ai/providers/httpProvider.ts';

function request(overrides: Partial<AiChatRequest> = {}): AiChatRequest {
	return {
		system: 'SYSTEM',
		messages: [{ role: 'user', content: 'Hi' }],
		tools: [
			{
				name: 'validate_scene',
				description: 'Validate the scene.',
				inputSchema: { type: 'object', properties: {}, additionalProperties: false }
			}
		],
		signal: new AbortController().signal,
		...overrides
	};
}

async function collect(events: AsyncIterable<ModelEvent>): Promise<ModelEvent[]> {
	const out: ModelEvent[] = [];
	for await (const event of events) out.push(event);
	return out;
}

function streamOf(chunks: readonly string[]): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	return new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
			controller.close();
		}
	});
}

describe('MockProvider', () => {
	it('scripts turns and appends a done event when missing', async () => {
		const provider = new MockProvider({
			turns: [
				[{ type: 'text', delta: 'hello' }],
				(req, index) => [
					{ type: 'text', delta: `${req.messages.length}:${index}` },
					{ type: 'done', stopReason: 'stop' }
				]
			],
			usage: { inputTokens: 5, outputTokens: 2 }
		});
		const first = await collect(provider.chat(request()));
		expect(first).toEqual([
			{ type: 'text', delta: 'hello' },
			{ type: 'done', usage: { inputTokens: 5, outputTokens: 2 } }
		]);
		const second = await collect(
			provider.chat(
				request({
					messages: [
						{ role: 'user', content: 'one' },
						{ role: 'assistant', content: '', toolCalls: [] },
						{ role: 'user', content: 'two' }
					]
				})
			)
		);
		expect(second[0]).toEqual({ type: 'text', delta: '3:1' });
		expect(provider.requests).toHaveLength(2);
	});

	it('returns a text-only turn from the remaining default script', async () => {
		const provider = new MockProvider({ turns: [] });
		const events = await collect(provider.chat(request()));
		expect(events).toHaveLength(2);
		expect(events[0]?.type).toBe('text');
		expect(events[1]).toMatchObject({ type: 'done', stopReason: 'stop' });
	});

	it('stops when aborted before or during a delayed turn', async () => {
		const pre = new AbortController();
		pre.abort();
		const aborted = new MockProvider({ turns: [mockTextTurn('never')] });
		expect(await collect(aborted.chat(request({ signal: pre.signal })))).toEqual([]);

		const slow = new MockProvider({
			turns: [
				[
					{ type: 'text', delta: 'a' },
					{ type: 'text', delta: 'b' }
				]
			],
			delayMs: 25
		});
		const controller = new AbortController();
		const stream = slow.chat(request({ signal: controller.signal }));
		const iterator = stream[Symbol.asyncIterator]();
		const first = await iterator.next();
		expect(first.value).toEqual({ type: 'text', delta: 'a' });
		controller.abort();
		const next = await iterator.next();
		expect(next.done).toBe(true);
	});
});

describe('OpenAI-compatible mapping', () => {
	it('maps messages and tools to the wire format', () => {
		const messages = toOpenAiMessages('SYSTEM', [
			{ role: 'user', content: 'Hi' },
			{
				role: 'assistant',
				content: '',
				toolCalls: [{ id: 'c1', name: 'validate_scene', arguments: { a: 1 } }]
			},
			{ role: 'tool', toolCallId: 'c1', name: 'validate_scene', content: '{"ok":true}' }
		]);
		expect(messages).toEqual([
			{ role: 'system', content: 'SYSTEM' },
			{ role: 'user', content: 'Hi' },
			{
				role: 'assistant',
				content: null,
				tool_calls: [
					{
						id: 'c1',
						type: 'function',
						function: { name: 'validate_scene', arguments: '{"a":1}' }
					}
				]
			},
			{ role: 'tool', tool_call_id: 'c1', content: '{"ok":true}' }
		]);

		const tools = toOpenAiTools(request().tools);
		expect(tools).toHaveLength(1);
		expect(tools[0]).toMatchObject({
			type: 'function',
			function: { name: 'validate_scene', description: 'Validate the scene.' }
		});
	});

	it('builds the request body with streaming on by default', () => {
		const body = buildChatBody('test-model', request());
		expect(body.model).toBe('test-model');
		expect(body.stream).toBe(true);
		expect(body.stream_options).toEqual({ include_usage: true });
		expect(Array.isArray(body.messages)).toBe(true);
		expect(Array.isArray(body.tools)).toBe(true);
		const noStream = buildChatBody('test-model', request(), { stream: false });
		expect(noStream.stream).toBeUndefined();
		expect(noStream.stream_options).toBeUndefined();
	});

	it('normalizes the chat completions URL', () => {
		expect(chatCompletionsUrl('https://api.example.com/v1')).toBe(
			'https://api.example.com/v1/chat/completions'
		);
		expect(chatCompletionsUrl('https://api.example.com/v1/')).toBe(
			'https://api.example.com/v1/chat/completions'
		);
	});

	it('parses a plain JSON completion', async () => {
		const body = JSON.stringify({
			choices: [
				{
					message: {
						content: 'Hello',
						tool_calls: [
							{
								id: 'call_9',
								type: 'function',
								function: { name: 'validate_scene', arguments: '{"x":2}' }
							}
						]
					},
					finish_reason: 'tool_calls'
				}
			],
			usage: { prompt_tokens: 11, completion_tokens: 7 }
		});
		const events = await collect(parseChatCompletionStream(body));
		expect(events).toEqual([
			{ type: 'text', delta: 'Hello' },
			{ type: 'toolCall', id: 'call_9', name: 'validate_scene', arguments: { x: 2 } },
			{
				type: 'done',
				stopReason: 'tool_calls',
				usage: { inputTokens: 11, outputTokens: 7 }
			}
		]);
	});

	it('parses an SSE stream split across chunks', async () => {
		const chunks = [
			'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"lo"}}]}\n\ndata: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"validate_","arguments":"{\\"a\\""}}]}}]}\n',
			'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"scene","arguments":":1}"}}]},"finish_reason":"tool_calls"}]}\n\n',
			'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":4}}\n\ndata: [DONE]\n\n'
		];
		const events = await collect(parseChatCompletionStream(streamOf(chunks)));
		expect(events).toEqual([
			{ type: 'text', delta: 'Hel' },
			{ type: 'text', delta: 'lo' },
			{ type: 'toolCall', id: 'call_1', name: 'validate_scene', arguments: { a: 1 } },
			{ type: 'done', stopReason: 'tool_calls', usage: { inputTokens: 3, outputTokens: 4 } }
		]);
	});

	it('reports invalid JSON bodies as an error done event', async () => {
		const events = await collect(parseChatCompletionStream('not json'));
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ type: 'done', stopReason: 'error' });
		if (events[0]?.type === 'done') expect(events[0].error).toBeDefined();
	});

	it('sends requests through the injected fetch and streams events', async () => {
		const sse =
			'data: {"choices":[{"delta":{"content":"Hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
		let seenUrl = '';
		let seenInit: RequestInit | undefined;
		const fetchImpl: typeof fetch = async (input, init) => {
			seenUrl = String(input);
			seenInit = init;
			return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
		};
		const provider = createHttpProvider({
			baseUrl: 'https://api.example.com/v1/',
			apiKey: 'secret-key',
			model: 'test-model',
			fetchImpl
		});
		const events = await collect(provider.chat(request()));
		expect(seenUrl).toBe('https://api.example.com/v1/chat/completions');
		expect(seenInit?.method).toBe('POST');
		expect((seenInit?.headers as Record<string, string>).authorization).toBe('Bearer secret-key');
		const sent = JSON.parse(String(seenInit?.body)) as { model: string; stream: boolean };
		expect(sent.model).toBe('test-model');
		expect(sent.stream).toBe(true);
		expect(events).toEqual([
			{ type: 'text', delta: 'Hi' },
			{ type: 'done', stopReason: 'stop' }
		]);
	});

	it('throws when the provider answers with a non-ok status', async () => {
		const provider = createHttpProvider({
			baseUrl: 'https://api.example.com/v1',
			apiKey: 'k',
			model: 'm',
			fetchImpl: async () => new Response('nope', { status: 401 })
		});
		await expect(collect(provider.chat(request()))).rejects.toThrow(/status 401/);
	});
});
