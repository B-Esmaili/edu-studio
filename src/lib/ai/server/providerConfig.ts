// Provider settings for the AI proxy (AI-001, docs sections 16.1 and 16.6).
// Pure: the server-only SvelteKit env module passes the values in.

export interface ProviderEnv {
	AI_API_KEY?: string;
	OPENAI_API_KEY?: string;
	AI_BASE_URL?: string;
	OPENAI_BASE_URL?: string;
	AI_MODEL?: string;
}

export interface ProviderConfig {
	apiKey: string;
	baseUrl: string;
	model: string;
}

export const DEFAULT_PROVIDER_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_PROVIDER_MODEL = 'gpt-4o-mini';

function clean(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}

/** Resolve the provider settings; null when no API key is set. */
export function resolveProviderConfig(env: ProviderEnv): ProviderConfig | null {
	const apiKey = clean(env.AI_API_KEY) ?? clean(env.OPENAI_API_KEY);
	if (!apiKey) return null;
	const baseUrl = (
		clean(env.AI_BASE_URL) ??
		clean(env.OPENAI_BASE_URL) ??
		DEFAULT_PROVIDER_BASE_URL
	).replace(/\/+$/, '');
	const model = clean(env.AI_MODEL) ?? DEFAULT_PROVIDER_MODEL;
	return { apiKey, baseUrl, model };
}
