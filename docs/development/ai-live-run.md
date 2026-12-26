# AI live run (real provider)

This run closes the last open P3 exit criterion: with a real provider, the app builds a scene through tools in English and Persian, previews it with the real renderer, and repairs one injected error.

The run is a Playwright test that drives the real studio page in headless Edge and calls the real `/api/ai/chat` proxy with a real model. Tests are in `tests/live/ai-live.spec.ts`.

## 1. Set the provider key

The proxy route `/api/ai/chat` reads these server-side variables:

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `AI_API_KEY` | yes | none | Provider API key. The tests skip when it is empty. |
| `AI_BASE_URL` | no | `https://api.openai.com/v1` | OpenAI-compatible base URL (chat completions endpoint). |
| `AI_MODEL` | no | `gpt-4o-mini` | Model name. It must support tool calling (function calling). |

Pick one method:

**Option A: `.env` file (easiest).**

```bash
cp .env.example .env
# Edit .env and set AI_API_KEY=sk-...
```

`vite.config.ts` loads `AI_*` values from `.env` and `.env.local` into `process.env` for the dev server. Real shell variables win over `.env`. `.env` is in `.gitignore`; never commit it.

**Option B: shell variables.**

Git Bash:

```bash
AI_API_KEY=sk-... bun run test:live
```

PowerShell:

```powershell
$env:AI_API_KEY = "sk-..."
bun run test:live
```

For another provider, also set `AI_BASE_URL` and `AI_MODEL`, for example:

```bash
AI_API_KEY=... AI_BASE_URL=https://api.example.com/v1 AI_MODEL=some-tool-model bun run test:live
```

## 2. Run the live tests

```bash
bun run test:live
```

This uses `playwright.live.config.ts`. It starts its own dev server on `127.0.0.1:4174` (so a normal dev server on 4173 can stay open) and passes the `AI_*` variables to it. The browser is the installed Microsoft Edge (`channel: 'msedge'`) with software WebGL. Set `PW_CHANNEL` to change the browser channel.

Without `AI_API_KEY`, all three tests skip with a message and the run exits cleanly. This is not a pass of the exit criterion; it only shows that the harness is wired.

## 3. What the run checks

Each test loads a blank scene through the Load JSON button, sends one prompt in the AI panel, waits for the turn to finish, and then checks the result.

| Test | Turn | Checks |
|---|---|---|
| EN build | English prompt: sphere `ball`, arrow `pointer` from (0,0,0) to (2,1,0), text label `a`, arrow tip animation over 2 s, render a preview at t = 1 s | Saved scene JSON has at least one sphere, one arrow, one text node and one animation; the AI panel shows a PNG preview (`data:image/png;base64,`); no error diagnostics in the diagnostics panel; no error alert. |
| FA build | Same prompt in Persian, content language select set to `fa` | Same scene checks; the content language select stays `fa`; no error diagnostics. |
| EN repair | English prompt plus "If a patch is rejected, read the diagnostics and fix the patch." | The test rewrites the first `apply_patch` tool call in the first provider response so it carries one invalid op (`addNode` of `primitive.cone`, an unknown node type). The tool log shows one `apply_patch` result with `data-ok="false"` and a later `apply_patch` result with `data-ok="true"`; the preview renders; the saved scene passes the same checks; no error diagnostics. |

How the injection works: the test intercepts `**/api/ai/chat` with `page.route`, fetches the real response through `route.fetch()`, and rewrites the first `apply_patch` call with `injectBadPatch` from `tests/helpers/liveInject.ts`. Only the first response that contains an `apply_patch` call is changed. The patch engine rejects the bad op atomically with `NODE_TYPE_UNKNOWN`, the tool result goes back to the real model, and the real model must repair the scene on a later turn. `tests/unit/ai/liveInject.test.ts` covers the SSE and JSON rewrite with a synthetic stream.

## 4. Before you report the result

- Record the provider, model and date next to the P3 row in `docs/roadmap/status.md`.
- A real run costs money and takes time. Each turn can make several tool calls; the session loop stops after 16 tool calls or 3 repeated failures of one error code.
- If the model does not call `render_preview`, the preview check fails. The system prompt asks for a preview after a coherent step; keep the "render a preview" sentence in the prompt.
- If the model does not call `apply_patch` at all, the repair test fails with "the model did not call apply_patch in the first response". Use a model with reliable function calling.
- Provider or network failures show as `AI_UPSTREAM_ERROR` or `AI_UPSTREAM_UNREACHABLE` in the AI panel alert.

## 5. Harness self-test without a real key (optional)

To check the wiring (`.env` loading, proxy, UI, preview, injection, log markers) without a real provider, point the dev server at a local OpenAI-compatible mock and use any dummy key:

```bash
AI_API_KEY=dummy AI_BASE_URL=http://127.0.0.1:8799/v1 bun run test:live
```

The mock must stream `chat/completions` responses with `tool_calls`. This only proves the harness; it is not the P3 real-provider run.

## Limits

- Tests assert that the scene is valid and contains the expected node types and an animation. They do not check the exact visual result of the model's scene (only that a real PNG preview was rendered).
- The repair injection depends on the provider using the OpenAI chat completions stream format. Plain JSON completions are supported too. Providers with a different wire format need their own adapter and injector.

## 6. Result (2026-12-26)

The real-provider run passed 3/3 with an OpenAI-compatible provider, model `comp/deepseek-v4-flash`:

- EN build + preview: pass.
- FA build + preview: pass.
- EN repair of one injected bad patch: pass.

The first run failed EN and FA with "The turn reached its tool call limit": the model spent the 16 tool calls probing patch op names, because the scene guide did not list them. The fix was in the prompt, not the test: `sceneGuide.md` now has "Node fields" and "Patch format (apply_patch)" sections with all op names, shapes and one complete example, and `system.md` points to them (prompt version 2).
