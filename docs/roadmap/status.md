# Task status

Last update: 2026-12-24 (Phase 1: text core, renderer slice, tooling and CI complete)

| Task | Status | Evidence |
|---|---|---|
| FOUND-001 | done | `tests/contracts/boundaries.test.ts` (9 tests): layer rules from section 5.1, own-folder imports, synthetic violation checks, `#lib` handling, spike isolation |
| FOUND-002 | done | Added `zod` (runtime), `vitest`, `@types/node`, `@playwright/test` (dev); `vitest.config.ts`, `playwright.config.ts` |
| FOUND-003 | done (as part of blueprint) | `docs/architecture/README.md`, `docs/architecture/schema/`, `docs/roadmap/status.md`, `docs/development/environment.md` |
| FOUND-004 | done | Scripts: `check`, `test`, `test:visual`, `bench`, `schema:gen`, `build` in `package.json` |
| SDK-001 | done (Phase 1 scope) | `core/module/{sdk,registry,semver}.ts`: registration, namespace/conflict checks, semver subset, dependency resolution, lookup, unregister; `tests/unit/module/registry.test.ts` (21 tests), `semver.test.ts` (22 tests). Contracts frozen for Phase 1 |
| IR-007 | done | `ModuleRegistry.capabilityDescriptor()` and `describe()` in `core/module/registry.ts`; `tests/unit/module/registry.test.ts` (`capabilityDescriptor` and `describe` suites) |
| I18N-001 | done | `core/i18n/{locale,catalog,t,t.ts}` and `catalogs/{en,fa}.ts`; `tests/unit/i18n/i18n.test.ts`; en/fa key parity in `tests/contracts/diagnostic-catalog.test.ts` |
| I18N-004 | done | Diagnostic localization plumbing in `core/i18n/t.ts`; `tests/unit/i18n/i18n.test.ts` (`diagnostic localization` suite) |
| TEXT-001 | done (single-line Phase 1 scope) | `core/text/{itemize,bidi,shape,layout,index}.ts`; `tests/unit/text/text.test.ts` (21 tests); `tests/unit/text/persian.test.ts` (16 tests). Wrap/alignment is TEXT-004 (P2) |
| TEXT-002 | done | `core/text/fonts/{registry,provider,preflight}.ts`, `core/text/loaders/browser.ts` (FontFace + raw bytes, sha256 check); Vazirmatn 400/500/700 registered |
| TEXT-003 | done | `core/text/coverage.ts` (nominal glyph preflight, `TEXT_GLYPH_MISSING`), Persian normalization rules; covered in `text.test.ts` and `persian.test.ts` |
| TEXT-006 | done | `render/overlay/canvasText.ts` (`Path2D` glyph cache, baseline placement); `tests/unit/render/canvasText.test.ts` (7 tests) |
| TEXT-007 | done (adapter path) | `render/threlte/textMesh.ts` builds shaped glyph mesh through `THREE.ShapePath` + `ExtrudeGeometry`; neutral extrusion is GEOM-006 (P4) |
| PERSIAN-001 | done | `core/text/__fixtures__/persian.json` (10 fixtures: six spike samples, salam, Persian letters, bracket, mixed question), golden glyph counts/runs/width/key glyph IDs; `tests/unit/text/persian.test.ts` (16 tests) |
| PERSIAN-002 | done | RTL bracket mirroring (`(دنیا)` inside `سلام`) and mixed Persian/Latin digit fixtures; HarfBuzz mirrors brackets in the shaped run, `resolveBidi().mirroredText` is informational only |
| TEST-001 | done | `vitest.config.ts`, `playwright.config.ts`, `tests/visual/smoke.spec.ts` (2 tests: render + capture, resize), `.github/workflows/ci.yml` (check, unit, visual jobs) |
| TEST-002 | partial | Visual smoke + `capture()` composition and debug hook exist; golden image baselines and pixel diff tooling are Phase 2 work |
| TEST-004 | done | `tests/contracts/static-checks.test.ts` (5 tests): no `Math.random`/`Date.now` in core, no DOM globals in pure core, no hard-coded UI strings in routes; diagnostic en/fa parity in `diagnostic-catalog.test.ts` |
| RENDER-001 | done (v0 scope) | `core/scene/frame.ts` (`FrameState`, `RenderItem`, `OverlayFrame`), `render/threlte/{binder,geometryBridge,materials}.ts`; `tests/unit/render/binder.test.ts` (8 tests). Diff/removal/refcount disposal is RENDER-002 (P2) |
| RENDER-003 | done | `render/threlte/{SceneView.svelte,SceneStage.svelte,sceneViewApi.ts}`: `<Canvas autoRender={false} renderMode="manual">`, manual render task, `renderAt(t)`, `capture()`, resize observer, dev hook `window.__eduStudio`; homepage preview renders `tests/fixtures/scenes/phase1-slice.eduscene.json`; `smoke.spec.ts` passes in headless Chromium |
| RENDER-004 | done | `render/overlay/overlayRenderer.ts`: `computeOverlaySize` (dpr cap 2), `resizeOverlayCanvas`, `drawOverlayFrame` (screen/world text, order sort, target scaling) |
| IR-001 | done | `core/ir/{ids,version,schema,types}.ts`; golden `docs/architecture/schema/edu-scene-v1.schema.json`; `tests/unit/ir/schema.test.ts` (37 tests); `tests/contracts/schema-golden.test.ts` (1 test) |
| IR-002 | done | `core/ir/diagnostics.ts` (63 codes), `core/i18n/catalogs/{en,fa}.ts`, `core/i18n/catalog.ts`; `tests/contracts/diagnostic-catalog.test.ts` (11 tests) |
| IR-003 | done (Phase 1 scope) | `core/scene/validate.ts`; `tests/unit/scene/validate.test.ts` (30 tests). Text, math, geometry and conflict passes come with their owning services |
| EXPR-001 | done | `core/expr/{ast,lexer,parser}.ts`; `tests/unit/expr/parser.test.ts` (16 tests) |
| EXPR-002 | done | `core/expr/{types,builtins,typecheck,evaluate,index}.ts`; `tests/unit/expr/typecheck-evaluate.test.ts` (17 tests) |
| EXPR-003 | done | `core/expr/typecheck.ts` (`self`, `node[id]`, `sim[id]` path checks, `collectExpressionReferences`), `core/scene/validate.ts` (self/node/sim lookups, node dependency cycles); `typecheck-evaluate.test.ts` (5 new tests), `validate.test.ts` (4 new tests) |
| IR-006 | pending (P2) | Full compile/evaluate is Phase 2; Phase 1 uses the preliminary `FrameState` contract and the slice adapter `render/demo/phase1Slice.ts` |
| TEST-003 | pending (P2) | Determinism suite scaffolding waits for IR-006 |

Phase 1 exit slice: the hand-written `tests/fixtures/scenes/phase1-slice.eduscene.json` (group, sphere, arrow, English and Persian text) renders through `<SceneView>` on the home page, with the shaped Persian text visible in the headless Chromium screenshot check. Full `.eduscene.json` compile/evaluate remains IR-006 in Phase 2.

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
- Validation checks are deterministic: issues are sorted by `path`, then `code`. `ok` is false only when an error-severity issue exists. Version mismatches return only `IR_VERSION_UNSUPPORTED`.
- Budgets checked here: 2000 nodes (`LIMIT_NODES`), 200 animations (`LIMIT_ANIMATIONS`).

From text and rendering work:

- Text pipeline: `core/text` is pure (itemize -> bidi -> shape -> single-line layout, em units). HarfBuzz is loaded dynamically through the injected `FontProvider`; the browser DOM loader is isolated in `core/text/loaders/browser.ts`.
- HarfBuzz mirrors brackets itself in RTL buffers. `resolveBidi().mirroredText` is informational only; `shapeRun` uses the logical text to avoid double mirroring (tested by PERSIAN-002).
- Font registry records Vazirmatn weights 400/500/700 with sha256; nearest weight picks the higher weight on a tie (600 -> 700).
- `RenderItem` and `OverlayFrame` in `core/scene/frame.ts` are a preliminary Phase 1 contract. IR-006 (P2) fills the production shape.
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
- `bun run schema:gen` - regenerate the JSON Schema golden after a schema change
- `bun run build` - production build
- `bunx playwright install chromium` - install the pinned test browser once
