// Browser provider that talks to the /api/ai/chat proxy (AI-001). The proxy
// holds the API key; this provider only moves messages and tool calls.

import type { AiProvider, ModelEvent, TokenUsage, ToolCall } from '../provider.ts';

export interface HttpProviderOptions {
	endpoint?: string;
	fetchImpl?: typeof fetch;
}

interface ProxyResponse {
	text?: string;
	toolCalls?: { name: string; arguments: unknown }[];
	usage?: TokenUsage;
	error?: string;
}

export function createHttpProvider(options: HttpProviderOptions = {}): AiProvider {
	const endpoint = options.endpoint ?? '/api/ai/chat';
	const fetchImpl = options.fetchImpl ?? fetch;
	let counter = 0;
	return {
		async *chat(req): AsyncIterable<ModelEvent> {
			const response = await fetchImpl(endpoint, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					system: req.system,
					messages: req.messages,
					tools: req.tools.map((tool) => ({
						name: tool.name,
						description: tool.description,
						parameters: tool.inputSchema
					}))
				}),
				signal: req.signal
			});
			if (!response.ok) {
				const detail = (await response.json().catch(() => null)) as { error?: unknown } | null;
				const reason = typeof detail?.error === 'string' ? detail.error : '';
				throw new Error(
					`AI proxy failed with status ${response.status}${reason ? `: ${reason}` : ''}`
				);
			}
			const payload = (await response.json()) as ProxyResponse;
			if (payload.error) throw new Error(payload.error);
			if (typeof payload.text === 'string' && payload.text.length > 0) {
				yield { type: 'text', text: payload.text };
			}
			for (const call of payload.toolCalls ?? []) {
				counter += 1;
				const toolCall: ToolCall = {
					id: `call_${counter}`,
					name: call.name,
					arguments: call.arguments
				};
				yield { type: 'toolCall', call: toolCall };
			}
			yield {
				type: 'done',
				...(payload.usage ? { usage: payload.usage } : {})
			};
		}
	};
}
