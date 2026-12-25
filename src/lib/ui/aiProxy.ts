// Browser AI provider that calls the /api/ai/chat proxy (docs section 16.1).
// The API key stays on the server in the proxy route.

import { parseChatCompletionStream } from '../ai/providers/httpProvider.ts';
import type { AiChatRequest, AiProvider, ModelEvent } from '../ai/providers/provider.ts';

export function createProxyProvider(endpoint = '/api/ai/chat', fetchImpl: typeof fetch = fetch): AiProvider {
	return {
		async *chat(req: AiChatRequest): AsyncIterable<ModelEvent> {
			const response = await fetchImpl(endpoint, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ system: req.system, messages: req.messages, tools: req.tools }),
				signal: req.signal
			});
			if (!response.ok) {
				let code = `HTTP_${response.status}`;
				let detail = '';
				try {
					const body = (await response.json()) as { error?: string; detail?: string };
					if (typeof body.error === 'string') code = body.error;
					if (typeof body.detail === 'string') detail = body.detail;
				} catch {
					// Keep the status code.
				}
				throw new Error(detail.length > 0 ? `${code}: ${detail}` : code);
			}
			if (response.body === null) {
				yield* parseChatCompletionStream(await response.text());
				return;
			}
			yield* parseChatCompletionStream(response.body);
		}
	};
}
