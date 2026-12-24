// OpenAI-compatible HTTP provider adapter (docs section 16.1, AI-001).
//
// The browser talks to /api/ai/chat, which forwards to the provider with the
// server-side API key. This module converts our provider-neutral request and
// stream events to and from the OpenAI chat completions wire format. The same
// parser handles plain JSON responses for providers without streaming.

import type {
	AiChatRequest,
	AiProvider,
	ChatMessage,
	ModelEvent,
	StopReason,
	TokenUsage,
	ToolCall,
	ToolDefinition
} from './provider.ts';

export interface ChatCompletionBodyOptions {
	model: string;
	stream?: boolean;
}

export function toOpenAiMessages(
	system: string,
	messages: readonly ChatMessage[]
): Record<string, unknown>[] {
	const out: Record<string, unknown>[] = [{ role: 'system', content: system }];
	for (const message of messages) {
		if (message.role === 'system') {
			out.push({ role: 'system', content: message.content });
			continue;
		}
		if (message.role === 'user') {
			out.push({ role: 'user', content: message.content });
			continue;
		}
		if (message.role === 'assistant') {
			out.push({
				role: 'assistant',
				content: message.content.length > 0 ? message.content : null,
				...(message.toolCalls && message.toolCalls.length > 0
					? {
							tool_calls: message.toolCalls.map((call) => ({
								id: call.id,
								type: 'function',
								function: { name: call.name, arguments: JSON.stringify(call.arguments) }
							}))
						}
					: {})
			});
			continue;
		}
		out.push({ role: 'tool', tool_call_id: message.toolCallId, content: message.content });
	}
	return out;
}

export function toOpenAiTools(tools: readonly ToolDefinition[]): Record<string, unknown>[] {
	return tools.map((tool) => ({
		type: 'function',
		function: { name: tool.name, description: tool.description, parameters: tool.inputSchema }
	}));
}

/** Build the upstream chat completions request body. */
export function buildChatBody(
	model: string,
	req: Pick<AiChatRequest, 'system' | 'messages' | 'tools'>,
	options: { stream?: boolean } = {}
): Record<string, unknown> {
	const stream = options.stream !== false;
	return {
		model,
		messages: toOpenAiMessages(req.system, req.messages),
		tools: toOpenAiTools(req.tools),
		...(stream ? { stream: true, stream_options: { include_usage: true } } : {})
	};
}

function asRecord(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function parseArguments(text: string): Record<string, unknown> {
	if (text.trim().length === 0) return {};
	try {
		const parsed: unknown = JSON.parse(text);
		return asRecord(parsed);
	} catch {
		return {};
	}
}

function mapStopReason(reason: unknown, hasToolCalls: boolean): StopReason {
	if (reason === 'length') return 'length';
	if (reason === 'error') return 'error';
	if (reason === 'tool_calls' || hasToolCalls) return 'tool_calls';
	return 'stop';
}

interface RawToolCall {
	id: string;
	name: string;
	args: string;
}

function finalizeToolCalls(calls: Map<number, RawToolCall>): ToolCall[] {
	return [...calls.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([index, call]) => ({
			id: call.id.length > 0 ? call.id : `call_${index}`,
			name: call.name,
			arguments: parseArguments(call.args)
		}));
}

function parseUsage(value: unknown): TokenUsage | undefined {
	const usage = asRecord(value);
	if (typeof usage.prompt_tokens !== 'number' && typeof usage.completion_tokens !== 'number') {
		return undefined;
	}
	return {
		...(typeof usage.prompt_tokens === 'number' ? { inputTokens: usage.prompt_tokens } : {}),
		...(typeof usage.completion_tokens === 'number'
			? { outputTokens: usage.completion_tokens }
			: {})
	};
}

/**
 * Parse an OpenAI-compatible chat completion response into ModelEvents.
 * Accepts a server-sent event stream (`data: {...}` lines, `[DONE]`) or a
 * single JSON completion body.
 */
export async function* parseChatCompletionStream(
	body: ReadableStream<Uint8Array> | string
): AsyncGenerator<ModelEvent> {
	if (!(body instanceof ReadableStream)) {
		yield* parseTextResponse(body);
		return;
	}

	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	const pending: ModelEvent[] = [];
	const toolCalls = new Map<number, RawToolCall>();
	let finishReason: unknown;
	let usage: TokenUsage | undefined;
	let sawData = false;

	const processLine = (line: string): void => {
		const trimmed = line.trim();
		if (!trimmed.startsWith('data:')) return;
		sawData = true;
		const data = trimmed.slice(5).trim();
		if (data === '[DONE]') return;
		let chunk: Record<string, unknown>;
		try {
			chunk = asRecord(JSON.parse(data));
		} catch {
			return;
		}
		const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
		const choice = asRecord(choices[0]);
		const delta = asRecord(choice.delta);
		if (typeof delta.content === 'string' && delta.content.length > 0) {
			pending.push({ type: 'text', delta: delta.content });
		}
		if (Array.isArray(delta.tool_calls)) {
			for (const part of delta.tool_calls) {
				const record = asRecord(part);
				const index = typeof record.index === 'number' ? record.index : 0;
				const current = toolCalls.get(index) ?? { id: '', name: '', args: '' };
				if (typeof record.id === 'string' && record.id.length > 0) current.id = record.id;
				const fn = asRecord(record.function);
				if (typeof fn.name === 'string') current.name += fn.name;
				if (typeof fn.arguments === 'string') current.args += fn.arguments;
				toolCalls.set(index, current);
			}
		}
		if (choice.finish_reason !== undefined && choice.finish_reason !== null) {
			finishReason = choice.finish_reason;
		}
		const parsedUsage = parseUsage(chunk.usage);
		if (parsedUsage !== undefined) usage = parsedUsage;
	};

	const drainLines = function* (): Generator<ModelEvent> {
		while (pending.length > 0) yield pending.shift()!;
	};

	try {
		while (true) {
			const { value, done } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });
			let newline = buffer.indexOf('\n');
			while (newline >= 0) {
				processLine(buffer.slice(0, newline));
				buffer = buffer.slice(newline + 1);
				newline = buffer.indexOf('\n');
			}
			yield* drainLines();
		}
		buffer += decoder.decode();
	} finally {
		reader.releaseLock();
	}

	if (!sawData) {
		// Not an SSE stream: try a complete JSON body (for example a JSON error
		// or a provider without streaming).
		yield* parseTextResponse(buffer);
		return;
	}
	if (buffer.trim().length > 0) processLine(buffer);
	yield* drainLines();
	const calls = finalizeToolCalls(toolCalls);
	for (const call of calls) {
		yield { type: 'toolCall', id: call.id, name: call.name, arguments: call.arguments };
	}
	yield {
		type: 'done',
		stopReason: mapStopReason(finishReason, calls.length > 0),
		...(usage !== undefined ? { usage } : {})
	};
}

async function* parseTextResponse(text: string): AsyncGenerator<ModelEvent> {
	if (text.trim().length === 0) {
		yield { type: 'done', stopReason: 'stop' };
		return;
	}
	// Sometimes the text is an SSE stream read as a single string.
	if (text.includes('data:')) {
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode(text));
				controller.close();
			}
		});
		yield* parseChatCompletionStream(stream);
		return;
	}
	let response: Record<string, unknown>;
	try {
		response = asRecord(JSON.parse(text));
	} catch {
		yield {
			type: 'done',
			stopReason: 'error',
			error: 'The provider response is not valid JSON.'
		};
		return;
	}
	const choices = Array.isArray(response.choices) ? response.choices : [];
	const choice = asRecord(choices[0]);
	const message = asRecord(choice.message);
	const content = typeof message.content === 'string' ? message.content : '';
	if (content.length > 0) yield { type: 'text', delta: content };
	const calls: ToolCall[] = [];
	if (Array.isArray(message.tool_calls)) {
		for (const part of message.tool_calls) {
			const record = asRecord(part);
			const fn = asRecord(record.function);
			if (typeof fn.name !== 'string') continue;
			calls.push({
				id: typeof record.id === 'string' ? record.id : `call_${calls.length}`,
				name: fn.name,
				arguments: parseArguments(typeof fn.arguments === 'string' ? fn.arguments : '{}')
			});
		}
	}
	for (const call of calls) yield { type: 'toolCall', ...call };
	const usage = parseUsage(response.usage);
	yield {
		type: 'done',
		stopReason: mapStopReason(choice.finish_reason, calls.length > 0),
		...(usage !== undefined ? { usage } : {})
	};
}

export interface HttpProviderOptions {
	baseUrl: string;
	apiKey: string;
	model: string;
	/** Injectable fetch for tests. Default: global fetch. */
	fetchImpl?: typeof fetch;
}

export function chatCompletionsUrl(baseUrl: string): string {
	return `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
}

/** Create an AiProvider that calls an OpenAI-compatible chat completions API. */
export function createHttpProvider(options: HttpProviderOptions): AiProvider {
	const fetchImpl = options.fetchImpl ?? fetch;
	return {
		async *chat(req: AiChatRequest): AsyncIterable<ModelEvent> {
			const response = await fetchImpl(chatCompletionsUrl(options.baseUrl), {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					authorization: `Bearer ${options.apiKey}`
				},
				body: JSON.stringify(buildChatBody(options.model, req)),
				signal: req.signal
			});
			if (!response.ok) {
				throw new Error(`AI provider request failed with status ${response.status}.`);
			}
			if (response.body === null) {
				yield* parseChatCompletionStream(await response.text());
				return;
			}
			yield* parseChatCompletionStream(response.body);
		}
	};
}
