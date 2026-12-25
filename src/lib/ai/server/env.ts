// Server-only provider settings from SvelteKit private env (src/env.ts).
// This file sits in a /server/ folder and imports $app/env/private, so it
// cannot be bundled into the browser.

import {
	AI_API_KEY,
	AI_BASE_URL,
	AI_MODEL,
	OPENAI_API_KEY,
	OPENAI_BASE_URL
} from '$app/env/private';
import { resolveProviderConfig, type ProviderConfig } from './providerConfig.ts';

export function serverProviderConfig(): ProviderConfig | null {
	return resolveProviderConfig({
		AI_API_KEY,
		OPENAI_API_KEY,
		AI_BASE_URL,
		OPENAI_BASE_URL,
		AI_MODEL
	});
}
