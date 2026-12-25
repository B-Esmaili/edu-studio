// Server-side AI chat proxy logic (AI-001, docs section 16.1). The route in
// src/routes/api/ai/chat/+server.ts is a thin wrapper around handleChatRequest.
// The response is one JSON turn: { text?, toolCalls?, usage? }.

import type { ProviderConfig } from './providerConfig.ts';

interface IncomingTool {
	name?: unknown;
	description?: unknown;
	parameters?: unknown;
}

interface IncomingMessage {
	role?: unknown;
	content?: unknown;
	toolCalls?: Array<{ id?: unknown; name?: unknown; arguments?: unknown }>;
	toolCallId?: unknown;
	name?: unknown;
}

export interface ChatProxyDeps {
	/** Null when no provider key is configured. */
	provider: ProviderConfig | null;
	fetch: typeof fetch;
}

function errorResponse(status: number, code: string, detail?: string): Response {
	return new Response(
		JSON.stringify({ error: detail ? `${code}: ${detail}` : code }),
		{ status, headers: { 'content-type': 'application/json' } }
	);
}

export async function handleChatRequest(
	request: Request,
	{ provider, fetch }: ChatProxyDeps
): Promise<Response> {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return errorResponse(400, 'AI_REQUEST_INVALID', 'body must be JSON');
	}
	if (body === null || typeof body !== 'object' || Array.isArray(body)) {
		return errorResponse(400, 'AI_REQUEST_INVALID', 'body must be an object');
	}
	const payload = body as {
		system?: unknown;
		messages?: unknown;
		tools?: unknown;
	};
	if (typeof payload.system !== 'string' || !Array.isArray(payload.messages)) {
		return errorResponse(400, 'AI_REQUEST_INVALID', 'system and messages are required');
	}
	if (!provider) return errorResponse(503, 'AI_PROVIDER_NOT_CONFIGURED');

	const incomingMessages = payload.messages as IncomingMessage[];
	const incomingTools = Array.isArray(payload.tools) ? (payload.tools as IncomingTool[]) : [];
	const messages: Record<string, unknown>[] = [{ role: 'system', content: payload.system }];
	for (const message of incomingMessages) {
		const role = typeof message.role === 'string' ? message.role : 'user';
		if (role === 'assistant' && Array.isArray(message.toolCalls) && message.toolCalls.length > 0) {
			messages.push({
				role: 'assistant',
				content: typeof message.content === 'string' ? message.content : null,
				tool_calls: message.toolCalls.map((call) => ({
					id: typeof call.id === 'string' ? call.id : 'call',
					type: 'function',
					function: {
						name: typeof call.name === 'string' ? call.name : '',
						arguments: JSON.stringify(call.arguments ?? {})
					}
				}))
			});
		} else if (role === 'tool') {
			messages.push({
				role: 'tool',
				tool_call_id: typeof message.toolCallId === 'string' ? message.toolCallId : '',
				content: typeof message.content === 'string' ? message.content : ''
			});
		} else {
			messages.push({
				role,
				content: typeof message.content === 'string' ? message.content : ''
			});
		}
	}

	const tools = incomingTools
		.filter((tool) => typeof tool.name === 'string')
		.map((tool) => ({
			type: 'function',
			function: {
				name: String(tool.name),
				description: typeof tool.description === 'string' ? tool.description : '',
				parameters:
					tool.parameters && typeof tool.parameters === 'object'
						? tool.parameters
						: { type: 'object', properties: {} }
			}
		}));

	let upstream: Response;
	try {
		upstream = await fetch(`${provider.baseUrl}/chat/completions`, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				authorization: `Bearer ${provider.apiKey}`
			},
			body: JSON.stringify({
				model: provider.model,
				messages,
				...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
				stream: false
			}),
			signal: request.signal
		});
	} catch (error) {
		return errorResponse(
			502,
			'AI_PROVIDER_ERROR',
			error instanceof Error ? error.message : String(error)
		);
	}
	if (!upstream.ok) return errorResponse(502, 'AI_PROVIDER_ERROR', `status ${upstream.status}`);

	const result = (await upstream.json()) as {
		choices?: Array<{
			message?: {
				content?: string | null;
				tool_calls?: Array<{
					id?: string;
					function?: { name?: string; arguments?: string };
				}>;
			};
		}>;
		usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
	};
	const choice = result.choices?.[0]?.message;
	const toolCalls: { name: string; arguments: unknown }[] = [];
	for (const call of choice?.tool_calls ?? []) {
		const name = call.function?.name;
		if (typeof name !== 'string') continue;
		let args: unknown = {};
		try {
			args = call.function?.arguments ? JSON.parse(call.function.arguments) : {};
		} catch {
			args = {};
		}
		toolCalls.push({ name, arguments: args });
	}
	return new Response(
		JSON.stringify({
			...(typeof choice?.content === 'string' && choice.content.length > 0
				? { text: choice.content }
				: {}),
			...(toolCalls.length > 0 ? { toolCalls } : {}),
			...(result.usage
				? {
						usage: {
							inputTokens: result.usage.prompt_tokens,
							outputTokens: result.usage.completion_tokens,
							totalTokens: result.usage.total_tokens
						}
					}
				: {})
		}),
		{ status: 200, headers: { 'content-type': 'application/json' } }
	);
}
