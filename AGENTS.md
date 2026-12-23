You are able to use the Svelte MCP server, where you have access to comprehensive Svelte 5 and SvelteKit documentation. Here's how to use the available tools effectively:

## Available Svelte MCP Tools:

### 1. list-sections

Use this FIRST to discover all available documentation sections. Returns a structured list with titles, use_cases, and paths.
When asked about Svelte or SvelteKit topics, ALWAYS use this tool at the start of the chat to find relevant sections.

### 2. get-documentation

Retrieves full documentation content for specific sections. Accepts single or multiple sections.
After calling the list-sections tool, you MUST analyze the returned documentation sections (especially the use_cases field) and then use the get-documentation tool to fetch ALL documentation sections that are relevant for the user's task.

### 3. svelte-autofixer

Analyzes Svelte code and returns issues and suggestions.
You MUST use this tool whenever writing Svelte code before sending it to the user. Keep calling it until no issues or suggestions are returned.

### 4. playground-link

Generates a Svelte Playground link with the provided code.
After completing the code, ask the user if they want a playground link. Only call this tool after user confirmation and NEVER if code was written to files in their project.

## Project: edu-studio

SvelteKit + Svelte 5 (runes only) + TypeScript + Threlte + Three.js.

- Package manager: bun. Always use `bun` / `bunx`, never `npm` / `npx`. Install: `bun add <pkg>` (runtime) or `bun add -d <pkg>` (dev), remove: `bun remove <pkg>`. Keep `bun.lock` in sync. Checks: `bun run check`, `bun run build`. Dev server: `bun run dev`.
- Svelte rules: use runes (`$state`, `$derived`, `$effect`, `$props`) and Svelte 5 event attributes (`onclick`). Do not use `export let`, `$:`, `on:click` or `<slot>`. Use snippets.
- SvelteKit 3 modules: `browser`, `dev`, `building` come from `$app/env` (not `$app/environment`). Shared code is imported with `#lib/...` (from package.json `imports`); a `.ts` file needs its extension (`#lib/core/text/shaping.ts`). `allowImportingTsExtensions` is on.
- `vite.config.ts` sets `ssr.noExternal: ['three']`. Keep it, and add other Three.js packages there if SSR fails.
- Read `.agents/skills/threlte/SKILL.md` before adding or editing any Threlte or Three.js code.
- Read `.agents/skills/svelte-core-bestpractices/SKILL.md` and `.agents/skills/svelte-code-writer/SKILL.md` before writing Svelte code.
- After editing any `.svelte` file, run `bunx @sveltejs/mcp svelte-autofixer <file>` and fix all reported issues. Use the MCP `svelte-autofixer` tool instead when the Svelte MCP server is connected.
- Put 3D models and textures in `static/models/` and load them with root-relative URLs such as `/models/name.glb`.

## AI tooling setup (Freebuff)

- Client: Freebuff Desktop. The Svelte CLI list has no Freebuff entry, so `npx sv add ai-tools` ran with `ide:other`. It wrote this `AGENTS.md`.
- Skills live in `.agents/skills/` (Freebuff Desktop reads project skills from there and loads them by name):
  - `svelte-code-writer` - official Svelte skill from `sv add ai-tools`.
  - `svelte-core-bestpractices` - official Svelte skill from `sv add ai-tools`.
  - `threlte` - project skill for Threlte and Three.js.
- MCP servers live in `.agents/mcp.json` (project level):
  - `svelte` - remote HTTP server at `https://mcp.svelte.dev/mcp` (docs lookup, `svelte-autofixer`, `playground-link`).
  - `playwright` - stdio server started with `npx -y @playwright/mcp@latest` (browser checks and screenshots).
- Freebuff CLI reads `.agents/mcp.json` from the project root and asks to trust the `.agents` directory. Freebuff Desktop needs the servers approved in Integrations -> Custom and may need a restart. Until the Svelte MCP tools are available, use `bunx @sveltejs/mcp svelte-autofixer <file>`, `bunx @sveltejs/mcp list-sections` and `bunx @sveltejs/mcp get-documentation <sections>`.
