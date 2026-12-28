# Development environment

Last update: 2026-12-28

## Toolchain

| Tool | Version / policy |
|---|---|
| Bun | 1.3.14 (package manager and script runner; `bun.lock` is the only lockfile) |
| SvelteKit / Svelte | 3.2.x / 5.57.x (runes only; server env via `src/env.ts` and `$app/env/private`) |
| TypeScript | 6.0.x strict |
| Vite | 8.3.x |
| Vitest | 5.1.x unit, contract and module example tests (`bun run test`) |
| Playwright | 1.66.x (`@playwright/test`); browser tests under `tests/visual/` (`bun run test:visual`) |
| mediabunny | 1.66.8 (runtime dependency; added for the EXPORT-001 pre-spike, used by the export pipeline in P10) |

## Visual test browser (pinned)

Visual goldens are generated only in one pinned environment:

- Browser: Chromium from the installed Playwright version. The Phase 0 spike used Chromium 159. The P2/P3 goldens and the EXPORT-001 pre-spike use Playwright Chromium 161 (`Chrome/161.0.8219.4`).
- Renderer flags: `--use-angle=swiftshader --enable-unsafe-swiftshader --disable-gpu-sandbox` (software WebGL).
- Record any browser version update together with the golden refresh in the same change.

Golden refresh rule: regenerate reference images only with reviewer approval, and note the reason in the commit message.

Module example smoke renders (`tests/visual/modules.spec.ts`, SDK-003) use the same pinned Chromium + SwiftShader setup. They do not compare against pixel baselines; they check that each example loads in the studio with no issues and captures a non-empty frame.

Note: the `phase1-slice` pixel baseline was refreshed in the Phase 2 UI change (STUDIO-001 debug shell), because the preview area is now narrower than the full viewport.

## Fonts

Scene fonts are self-hosted TTF files in `static/fonts/` and never loaded from the network at runtime. Checksums are recorded in `src/lib/core/text/fonts/registry.ts` and verified by the browser loader.

| File | sha256 |
|---|---|
| `static/fonts/Vazirmatn-Regular.ttf` | `b69fd4c680b8f3f225feabcc655a2c585d97627b8f5f5c0f9985e894069f3a56` |
| `static/fonts/Vazirmatn-Medium.ttf` | `b986623e4ddef10755e04be39f8ea7bcb1dc08bfe8dd0aa6af395736f256ad4a` |
| `static/fonts/Vazirmatn-Bold.ttf` | `f635fdbea28f265de395ba83b4b1570dcf2f58d13c65469e61903b1c2d2ae723` |

`harfbuzzjs` is pinned exactly to `1.3.0`. Changing that version requires the shaping fixtures (`tests/unit/text/persian.test.ts`) to pass again.

## Checks

- `bun run check` - Svelte + TypeScript diagnostics
- `bun run test` - unit and contract tests (Node)
- `bun run test:visual` - Playwright browser tests (starts a dev server on 127.0.0.1:4173); run `bunx playwright install chromium` once on a new machine
- `bun run schema:gen` - regenerate the IR JSON Schema golden
- `bun run ai-schema:gen` - regenerate the AI tool schema golden (`docs/architecture/schema/ai-tools-v<TOOL_SCHEMA_VERSION>.schema.json`)
- `bun run golden:update` - regenerate the golden frame files in `tests/fixtures/goldens/`
- `bun run bench` - expression and text layout timing smoke
- `bun run ai:live` - live provider acceptance run (P3 exit scenarios; needs `AI_API_KEY` or `OPENAI_API_KEY`; optional `-- --scenario en-scene|fa-scene|repair-injected-error`). Without a key it prints a message and exits 1. The run goes through the same proxy logic as `/api/ai/chat`
- `bun run build` - production build
- `bunx playwright test --update-snapshots` - refresh Playwright pixel baselines (reviewer approval required)
- AI provider settings: private SvelteKit environment variables declared in `src/env.ts` (`defineEnvVars`) and read only in server code through `$app/env/private`. Set `AI_API_KEY` (or `OPENAI_API_KEY`), optional `AI_BASE_URL` (or `OPENAI_BASE_URL`) and optional `AI_MODEL` in `.env` / `.env.local` for development, or in the server environment for production. Without a key, `/api/ai/chat` returns 503 `AI_PROVIDER_NOT_CONFIGURED`. Never put a key in a public variable. See `docs/spike-1-export.md` for export notes
- Module SDK gates: `bunx vitest run tests/contracts tests/modules tests/unit/module` (docs completeness, example gate, registry and sample module); the `modules` CI job runs `bunx vitest run tests/modules`. Module author guide: `docs/modules/module-author-guide.md`
- CI runs check, unit, modules and visual jobs (`.github/workflows/ci.yml`).
