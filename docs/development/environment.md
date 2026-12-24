# Development environment

Last update: 2026-12-24

## Toolchain

| Tool | Version / policy |
|---|---|
| Bun | 1.3.14 (package manager and script runner; `bun.lock` is the only lockfile) |
| SvelteKit / Svelte | 3.2.x / 5.57.x (runes only) |
| TypeScript | 6.0.x strict |
| Vite | 8.3.x |
| Vitest | 5.1.x unit and contract tests (`bun run test`) |
| Playwright | 1.66.x (`@playwright/test`); browser tests under `tests/visual/` (`bun run test:visual`) |

## Visual test browser (pinned)

Visual goldens are generated only in one pinned environment:

- Browser: Chromium from the installed Playwright version. The Phase 0 spike used Chromium 159.
- Renderer flags: `--use-angle=swiftshader --enable-unsafe-swiftshader --disable-gpu-sandbox` (software WebGL).
- Record any browser version update together with the golden refresh in the same change.

Golden refresh rule: regenerate reference images only with reviewer approval, and note the reason in the commit message.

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
- `bun run bench` - expression and text layout timing smoke
- `bun run build` - production build
- CI runs check, unit and visual jobs (`.github/workflows/ci.yml`).
