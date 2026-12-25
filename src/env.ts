// Private server environment variables (SvelteKit 3 `defineEnvVars`).
// Set them in `.env` / `.env.local` for development, or in the server
// environment for production. The AI proxy reads them from `$app/env/private`.

import { defineEnvVars } from '@sveltejs/kit/env';

/** Empty or whitespace-only values count as not set. */
function optional(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}

export const variables = defineEnvVars({
	AI_API_KEY: {
		description: 'API key for the AI chat provider (optional; without a key the proxy returns 503).',
		schema: optional
	},
	OPENAI_API_KEY: {
		description: 'Fallback API key for the AI chat provider when AI_API_KEY is not set.',
		schema: optional
	},
	AI_BASE_URL: {
		description: 'OpenAI-compatible base URL for the AI provider (default https://api.openai.com/v1).',
		schema: optional
	},
	OPENAI_BASE_URL: {
		description: 'Fallback base URL when AI_BASE_URL is not set.',
		schema: optional
	},
	AI_MODEL: {
		description: 'Model name sent to the AI provider (default gpt-4o-mini).',
		schema: optional
	}
});
