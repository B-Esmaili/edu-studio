# Task status

Last update: 2026-12-25 (Phase 2 complete; Phase 3 AI vertical slice and export pre-spike complete: AI-001..AI-006, EXPORT-001, studio assistant panel, live acceptance runner; live provider run passed all 3 scenarios after prompt v2, Phase 3 exit criterion verified)

| Task | Status | Evidence |
|---|---|---|
| FOUND-001 | done | `tests/contracts/boundaries.test.ts` (9 tests): layer rules from section 5.1, own-folder imports, synthetic violation checks, `#lib` handling, spike isolation |
| FOUND-002 | done | Added `zod` (runtime), `vitest`, `@types/node`, `@playwright/test` (dev); `vitest.config.ts`, `playwright.config.ts` |
| FOUND-003 | done (as part of blueprint) | `docs/architecture/README.md`, `docs/architecture/schema/`, `docs/roadmap/status.md`, `docs/development/environment.md` |
| FOUND-004 | done | Scripts: `check`, `test`, `test:visual`, `bench`, `schema:gen`, `ai-schema:gen`, `golden:update`, `build` in `package.json` |
| SDK-001 | done (Phase 1 scope) | `core/module/{sdk,registry,semver}.ts`: registration, namespace/conflict checks, semver subset, dependency resolution, lookup, unregister; `tests/unit/module/registry.test.ts` (21 tests), `semver.test.ts` (22 tests). Contracts frozen for Phase 1 |
| IR-007 | done | `ModuleRegistry.capabilityDescriptor()` and `describe()` in `core/module/registry.ts`; `tests/unit/module/registry.test.ts` (`capabilityDescriptor` and `describe` suites) |
| I18N-001 | done | `core/i18n/{locale,catalog,t,t.ts}` and `catalogs/{en,fa}.ts`; `tests/unit/i18n/i18n.test.ts`; en/fa key parity in `tests/contracts/diagnostic-catalog.test.ts` |
| I18N-004 | done | Diagnostic localization plumbing in `core/i18n/t.ts`; `tests/unit/i18n/i18n.test.ts` (`diagnostic localization` suite) |
| TEXT-001 | done (single-line Phase 1 scope) | `core/text/{itemize,bidi,shape,layout,index}.ts`; `tests/unit/text/text.test.ts` (21 tests); `tests/unit/text/persian.test.ts` (16 tests). Wrap/alignment was added by TEXT-004 |
| TEXT-002 | done | `core/text/fonts/{registry,provider,preflight}.ts`, `core/text/loaders/browser.ts` (FontFace + raw bytes, sha256 check); Vazirmatn 400/500/700 registered |
| TEXT-003 | done | `core/text/coverage.ts` (nominal glyph preflight, `TEXT_GLYPH_MISSING`), Persian normalization rules; covered in `text.test.ts` and `persian.test.ts` |
| TEXT-006 | done | `render/overlay/canvasText.ts` (`Path2D` glyph cache, baseline placement); `tests/unit/render/canvasText.test.ts` (7 tests) |
| TEXT-007 | done (adapter path) | `render/threlte/textMesh.ts` builds shaped glyph mesh through `THREE.ShapePath` + `ExtrudeGeometry`; neutral extrusion is GEOM-006 (P4) |
| PERSIAN-001 | done | `core/text/__fixtures__/persian.json` (10 fixtures: six spike samples, salam, Persian letters, bracket, mixed question), golden glyph counts/runs/width/key glyph IDs; `tests/unit/text/persian.test.ts` (16 tests) |
| PERSIAN-002 | done | RTL bracket mirroring (`(دنیا)` inside `سلام`) and mixed Persian/Latin digit fixtures; HarfBuzz mirrors brackets in the shaped run, `resolveBidi().mirroredText` is informational only |
| TEST-001 | done | `vitest.config.ts`, `playwright.config.ts`, `tests/visual/smoke.spec.ts` (2 tests: render + capture, resize) and `tests/visual/goldens.spec.ts` (1 test, TEST-002), `.github/workflows/ci.yml` (check, unit, visual jobs) |
| TEST-002 | done | Golden scene harness `tests/support/goldenScene.ts` + `scripts/update-goldens.ts` (`bun run golden:update`): two golden scenes (`phase1-slice`, `golden-lines` with dashed/solid lines, camera, timeline group) produce rounded frame/track JSON goldens in `tests/fixtures/goldens/`; `tests/unit/scene/golden.test.ts` (2 tests); pixel diff tooling `tests/support/pixelDiff.ts` (`diffRgba`: counts, ratio, max/mean delta, bounding box, threshold/alpha) with `tests/unit/render/pixelDiff.test.ts` (4 tests); Playwright golden `tests/visual/goldens.spec.ts` compares `.scene-view` with pinned Chromium + SwiftShader against `tests/visual/goldens.spec.ts-snapshots/phase1-slice-chromium-win32.png` (`maxDiffPixelRatio: 0.01`); baseline replay passes. Only the home scene has a pixel baseline (no route renders arbitrary scenes yet) |
| TEST-004 | done | `tests/contracts/static-checks.test.ts` (5 tests): no `Math.random`/`Date.now` in core, no DOM globals in pure core, no hard-coded UI strings in routes; diagnostic en/fa parity in `diagnostic-catalog.test.ts` |
| RENDER-001 | done (v0 scope) | `core/scene/frame.ts` (`FrameState`, `RenderItem`, `OverlayFrame`), `render/threlte/{binder,geometryBridge,materials}.ts`; tests in `tests/unit/render/binder.test.ts` (now 16 tests in total; creation cases are part of it, diff/cleanup cases under RENDER-002, line cases under RENDER-006) |
| RENDER-003 | done | `render/threlte/{SceneView.svelte,SceneStage.svelte,sceneViewApi.ts}`: `<Canvas autoRender={false} renderMode="manual">`, manual render task, `renderAt(t)`, `capture()`, resize observer, dev hook `window.__eduStudio`; homepage preview renders `tests/fixtures/scenes/phase1-slice.eduscene.json`; `smoke.spec.ts` passes in headless Chromium |
| RENDER-004 | done | `render/overlay/overlayRenderer.ts`: `computeOverlaySize` (dpr cap 2), `resizeOverlayCanvas`, `drawOverlayFrame` (screen/world text, order sort, target scaling) |
| IR-001 | done | `core/ir/{ids,version,schema,types}.ts`; golden `docs/architecture/schema/edu-scene-v1.schema.json`; `tests/unit/ir/schema.test.ts` (37 tests); `tests/contracts/schema-golden.test.ts` (1 test) |
| IR-002 | done | `core/ir/diagnostics.ts` (63 codes), `core/i18n/catalogs/{en,fa}.ts`, `core/i18n/catalog.ts`; `tests/contracts/diagnostic-catalog.test.ts` (11 tests) |
| IR-003 | done (Phase 1 scope) | `core/scene/validate.ts`; `tests/unit/scene/validate.test.ts` (30 tests). Text, math, geometry and conflict passes come with their owning services |
| EXPR-001 | done | `core/expr/{ast,lexer,parser}.ts`; `tests/unit/expr/parser.test.ts` (16 tests) |
| EXPR-002 | done | `core/expr/{types,builtins,typecheck,evaluate,index}.ts`; `tests/unit/expr/typecheck-evaluate.test.ts` (17 tests) |
| EXPR-003 | done | `core/expr/typecheck.ts` (`self`, `node[id]`, `sim[id]` path checks, `collectExpressionReferences`), `core/scene/validate.ts` (self/node/sim lookups, node dependency cycles); `typecheck-evaluate.test.ts` (5 new tests), `validate.test.ts` (4 new tests) |
| IR-006 | done | `core/scene/{compile,evaluate,runtime,frame}.ts`, `core/modules/core/{nodes,registry,index}.ts`, `core/ir/nodeProps.ts`, `core/util/mat4.ts`; `tests/unit/scene/compile.test.ts` (11 tests: fixture compile, setting defaults, unknown props, unregistered module, font and glyph diagnostics, locale fallback, missing text, second active camera, `LIMIT_GLYPHS`, compile determinism); `tests/unit/scene/evaluate.runtime.test.ts` (15 tests: `FrameState` output, authored camera and lights, parameter overrides, derived nodes, evaluator-backed node types, `$sim` bindings, item order, `runtime.evaluate` parity, `runtime.layoutText`, `SceneCompileError`); the temporary `render/demo/phase1Slice.ts` adapter and its test are removed and the home page renders a `CompiledScene` |
| TEST-003 | done | Reusable scaffolding `tests/support/determinism.ts` (`canonicalJson`, `reverseKeys`, `expectStable`, `expectKeyOrderInvariant`, `expectTimeOrderIndependent`); `tests/unit/scene/determinism.test.ts` (8 tests: repeated compile, repeated/permuted `evaluate(t)`, reused vs fresh runtime, `evaluateFrame` vs runtime, document key-order independence, save/load round trip with identical bytes and frames, timeline compile stability, post-serialization compile). Found and fixed: `CompiledScene.resources.geometryKeys` now uses sorted-key JSON (`stableJson`) |
| TEXT-004 | done (subset UAX #14) | `core/text/linebreak.ts` (`findBreakOpportunities`, `LINEBREAK_VERSION`), multi-line `core/text/layout.ts` (wrap on shaped widths, logical line ranges, per-line `x`/`y`, `overflows`), `lineHeight`/`maxWidth`/`wrap` options, `TEXT_OVERFLOW` warning at compile, canvas overlay and 3D text mesh use `line.x`; `tests/unit/text/wrap.test.ts` (15 tests). The 3-line paragraph is checked for line count, ZWNJ and alignment; a pixel compare with `math-rtl.png` is not done |
| TEXT-005 | done | `core/text/cache.ts`: `createLayoutCache` (em-unit cache key with font face, weight, text, lang, dir, maxWidth, align, wrap, segments, linebreak and layout versions; default 8 MB LRU by estimated JSON bytes; `estimateLayoutBytes`, `layoutCacheKey`, stats, `clear`), prefix layouts cached by `(text, unitCount, unit)`, `CompileEnv.layoutCache` wired into `compileScene`; `tests/unit/text/cache.test.ts` (7 tests: hit/miss stats, key invalidation, reuse across font sizes, LRU eviction order, oversize skip, prefix cache, clear) |
| I18N-002 | done | `ui/i18n.svelte.ts` (`ui` reactive locale, `t`, `setUiLocale`, `readStoredUiLocale`, saved in `localStorage` as `edu-studio.ui-locale`); root layout applies `<html lang dir>` and the locale font stack, registers Vazirmatn `@font-face`; UI strings come from the en/fa catalogs (`ui.*` keys); layout and shell CSS use logical properties (`padding-inline`, `border-inline`, `margin-inline`); language switch buttons in the debug shell; Playwright test switches en → fa → en and checks `lang`, `dir` and Persian heading |
| I18N-003 | done | `core/i18n/format.ts`: `formatNumber`, `formatPercent`, `formatDateTime`, `formatRelativeTime` (built-in `Intl`) and `formatSceneNumber` (content locale plus `settings.digits` override); UI time display uses `formatNumber`; `tests/unit/i18n/format.test.ts` (6 tests: default digits, explicit override and rounding, percent, date, relative time, scene numbers) |
| STUDIO-001 | done | `ui/studio/StudioApp.svelte` (session state, shared layout cache, file/browser load, play loop) and `ui/studio/DebugShell.svelte` (scene tree, play/pause, time scrub, localized diagnostics, project actions, language switch); `ui/studio/tree.ts` flattens the node tree with depth; diagnostics list shows localized validator and compile issues; `tests/unit/ui/studio.test.ts` (2 tree tests) and `tests/visual/studio.spec.ts` (tree visible, no issues on the phase 1 scene, language switch, scrub, play/pause) |
| STUDIO-005 | done (P2 basic: file + IndexedDB save/load; undo/redo is P13) | `ui/studio/persistence.ts`: `projectFileName`, `serializeProject`, `downloadProjectFile` (`<title>.eduscene.json`), `saveProjectToDb` / `loadProjectFromDb` (IndexedDB `edu-studio` v1, store `projects`, slot `current`); loads go through `loadSceneDocument` (migrate + validate), failed loads show diagnostics and keep the current scene; `tests/unit/ui/studio.test.ts` (file name cases, save/load round trip with identical bytes, broken file returns issues); Playwright test loads `golden-lines.eduscene.json` through the file input, saves and loads in the browser, and downloads the scene file |
| RENDER-002 | done | `render/threlte/binder.ts`: fast path keeps the object and geometry and swaps only the material; slow path drops the old object before acquiring new refs; failed items remove stale objects; zero opacity hides without dropping the object; `getObject(key)`; `tests/unit/render/binder.test.ts` (16 tests in total: 7 diff/failure cases for RENDER-002 plus the RENDER-006 line test) |
| IR-004 | done | `core/scene/patch.ts`: all 24 `ScenePatchOp`s, atomic rollback, revision +1, cascade removal (descendants, animations, interactions, timeline groups) with `PATCH_CASCADE_REMOVED` infos, 64-op / 2000-node / 200-animation limits, `auto` ID generation with `createdIds`, stale base check and the validation gate; `tests/unit/scene/patch.test.ts` (44 tests) |
| IR-005 | done | `core/ir/serialize.ts` (fixed key order, sorted nested keys, trailing newline), `core/ir/migrate.ts` (migration framework, `IR_VERSION_UNSUPPORTED` for future versions), `core/scene/load.ts` (parse, migrate, validate); `tests/unit/ir/serialize.test.ts` (7 tests), `tests/unit/ir/migrate.test.ts` (8 tests), `tests/unit/scene/load.test.ts` (9 tests) |
| RENDER-005 | done (OrbitControls not visually checked) | Single active camera check moved to `validateDocument` (`CAM_MULTIPLE_ACTIVE` on every camera after the first; `compile.ts` no longer duplicates it); `SceneView.svelte` mounts `OrbitControls` from `@threlte/extras` (`orbit` prop, default on, `enableDamping={false}`) and redraws on change through the new `SceneViewApi.redraw()`; `SceneStage.svelte` applies the authored camera only when `FrameState.camera` changes, so a user orbit is kept until the document camera changes; adapter state only, never in the document; `tests/unit/scene/camera.test.ts` (2 tests) |
| RENDER-006 | done | Lines use `Line2` + `LineGeometry` + `LineMaterial` (`geometryBridge.ts`, `binder.ts`, `materials.ts`); `ResolvedMaterial.line` (`width` px, `dashed`, `dashSize`, `gapSize`) carried from `MaterialSpec.line` through `compile.ts` and `evaluate.ts` into the material cache key; `computeLineDistances()` for dashes; `MaterialCache.setResolution(width, height)` updates all `LineMaterial` resolutions from the frame size; unlit meshes stay `MeshBasicMaterial`, lit meshes `MeshStandardMaterial`; `tests/unit/render/binder.test.ts` (16 tests, line tests updated and a `LineMaterial` width/dash/resolution test added) |
| AI-001 | done (proxy unit-tested with a fake provider; live run passed, see "Live provider run log") | `ai/provider.ts` (`AiProvider`, `ModelEvent`, `ToolCall`, `ToolDefinition`), `ai/providers/mock.ts` (`MockProvider` recorded turns, request log), `ai/providers/httpProvider.ts`. Provider settings are private SvelteKit env variables declared in `src/env.ts` (`defineEnvVars`): `AI_API_KEY`/`OPENAI_API_KEY`, optional `AI_BASE_URL`/`OPENAI_BASE_URL`, optional `AI_MODEL`; `ai/server/providerConfig.ts` resolves them (blank counts as not set), and `ai/server/env.ts` reads them from `$app/env/private`. `ai/server/proxy.ts` (`handleChatRequest`) does the OpenAI-compatible non-streaming translation (503 `AI_PROVIDER_NOT_CONFIGURED` without a key, 400 `AI_REQUEST_INVALID`, 502 `AI_PROVIDER_ERROR`); `src/routes/api/ai/chat/+server.ts` is a thin wrapper around it. `tests/unit/ai/proxy.test.ts` (11 tests: provider config, env schema, bad bodies, 503, request translation, reply mapping, provider errors). Live run passed |
| AI-002 | done | `ai/tools/toolSchemas.ts` (8 strict Zod input schemas, `z.toJSONSchema`, `parseToolArguments`, `TOOL_SCHEMA_VERSION = 1`, `TOOL_SCHEMA_RELATIVE_PATH`), one golden `docs/architecture/schema/ai-tools-v1.schema.json` (top-level `schemaVersion: 1`; `scripts/gen-ai-tools-schema.ts` and the golden test use the same path constant), `tests/contracts/ai-tools-schema.test.ts` (2 tests: golden compare + under 4500-token estimate); `ai/tools/toolServer.ts` read tools: `discover_capabilities` (namespace filter, query, `mvpOnly`, cap 50 + `more`), `describe` (cached, unknown id suggestions), `search_examples` (returns summaries plus full example documents), `read_scene` (default without issues), `validate_scene`, `evaluate_at` (rounded TRS, local bounds, text metrics, cap 50 + `more`); `tests/unit/ai/toolServer.test.ts` (15 tests across read tools, evaluate_at, apply_patch, render_preview and MockProvider) |
| AI-003 | done | `apply_patch` in `ai/tools/toolServer.ts`: strict op field check (`PATCH_OP_INVALID`) before `applyPatch`, stale revision returns `currentRevision` and a `read_scene` hint, failed patch keeps document and runtime, success rebuilds the runtime, returns `createdIds`, compact diagnostics (max 20 + `truncated`, `minSeverity` filter) and emits a revision event; tests in `tests/unit/ai/toolServer.test.ts` (success, auto ids, rollback, unknown field, stale, severity filter) |
| AI-004 | done (tool + adapter; browser preview unverified) | `render_preview` tool + `PreviewRenderer` hook (`PREVIEW_FAILED` when absent or throwing, `previewHistory`); the tool result carries `image: { ref, mime }`, `issues`, `stats`, `ms`; the downscaled JPEG `dataUrl` is kept in `previewHistory` only (model image attachment and studio panel display are not wired yet). `ai/preview/sceneViewPreview.ts` renders through `SceneViewApi.renderFrame(frame)` and `capture()`; the studio assistant panel (`ui/studio/AiPanel.svelte`, wired in `StudioApp.svelte`) runs the tool loop and shows the last preview image; Playwright `tests/visual/studio.spec.ts` drives the panel with a routed fake proxy turn (read_scene, apply_patch, render_preview) and checks the tree update and JPEG preview; unit tests use a fake renderer and a failing renderer |
| AI-005 | done | Prompt files `ai/prompts/{system,sceneGuide,persianGuide}.md` (`PROMPT_VERSION = 3`, loaded with `?raw`), `ai/context.ts` (capability index capped at 2500 estimated tokens, system prompt assembly), `ai/session.ts` (`runAiTurn`: ordered tool execution, default cap 16 calls, model-turn guard, stop after 3 identical error codes with streak reset on success, abort/cancel, provider error stop, usage stats); `tests/unit/ai/session.test.ts` (8 tests) |
| AI-006 | done | `ai/evals/fixtures.ts` (`en-intro-scene`, `fa-label-scene`, `repair-injected-error`), `ai/evals/run.ts` (runs scenarios through MockProvider + ToolServer + core registry and checks assertions), `tests/unit/ai/evals.test.ts` (4 tests); tool schema golden in AI-002. Live acceptance path: `ai/evals/live.ts` (`LIVE_SCENARIOS` en-scene, fa-scene, repair-injected-error; one injected `ANIM_PROPERTY_UNKNOWN` on the first apply_patch; `createProxyProvider` through `handleChatRequest`), CLI `scripts/ai-live.ts` (`bun run ai:live`), `tests/unit/ai/live.test.ts` (7 tests with MockProvider and a fake upstream fetch). A real-provider live run passed all 3 scenarios, see "Live provider run log" |
| EXPORT-001 | done | `mediabunny@1.66.8` added as a project dependency (docs section 4.2 lists it as in use); `docs/spike-1-export.md` records installed API, codec support, timings and pitfalls. Measured in Playwright Chromium 161 headless (SwiftShader): H.264 High MP4 1920x1080@30, 90 frames = 7,256 ms, 284,795 bytes, ffprobe 3.000000 s / 90 frames; VP9 WebM same size 7,219 ms, 134,710 bytes, 90 frames; 1080p60 120 frames 9,873 ms; 1440p30 30 frames 4,039 ms. Temporary spike page and spec removed |
| ANIM-001 | done | `core/animation/compile.ts` (`compileTimeline`, `ResolvedTrack`, `CORE_ANIMATABLE_PATHS`): flattens sequence/parallel groups (nested) into absolute-time tracks, sorts by `(start, priority, order)`, computes duration (explicit or max end; loop counts included), rejects simulation/parameter targets (`ANIM_TARGET_INVALID`) and missing targets (`ANIM_TARGET_MISSING`), checks animatable paths against the registry (`ANIM_PROPERTY_UNKNOWN` with nearest-path hint); `CompiledScene` now has `tracks` and timeline `duration`; schema adds optional `relative` (golden regenerated); `tests/unit/animation/compile.test.ts` (12 tests) |

Phase 1, Phase 2 and Phase 3 are implemented. Phase 3: the studio assistant panel runs the client tool loop through `/api/ai/chat`, applies patches to the live document, renders previews through the live `<SceneView>` and shows the preview image; mock eval suite green; the live acceptance runner (`bun run ai:live`) has EN, FA and injected-error repair scenarios. The first live provider run used the three flash models on the user's endpoint and failed all 3 scenarios. After prompt v2 (a full `apply_patch` example and a rule against repeated discovery calls), the live run on `comp/deepseek-v4-flash` passed all 3 scenarios (see "Live provider run log"), so the Phase 3 exit criterion "real-provider scene build" is now verified. P1: the hand-written `tests/fixtures/scenes/phase1-slice.eduscene.json` (group, sphere, arrow, English and Persian text) compiles and evaluates through `core/scene/{compile,evaluate,runtime}.ts` and renders through `<SceneView>`, with the shaped Persian text visible in the headless Chromium screenshot check. P2 items IR-004, IR-005, IR-006, RENDER-002, RENDER-005, RENDER-006, TEXT-004, TEXT-005, ANIM-001, TEST-002, TEST-003, I18N-002, I18N-003, STUDIO-001 and STUDIO-005 (P2 basic) are done. M1 exit criteria: patches are atomic with revisions; save/load gives identical bytes and frames; wrap/align fixtures pass; the debug shell shows the scene tree and play/scrub; the language switch works in the UI. P3 items AI-001..AI-006 and EXPORT-001 are implemented with MockProvider evals and measured results. The studio AI panel and the live acceptance runner are wired. The first real-provider run failed: the model made schema errors in `apply_patch` and used the 16-call budget before it previewed a scene. Prompt v2 added a complete patch example and a rule against repeated discovery calls. The next live run passed 3 of 3 scenarios.

## Live provider run log

Run date: 2026-12-25. Command: `bun run ai:live` with `AI_BASE_URL=https://api-cdn.deploy.com/api/v1` and the user's key (not recorded here). The endpoint lists three models; all three were tried.

Model `deepseek-ai/deepseek-v4.1-flash-1214`, full run (exit 1, 3 live scenario(s) failed):

```
Provider: deepseek-ai/deepseek-v4.1-flash-1214 at https://api-cdn.deploy.com/api/v1

[en-scene] English: sphere, vector arrow, label, one animation, preview
  passed: false | revision 0 | previews 0 | tool calls 15
  tool: read_scene ok
  tool: describe ok (x4)
  tool: discover_capabilities ok (x4)
  tool: search_examples ok
  tool: apply_patch error IR_SCHEMA (x3)
  failure: turn stopped: repeated_error (Stopped after 3 identical errors (IR_SCHEMA). Unrecognized keys: "color", "label", "parent", "rotation", "scale", "style")
  failure: expected at least revision 1, got 0
  failure: missing node type "primitive.sphere"
  failure: missing node type "primitive.arrow"
  failure: missing node type "core.text"
  failure: expected at least one text node
  failure: expected at least 1 animations, got 0
  failure: expected at least 1 previews, got 0

[fa-scene] Persian: sphere, vector arrow, Persian label, one animation, preview
  passed: false | revision 0 | previews 0 | tool calls 16
  tool: discover_capabilities ok, read_scene ok, describe ok, describe error AI_UNKNOWN_ID (x2), apply_patch error PATCH_OP_INVALID, apply_patch error IR_SCHEMA
  failure: turn stopped: budget (The assistant used its limit of 16 tool calls.)
  failure: expected at least revision 1, got 0
  failure: missing node type "primitive.sphere"
  failure: missing node type "primitive.arrow"
  failure: missing node type "core.text"
  failure: expected at least one text node
  failure: expected at least 1 animations, got 0
  failure: expected at least 1 previews, got 0

[repair-injected-error] Repair: first apply_patch is rejected, the model repairs it
  passed: false | revision 1 | previews 0 | tool calls 16
  tool: describe error AI_UNKNOWN_ID, apply_patch error ANIM_PROPERTY_UNKNOWN (injected), apply_patch error PATCH_OP_INVALID (x2), apply_patch ok (x1), apply_patch error IR_SCHEMA
  failure: turn stopped: budget (The assistant used its limit of 16 tool calls.)
  failure: missing node type "primitive.sphere"
  failure: missing node type "primitive.arrow"
  failure: missing node type "core.text"
  failure: expected at least one text node
  failure: expected at least 1 animations, got 0
  failure: expected at least 1 previews, got 0

3 live scenario(s) failed.
```

One-scenario runs (`--scenario en-scene`) with the other two models also failed:

- `zai-org/glm-5.3-flash`: revision 0, 16 tool calls, stopped by budget; one `apply_patch` error `PATCH_OP_INVALID`, no final text.
- `deepseek-ai/deepseek-v4.1-flash-1017`: revision 0, 16 tool calls, stopped by `repeated_error` (`IR_SCHEMA`: unrecognized keys "data", "geometry", "params").

What the log shows:

- The proxy, auth, model listing and tool loop work with the live endpoint: turns and tool calls complete, and the repair scenario did get one `apply_patch` through (revision 1) after the injected error.
- The failure is in the model side of the loop: the models pick wrong `apply_patch` op and node shapes and spend the 16-call budget on discovery. No scene with a sphere, arrow, label and animation was built, and no preview was rendered.
- Next: improve the patch tool guidance (or the example the model sees) before the P3 exit run is repeated.

### Run 2: 2026-12-25, local endpoint, prompt v2 (pass)

Endpoint: `http://192.168.10.8:20128/v1` (LAN), model `comp/deepseek-v4-flash`, key not recorded here. Command: `bun run ai:live`. Prompt change before this run: `PROMPT_VERSION = 2` with a full `apply_patch` example in `sceneGuide.md` and a tool rule against repeated discovery calls in `system.md`.

First run with prompt v1 on this endpoint: all 3 scenarios failed (budget, 16 tool calls, only `discover_capabilities`, `describe`, `search_examples`, `read_scene`; no `apply_patch`). `search_examples` returned no examples because no module registers examples.

Run with prompt v2 (exit 0, All live scenarios passed):

```
Provider: comp/deepseek-v4-flash at http://192.168.10.8:20128/v1

[en-scene]
  passed: true | revision 1 | previews 1 | tool calls 3
  tool: read_scene ok; apply_patch ok; render_preview ok

[fa-scene]
  passed: true | revision 1 | previews 1 | tool calls 3
  tool: read_scene ok; apply_patch ok; render_preview ok

[repair-injected-error]
  passed: true | revision 1 | previews 1 | tool calls 12
  tool: read_scene ok; discover_capabilities ok; describe ok (x3); apply_patch error ANIM_PROPERTY_UNKNOWN (injected); discover_capabilities ok; read_scene ok; describe error AI_UNKNOWN_ID; search_examples ok; apply_patch ok; render_preview ok

All live scenarios passed.
```

Phase 3 exit criterion "real-provider scene build" is verified with this run.

## Contract notes

From IR, expression and validation work:

- `SceneId` allows hyphens (`/^[a-z][a-zA-Z0-9_-]{0,47}$/`) to match all examples (`vec-a`, `draw-a`).
- `LocalizedText` accepts a plain string shorthand (section 6.9 example uses it for `meta.title`).
- `SceneDocument.timelineGroups` is an optional additive field (database of sequence/parallel groups from section 9.2).
- Schema parse does not inject defaults; defaults are applied at compile. `SceneSettings` fields are optional in the schema.
- `AnimationSpec` has optional `unit`, `padding`, `instant` fields for reveal and camera.focus operations.
- `AssetRef` shape fixed as `{ id, kind: 'texture' | 'model' | 'audio', url }` with local-path URLs only.
- Expression precedence (high to low): `^` (right-associative, tighter than unary minus: `-2^2 = -(2^2)`), unary `- !`, `* / %`, `+ -`, comparisons, `== !=`, `&&`, `||`, `?:` (right-associative). Errors never throw. Limits: 256 AST nodes, depth 32.
- String literals that match the color pattern type as `color`. `log` and `ln` are both the natural logarithm. `noise(seed, x)` is smooth 1D value noise in `[0, 1)` and is deterministic across platforms.
- Unknown expression results (for example `props.*` reads) stay compatible with any expected type. `self.<path>`, `node[id].<path>` and `sim[id].<path>` are checked by the validator when lookups are provided.
- `validateDocument(input, { registry })` lives in `core/scene/validate.ts`, not `core/ir`. The registry is a structural interface (`ValidationRegistry`).
- `applyPatch(doc, patch, { registry })` lives in `core/scene/patch.ts`, not `core/ir/patch.ts`: it runs the validation gate, which needs `core/expr`, and `core/ir` may not import other core services. It exports `ScenePatch`, `ScenePatchOp`, `PatchResult`, `MAX_PATCH_OPS = 64`.
- Patch cascade: `removeNode` also removes animations targeting the node or a descendant and interactions that target or toggle the node. Timeline groups lose the removed animation IDs; a group left empty is removed, and remaining animations pointing at that group lose their `group` field.
- Patch `auto: true` on `addNode` / `addAnimation` (node or op level) generates an ID: `n_<type tail>` / `anim_<kind>`, with `_2`, `_3` on collision. Generated IDs are returned in `createdIds` keyed by path, e.g. `nodes.2`, `nodes.0.children.0`, `animations.0`. The directive is not stored.
- Patch checks run in this order: patch syntax and the 64-op limit, base revision, ops in order, node/animation limits, then `validateDocument`. Any error leaves the input document unchanged.
- Save and load: `serializeDocument(doc)` writes top-level keys in `DOCUMENT_KEY_ORDER`, sorts nested object keys by code unit, drops `undefined`, and ends with `\n`. `loadSceneDocument(text, { registry, migrations })` parses JSON, runs `migrateDocument` (future versions -> `IR_VERSION_UNSUPPORTED`), then validates; the returned document is at the current IR version only when validation passes.
- Binder (RENDER-002): an item that fails to apply is removed, not left stale. `visible: false` or effective opacity 0 hides the object without dropping it. Geometry and material caches are refcounted; an object whose geometry kind changes is rebuilt, and shared geometry stays alive through its other users.
- Validation checks are deterministic: issues are sorted by `path`, then `code`. `ok` is false only when an error-severity issue exists. Version mismatches return only `IR_VERSION_UNSUPPORTED`.
- Golden and determinism tooling (TEST-002/TEST-003): `bun run golden:update` rewrites the frame goldens in `tests/fixtures/goldens/`; `bun run ai-schema:gen` rewrites the single AI tool schema golden at `TOOL_SCHEMA_RELATIVE_PATH` (`docs/architecture/schema/ai-tools-v<TOOL_SCHEMA_VERSION>.schema.json`, top-level `schemaVersion`), and the golden test reads the same constant; Playwright pixel baselines update with `bunx playwright test --update-snapshots`. Golden tests only compare; they never write a missing golden file. `tests/support/pixelDiff.ts` (`diffRgba`) is pure and reusable by EXPORT-006. `CompiledScene.resources.geometryKeys` uses sorted-key JSON so key order cannot change compile output.
- AI layer (AI-001..006): the `ai` boundary zone allows `zod` (tool schemas) and preview-only imports from `render`; docs section 5.1 and the boundary test agree. Every tool returns `{ ok: boolean, ... }`; non-patch failures carry `error: { code, message, hint?, suggestions? }`; `apply_patch` failures carry compact `issues` (max 20, `truncated`, `minSeverity` filter default `warning`). `describe` returns one example by default. The core module registers two examples (`core.intro`, `core.persian-label`); `ModuleRegistry.getExample(id)` returns their full documents, and `search_examples` returns summaries with the documents. A unit test validates and compiles every core example. `evaluate_at` bounds are local geometry approximations plus the text box; `world` is decomposed to position, XYZ Euler rotation (radians) and scale, rounded to 4 decimals. Lists cap at 50 items with `more`. `ToolServer` needs a `FontProvider` and a registry and starts from a document that compiles. `SceneViewApi.renderFrame(frame)` renders one frame synchronously (AI preview; export can reuse it). `/api/ai/chat` returns one JSON turn per call (not streaming yet). Provider settings are private SvelteKit env variables declared in `src/env.ts` (`defineEnvVars`, optional validators; blank counts as not set) and read only in server code through `$app/env/private` (`ai/server/env.ts`); the route is a thin wrapper around `ai/server/proxy.ts` (`handleChatRequest`), which is unit-tested with a fake provider in `tests/unit/ai/proxy.test.ts`; the live run went through this proxy (see "Live provider run log"). No key is ever sent to the browser. `render_preview` returns only `image.ref`/`mime` to the model; the JPEG `dataUrl` stays in `previewHistory`; the browser adapter (`sceneViewPreview.ts`) is not exercised by tests or a visual check, and no studio panel or model image attachment exists yet. The session system prompt carries the capability index; the scene summary comes from `read_scene` tool results, not preloaded context. `RunAiTurnOptions.tools` is the structural `AiToolHost` interface (`toolDefinitions`, `execute`, `getCapabilityDescriptor`), so tests wrap a `ToolServer` to inject one error. The studio assistant panel (`ui/studio/AiPanel.svelte` inside `DebugShell.svelte`, state and loop in `StudioApp.svelte`) uses `createHttpProvider()` and `createSceneViewPreview(api)`; a successful `apply_patch` rebuilds the studio runtime from `server.getDocument()` with the shared layout cache; the last preview `dataUrl` from `previewHistory` is shown in the panel (the model still gets only `image.ref`/`mime`, no image attachment). A failed run shows the localized stop reason; HTTP 503 shows the localized no-provider message. The run is cancelled through an `AbortController`. Live runner: `ai/evals/live.ts` (`runAcceptanceScenario`, `createProxyProvider`), `scripts/ai-live.ts` (`bun run ai:live`); the injected error is `ANIM_PROPERTY_UNKNOWN` on the first `apply_patch` with no document change.
- EXPORT-001: `mediabunny` stays a dependency. Use `canEncodeVideo` / `getFirstEncodableVideoCodec` for preflight, not `VideoEncoder.isConfigSupported` with a baseline H.264 string (`avc1.42001f` reported false while H.264 High encodes). `CanvasSource.add(timestampSeconds, durationSeconds)` is the backpressure point; `keyFrameInterval` is in seconds.
- Camera (RENDER-005): `CAM_MULTIPLE_ACTIVE` is reported by `validateDocument` for each camera node after the first (document order), with `path`, `nodeId` and `params.id`. OrbitControls is adapter state: `<SceneView orbit={false}>` turns it off. The authored camera is applied only when `FrameState.camera` changes; OrbitControls target stays at the default (0, 0, 0).
- Lines (RENDER-006): `line.width` is in pixels (default 1, `worldUnits: false`), `dashSize` default 0.06, `gapSize` default 0.02 in world units. `MaterialCache.setResolution` is called from `SceneBinder.apply` with the frame design size.
- Timeline (ANIM-001): animation local start = base + `start` + (`delay ?? 0`); group base = parent base + `group.start`; parallel children start at the group base; sequence children start at the end of the previous child; group end is the latest child end. Track keys: `keys` kind uses the authored keys (`ease` falls back to track ease, default `linear`); a `set` track stores its `to` value as one keyframe `{ at: 0, to }` because `ResolvedTrack` has no top-level `to` (docs 9.2); other kinds have `keys: []`. A finite loop count multiplies the track length; `loop.count: 'infinite'` keeps one window in `end` and stays active through `loop`. Defaults: `fill: 'hold'`, `relative: false`, `priority: 0`. Group membership comes from `timelineGroups[].children`; an animation that is in no group is a root at base 0.
- Budgets checked here: 2000 nodes (`LIMIT_NODES`), 200 animations (`LIMIT_ANIMATIONS`).
- Layout cache (TEXT-005): size is not in the cache key (em units), so a larger font size reuses the layout. LRU bytes are estimated from the serialized layout (UTF-16 bytes). Prefix layouts are cached separately by `(text, unitCount, unit)`; segments are passed through to the full layout but prefix slicing works on the normalized plain text.
- UI language and studio (I18N-002, I18N-003, STUDIO-001, STUDIO-005): the UI locale is saved in `localStorage` under `edu-studio.ui-locale` and starts as `en` on the server; the root layout sets `<html lang dir>` and the font stack after mount. UI language and scene content language are separate. Project loads always go through `loadSceneDocument`; browser save uses IndexedDB database `edu-studio`, store `projects`, slot `current`. Undo/redo is P13 per the backlog table. The golden pixel baseline was refreshed for the new debug shell layout (the `.scene-view` area is smaller).

From text and rendering work:

- Text pipeline: `core/text` is pure (itemize -> bidi -> shape -> single-line layout, em units). HarfBuzz is loaded dynamically through the injected `FontProvider`; the browser DOM loader is isolated in `core/text/loaders/browser.ts`.
- HarfBuzz mirrors brackets itself in RTL buffers. `resolveBidi().mirroredText` is informational only; `shapeRun` uses the logical text to avoid double mirroring (tested by PERSIAN-002).
- Font registry records Vazirmatn weights 400/500/700 with sha256; nearest weight picks the higher weight on a tie (600 -> 700).
- `FrameState`, `RenderItem` and `OverlayFrame` in `core/scene/frame.ts` are produced by IR-006 (`compile.ts` -> `evaluate.ts` -> `runtime.ts`). `SceneRuntime.evaluate` matches `evaluateFrame`, and `SceneRuntime.layoutText` exposes the compiled text layout.
- Canvas overlay caps device pixel ratio at 2 and accepts target CSS size scaling so the overlay matches the WebGL canvas at any container size.
- `SceneView` renders on demand only: `autoRender={false}` and `renderMode="manual"`; `setFrame` schedules exactly one render task, `renderAt(t)` renders synchronously, `capture()` composes WebGL + overlay with `preserveDrawingBuffer: true`.
- `harfbuzzjs` stays pinned exactly to `1.3.0`; changing it requires the shaping fixtures to pass again.
- Static checks strip comments and string literals before scanning; the DOM-global scan ignores property names such as `example.document`.
- The temporary `/spike` route and `src/lib/spike/**` were removed in Phase 1; the decision record stays at `docs/spike-0/README.md`.

## Commands

- `bun run check` - Svelte + TypeScript diagnostics
- `bun run test` - unit and contract tests (Vitest, Node)
- `bun run test:visual` - Playwright browser tests (starts `vite dev` on 127.0.0.1:4173)
- `bun run bench` - expression and text layout timing smoke
- `bun run schema:gen` - regenerate the IR JSON Schema golden after a schema change
- `bun run ai-schema:gen` - regenerate the AI tool schema golden
- `bun run golden:update` - regenerate the golden frame files
- `bun run build` - production build
- `bunx playwright install chromium` - install the pinned test browser once
