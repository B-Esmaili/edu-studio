# ADR-015: AI tool server file is `ai/tools/toolServer.ts`

| Field | Value |
|---|---|
| Status | accepted |
| Date | 2026-12-25 |
| Deciders | Phase 3 AI slice implementation |
| Related | blueprint section 16.3 and task AI-002, AI-003 |

## Context

The blueprint names the AI tool server module `ai/tools/server.ts`. The studio runs the tool loop in the browser (client loop + `/api/ai/chat` proxy, section 16.2) and imports the tool server from `ai/session.ts`, which is imported by the Svelte UI. SvelteKit 3 treats a file named `server.ts` as server-only code. The build failed with `server_only_import` for `#lib/ai/tools/server.ts`.

## Decision

Rename the file to `src/lib/ai/tools/toolServer.ts`. Its behaviour and exports do not change. The file stays free of browser-only and server-only APIs: it is pure TypeScript over `core` services, so the client loop and the eval runner can both use it.

## Alternatives

| Option | Why not chosen |
|---|---|
| Keep `server.ts` and pass the tool loop through a server route | Breaks the chosen client-loop design and live preview; needs a second loop for evals |
| Move the tool server to `ai/server/tools.ts` | The path is still under a folder named `server`, and the module is not a server route; only the file name rule applies, but a plain name is clearer |
| Add `+` route namespace files | The tool server is a library, not a route |

## Consequences

- Good: the client loop, tests and evals share one tool server; SvelteKit build passes.
- Cost: the blueprint section 16.3 path and AI-002/AI-003 evidence text say `toolServer.ts`. The file name differs from the original blueprint text.
- Follow-up: keep this name for the tool server module. If a server route later needs the tool server, it imports the same file.
