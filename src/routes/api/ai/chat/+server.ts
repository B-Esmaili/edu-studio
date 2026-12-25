// Thin server proxy for AI chat (AI-001, docs section 16.1). Provider keys
// stay server-side: src/env.ts declares them and this route reads them through
// $app/env/private (src/lib/ai/server/env.ts). The response is one JSON turn:
// { text?, toolCalls?, usage? }.

import { serverProviderConfig } from '#lib/ai/server/env.ts';
import { handleChatRequest } from '#lib/ai/server/proxy.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ request, fetch }) =>
	handleChatRequest(request, { provider: serverProviderConfig(), fetch });
