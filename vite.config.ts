import adapter from '@sveltejs/adapter-auto';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
	// The /api/ai/chat route reads process.env.AI_*. Copy AI_* values from .env
	// (and .env.local) into process.env for the dev/preview server. Real
	// environment variables win over .env values.
	const fileEnv = loadEnv(mode, process.cwd(), 'AI_');
	for (const [key, value] of Object.entries(fileEnv)) {
		if (process.env[key] === undefined && value.length > 0) process.env[key] = value;
	}
	return {
		plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
			// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
			// See https://svelte.dev/docs/kit/adapters for more information about adapters.
			adapter: adapter()
		})
	],
	optimizeDeps: {
		// harfbuzzjs loads its wasm with new URL('harfbuzz.wasm', import.meta.url).
		// Pre-bundling moves the module and breaks that URL, so load it as-is.
		exclude: ['harfbuzzjs']
	},
		ssr: {
			noExternal: ['three']
		}
	};
});
