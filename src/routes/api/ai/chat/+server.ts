// Thin AI proxy route (docs section 16.1, AI-001).
//
// The browser sends { system, messages, tools } and receives the upstream
// server-sent event stream or JSON response. The provider API key stays in the
// server environment (AI_API_KEY). Configuration:
//   AI_API_KEY   provider key (required)
//   AI_BASE_URL  OpenAI-compatible base URL (default https://api.openai.com/v1)
//   AI_MODEL     model name (default gpt-4o-mini)

import type { RequestEvent } from '@sveltejs/kit';
import { buildChatBody, chatCompletionsUrl } from '../../../../lib/ai/providers/httpProvider.ts';
import type { ChatMessage, ToolDefinition } from '../../../../lib/ai/providers/provider.ts';

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';
const MAX_BODY_BYTES = 512 * 1024;

function jsonError(status: number, error: string, detail?: string): Response {
	return new Response(
		JSON.stringify({ error, ...(detail !== undefined ? { detail } : {}) }),
		{
			status,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		}
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export async function POST(event: RequestEvent): Promise<Response> {
	const apiKey = process.env.AI_API_KEY ?? '';
	if (apiKey.length === 0) {
		return jsonError(500, 'AI_NOT_CONFIGURED', 'Set AI_API_KEY on the server.');
	}
	let bodyText: string;
	try {
		bodyText = await event.request.text();
	} catch {
		return jsonError(400, 'AI_BAD_REQUEST', 'The request body could not be read.');
	}
	if (bodyText.length > MAX_BODY_BYTES) {
		return jsonError(413, 'AI_REQUEST_TOO_LARGE');
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(bodyText);
	} catch {
		return jsonError(400, 'AI_BAD_REQUEST', 'The request body is not valid JSON.');
	}
	if (
		!isRecord(parsed) ||
		typeof parsed.system !== 'string' ||
		!Array.isArray(parsed.messages) ||
		!Array.isArray(parsed.tools)
	) {
		return jsonError(400, 'AI_BAD_REQUEST', 'Expected { system, messages, tools }.');
	}

	const baseUrl = process.env.AI_BASE_URL ?? DEFAULT_BASE_URL;
	const model = process.env.AI_MODEL ?? DEFAULT_MODEL;
	const upstream = buildChatBody(model, {
		system: parsed.system,
		messages: parsed.messages as ChatMessage[],
		tools: parsed.tools as ToolDefinition[]
	});

	let response: Response;
	try {
		response = await fetch(chatCompletionsUrl(baseUrl), {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				authorization: `Bearer ${apiKey}`
			},
			body: JSON.stringify(upstream),
			signal: event.request.signal
		});
	} catch {
		return jsonError(502, 'AI_UPSTREAM_UNREACHABLE');
	}

	if (!response.ok) {
		return jsonError(502, 'AI_UPSTREAM_ERROR', `Upstream status ${response.status}.`);
	}
	if (response.body === null) {
		return new Response(await response.text(), {
			status: 200,
			headers: {
				'content-type': response.headers.get('content-type') ?? 'application/json; charset=utf-8',
				'cache-control': 'no-cache'
			}
		});
	}
	return new Response(response.body, {
		status: 200,
		headers: {
			'content-type': response.headers.get('content-type') ?? 'text/event-stream; charset=utf-8',
			'cache-control': 'no-cache'
		}
	});
}
