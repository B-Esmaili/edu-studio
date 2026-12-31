# edu-studio - Platform Architecture and Implementation Roadmap

| Field | Value |
|---|---|
| Status | Draft 1.0 - primary technical blueprint |
| Date | 2026-12-23 |
| Scope | Whole platform: IR, geometry, animation, simulation, interaction, text and Persian support, math, domain modules, AI tools, rendering, video export, roadmap and backlog |
| Related docs | Extends `PLAN.md` (short plan). Applies the decisions in `docs/spike-0/README.md`. Replaces the phase order in `PLAN.md` section 5. |
| Audience | Architect agents, implementation agents, test agents, module authors |

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Product Architecture Overview](#2-product-architecture-overview)
3. [Architecture Diagram](#3-architecture-diagram)
4. [Technology Stack Evaluation](#4-technology-stack-evaluation)
5. [Core Architecture and Package Boundaries](#5-core-architecture-and-package-boundaries)
6. [Scene IR and Data Models](#6-scene-ir-and-data-models)
7. [Primitive System](#7-primitive-system)
8. [Geometry and Composition Engine](#8-geometry-and-composition-engine)
9. [Animation Engine](#9-animation-engine)
10. [Simulation and Interaction Architecture](#10-simulation-and-interaction-architecture)
11. [Text and Typography Architecture](#11-text-and-typography-architecture)
12. [English/Persian Internationalization Architecture](#12-englishpersian-internationalization-architecture)
13. [Mathematical Rendering](#13-mathematical-rendering)
14. [Domain Module Architecture](#14-domain-module-architecture)
15. [Mathematics Module Design](#15-mathematics-module-design)
16. [AI Integration and Tool Contracts](#16-ai-integration-and-tool-contracts)
17. [Rendering Architecture](#17-rendering-architecture)
18. [Video Export Architecture](#18-video-export-architecture)
19. [Performance and Scalability](#19-performance-and-scalability)
20. [Monorepo Structure](#20-monorepo-structure)
21. [Testing Strategy](#21-testing-strategy)
22. [Implementation Roadmap](#22-implementation-roadmap)
23. [MVP Definition](#23-mvp-definition)
24. [Milestones and Acceptance Criteria](#24-milestones-and-acceptance-criteria)
25. [Detailed Task Backlog](#25-detailed-task-backlog)
26. [AI Coding-Agent Workflow](#26-ai-coding-agent-workflow)
27. [Architecture Decision Records](#27-architecture-decision-records)
28. [Technical Risks and Mitigations](#28-technical-risks-and-mitigations)
29. [Recommended First 30 Days of Development](#29-recommended-first-30-days-of-development)
30. [Final Recommended Implementation Order](#30-final-recommended-implementation-order)

---

## 1. Executive Summary

### 1.1 What we build

edu-studio is a web platform for AI-generated educational animations. A user describes a concept in English or Persian. An AI model builds a **declarative scene document** through a small set of tools. The platform validates the document, compiles it, and renders it in a browser with Threlte and Three.js. The same document can be played, scrubbed, changed by user controls, saved, loaded, and exported as video.

The platform is not a catalog of finished demonstrations. It is a **small visual language** (scenes, nodes, geometry, text, math, animation tracks, simulations, parameters) plus **domain modules** that add vocabulary to it. Math is the first domain module. Physics, computer science, chemistry, biology and engineering come later and add vocabulary without changes to the core.

### 1.2 Current project state (2026-12-23)

| Item | State |
|---|---|
| Stack in `package.json` | SvelteKit 3.2, Svelte 5.57, TypeScript 6, Vite 8, Threlte 8.7, Threlte extras 9.25, Three 0.188 |
| Text and math deps | `bidi-js@1.1.0`, `harfbuzzjs@1.3.0` (exact pin), `katex@0.19.1`, `vazirmatn@33.0.3` |
| App | Studio demo scene on `/` (Threlte 3D + overlay text, play/scrub, scene tree, diagnostics, save/load JSON, built-in example picker, AI panel, export dialog, EN/FA UI and content language). `/spike-export` route removed when EXPORT-002/003 landed (Phase 10). `/spike` route removed in Phase 1. |
| Phase 0 spike | Done. Recorded in `docs/spike-0/README.md`. |
| Phases 1-3 | Done (2026-12-26). Phase 1 and Phase 2 were built on 2026-12-25; the Phase 2 review fixes and P2 gap fixes are committed, and the P3 real-provider live run passed all 3 tests on 2026-12-26 with an OpenAI-compatible provider, model `comp/deepseek-v4-flash` (prompt version 2 adds the patch format to the scene guide). Known limits and open work for later phases are listed under "Phase 1-3 status" in `docs/roadmap/status.md`. |
| Phase 5 | Done (2026-12-27): conflict detection and deterministic resolution (`ANIM-003`), `create`/`destroy`/`draw`/`highlight`/`reveal` operations (`ANIM-004`), `camera.focus` with subtree bounds and padding (`ANIM-005`), `morph` with topology checks and binder vertex interpolation (`ANIM-006`), pure playback controller with speed/loop/reverse wired into the studio timeline controls (`ANIM-007`), profiling pass with geometry cache counters and `runtime.profile()` (`PERF-002`). |
| Phase 4 | Done (2026-12-26): curve evaluator, neutral extrusion with `earcut` and bevel, torus and ring primitives, instancing and `core.repeat`, `InstancedMesh`, geometry transform/cache with 64 MB LRU eviction, budgets and geometry diagnostics through the scene runtime, tube/revolve/sweep/loft/parametricSurface/parametric/points builders, `core.mesh` node, neutral 3D text mesh (Three.js extrusion shortcut removed), composed-scene visual golden `composed-t1.2`. |
| Core engine, IR, i18n, text service, AI, export | Phase 1-3 slice done: IR/expr/validation/patch/compile, text pipeline (bidi + HarfBuzz), geometry primitives, scene runtime, Threlte binder + overlay, studio UI, AI tool loop with mock evals and real preview, export pre-spike. Task evidence: `docs/roadmap/status.md`. |

### 1.3 Facts from the spike that this plan depends on

These are measured in this repo, not assumptions:

1. **Persian shaping works with HarfBuzz in the browser.** `bidi-js` gives run order and mirroring. `harfbuzzjs@1.3.0` gives joined glyphs, ligatures, ZWNJ gaps, marks and correct advances with Vazirmatn. Persian digits, Latin digits and mixed RTL/LTR sentences come out in the right visual order.
2. **`harfbuzzjs@1.6.4` failed our test** (unshaped code points, zero advances). The pin is exact. Any version change needs the same samples to pass again.
3. **Our own 3D text mesh is the chosen renderer.** HarfBuzz glyph outlines → `ShapePath` → `ExtrudeGeometry` joins letters correctly. troika (`@threlte/extras` `Text`) rendered joined Persian but its font parser reported 17 unsupported GPOS/GSUB lookups for Vazirmatn. It is rejected for production text.
4. **KaTeX in HTML works for RTL text with math** when inline math is wrapped in Unicode isolates (U+2066 / U+2069) with `dir="ltr"` and `unicode-bidi: isolate`.
5. **WebGL capture needs `preserveDrawingBuffer: true`.**
6. **The spike video export used `MediaRecorder`.** It works, but it records in real time and does not step frames. Deterministic export needs WebCodecs plus a muxer.

### 1.4 The ten core decisions

| # | Decision | Section |
|---|---|---|
| D1 | **Pipeline:** AI tools → `SceneDocument` (JSON) → compile → `evaluate(t)` → `FrameState` → adapters (3D via Threlte, 2D overlay via Canvas2D). No other path from AI to screen. | 5, 6 |
| D2 | **Core is pure TypeScript.** `src/lib/core/**` never imports `three`, `@threlte/*` or `svelte`. A boundary test enforces this. | 5 |
| D3 | **Geometry is data plus neutral buffers.** A recursive `GeometrySpec` compiles to `GeometryData` (positions, normals, indices). Composition operations (`extrude`, `revolve`, `sweep`, `loft`, `repeat`, parametric surfaces) replace long lists of finished object types. | 7, 8 |
| D4 | **Animation is a pure function of time.** `evaluate(t)` always returns the same `FrameState` for the same document, t and assets. No accumulated frame mutations. | 9 |
| D5 | **Simulations are separate.** Fixed-step, pure `step(state, params)` functions, seeded, with checkpoints. Animation cannot write simulation state. | 10 |
| D6 | **One text pipeline for all outputs.** Bidi → HarfBuzz shaping → line layout → Canvas2D glyphs, 3D extruded glyphs, and export all use the same layout result. | 11 |
| D7 | **Math is an LTR layout box.** Natural-language direction and math layout are separate. Inline math sits in an isolate placeholder. Scene math produces a renderer-neutral `MathLayout` (boxes, glyph runs, paths), never KaTeX HTML. | 13 |
| D8 | **i18n is core.** Typed catalogs in `core/i18n`, content language separate from UI language, localized fields in the IR, Persian digit formatting, logical CSS properties. | 12 |
| D9 | **AI gets 8 compact tools** over a machine-readable capability catalog. All edits are atomic patches on a revisioned document. No `eval`, no generated JavaScript. | 16 |
| D10 | **Export is deterministic frame stepping.** Evaluate frame `i` at `t = i/fps`, compose WebGL and overlay canvases, encode with WebCodecs and mux with `mediabunny`. `MediaRecorder` is a fallback only. | 18 |

### 1.5 Deliberate changes to the suggested architecture

The prompt allows better alternatives if justified. These differ from the prompt:

| Prompt suggestion | This plan | Why |
|---|---|---|
| Fifteen-package monorepo from Phase 1 | **Modular monolith now.** One package, strict folder boundaries, boundary test. Extract packages when there is a real second consumer (module SDK authors or a headless render worker). Section 20 gives the extraction criteria and target tree. | A single SvelteKit package with `#lib/*` imports is faster for AI agents to change and test. Fifteen packages add resolution, build and version friction before any code exists. |
| Threlte as the rendering layer (implied declarative `<T.*>` components per scene node) | Threlte owns the canvas, stage, task scheduler, orbit controls and raycasting. The scene sync (`FrameState` → Three.js objects) is an **imperative binder** inside a Threlte render task with `autoRender={false}`. | One Svelte component per scene node couples scene structure to Svelte reactivity and costs frame time. A binder diffs `FrameState` by stable ID and supports instancing and manual frame stepping for export. Threlte stays the 3D integration. |
| KaTeX or MathJax for all math | **KaTeX is the UI math renderer only.** Scene math goes through a `MathLayout` IR with two candidate backends (own subset typesetter, MathJax SVG paths) selected by a Phase 4 spike. | KaTeX outputs HTML + CSS that depends on DOM and CSS fonts. It cannot feed 2D canvas overlays, 3D meshes and deterministic export. |
| Twelve AI tools | **Eight tools** (Section 16.3). `create_scene`, `update_scene`, `create_geometry`, `add_animation`, `add_interaction` fold into one transactional `apply_patch`. `inspect_scene` and `get_scene_state` become `read_scene` and `evaluate_at`. | Fewer tools, one write path, one rollback rule, less prompt surface for the model to misuse. |
| Every educational concept as a primitive | **A rule decides the form** (Section 7.3): composition first, code-backed node second, dedicated simulation last. | Keeps the core small and the AI catalog short. |
| AI integration at Phase 8 | **First AI vertical slice in Phase 3**, right after the runtime works on hand-written documents. | The AI loop must shape the IR and tool contracts early. Waiting for six domain modules would hide contract errors until the end. |

### 1.6 Scope tiers

| Tier | Contents |
|---|---|
| **MVP (M1, M3, M6-v0)** | Scene IR + validation + patches; deterministic evaluate; Threlte binder; overlay canvas; text pipeline core (shaping, wrap, align) for English and Persian; primitives (sphere, box, plane, line, polyline, curve, arrow, circle, polygon, text); transforms; basic animation tracks; math: coordinate axes, vector, projection; AI tool loop with 8 tools and preview; save/load JSON; vector projection demo in English and Persian. |
| **First production release (M2, M4, M5, M7, M8, M10, M11)** | Geometry composition (extrude, revolve, sweep, surfaces, instancing); full animation engine (groups, easing, camera, text reveal, morph basic); math layout backend; math module v0; module SDK v1 with docs and examples; interactions (parameters, controls, drag); deterministic video export (1080p/1440p, 24/30/60 fps, MP4 + WebM); studio UI (scene tree, inspector, timeline, preview, export, project save). |
| **Future enhancements** | Physics module (rigid bodies), CS/Chemistry/Biology/Engineering modules, 4K export, server/headless export farm, audio tracks, MSDF text atlas, 3D CSG, third-party module marketplace, extra locales, WebGPU. |

### 1.7 Top risks (details in Section 28)

| Risk | Mitigation |
|---|---|
| Math layout is larger than expected | Phase 4 spike with a hard decision point; MVP only needs simple expressions |
| Video codec support varies by browser | Pre-spike WebCodecs + `mediabunny` in Phase 2; `MediaRecorder` fallback; PNG sequence as last resort |
| Persian joining breaks during reveal animation | Shaped-cluster reveal with prefix re-shaping (Section 11.5) |
| Text shaping and layout regress on dependency upgrade | `harfbuzzjs` exact pin; golden shaping fixtures in CI |
| Contract churn while AI agents work in parallel | Frozen contract files, ADR rule, one writer per contract file (Section 26) |

---

## 2. Product Architecture Overview

### 2.1 Layers

```
+---------------------------------------------------------------+
| L6  App            SvelteKit routes, studio UI, player, i18n  |
+---------------------------------------------------------------+
| L5  AI gateway     tool server, provider adapter, prompts     |
+---------------------------------------------------------------+
| L4  Adapters       Threlte renderer | canvas overlay | export |
|                    storage (JSON file, IndexedDB)             |
+---------------------------------------------------------------+
| L3  Runtime        compile | evaluate(t) | patch | save/load  |
+---------------------------------------------------------------+
| L2  Modules        core nodes | math | physics | cs | ...    |
|                    module registry, dependency resolution     |
+---------------------------------------------------------------+
| L1  Services       geometry | text | math layout | expr       |
|                    animation | simulation | validation        |
+---------------------------------------------------------------+
| L0  Contracts      IR types, schemas, diagnostics, SDK types  |
+---------------------------------------------------------------+
```

Rules:

- **Dependencies point down only.** L0 has no imports. L1 imports L0. L2 imports L0 and L1. L3 imports L0–L2. L4 imports L0 and L3 (not L2 internals). L5 imports L0 and L3. L6 can import everything.
- **L0–L3 are pure TypeScript.** No DOM, no Three.js, no Svelte, no Threlte. The only native runtime calls are standard JavaScript (`Intl`, `Math`, typed arrays) and the shaping libraries (`bidi-js`, `harfbuzzjs`) behind the text service.
- **Everything the AI or the user authors is data.** Only modules and adapters contain executable behavior.

### 2.2 The three operating modes

| Mode | Clock | Writes document? | Purpose |
|---|---|---|---|
| **Edit** | Wall clock, playback controls, scrubbing | Yes, through `apply_patch` | Studio: create and edit scenes |
| **Present** | Wall clock; pause, seek, speed | No (only parameter values) | Interactive lesson: controls, dragging, simulation |
| **Export** | Frame index only: `t = frame / fps` | No | Deterministic video render |

All three modes use the same `SceneRuntime` and the same renderer. Only the time source differs. This is what makes preview and export match.

### 2.3 Data flow

```
Natural language prompt
        |
        v
AI model  <---- capability catalog (index -> describe) ----+
        |                                                   |
        | tool calls (apply_patch, render_preview, ...)     |
        v                                                   |
Tool server (L5) --validate--> SceneDocument (revision N) --+
        |                            |
        |                            v
        |                  compile(doc) -> CompiledScene
        |                            |
        |                            v
        |                  evaluate(t, params) -> FrameState
        |                            |
        |                            v
        |                  Renderer adapter (3D + overlay) -> pixels
        |                            |
        +---- preview image --------+
```

### 2.4 What each layer owns

| Layer | Owns | Never owns |
|---|---|---|
| L0 contracts | ID rules, `SceneDocument`, `GeometrySpec`, `TextStyle`, `AnimationSpec`, `SimulationSpec`, `Diagnostic`, module SDK types | Runtime state, rendering code |
| L1 services | Neutral computation: buffers, text layouts, math boxes, easing, fixed-step stepping, expression AST, validation | Scene tree lifecycle, renderer objects |
| L2 modules | Namespaced vocabulary and its compile/evaluate rules | Access to Three.js, DOM, Svelte |
| L3 runtime | `compile`, `evaluate`, patching, revisions, caches, resource budgets | UI, provider calls |
| L4 adapters | Three.js objects, canvases, encoders, storage | Domain logic |
| L5 AI | Tool schemas, prompt assembly, provider calls, retrieval of capability docs | Direct writes that bypass the patch pipeline |
| L6 app | Screens, routing, i18n bindings, controls, studio panels, error display | Scene semantics |

---

## 3. Architecture Diagram

### 3.1 Layer and module diagram

```mermaid
flowchart TB
  subgraph APP["L6 App - SvelteKit"]
    Studio["Studio UI: tree, inspector, timeline"]
    Player["Player / Presenter + controls"]
    I18NUI["UI i18n: t(), locale, dir"]
  end

  subgraph AI["L5 AI gateway"]
    Tools["Tool server: 8 tools"]
    Provider["Provider adapter"]
    Prompt["Prompts + capability index"]
  end

  subgraph ADAPTERS["L4 Adapters"]
    Binder["Threlte binder: FrameState to Three.js"]
    Overlay["Canvas2D overlay renderer"]
    Exporter["Frame exporter: WebCodecs + mediabunny"]
    Store["Storage: JSON file / IndexedDB"]
  end

  subgraph RUNTIME["L3 Runtime"]
    Compile["compile(doc)"]
    Eval["evaluate(t, params)"]
    Patch["apply_patch(doc, ops)"]
    Validate["validate(doc)"]
  end

  subgraph MODULES["L2 Modules"]
    CoreMod["core: group, text, math, camera, light, primitives"]
    MathMod["math: vector, axes, functionGraph, matrix ..."]
    Future["physics, cs, chemistry, biology, engineering"]
    Registry["Module registry + dependency check"]
  end

  subgraph SERVICES["L1 Pure services"]
    Geom["geometry engine"]
    Text["text engine: bidi, HarfBuzz, layout"]
    MathLayout["math layout engine"]
    Anim["animation evaluator"]
    Sim["simulation stepper"]
    Expr["expression parser + evaluator"]
  end

  subgraph CONTRACTS["L0 Contracts"]
    IR["IR types + Zod schemas"]
    SDK["Module SDK types"]
    Diag["Diagnostic codes"]
  end

  Studio --> RUNTIME
  Player --> RUNTIME
  I18NUI --> Studio
  Prompt --> Provider
  Provider --> Tools
  Tools --> Patch
  Tools --> Validate
  Tools --> Eval
  Tools --> Binder
  Patch --> Validate
  Compile --> Registry
  Compile --> MODULES
  Compile --> Anim
  Compile --> Geom
  Eval --> Anim
  Eval --> Sim
  Eval --> Text
  Eval --> MathLayout
  Eval --> Expr
  MODULES --> SERVICES
  RUNTIME --> CONTRACTS
  SERVICES --> CONTRACTS
  MODULES --> CONTRACTS
  Binder --> Eval
  Overlay --> Eval
  Exporter --> Eval
  Exporter --> Binder
  Exporter --> Overlay
  Studio --> Store
  Store --> RUNTIME
```

### 3.2 AI generation loop (sequence)

```mermaid
sequenceDiagram
  actor U as User
  participant App as Studio
  participant AI as Model + tool server
  participant Doc as SceneDocument (revision N)
  participant RT as Runtime
  participant R as Threlte + overlay
  U->>App: "Show projection of a onto b" (English or Persian)
  App->>AI: prompt + tool definitions + capability index
  AI->>AI: discover_capabilities({modules:["math"], query:"vector"})
  AI->>AI: describe("math.vector") and describe("math.axes")
  AI->>Doc: apply_patch({baseRevision:N, ops:[addNode..., addAnimation...]})
  Doc-->>AI: {ok:true, revision:N+1, issues:[]}
  AI->>RT: evaluate_at({time:1.0})
  RT-->>AI: compact state (positions, text width)
  AI->>R: render_preview({time:1.0})
  R-->>AI: frame image + diagnostics
  AI->>Doc: apply_patch({baseRevision:N+1, ops:[fix overlap]})
  Doc-->>AI: {ok:true, revision:N+2}
  AI-->>App: done summary (localized)
  App->>U: preview with play, scrub, controls
```

### 3.3 Compile and evaluate pipeline

```mermaid
flowchart LR
  Doc["SceneDocument v1"] --> V1["Schema validation"]
  V1 --> V2["Reference + module + capability validation"]
  V2 --> V3["Semantic validation + budgets"]
  V3 --> C["compile: expand semantic nodes, compile expressions, flatten timeline"]
  C --> CS["CompiledScene (immutable, cached by revision)"]
  CS --> E["evaluate(t, params)"]
  E --> S1["1. resolve parameters"]
  S1 --> S2["2. animation tracks -> property values"]
  S2 --> S3["3. simulation step to floor(t/dt), cached checkpoints"]
  S3 --> S4["4. bindings that read simulation outputs"]
  S4 --> S5["5. expand semantic nodes, world transforms"]
  S5 --> S6["6. text shaping + layout cache lookup"]
  S6 --> FS["FrameState"]
  FS --> R3D["3D binder"]
  FS --> R2D["overlay canvas"]
```

---

## 4. Technology Stack Evaluation

### 4.1 Evaluation rules

1. A library enters the stack only for a job that is expensive to do correctly (text shaping, bidi, parsing, encoding).
2. Core dependencies are small, pure and deterministic. Renderer, encoder and parser libraries stay in adapters or optional modules.
3. A new runtime dependency over roughly 20 kB gzipped, or any WebAssembly module, needs an ADR entry and a size/latency note.

### 4.2 Core stack

| Library | Provides | Why suitable | Limitations and risks | Layer | Status |
|---|---|---|---|---|---|
| **SvelteKit 3 / Svelte 5 (runes) / TypeScript 6 / Vite 8** | App framework, routing, build | Already in use. Runes give simple reactive UI state. TS strict mode protects contracts. | SvelteKit 3 renamed modules (`browser` from `$app/env`). No WebGL on the server. | L6 | In use |
| **Threlte 8 (`@threlte/core`)** | Svelte integration for Three.js: `<Canvas>`, task scheduler, stages, `useThrelte`, `useTask` | Project standard. `autoRender={false}`, `renderMode="manual"`, `renderStage` and `useTask(..., { autoInvalidate: false })` give manual, deterministic frame control. | Thin wrapper. Manual sync of the scene graph is our job. Changes to Three.js APIs can need version bumps. | L4 | In use |
| **`@threlte/extras`** | `OrbitControls`, `interactivity`, `useCursor` | Needed for camera controls and pointer picking. | Its `Text` component uses troika. Do not use `Text` for production text (spike finding). | L4 | In use, `Text` rejected |
| **Three.js 0.188** | WebGL renderer, cameras, materials, raycasting, `InstancedMesh` | Reference WebGL engine, matches Threlte. | Space, API churn. We use only what the binder needs. Keep in `ssr.noExternal`. | L4 adapter only | In use |
| **`bidi-js` 1.1.0** | Unicode Bidirectional Algorithm (UAX #9), mirroring, reorder segments | Small, pure, works in browser and tests. Passed spike. | Heuristic `getEmbeddingLevels` default is not suitable for strict cases; we always pass explicit direction. No line breaking. | L1 | In use |
| **`harfbuzzjs` 1.3.0 (exact pin)** | HarfBuzz shaping: joining, ligatures, marks, GPOS/GSUB, glyph outlines (`glyphToPath`, `glyphToJson`) | The reference shaper. Correct Persian output, measured in spike. | WASM loading needs `optimizeDeps.exclude` and browser-only dynamic import. 1.6.4 failed our samples. Raw TTF/OTF bytes only (no WOFF2). | L1, browser only | In use, pinned |
| **Vazirmatn 33 (TTF, Regular/Medium/Bold)** | Latin + Persian font | Covers Persian letters, ZWNJ, marks, Persian and Latin digits, common math symbols. OFL license. | Does not cover every math glyph. Not a math font. | Asset | In use, self-hosted in `static/fonts/` |
| **Zod 4** | Runtime schema validation, TS types, `z.toJSONSchema()` | One source of truth for IR schema: validates documents and generates JSON Schema for AI tools. | Bundle size (about 14 kB gz for core). Schema design must stay serializable (no transforms in schema). | L0 | New, Phase 1 |
| **`earcut`** | Polygon triangulation | Tiny, ISC, battle-tested (used by Three.js). Needed for renderer-neutral extrusion and filled polygons. | 2D polygons only, no holes in 3D. Complex self-intersecting paths need validation. | L1 geometry | New, Phase 3 |
| **`mediabunny`** | MP4/WebM muxing and WebCodecs encoding helpers (`CanvasSource`, `Output`) | Successor to `mp4-muxer` (deprecated by its author). Handles `VideoFrame` lifecycle, H.264/VP9/AV1, MP4 fast start. | Browser codec availability still varies (H.264 is not universal). No filters. | L4 export | New, Phase 10 (pre-spike in Phase 2) |
| **`vitest`** | Unit and integration tests | Native Vite integration. | Browser-mode tests need a provider (Playwright). | Dev | New, Phase 1 |
| **Playwright (Chromium)** | Browser E2E, visual regression, export checks | Already used for the spike (Chromium 159, SwiftShader). Can drive the app in headless export mode. | GPU/SwiftShader pins required for stable goldens. | Dev | New (as dev dependency), Phase 1 |

### 4.3 Conditional and optional libraries

| Library | Provides | Why suitable | Limitations and risks | Core or optional | Decision point |
|---|---|---|---|---|---|
| **KaTeX 0.19** | Fast TeX rendering to HTML + CSS | Good for studio UI previews, docs, accessible math in the app shell. Already installed. | HTML+CSS output cannot feed canvas, 3D meshes or deterministic video. Needs isolates inside RTL text. | App UI only | In use (UI only) |
| **MathJax (`mathjax-full` or `@mathjax/src` v4)** | TeX → SVG with embedded paths | Full TeX coverage, deterministic vector output, no font dependency for output. Candidate scene math backend. | Bundle size (lazy-load in a worker). SVG must be parsed to paths (transforms, `<use>`, `<defs>`). Slow first call. | Optional L1 backend | Phase 4/5 spike (MATH-001) |
| **Own math typesetter (subset)** | TeX subset → `MathLayout` boxes, glyph runs, rules | Shares the text engine, allows part-level animation, no extra dependency. | Limited coverage; real effort. | Candidate L1 backend | Phase 4/5 spike (MATH-001) |
| **troika-three-text** | SDF text in 3D, worker-based | Renders joined Persian. | Bundled parser logs 17 unsupported lookups for Vazirmatn; different pipeline from 2D; no shared layout/animation clusters. | **Rejected for scene text** | Decided (spike) |
| **MSDF/SDF glyph atlas** | Crisp text at any scale, fewer vertices | Good for hundreds of dynamic 3D labels. | Must consume shaped glyph list; atlas memory; quality tuning. | Future, only if glyph mesh is too slow | Revisit after M3 with measurement |
| **`linebreak` (or own UAX #14 subset)** | Unicode line break opportunities | Persian wraps need break opportunities, not just spaces. | Extra dependency; we can start with a tested subset for spaces, ZWNJ and punctuation. | L1 (if needed) | Phase 2 (TEXT-002) |
| **Rapier (`@dimforge/rapier3d-compat`)** | Rigid body physics, collisions, joints | Mature, fast, WASM. | WASM size (~14 MB unpacked, ~1.6 MB gzip); determinism across builds/browsers is not guaranteed; overkill for kinematics and waves. | Not adopted in Phase 11 (ADR-017); optional later | PHYS-001 spike done (`docs/spike-2-physics.md`) |
| **ffmpeg.wasm** | Full FFmpeg in browser | Works in every browser, consistent output. | Large WASM core (~25 MB+), slow, CPU encoding only. | Optional fallback | Only if WebCodecs is not available |
| **ffmpeg (server/CLI)** | Decode/verify exported frames, optional server export | Independent verification of exported video. | Not needed in the browser path. | Dev tool / optional server | Phase 10 |
| **d3** | Scales, axes, data joins | Familiar for data viz. | We need renderer-neutral shapes and deterministic layout, not DOM data joins. Math module implements scales/ticks directly. | **Not adopted** | — |
| **JSCAD / OpenCascade.js** | Solid modeling, booleans | Real CAD operations. | Huge WASM, slow, irrelevant for MVP and early modules. | Future optional | Not planned before M9 |
| **`polygon-clipping`** | 2D boolean ops on polygons | Small, useful for set/area illustrations. | 2D only. | Optional L1 geometry | Phase 3+ if a module needs it |
| **`fast-check`** | Property-based tests | Good for interpolation, bidi runs, expression parser. | Extra dev dependency. | Dev | Optional in Phase 4 |
| **`@testing-library/svelte` / `vitest-browser-svelte`** | Component tests | Standard Svelte 5 test tooling. | Browser mode needs Playwright provider. | Dev | Phase 1 |

### 4.4 Version and pin policy

| Item | Policy |
|---|---|
| `harfbuzzjs` | Exact pin `1.3.0`. Upgrade requires the full shaping fixture suite to pass (`TEXT-001`, `PERSIAN-001`). |
| `vazirmatn` | The TTF files in `static/fonts/` are the rendering assets. The npm package is the source. Record checksums in the font registry. |
| Three.js / Threlte | Keep `three` in `vite.config.ts` `ssr.noExternal`. Upgrade together with `@threlte/*` and run visual goldens. |
| Playwright Chromium / SwiftShader | Pin the version used for visual goldens (spike used Chromium 159 with SwiftShader). Record it in `docs/development/environment.md`. |
| Fonts for export | Only files in `static/fonts/` registered in the font registry. No system fonts, no network fonts. |

---

## 5. Core Architecture and Package Boundaries

### 5.1 Boundary rules

| From | May import | Must not import |
|---|---|---|
| `src/lib/core/ir/**` | nothing except `zod` and `core/util/**` | any other core service |
| `src/lib/core/util/**` | nothing | everything |
| `src/lib/core/expr/**` | `core/ir` types, `core/util` | three, svelte, DOM |
| `src/lib/core/geometry/**` | `core/ir`, `core/util`, `earcut` | three, threlte, DOM |
| `src/lib/core/text/**` | `core/ir`, `core/util`, `bidi-js`, `harfbuzzjs` (dynamic import only in browser entry) | three, threlte, svelte, DOM (except the browser loader module `text/loaders/browser.ts`) |
| `src/lib/core/math/**` | `core/ir`, `core/text` types, optional math backend | three, DOM, katex html |
| `src/lib/core/animation/**` | `core/ir`, `core/expr`, `core/util` | three, simulation, text |
| `src/lib/core/simulation/**` | `core/ir`, `core/util` | three, animation |
| `src/lib/core/scene/**` | `core/ir`, `core/expr`, `core/geometry`, `core/text`, `core/math`, `core/animation`, `core/simulation`, `core/modules` (registry interface) | three, threlte, DOM |
| `src/lib/core/module/**` | `core/ir`, `core/scene` interfaces, `core/util` | three, DOM |
| `src/lib/core/i18n/**` | `core/util` | UI, three |
| `src/lib/modules/**` | `core/**` | `render/**`, `ui/**`, `ai/**`, three |
| `src/lib/render/**` | `core/**`, `three`, `@threlte/*`, Svelte | `modules/*` internals beyond registry |
| `src/lib/ai/**` | `core/**`, `render/**` (preview only), server APIs | three directly |
| `src/lib/ui/**` | everything in `src/lib`, Svelte | — |

### 5.2 Enforcement

- `tests/contracts/boundaries.test.ts` walks every import specifier under `src/lib` and checks it against the table. It runs in `bun run test` and in CI.
- A dependency rule violation fails the build. The fix is an adapter or a contract interface, never an exemption without an ADR.

### 5.3 Runtime API

```ts
// core/scene/runtime.ts
export interface SceneRuntimeOptions {
  fonts: FontProvider;       // loaded font registry (bytes + metrics)
  textLayout?: TextLayoutService; // injectable for tests
  geometryCache?: GeometryCache;
}

export interface SceneRuntime {
  readonly document: SceneDocument;
  readonly compiled: CompiledScene;
  readonly revision: number;

  /** Total duration in seconds: max end of animations, or explicit timeline.duration. */
  readonly duration: number;

  /** Pure. Same document + time + params -> same FrameState. */
  evaluate(time: number, params?: ParamOverrides): FrameState;

  /** Returns the simulation snapshots at time (for tools and debugging). */
  inspectSimulations(time: number, params?: ParamOverrides): SimSnapshot[];

  /** Conventional text layout lookup used by renderers (cached). */
  layoutText(nodeId: SceneId, time: number, params?: ParamOverrides): ResolvedText;
}

export function createSceneRuntime(doc: SceneDocument, opts: SceneRuntimeOptions): SceneRuntime;

export interface CompileResult {
  ok: boolean;
  compiled?: CompiledScene;
  issues: Diagnostic[];
}
export function compileScene(doc: SceneDocument, env: CompileEnv): CompileResult;

export interface EvaluateOptions { now?: number; params?: ParamOverrides }
export function evaluateFrame(compiled: CompiledScene, time: number, opts?: EvaluateOptions): FrameState;
```

Design notes:

- `createSceneRuntime` compiles once. The document is immutable; a new revision produces a new runtime. The app keeps the old runtime until the new one compiles, then swaps.
- `evaluate` has no side effects on the document. Caches (shaping, geometry, checkpoints) live in the runtime and are keyed by content.
- Renderers never read the `SceneDocument` directly. They read `FrameState` only.

### 5.4 Core folder layout (current phase)

```
src/lib/
  core/
    ir/            types.ts, schema.ts, ids.ts, version.ts, migrate.ts, patch.ts, diagnostics.ts
    util/          vec.ts, mat4.ts, color.ts, prng.ts, hash.ts, errors.ts
    expr/          lexer.ts, parser.ts, ast.ts, typecheck.ts, evaluate.ts, builtins.ts, index.ts
    geometry/      spec.ts, build.ts, primitives/, compose/, tessellate.ts, cache.ts
    text/          style.ts, itemize.ts, bidi.ts, shape.ts, linebreak.ts, layout.ts,
                   fonts/registry.ts, fonts/loaders/browser.ts, cache.ts
    math/          layout.ts, boxes.ts, backends/own.ts, backends/mathjax.ts
    animation/     compile.ts, tracks.ts, easing.ts, interpolate.ts, reveal.ts
    simulation/    step.ts, checkpoint.ts, registry.ts
    interaction/   params.ts, actions.ts
    scene/         validate.ts, compile.ts, evaluate.ts, runtime.ts, frame.ts, budgets.ts
    module/        sdk.ts, registry.ts, semver.ts
    i18n/          locale.ts, catalog.ts, format.ts, t.ts
    export/        preflight.ts, frames.ts (pure timing logic only)
  modules/
    core/          groups, text, math node, camera, light, primitive nodes, repeat/instances
    math/          vector, axes, functionGraph, matrix, integral, ...
    physics/       (Phase 11)
    cs/ chemistry/ biology/ engineering/   (Phase 12)
  render/
    threlte/       SceneView.svelte, binder.ts, materials.ts, geometryBridge.ts, picking.ts
    overlay/       overlayRenderer.ts, canvasText.ts
    export/        webCodecs.ts, mediaRecorder.ts, compose.ts
  ai/
    tools/         toolSchemas.ts, toolServer.ts, definitions/
    prompts/       system.md, sceneGuide.md (versioned files)
    providers/     provider.ts (interface), httpProvider.ts
    evals/         fixtures + assertions
  ui/
    i18n.svelte.ts, components/, studio/, player/
  assets/          (icons etc.)
static/
  fonts/           Vazirmatn-Regular.ttf, -Medium.ttf, -Bold.ttf
  models/          (3D assets, per AGENTS.md)
```

`src/lib/spike/**` and `src/routes/spike/**` were temporary. Phase 1 moved the useful code into `core/text`, `core/geometry` and the render adapters, then removed the spike route and folder (done 2026-12-25). The export pre-spike page `src/routes/spike-export/+page.svelte` and its test were removed in Phase 10 when EXPORT-002/003 landed (done 2026-12-30).

---

## 6. Scene IR and Data Models

### 6.1 Three representations, one direction

| Representation | Produced by | Persisted? | Contains |
|---|---|---|---|
| **`SceneDocument`** | AI tools, editor, imported JSON | Yes (`.eduscene.json` file, IndexedDB) | Authored data only: nodes, geometry specs, text, math source, animations, simulations, parameters, interactions, settings |
| **`CompiledScene`** | `compileScene(doc)` | No (rebuild on load) | Resolved node types, expanded semantic nodes, compiled expressions, flattened tracks, compiled simulation defs, resource estimates |
| **`FrameState`** | `evaluate(t, params)` | No | Per-frame resolved values: render items with world matrices, materials, text layouts, math layouts, simulation snapshots, parameter values |

Backward flow only (patches edit the document). A frame state never becomes an authority. This keeps the document small, diffable and versionable.

### 6.2 Identifiers and primitives

```ts
// core/ir/ids.ts
export type SceneId = string;        // /^[a-z][a-zA-Z0-9_-]{0,47}$/  (author-stable)
export type NodeTypeId = string;     // /^[a-z][a-z0-9]*\.[a-zA-Z][a-zA-Z0-9]*$/  e.g. "math.vector"
export type LocaleCode = 'en' | 'fa' | (string & {});
export type Color = string;          // "#rrggbb" or "#rrggbbaa", sRGB
export type Vec3 = [number, number, number];
export type Vec2 = [number, number];
export type TextDirection = 'auto' | 'ltr' | 'rtl';
export type Space = 'world' | 'screen';
```

ID rules:

- IDs are unique in the whole document (across nodes, animations, simulations, parameters, interactions, definitions).
- ID syntax: start with a lowercase Latin letter; then letters, digits, `_` or `-` (max 48 characters).
- Author-visible nodes and animations must have explicit IDs. The patch API can generate one (`auto:true`) and return it in the result; generated IDs look like `n_vec_a` (readable slug, numeric suffix on collision) and never change afterwards.
- Derived IDs created by compile/expansion use `parentId + "/" + slot` (for example `vector-a/shaft`). Derived IDs are deterministic, read-only for the AI, and not present in the document.
- References are always by ID string. No index-based references (indices break on insert/remove). Exceptions: list positions inside `children` (order matters for draw order) and arrays inside one node's props.

### 6.3 Localized content

```ts
// core/ir/text.ts
export interface TextValue {
  text: string;            // logical Unicode text, exactly as authored
  lang?: LocaleCode;       // default: document.defaultLocale
  dir?: TextDirection;     // default: derived from lang via locale registry ("auto" resolves at compile)
}

/** Plain string shorthand, one text value, or per-locale values. */
export type LocalizedText = string | TextValue | { localized: Record<LocaleCode, TextValue> };

export function resolveLocalizedText(
  value: LocalizedText,
  contentLocale: LocaleCode,
  fallback: LocaleCode
): TextValue & { missing: boolean };
```

Rules:

- UI strings (menus, buttons, errors) live in i18n catalogs, never in the scene document. Scene text uses `LocalizedText`.
- A `{ localized: {...} }` value is resolved at evaluate time from the runtime's `contentLocale`. Switching the content language in the player re-evaluates without recompiling.
- Missing locale in a `localized` map falls back to `defaultLocale` and adds validation warning `TEXT_LOCALE_FALLBACK`.
- `dir` defaults to the locale direction (`fa` → `rtl`, `en` → `ltr`). Setting `dir` different from `lang` is allowed (for example Persian words inside an English title) and must be explicit.

### 6.4 Bindable properties and expressions

Any numeric, vector, color, or boolean property can be a constant or a binding:

```ts
// core/ir/bindings.ts
export type Bindable<T> = T | ExprString | SimRef;

/** A computed scalar/vector/color value, e.g. { "$expr": "dot(parameter.a, parameter.b)" }. */
export interface ExprString {
  $expr: string;
}

/** A value read from a simulation output, e.g. { "$sim": { sim: "pendulum", path: "bodies[0].position" } }. */
export interface SimRef {
  $sim: { sim: SceneId; path: string };
}
```

Expression language (implemented in `core/expr`, never `eval`/`Function`):

| Feature | Examples |
|---|---|
| Literals | numbers, booleans, `"strings"`, `[x, y, z]` |
| Operators | `+ - * / % ^`, unary `-`, comparisons `< <= > >= == !=`, logical `&& \|\| !`, ternary `?:` |
| Variables | `parameter.<name>`, `time`, `duration`, `value` (current value inside keyframe interpolators if needed), `node.<id>.<path>` (read-only, for cross-node coupling) |
| Math functions | `sin cos tan asin acos atan atan2 abs sqrt cbrt pow exp log ln floor ceil round sign min max clamp lerp smoothstep hypot` |
| Vector functions | `vec(x,y,z)`, `add`, `sub`, `scale`, `dot`, `cross`, `length`, `normalize`, `project` |
| Random | `noise(seed, x)` — deterministic hash noise; no unseeded randomness |
| Constants | `pi`, `tau`, `e` |

Rules:

- Parsing at compile time. Errors are diagnostics with column numbers (`EXPR_SYNTAX`), not runtime exceptions.
- Precedence (high to low): `^` (right-associative, binds tighter than unary minus: `-2^2 = -(2^2)`), unary `- !`, `* / %`, `+ -`, comparisons, `== !=`, `&&`, `||`, `?:` (right-associative). String literals that match the color pattern type as `color`; `log` and `ln` are both the natural logarithm; `noise(seed, x)` is smooth 1D value noise in `[0, 1)`.
- Limits: max 256 AST nodes per expression, max 3 s compile budget, no loops, no user-defined functions, no string operations except display text interpolation in `text` fields via `{expr}` placeholders (`core/expr/template.ts`).
- Type checking at compile time: expression result must match the property type (number vs vec3 vs bool vs color). A mismatch is `EXPR_TYPE`.
- Domain modules register pure functions into the expression function table (`math.dot`, `math.cross`). Namespaced names need a `math.` prefix in `$expr`, short aliases are allowed for the functions listed above.

### 6.5 Scene document

```ts
// core/ir/document.ts
export interface SceneDocument {
  format: 'edu-scene';
  irVersion: 1;
  id: string;                    // UUID of the scene
  revision: number;              // starts at 0, +1 per applied patch
  defaultLocale: LocaleCode;     // content language
  meta: {
    title: LocalizedText;
    description?: LocalizedText;
    tags?: string[];
    createdAt?: string;          // ISO 8601 (informational only, never used in evaluation)
    generator?: { kind: 'ai' | 'human' | 'import'; prompt?: string };
  };
  modules: ModuleRequirement[];  // [{ id: 'core', range: '^1.0.0' }, { id: 'math', range: '^0.1.0' }]
  settings: SceneSettings;
  parameters: ParameterDef[];
  definitions: {
    geometries?: Record<SceneId, GeometrySpec>;  // reusable geometry (instancing, morph sources)
    textures?: Record<SceneId, TextureRef>;
  };
  nodes: SceneNode[];            // root nodes, in draw order
  simulations: SimulationSpec[];
  animations: AnimationSpec[];
  timelineGroups?: TimelineGroup[]; // optional sequence/parallel groups (Section 9.2)
  interactions: InteractionSpec[];
  assets: AssetRef[];
}

export interface SceneSettings {
  width: number;                 // design resolution in px, default 1280
  height: number;                // default 720
  fps: number;                   // default 30
  background: Color;             // default "#0f172a"
  contentLocale?: LocaleCode;    // player default; defaults to defaultLocale
  digits?: 'latin' | 'native';   // number formatting in scene text (ticks, measurements)
  pixelRatio?: number;           // preview cap, default 2
  timeline?: { duration?: number }; // explicit duration overrides derived maximum
}

export interface ModuleRequirement { id: string; range: string } // minimal semver range: ^x.y.z, >=x.y.z
```

### 6.6 Nodes

```ts
// core/ir/nodes.ts
export interface Transform {
  position?: Bindable<Vec3>;     // world or parent space, default [0,0,0]
  rotation?: Bindable<Vec3>;     // XYZ Euler, radians
  scale?: Bindable<Vec3 | number>; // uniform number allowed, default 1
}

export interface NodeMeta {
  label?: LocalizedText;         // studio display name
  note?: string;                 // author/AI note, not rendered
}

export interface SceneNode {
  id: SceneId;
  type: NodeTypeId;              // "core.group", "primitive.sphere", "math.vector", ...
  props?: Record<string, unknown>; // validated by the node type schema from its module
  transform?: Transform;
  material?: MaterialSpec;       // used by renderable types
  visible?: Bindable<boolean>;   // default true
  opacity?: Bindable<number>;    // 0..1 multiplier, default 1
  space?: Space;                 // default "world"; "screen" renders on the overlay layer
  children?: SceneNode[];        // only node types that declare container: true
  meta?: NodeMeta;
}
```

Core node types (module `core`):

| Type | Kind | Key props | Notes |
|---|---|---|---|
| `core.group` | container | — | Transform inheritance. Children inherit transform, visibility and opacity. |
| `core.text` | renderable (text) | `text: LocalizedText`, `typography: TextStyle`, `box?: TextBox` | Text engine (Section 11). World, billboard, or screen placement. |
| `core.math` | renderable (math) | `source: MathSource`, `style?: MathStyle`, `box?: MathBox` | Math layout engine (Section 13). Always LTR internally. |
| `core.camera` | camera | `projection: 'perspective' \| 'orthographic'`, `position`, `target`, `up`, `fov`, `zoom` | Exactly one active camera per scene; default camera created by compile if absent. |
| `core.light` | light | `lightType: 'ambient' \| 'directional' \| 'hemisphere' \| 'point'`, `color`, `intensity`, `position` | Binder maps to Three.js lights. |
| `core.mesh` | renderable | `geometry: GeometrySpec` | Raw geometry node for composed shapes. |
| `core.empty` | marker | — | Target for anchors, camera framing and labels. |

Primitive and semantic node types come from modules and expand at compile time (Section 7). The IR schema does not hard-code the `props` of module nodes: it validates `props` against the node type's Zod schema from the registry. Unknown `type` is `NODE_TYPE_UNKNOWN` with a hint listing close matches from the capability catalog.

Material:

```ts
export interface MaterialSpec {
  color?: Bindable<Color>;       // default "#93c5fd"
  opacity?: Bindable<number>;    // default 1 (multiplied by node opacity)
  unlit?: boolean;               // true: flat MeshBasic-like shading (default for diagrams)
  metalness?: number;            // 0..1, ignored when unlit
  roughness?: number;            // 0..1, ignored when unlit
  emissive?: Color;
  side?: 'front' | 'back' | 'double'; // default "front"; lines default "double"
  line?: { width?: number; dashed?: boolean; dashSize?: number; gapSize?: number };
  depthTest?: boolean;           // default true; false for annotations drawn on top
}
```

Defaults for clarity: diagrams default to `unlit: true` unless the node sets `unlit: false` or the scene sets `settings` with lighting. This gives predictable colors in education scenes and export. 3D-lit scenes opt in.

### 6.7 Geometry spec (summary; full detail in Sections 7 and 8)

```ts
// core/ir/geometry.ts
export type GeometrySpec =
  | PrimitiveGeometry
  | ComposeGeometry
  | { kind: 'ref'; ref: SceneId };            // reference into document.definitions.geometries

export interface PrimitiveGeometry {
  kind: 'sphere' | 'box' | 'plane' | 'cylinder' | 'cone' | 'torus'
      | 'circle' | 'ring' | 'polygon' | 'polyline' | 'line' | 'arrow'
      | 'curve' | 'parametricSurface' | 'textGlyphs' | 'points' | 'tube';
  params: Record<string, unknown>;
  // resolution/budget params are explicit (e.g. segments, curve segments) with defaults
}

export type ComposeGeometry =
  | { kind: 'extrude'; of: GeometrySpec; depth: number; bevel?: number }
  | { kind: 'revolve'; of: GeometrySpec; axis: [Vec3, Vec3]; angle?: number; segments?: number }
  | { kind: 'sweep'; profile: GeometrySpec; path: CurveSpec; twist?: number }
  | { kind: 'loft'; sections: GeometrySpec[] }
  | { kind: 'merge'; of: GeometrySpec[] }
  | { kind: 'instances'; of: GeometrySpec; transforms: Transform[] }  // instancing
  | { kind: 'transform'; of: GeometrySpec; matrix: Mat4 }
  | { kind: 'parametric'; position: ParametricFn; u: Range; v?: Range; segments: [number, number] };
```

`GeometrySpec` never holds renderer objects. It is plain JSON. A `GeometryData` (typed arrays) is the only output of the geometry engine.

### 6.8 Animations, timeline, interactions, simulations (summary; full semantics in Sections 9 and 10)

```ts
// core/ir/animation.ts
export interface AnimationSpec {
  id: SceneId;
  target: SceneId;               // node id (simulation and parameter targets are not allowed)
  /** Track kind. Property tracks use `property` (dot path into evaluated node state). */
  kind: AnimationKind;           // "set" | "keys" | "create" | "destroy" | "draw" | "reveal"
                                 // | "camera.focus" | "morph" | "highlight"
  property?: string;             // e.g. "transform.position", "material.color", "props.end"
  keys?: Keyframe[];             // for "keys": [{ to, at, ease }] relative to start
  to?: unknown;                  // for "set"
  from?: unknown;                // optional override of the value at start
  start: number;                 // seconds on the global timeline
  duration: number;              // seconds, > 0 for time-based kinds
  delay?: number;                // seconds added to start
  ease?: EaseSpec;               // default named "linear"
  fill?: 'hold' | 'none';        // default "hold" (value stays at last key after end)
  priority?: number;             // default 0; conflict resolution tie-break
  group?: SceneId;               // optional group id (timeline nesting)
  loop?: { count: number | 'infinite'; mode: 'restart' | 'reverse' }; // document-level repeat
}

export interface Keyframe { at: number; to: unknown; ease?: EaseSpec } // at = fraction 0..1 of duration

export type EaseSpec =
  | { name: 'linear' | 'easeInQuad' | 'easeOutQuad' | 'easeInOutQuad' | 'easeInCubic'
        | 'easeOutCubic' | 'easeInOutCubic' | 'easeInOutSine' | 'easeOutBack'
        | 'easeOutExpo' | 'easeInExpo' | 'smoothstep' }
  | { cubicBezier: [number, number, number, number] };

export interface TimelineGroup {
  id: SceneId;
  mode: 'parallel' | 'sequence';
  start: number;
  children: SceneId[];           // animation or group ids
}

export type AnimationKind = 'keys' | 'set' | 'create' | 'destroy' | 'draw' | 'reveal'
  | 'morph' | 'highlight' | 'camera.focus';
```

```ts
// core/ir/interaction.ts
export interface ParameterDef {
  id: SceneId;
  label: LocalizedText;
  type: 'number' | 'boolean' | 'vec3' | 'color' | 'enum';
  default: unknown;
  min?: number; max?: number; step?: number;   // number
  options?: { value: string; label: LocalizedText }[]; // enum
  unit?: LocalizedText;
}

export interface InteractionSpec {
  id: SceneId;
  control: 'slider' | 'toggle' | 'select' | 'button' | 'drag' | 'click' | 'hover';
  label?: LocalizedText;
  target?: SceneId;              // node for drag/click/hover
  parameter?: SceneId;           // parameter bound to slider/toggle/select/drag
  plane?: 'xy' | 'xz' | 'yz';    // drag plane in world space
  actions?: InteractionAction[]; // button actions
  showInVideo?: boolean;         // export overlay control visuals, default false
}

export type InteractionAction =
  | { action: 'setParameter'; parameter: SceneId; value: unknown | ExprString }
  | { action: 'resetSimulation'; sim?: SceneId }
  | { action: 'play' } | { action: 'pause' }
  | { action: 'seek'; time: number | ExprString }
  | { action: 'toggleVisibility'; node: SceneId };
```

```ts
// core/ir/simulation.ts
export interface SimulationSpec {
  id: SceneId;
  type: string;                  // e.g. "physics.pendulum", "cs.cellularAutomaton", "core.particles"
  params?: Record<string, Bindable<unknown>>;
  dt: number;                    // fixed step seconds, default 1/120
  seed?: number;                 // default 1; deterministic PRNG seed
  checkpointEvery?: number;      // steps between cached checkpoints, default 120
  maxSteps?: number;             // budget guard, default 36000 (300 s at 1/120)
  snapshotAtStart?: boolean;     // default true
}
```

### 6.9 Example document (small, valid)

```json
{
  "format": "edu-scene",
  "irVersion": 1,
  "id": "6b1f0e2a-3c1d-4f0a-9d7e-2a6b8c4d1e00",
  "revision": 3,
  "defaultLocale": "en",
  "meta": { "title": "Rotation of a vector" },
  "modules": [{ "id": "core", "range": "^1.0.0" }, { "id": "math", "range": "^0.1.0" }],
  "settings": { "width": 1280, "height": 720, "fps": 30, "background": "#0f172a" },
  "parameters": [],
  "definitions": {},
  "simulations": [],
  "nodes": [
    {
      "id": "axes",
      "type": "math.axes",
      "props": { "rangeX": [-1, 4], "rangeY": [-1, 3], "step": 1, "labels": true }
    },
    {
      "id": "vec-a",
      "type": "math.vector",
      "props": { "start": [0, 0, 0], "end": [3, 2, 0], "color": "#f87171", "label": "a" }
    },
    {
      "id": "title",
      "type": "core.text",
      "space": "screen",
      "props": {
        "text": { "localized": {
          "en": { "text": "Vector a on the plane" },
          "fa": { "text": "بردار a روی صفحه" }
        }},
        "typography": { "size": 34, "weight": 500, "align": "start" },
        "box": { "anchor": [0.06, 0.09] }
      }
    }
  ],
  "animations": [
    { "id": "draw-a", "target": "vec-a", "kind": "draw", "start": 0.5, "duration": 1.5,
      "ease": { "name": "easeInOutCubic" } },
    { "id": "title-in", "target": "title", "kind": "create", "start": 0.2, "duration": 0.6 }
  ],
  "interactions": [],
  "assets": []
}
```

### 6.10 Compilation

`compileScene(doc, env)` is a pure function. Steps:

1. **Normalize:** fill defaults, normalize localized strings, resolve `defaultLocale`, check IDs.
2. **Resolve modules:** read `doc.modules`, ask the registry for each module and its dependencies; fail with `MODULE_MISSING` / `MODULE_VERSION`.
3. **Resolve node types:** each `node.type` must be in the registry and its `props` must pass the node schema. Unknown props are errors, not ignored.
4. **Expand semantic nodes:** each node type declares an `expand(node, ctx)` that returns zero or more derived render nodes bound to the semantic node's props, or declares a code-backed evaluator. Expansion is deterministic and cached per revision.
5. **Compile expressions:** every `$expr` is parsed, type-checked and bound to parameter/node references. Every `$sim` reference is checked against `doc.simulations`.
6. **Compile animations:** groups flatten into absolute `[start, end]` times; property addresses are validated; conflicts are detected.
7. **Compile simulations:** type lookup, parameter validation, budget estimate.
8. **Text and math preflight:** required fonts must be loaded (or requested); glyph coverage checked with the shaping service; math backend availability checked.
9. **Budgets:** node count, total glyph count, estimated triangle budget, simulation steps. Over hard limits → error; soft limits → warning.
10. **Output:** `CompiledScene` with the resolved tree, derived-node map, track table, and a resources list (`geometrySpecs`, `fonts`, `textKeys`, `mathKeys`).

Compilation must finish within 150 ms for a 500-node scene (target, not a hard rule). Geometry buffers and glyph meshes are built lazily on first evaluate or render, not at compile.

### 6.11 Validation result and diagnostics

```ts
// core/ir/diagnostics.ts
export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  code: DiagnosticCode;          // stable string, e.g. "ANIM_PROPERTY_WRITE_CONFLICT"
  severity: Severity;
  messageKey: string;            // i18n key; args in params
  params?: Record<string, string | number>;
  /** Machine path into the document, e.g. "nodes/2/props/end". */
  path?: string;
  nodeId?: SceneId;
  animationId?: SceneId;
  hint?: string;                 // short English hint for the AI
  suggestion?: ScenePatch | ScenePatchOp; // optional repair the AI can apply directly (never auto-applied)
}

export interface ValidationResult {
  ok: boolean;                   // no "error" diagnostics (warnings allowed)
  issues: Diagnostic[];
  stats: { nodes: number; derivedNodes: number; glyphs: number; animations: number; estTriangles: number };
}
```

Error handling rules:

- **Validation never throws** for bad document content; it returns diagnostics. Exceptions are reserved for programmer errors and missing environment (no fonts loaded).
- **AI-facing messages** include `code`, `path`, `hint`, and `suggestion` (English). UI-facing messages localize `messageKey` with `params` (English or Persian).
- **Every diagnostic code is registered** in a single table (`DIAGNOSTIC_CODES`) with severity default and i18n keys. Tests assert that every code has both `en` and `fa` messages.
- **Unknown module props** and **unknown node types** are errors with "did you mean" suggestions computed from the capability catalog.

Initial diagnostic code families (full list in Appendix B):

| Family | Examples |
|---|---|
| `IR_` | `IR_SCHEMA`, `IR_VERSION_UNSUPPORTED`, `IR_ID_DUPLICATE`, `IR_ID_INVALID`, `IR_REF_MISSING`, `IR_TREE_CYCLE` |
| `MOD_` | `MODULE_MISSING`, `MODULE_VERSION`, `MODULE_CONFLICT`, `NODE_TYPE_UNKNOWN`, `NODE_TYPE_UNKNOWN_PROP` |
| `EXPR_` | `EXPR_SYNTAX`, `EXPR_TYPE`, `EXPR_LIMIT`, `EXPR_UNKNOWN_FUNCTION` |
| `TEXT_` | `TEXT_FONT_NOT_LOADED`, `TEXT_GLYPH_MISSING`, `TEXT_LOCALE_FALLBACK`, `TEXT_OVERFLOW` |
| `ANIM_` | `ANIM_TARGET_MISSING`, `ANIM_PROPERTY_UNKNOWN`, `ANIM_PROPERTY_WRITE_CONFLICT`, `ANIM_BAD_RANGE`, `ANIM_MORPH_INCOMPATIBLE` |
| `SIM_` | `SIM_TYPE_UNKNOWN`, `SIM_PARAM_INVALID`, `SIM_BUDGET_EXCEEDED` |
| `MATH_` | `MATH_PARSE`, `MATH_UNSUPPORTED_CONSTRUCT`, `MATH_BACKEND_UNAVAILABLE` |
| `PATCH_` | `PATCH_BASE_REVISION_STALE`, `PATCH_OP_INVALID`, `PATCH_TARGET_MISSING`, `PATCH_LIMIT_EXCEEDED` |
| `LIMIT_` | `LIMIT_NODES`, `LIMIT_GLYPHS`, `LIMIT_TRIANGLES` |

### 6.12 Scene patches

All mutation goes through `applyPatch`. The document is immutable; a patch returns a new document or an error, never a half-changed document.

```ts
// core/ir/patch.ts
export type ScenePatchOp =
  | { op: 'addNode'; parent?: SceneId; index?: number; node: SceneNode }
  | { op: 'removeNode'; id: SceneId }                     // cascade: animations/interactions targeting it
  | { op: 'replaceNode'; id: SceneId; node: SceneNode }   // id must stay the same
  | { op: 'setProperty'; id: SceneId; path: string; value: unknown } // dot path into the node
  | { op: 'unsetProperty'; id: SceneId; path: string }
  | { op: 'reparent'; id: SceneId; parent?: SceneId; index?: number }
  | { op: 'addAnimation'; animation: AnimationSpec }
  | { op: 'updateAnimation'; id: SceneId; patch: Partial<Omit<AnimationSpec, 'id'>> }
  | { op: 'removeAnimation'; id: SceneId }
  | { op: 'addSimulation'; simulation: SimulationSpec }
  | { op: 'updateSimulation'; id: SceneId; patch: Partial<Omit<SimulationSpec, 'id'>> }
  | { op: 'removeSimulation'; id: SceneId }
  | { op: 'setParameter'; id: SceneId; patch: Partial<Omit<ParameterDef, 'id'>> }
  | { op: 'addParameter'; parameter: ParameterDef }
  | { op: 'removeParameter'; id: SceneId }
  | { op: 'addInteraction'; interaction: InteractionSpec }
  | { op: 'updateInteraction'; id: SceneId; patch: Partial<Omit<InteractionSpec, 'id'>> }
  | { op: 'removeInteraction'; id: SceneId }
  | { op: 'setDefinition'; id: SceneId; geometry: GeometrySpec } // or texture
  | { op: 'removeDefinition'; id: SceneId }
  | { op: 'setDefaultLocale'; locale: LocaleCode }
  | { op: 'setMeta'; patch: Partial<SceneDocument['meta']> }
  | { op: 'setSettings'; patch: Partial<SceneDocument['settings']> }
  | { op: 'setModules'; modules: ModuleRequirement[] };

export interface ScenePatch {
  baseRevision: number;          // must equal document.revision, else PATCH_BASE_REVISION_STALE
  ops: ScenePatchOp[];
}

export interface PatchResult {
  ok: boolean;
  revision: number;              // unchanged when ok=false
  document?: SceneDocument;      // present when ok=true
  createdIds?: Record<string, SceneId>; // e.g. {"nodes.0": "n_vec_a"} for generated IDs
  issues: Diagnostic[];          // errors (ok=false) or warnings/info (ok=true)
}
```

Patch semantics:

| Rule | Behavior |
|---|---|
| Atomic | Validate every op against a working copy. If any op fails, return `ok:false` with all diagnostics and the original revision. |
| Revision | On success `revision = baseRevision + 1`. The runtime rebuilds `CompiledScene` from the new document. |
| Cascade | `removeNode` also removes animations whose target is the node or a descendant, and interactions that reference it. Cascade removals are listed in `issues` as `info` (`PATCH_CASCADE_REMOVED`). |
| ID stability | `setProperty` keeps IDs; `replaceNode` must keep the same ID; `addNode` with a used ID fails `IR_ID_DUPLICATE`. |
| Limits | Max 64 ops per patch, max 2000 nodes, max 200 animations. Over limit → `PATCH_LIMIT_EXCEEDED`. |
| Stale base | AI must `read_scene` and retry. The server never rebases silently. |
| No silent creation | Ops that reference missing targets fail. The AI can add dependencies in the same patch (earlier ops are visible to later ops in one patch). |

### 6.13 Serialization, versioning, migration

- **Format:** plain JSON UTF-8, file extension `.eduscene.json`, MIME `application/json` (project export later uses a zip).
- **Stable output:** `serializeDocument(doc)` writes keys in a fixed order and ends with a newline. Two equal documents produce the same bytes, so tests and diffs are stable.
- **Schema source:** Zod schemas in `core/ir/schema.ts`. `exportJsonSchema(irVersion)` is generated with `z.toJSONSchema()` for AI tools and the public docs. A golden test checks that the generated schema matches the committed `docs/architecture/schema/edu-scene-v1.schema.json`.
- **Versioning policy:**
  - `irVersion` is an integer on the document.
  - Additive optional fields: no bump. Old documents stay valid. New readers ignore nothing (unknown props are errors), so older readers still validate with their schema version.
  - New required field, changed meaning, removed field, changed default: bump `irVersion`.
  - Breaking change: bump and add a migration `migrate_1_to_2(doc)` in `core/ir/migrate.ts`. Migrations run in sequence on load. The loaded document is saved at the new version only after a successful validation.
- **Unknown future versions:** `irVersion > CURRENT` fails with `IR_VERSION_UNSUPPORTED` and a clear message. No attempt to guess.
- **Module versions:** the document records module IDs and ranges. On load, the registry resolves the installed versions; mismatches are `MODULE_VERSION` errors with the installed versions listed.
- **Performance:** patches use structural sharing where easy (unchanged node subtrees are reused). A patch on a 500-node document should stay under 5 ms.

### 6.14 Capability descriptor

```ts
// core/module/sdk.ts (descriptor part)
export interface CapabilityDescriptor {
  schemaVersion: 1;
  engine: { name: 'edu-studio'; version: string; irVersion: number };
  locales: { code: LocaleCode; name: string; direction: 'ltr' | 'rtl'; digits: 'latin' | 'native' }[];
  fonts: { id: string; family: string; scripts: string[]; weights: number[] }[];
  modules: ModuleSummary[];      // id, version, title, summary, namespaces, examples
  kinds: {
    node?: CapabilityEntry;
    animation?: CapabilityEntry;
    simulation?: CapabilityEntry;
    interaction?: CapabilityEntry;
    operation?: CapabilityEntry; // expression functions
  };
  limits: { nodes: number; glyphs: number; triangles: number; patchOps: number };
}

export interface CapabilityEntry {
  id: string;                    // "math.vector"
  title: string;                 // English short title
  titleFa?: string;
  summary: string;               // one line, English, token-efficient
  tags: string[];                // search keywords
  mvp?: boolean;                 // preferred for first scenes
}
```

`discover_capabilities` returns only `CapabilityEntry` rows (compact). Full schemas, docs and examples come from `describe`. This keeps the model prompt small: the static system prompt holds rules only, the dynamic index holds IDs and one-line summaries (target: under 200 entries, under 3k tokens).

## 7. Primitive System

### 7.1 Design rule

The platform has one visual vocabulary with five tiers. Every tier adds node types to the module registry (Section 14). The core ships a small built-in set. Domains add namespaced types.

| Tier | Form | Example | Owned by |
|---|---|---|---|
| Atomic geometry | `GeometrySpec` data | sphere, box, arrow, curve | L1 geometry engine |
| Composition | `GeometrySpec` or node ops | extrude, sweep, instances, repeat | L1 geometry engine |
| Semantic | Module node type (expansion or evaluator) | `math.vector`, `math.functionGraph`, `cs.graphEdge` | Domain module |
| Dynamic | Module node type bound to simulation output or closed-form evaluator | particles, wave, rigid body | Domain module |
| Presentation | Module node types built on `core.text`, `core.math`, geometry | label, callout, measurement, legend | Core module |

Rule: **a new type is added only when composition cannot do the job cleanly** (see the decision rule in 7.3). Do not add `cube` next to `box`, `cone` next to `cylinder`, or `grid` next to `repeat`.

Coordinate and unit conventions:

- Right-handed, Y-up, 1 world unit = 1 unit at scale 1. 2D diagrams lie on the XY plane (normal +Z); the default camera sits on +Z.
- Geometry parameters are plain numbers. Bindable values use `Bindable<T>` (Section 6.4).
- Every segmented primitive has an explicit `segments` parameter with a deterministic default. Compile budgets clamp or reject extreme values (`LIMIT_TRIANGLES`).
- Defaults are tuned for 720p-1080p education scenes and must stay cheap for instancing (for example sphere 32×16, torus 48×24, circle 48 segments).

### 7.2 Atomic geometry primitives

These are `GeometrySpec` kinds owned by the geometry engine. Parameters are shown with defaults.

| Kind | Main parameters | Output | MVP | Rendering notes |
|---|---|---|---|---|
| `sphere` | `radius: 1`, `widthSegments: 32`, `heightSegments: 16` | triangles | yes | smooth normals |
| `box` | `size: [1, 1, 1]` | triangles | yes | `cube` is `box` with equal size |
| `plane` | `width: 1`, `height: 1`, `segments: [1, 1]` | triangles | yes | single-sided unless `material.side = "double"` |
| `cylinder` | `radiusTop: 0.5`, `radiusBottom: 0.5`, `height: 1`, `radialSegments: 32`, `openEnded: false` | triangles | yes | a **cone** is `radiusTop: 0`; a frustum is two radii |
| `torus` | `radius: 1`, `tube: 0.25`, `radialSegments: 24`, `tubularSegments: 48` | triangles | later | — |
| `circle` | `radius: 1`, `startAngle: 0`, `endAngle: 2π`, `segments: 48`, `filled: true` | triangles or line loop | yes | sector and arc by angle range |
| `ring` | `innerRadius: 0.8`, `outerRadius: 1`, `segments: 64` | triangles | later | annulus or line loop |
| `polygon` | `points: Vec2[]`, `filled: true`, `triangulate: "earcut"` | triangles or line loop | yes | triangulated with `earcut`; self-intersection checked |
| `polyline` | `points: Vec3[]`, `closed: false` | lines | yes | adapter renders thick lines (Line2) when `line.width > 1` |
| `line` | `from: [0,0,0]`, `to: [1,0,0]` | lines | yes | sugar for a 2-point polyline |
| `arrow` | `from: [0,0,0]`, `to: [1,0,0]`, `shaftRadius: 0.02`, `headRadius: 0.06`, `headLength: 0.16` | triangles | yes | 3D: shaft cylinder + head cone; 2D (`flat: true`): triangle head in the XY plane; handles zero-length safely |
| `curve` | `curve: CurveSpec` (arc, bezier, catmullRom, function, polyline), `segments: 96`, `as: "line" \| "tube"` | lines or triangles | yes | deterministic flattening; arc-length table for `draw` |
| `tube` | `curve: CurveSpec`, `radius: 0.02`, `radialSegments: 8`, `closed: false` | triangles | later | thick 3D line; spring = helix curve + tube |
| `parametricSurface` | `position: ParametricFn` (expression in `u`, `v`), `uRange: [0,1]`, `vRange: [0,1]`, `segments: [64, 32]` | triangles | later | grid mesh; normals from finite differences; budget checked |
| `points` | `points: Vec3[]`, `size: 0.04` | triangles/sprites | later | point cloud, scatter plots |
| `textGlyphs` | internal: glyph run list from text engine | triangles | internal | produced only by `core.text`; not author-facing |

Curve spec:

```ts
export type CurveSpec =
  | { kind: 'polyline'; points: Vec3[]; closed?: boolean }
  | { kind: 'arc'; center: Vec3; radius: number; startAngle: number; endAngle: number; plane?: 'xy' | 'xz' | 'yz' }
  | { kind: 'bezier'; points: Vec3[] }            // cubic (4 points) or quadratic (3 points)
  | { kind: 'catmullRom'; points: Vec3[]; closed?: boolean; tension?: number }
  | { kind: 'function'; of: string; range: [number, number]; component: 'x' | 'y'; axis?: 'xy' | 'xz' } // e.g. y = f(x)
  | { kind: 'helix'; radius: number; pitch: number; turns: number; axis?: 'x' | 'y' | 'z' };
```

All curves are evaluated to a `CurvePolyline`: flattened points plus cumulative arc lengths. The `draw` animation uses the arc-length table, so a curve draws at constant speed.

### 7.3 Composition primitives

| Op | Inputs | Output | How it builds complex geometry | MVP |
|---|---|---|---|---|
| `core.group` | child nodes | transform inheritance | Build any assembly (coordinate frame, molecule, circuit) from parts. Children keep their own IDs and animation targets. | yes |
| `transform` (geometry) | geometry, matrix | transformed geometry | Apply affine maps without node overhead | yes |
| `extrude` | 2D polygon/path, `depth`, `bevel: 0` | prism/solid | Text mesh, gears, arrows from outlines, structural beams, letters | yes (neutral build; bevel chamfer bands; beveled hole caps must stay inside the inset outer cap and apart from other holes) |
| `revolve` | 2D profile, axis, `angle`, `segments` | surface of revolution | Vases, lenses, solids of revolution for integrals, torus-like shapes | yes (GEOM-007) |
| `sweep` | profile, path curve, optional twist | swept solid | Pipes, springs with non-circular wire, rails, tubes along curves | yes (GEOM-007) |
| `loft` | ordered section curves | skin surface | Wings, organic forms, transitions | yes (GEOM-007) |
| `merge` | list of geometries | single buffer | Reduce draw calls for static groups | yes |
| `instances` (geometry) | geometry, transform list | instanced geometry | Lattices, grids, repeated arrows, crystal structures | yes |
| `core.repeat` (node) | child node, count, layout `line \| grid \| circle`, step/spacing, transform expression with `index` | many instance transforms | Tick marks, histograms, bar charts, vector fields, lattice points | yes |
| `core.instances` (node) | child node, list of transforms (bindable, may come from a simulation or evaluator) | dynamic instances | Particle fields, moving copies | later |
| `boolean` | union/subtract/intersect of two meshes | mesh | Engineering cutaways | future (not before M9) |
| `core.connect` | two node anchor points | curve/line between them | Graph edges, bonds, springs between moving bodies; follows targets | later |
| `parametric` | position function of parameters | surface/curve | Smart surfaces (z = f(x,y)), matrix-warped grids | yes (GEOM-007; `parametricSurface` + `parametric`) |

Key idea: a small set of general data operations produces a large vocabulary. Examples:

| Concept | Built from |
|---|---|
| Coordinate frame | 3 `arrow` + 3 `core.text` labels |
| Molecule with bonds | atom `sphere` instances + bond `cylinder` from-to (one per bond, generated by the module) |
| Spring | `helix` curve + `tube` (or `core.connect` for moving endpoints) |
| Surface z = f(x, y) | `parametricSurface` with expression |
| Histogram | `core.repeat` over `box` with per-index height expression |
| Gear | `polygon` (tooth outline) + `extrude` |
| Ripple | `parametricSurface` whose z depends on `time` |
| Matrix warp of a grid | `parametricSurface` with position = matrix · (u, v, 0) |

### 7.4 Semantic primitives

Semantic primitives carry educational meaning. They are node types in domain modules. The choice of implementation follows this decision order:

1. **Declarative expansion** (preferred): `expand(node)` returns a small set of derived nodes whose bindables reference the semantic props. Example: `math.vector` → arrow shaft + head + optional label. Works with every animation and has no special rendering.
2. **Evaluator-backed node**: the type computes derived render items per frame (data sampling, dynamic tick lists, many instances). Needs `evaluate(node, input)`, declared `bounds` for camera and sizing, and deterministic output.
3. **Simulation-backed**: a simulation type computes state; a small node binds render items to its outputs. Used only when state evolves by rules.
4. **Never**: a bespoke renderer path in the adapter for one educational concept. If it cannot be expressed by 1–3, the core contracts are missing something; fix the contracts first.

| Semantic type | Domain | Strategy | Notes |
|---|---|---|---|
| `math.vector` | math | expansion (1) | arrow + label; props `start`, `end`, `label`, `labelOffset` |
| `math.axes` | math | expansion (1) | 2 or 3 axis lines, ticks, numeric labels; labels follow `document.settings.digits` |
| `math.numberLine` | math | expansion (1) | single axis with ticks and labels |
| `math.angle` | math | evaluator (2) | arc between two vectors + degree label |
| `math.functionGraph` | math | evaluator (2) | samples function expression over range; `draw` animates by x progress |
| `math.vectorField` | math | evaluator (2) | grid of arrows with instancing |
| `math.matrix` | math | evaluator (2) | grid of values from numbers or expressions, brackets, optional row/col highlights |
| `math.integralRegion` | math | evaluator (2) | region between curve and x-axis, optional Riemann rectangles |
| `math.equation` | math | core math wrapper | `core.math` with math module defaults |
| `phys.spring` | physics | simulation (3) or closed-form | moving endpoints via `core.connect` |
| `phys.pendulum` | physics | simulation (3) | analytic small-angle or numeric |
| `phys.wave` | physics | closed-form evaluator (2) | y = A sin(kx − ωt + φ) unless a PDE simulation is needed |
| `phys.field` | physics | evaluator (2) | superposition of fields at sample arrows |
| `cs.graphNode` | cs | expansion (1) | circle + label |
| `cs.graphEdge` | cs | expansion (1) | line/arrow between node positions, optional weight label |
| `cs.arrayCell` | cs | expansion (1) | box + value label |
| `chem.atom` | chemistry | expansion (1) | nucleus + electron shells (rings) |
| `chem.molecule` | chemistry | evaluator (2) | atoms as instanced spheres + bonds from geometry data, labels |
| `chem.reaction` | chemistry | composition of nodes + animations | not a new renderer |
| `eng.circuit` | engineering | composition library | components are expansions of lines + arcs + labels |

### 7.5 Dynamic primitives

Objects differ in how their state is computed. This table is the contract, not a naming choice.

| Behavior | Definition | Determinism | Examples | Where computed |
|---|---|---|---|---|
| **Animated** | Visual change over time from a fixed base value | Pure function of `t` | move, fade, draw, camera | Animation engine (Section 9) |
| **Closed-form dynamic** | Geometry or values are a formula of `t` and parameters, with no state | Pure function of `t` | waves, oscillators, much of particle decoration, field arrows, ripples | Evaluator node (L2) or expression binding |
| **Simulated** | State evolves by a rule in fixed steps | Pure function of `(params, seed, floor(t/dt))` | rigid bodies, collisions, springs with coupled endpoints, cellular automata, fluids | Simulation engine (Section 10) |
| **Interactive** | User input changes parameters, triggers actions, or drags targets | Input events plus deterministic runtime; replayable | sliders, drag, hover highlight, buttons | Interactions + runtime (Section 10) |

Rules:

- Random-looking motion uses `noise(seed, x)` or a seeded PRNG. Unseeded `Math.random` is banned in core and modules (lint/test check).
- Decorative particles default to closed-form evaluators. Physics particles use a simulation only when collisions or forces matter.
- A simulated object cannot also be moved by a transform animation. Move its parameters or its container group; validation reserves simulation-owned paths.

### 7.6 Educational communication primitives

These are built once, in the core module, from text, math and geometry. Every domain module uses them. They are never re-implemented per domain.

| Type | Purpose | Built from | Locale/Persian support |
|---|---|---|---|
| `core.text` | Title, label, caption, paragraph, equation explanation | text engine | Full shaping, bidi, wrap, alignment, `lang`/`dir` per node |
| `core.math` | Formula, equation, inline math | math engine | Math stays LTR; placed as isolated box inside RTL text |
| `core.label` | Small label tied to a point or node | text + anchor + optional leader line | Text direction from content; anchor offsets use logical start/end |
| `core.caption` | Screen-space bottom narration with max width | text node, `space: "screen"` | RTL alignment; optional create/destroy animation |
| `core.callout` | Boxed note with connector to a target | group of box/background + text + leader line | Padding and alignment use logical sides |
| `core.measure` | Dimension line with value and unit | line + ticks + text; value = `Intl.NumberFormat` with document locale and digits | Persian digits when `digits: "native"` or locale `fa` |
| `core.legend` | Swatches and labels for series | group of colored marks + text | RTL row order and alignment |
| `core.axes` | Screen or world coordinate axes | math module `math.axes` | Tick labels localized |
| `core.highlight` | Emphasize a node | animation op: temporary material/outline override + opacity floor for others | Independent of text |
| `core.focus` | Camera zoom to a target | animation op `camera.focus` with padding | — |
| `core.timeline` | Number line or event timeline | `math.numberLine` + markers | Localized labels and numbers |

Presentation rules:

- Default scene-safe margins: 5% of width/height. Captions and titles use them unless the author overrides.
- Contrast: default text colors are chosen against the document background; contrast should be at least 4.5:1 for body text. A warning (`PRES_CONTRAST`) is emitted for obvious failures.
- All screen-space text goes through the overlay canvas, not DOM. Preview and export then use the same renderer. DOM is used for app UI only.

## 8. Geometry and Composition Engine

### 8.1 Neutral representation

```ts
// core/geometry/build.ts
export interface GeometryData {
  topology: 'triangles' | 'lines';
  positions: Float32Array;          // xyz triples
  normals?: Float32Array;           // xyz triples, triangles only
  uvs?: Float32Array;               // optional
  indices?: Uint32Array;            // triangles only
  bounds: { min: Vec3; max: Vec3 };
  /** content hash of (spec, tolerance, engine version, referenced definitions) */
  hash: string;
}

export interface GeometryContext {
  definitions: Record<SceneId, GeometrySpec>;
  /** curve flattening tolerance in world units, default 0.01 */
  tolerance: number;
  /** expression evaluator for parametric functions */
  evalParametric(expr: ParametricFn, u: number, v: number): Vec3;
  curves: CurveEvaluator;           // CurveSpec -> { points, cumulativeLengths }
  budgets: { maxTrianglesPerSpec: number; maxVerticesPerScene: number };
}

export type GeometryResult =
  | { ok: true; data: GeometryData }
  | { ok: false; issues: Diagnostic[] };

export function buildGeometry(spec: GeometrySpec, ctx: GeometryContext): GeometryResult;
```

`GeometryData` is the only geometry output. Three.js `BufferGeometry` objects exist only in the adapter, created from `GeometryData` and cached by `hash`.

### 8.2 Pipeline

```mermaid
flowchart LR
  S["GeometrySpec"] --> R["resolve refs + validate params"]
  R --> K{"kind"}
  K -->|"parametric primitive"| A["analytic buffers"]
  K -->|"curve"| F["flatten curves, build arc-length LUT"]
  K -->|"2D profile + extrude"| T["flatten to polygons -> earcut -> walls + caps"]
  K -->|"compose"| C["recurse, then merge/transform/instances"]
  A --> N["normals + bounds + hash"]
  F --> N
  T --> N
  C --> N
  N --> G["GeometryData"]
```

Determinism rules:

- Segment counts come from params or fixed defaults. Adaptive flattening uses a fixed tolerance formula (no randomness, no time-based limits).
- Normals: analytic for primitives; finite differences for parametric surfaces; area-weighted vertex normals for merged meshes.
- Triangle winding: counter-clockwise front faces. Extrusion caps are triangulated with `earcut`; holes inside a profile polygon are supported where the spec allows them.
- Bad input (degenerate polygon, NaN params, extreme segments) returns diagnostics, not exceptions. Example codes: `GEOM_DEGENERATE`, `GEOM_SELF_INTERSECTION` (warning), `LIMIT_TRIANGLES`.

### 8.3 Curves and draw progress

- Every `CurveSpec` becomes a `CurvePolyline { points, cumulativeLengths, length }`. The table uses 256 samples for arc-length lookup (deterministic), with the flattened points as the exact source.
- `draw` animation (Section 9) uses `progress` 0..1 over arc length. Lines render partial polylines; tubes and surfaces render partial meshes by index range where possible.
- Function curves use the expression engine with one variable. Functions with discontinuities are sampled as-is; a warning `GEOM_SAMPLE_JUMP` is emitted when consecutive samples jump more than a threshold, with a hint to split the curve or narrow the range.

### 8.4 Composition and instancing

- `merge` concatenates transformed buffers into one `GeometryData` (fewer draw calls for static parts). `transform` bakes a matrix into positions and normals.
- `instances` does **not** merge. Its `GeometryData` is the single source geometry; the frame state carries a matrix list (`instances: Float32Array`). The adapter uses `InstancedMesh` when the list is static and updates instance matrices when it is bindable.
- `core.repeat` is a node-level composition: compile expands it into one `RenderItem` with an instance matrix list computed from `index`, and an optional child transform expression using `index`. This avoids creating hundreds of nodes in the document.
- `core.connect` (later) recomputes a curve between two anchor points per frame. Anchors are node IDs plus optional local offset. It is the building block for bonds and springs that follow moving bodies.

### 8.5 Where extrusion and triangulation live (ADR-003)

- The spike built 3D text with `THREE.ShapePath` + `THREE.ExtrudeGeometry` in the adapter. That was correct for a prototype and wrong as a long-term boundary.
- Target: the core geometry engine does flattening, `earcut` triangulation and wall generation itself, producing `GeometryData`. The adapter only converts `GeometryData` to `BufferGeometry`.
- Migration: Phase 1 may keep the adapter shortcut for text only, behind `GeometryBackend`. Phase 3 (GEOM-002) implements neutral extrusion and moves 3D text onto it. The shortcut is then deleted. The test suite renders the same shaped text before and after and compares geometry bounds and vertex counts within tolerance.

### 8.6 Caching and budgets

| Item | Rule |
|---|---|
| Cache key | `hash(spec + tolerance + engineVersion + referenced definitions)` |
| Cache scope | Per runtime session, shared across revisions when hashes match |
| Eviction | LRU by bytes; default limit 64 MB of GPU-bound buffers and 8 MB of text layout data |
| Shared use | Same geometry hash → one `GeometryData`; adapter creates one `BufferGeometry` and one draw resource per hash |
| Disposal | When a runtime is replaced, resources with refcount 0 are disposed; the adapter tracks refs by hash. The binder keeps refs-0 entries for reuse, evicts them least-recently-used over the byte cap and disposes them on `dispose()` |
| Budgets | Default: 300k triangles per scene (warning at 150k), 50k vertices per single spec, 64 MB estimated GPU buffers |
| Lazy build | Geometry is built on first `evaluate` (or when `render_preview` asks for it), not at compile |

### 8.7 MVP subset

Atomic: `box`, `sphere`, `plane`, `cylinder`, `circle` (sector/arc), `polygon`, `polyline`, `line`, `arrow`, `curve` (polyline, arc, bezier, catmullRom, function). Composition: `merge`, `transform`, `instances`, `core.repeat`, `extrude` (with bevel), `revolve`, `sweep`, `loft`, `parametricSurface`, `parametric`, `tube`, `points`. Deferred: `boolean`.

---

## 9. Animation Engine

### 9.1 Model

An animation is a track that writes a value or triggers an operation on a target node over a time interval. Tracks live in `doc.animations` and flatten into one global timeline at compile.

| Kind | Input | Writes / triggers | MVP |
|---|---|---|---|
| `keys` | `property`, `keys: [{at, to, ease}]`, optional `from`, `relative` | Property over time; `at` is a fraction 0..1 of `duration` | yes |
| `set` | `property`, `to`, optional `from` | Step change at `start`; `duration` 0 | yes |
| `create` | target node | Visibility + opacity 0→1 (or draw for text) | yes |
| `destroy` | target node | Opacity 1→0 then hidden | yes |
| `draw` | target node geometry/curve | Path progress 0→1 (arc length) | yes |
| `reveal` | target text node; `unit: "word" \| "grapheme"`, direction follows text direction | Reveals shaped units, re-shaping to keep joining | later (Phase 6) |
| `morph` | `to` geometry spec or node ref with matching topology | Vertex interpolation; incompatible → error | later |
| `highlight` | target node; `color`, `to: 1` factor | Temporary outline/emphasis override + optional dim of others | later |
| `camera.focus` | target node, `padding`, `instant?` | Camera position/target/fov to frame the target's bounds | yes |

Property address syntax: dot path into the evaluated node (`transform.position`, `transform.rotation`, `transform.scale`, `opacity`, `material.color`, `material.opacity`, `props.end`, `props.label`, `props.visible`, plus derived paths for expanded nodes). Module node types may declare extra animatable properties in their schema metadata; unknown paths fail with `ANIM_PROPERTY_UNKNOWN`.

### 9.2 Track data

```ts
export interface ResolvedTrack {
  animationId: SceneId;
  order: number;                 // index in doc.animations (deterministic tie-break)
  target: SceneId;
  kind: AnimationKind;
  property?: string;             // canonical property key
  start: number; end: number;    // absolute seconds after group flattening
  ease: EaseSpec;
  keys: { at: number; to: unknown; ease: EaseSpec }[]; // at in [0,1]
  from?: unknown;
  relative: boolean;
  fill: 'hold' | 'none';
  priority: number;
  loop?: { count: number | 'infinite'; mode: 'restart' | 'reverse' };
}
```

Timeline groups: `mode: "sequence"` places children one after another starting at group `start`; `mode: "parallel"` places children at group `start`. Nested groups flatten recursively. Durations of groups are derived. `loop` repeats the track window; `restart` maps time modulo `duration`, `reverse` mirrors every second iteration. Runtime speed, pause and reverse are player state, not document data.

### 9.3 Evaluation algorithm

```ts
evaluateFrame(compiled, t, params):
  1. base = resolveParameters(compiled, params)                 // defaults + overrides
  2. values = compiled.baseValues(node, base)                   // bindings without animation
  3. tracks = compiled.tracks sorted by (start, priority, order) // fixed at compile
     for track in tracks where active(track, t):
        v = localValue(track, t)                                 // interpolate keys / apply set
        write(values, track.target, track.property, v)           // later write wins
  4. sim = for each simulation: stepToFloor(compiled, sim, t, base, checkpoints)
  5. values = resolveBindings(values, base, sim)                // $sim references read here
  6. items = expandAndTransform(compiled, values)                // semantic expansion + world matrices
  7. for item in items: attachTextLayout(item, textCache)       // shaping + reveal state
  8. return FrameState { time, params: base, camera, lights, items, sim, stats }
```

- Steps 1–8 are pure with respect to the runtime: caches change, results do not.
- `active(track, t)`: `t` inside `[start, end]`; with `fill: "hold"` the final value stays applied for `t > end`; with `fill: "none"` the previous value is restored after `end`.
- `keys` evaluation: find the segment for `t`, compute `u = (t - segStart) / segDuration`, apply the key's ease to `u`, interpolate between segment values. Values before the first key use `from ?? baseValue`.
- `relative: true`: `to` values are offsets added to the base value (for example move by +2 on x).
- `set` with `duration: 0` applies `to` at `start` and holds.

### 9.4 Conflict resolution

Multiple tracks can write the same property (for example two move animations on `transform.position`). The rule is fixed and deterministic:

1. Tracks are applied in ascending order of `(start, priority, order)` where `order` is the index in `doc.animations`.
2. A later write replaces the earlier value completely (no implicit blending).
3. Validation emits `ANIM_PROPERTY_WRITE_CONFLICT` (warning) when two tracks write the same target and property with overlapping activity windows (count `hold` intervals). The diagnostic includes both animation IDs and a suggestion to change one `start`, set a higher `priority`, or merge keys.
4. `priority` breaks ties on purpose; higher priority is applied later (wins).
5. Sequence groups that write the same property in different time windows are not a conflict (no overlap).

Tests cover the order, the tie-break, hold-interval conflicts, and seek independence.

### 9.5 Interpolation and easing

| Value type | Interpolation | Notes |
|---|---|---|
| number | linear after ease | `u' = ease(u)` |
| vec3 / vec2 | component-wise linear | — |
| rotation (Euler vec3) | convert to quaternion, shortest-arc slerp, return Euler | avoids gimbal flips on large rotations |
| scale (number or vec3) | linear | uniform number broadcast to vec3 |
| color | OKLab interpolation | perceptual mixing; colors in IR are sRGB hex |
| boolean / enum | step | value changes at the end of the segment |
| path progress (draw) | scalar 0..1 → arc length | partial line or mesh |
| reveal | scalar 0..1 → unit count | word or grapheme index; re-shapes text (Section 11.5) |
| text (label change) | step | crossfade optional via opacity tracks |

Easing functions are data (named or cubic-bezier `[x1,y1,x2,y2]`). Named set: `linear`, `easeInQuad`, `easeOutQuad`, `easeInOutQuad`, `easeInCubic`, `easeOutCubic`, `easeInOutCubic`, `easeInOutSine`, `easeOutBack`, `easeOutExpo`, `easeInExpo`, `smoothstep`. Cubic-bezier is implemented in core (no dependency). All are exact functions of `u` in `[0,1]`.

### 9.6 FrameState

```ts
export interface FrameState {
  time: number;
  params: Record<string, unknown>;
  camera: CameraState;              // resolved projection, position, target, up, fov/zoom
  lights: ResolvedLight[];
  items: RenderItem[];              // draw order; spaces mixed (screen items drawn on overlay)
  sim: Record<SceneId, SimSnapshot>;
  stats: { items: number; glyphs: number; instances: number };
}

export interface RenderItem {
  key: string;                      // stable: semantic node id + optional "/slot"
  nodeId: SceneId;                  // owning semantic node
  space: Space;
  geometry?: GeometrySpec | { hash: string }; // hash resolved through geometry cache
  instances?: Float32Array;         // mat4 per instance (column-major), optional
  material: ResolvedMaterial;       // color/opacity/line settings, all resolved
  world: Float32Array;              // 16 numbers, column-major world matrix
  opacity: number;                  // node opacity * material opacity, after tracks
  visible: boolean;
  text?: TextPlacement;             // layout ref + transform + reveal + color
  math?: MathPlacement;             // math layout ref + transform
  ownerSim?: SceneId;
}
```

Rules: `items` contains fully resolved render data. The renderer does no scene logic, no lookups into the document, and no animation math. Text layouts are referenced by content key (Section 11.7).

### 9.7 Camera

- A camera node holds `projection`, `position`, `target`, `up`, `fov` (perspective) or `zoom` (orthographic). Compile inserts a default perspective camera at `[0, 4, 10]` looking at `[0, 0, 0]` if none exists.
- `camera.focus` interpolates position, target and fov/zoom to frame the target's bounds with padding. Bounds come from resolved text/math boxes and geometry bounds of the target subtree. For instanced items, bounds cover all instances.
- Camera tracks animate the same properties as any node. Only one camera node is active; a second one is `CAM_MULTIPLE_ACTIVE` (error).
- Orbit controls (user camera) are adapter state. During playback they yield to the active camera; in Present mode the user may detach the camera (`controls: "free"`), which is never recorded in the document.

### 9.8 Morph rules

- `morph` needs two geometries with equal vertex counts and compatible topology. The spec can reference a node or a geometry definition.
- Compatible: primitive-to-primitive of the same kind, or two `parametricSurface`/`curve` specs with the same `segments`. A mismatch is `ANIM_MORPH_INCOMPATIBLE` with a suggestion to use `create`/`destroy` crossfade or a shared parametric surface.
- Text morph is not supported (shaping differs). Use crossfade or transform boxes.

### 9.9 Determinism guarantees

| Property | Test |
|---|---|
| Same `(doc, t)` → same `FrameState` | deep equal of two evaluations; also after evaluating other times in between |
| Seek independence | play to t via 1/60 steps vs direct evaluate(t) → equal within 1e-6 |
| Reorder independence | evaluating t1 before t2 or t2 before t1 → equal |
| Round-trip | compile(parse(serialize(doc))) → equal frames |
| No hidden inputs | no `Date.now`, `Math.random`, `performance.now` in core (static check) |

Floating-point differences across JavaScript engines are acceptable for preview. Export runs in one browser session, so within-export determinism holds exactly. Visual goldens use tolerance.

## 10. Simulation and Interaction Architecture

### 10.1 Three concepts, three contracts

| | Animation | Simulation | Interaction |
|---|---|---|---|
| Changes | Visual properties of nodes | A system state by rules | Parameter values, simulation control, camera/time |
| State owner | None; values derived from `t` | `SimulationSpec` state, owned by runtime | Runtime session (overrides), never saved in the document |
| Determinism | `f(t)` exact | `f(params, seed, stepCount)` exact in one engine | Input events + deterministic runtime; any state reachable by controls is reproducible with `evaluate(t, params)` |
| Writes to | Node properties | Its own state only | Parameters, simulation reset, playback, visibility toggles |
| Generated by AI as | `animations[]` | `simulations[]` | `parameters[]` + `interactions[]` |

Hard rule: animations and interactions never write simulation-internal state. Simulations never write node properties. Nodes read simulation outputs through `$sim` bindings. This keeps `evaluate(t)` reproducible.

### 10.2 Simulation contract

```ts
// core/simulation/registry.ts
export type SimValue = number | boolean | string | Vec3 | number[];

export interface SimulationTypeDef<S = unknown, P = Record<string, unknown>> {
  id: string;                       // "physics.pendulum"
  title: string; summary: string; tags: string[];
  paramsSchema: ZodType<P>;
  defaultDt: number;                // recommended fixed step (e.g. 1/120)
  create(params: P, seed: number): S;
  /** Pure. Must not mutate the input state. Deterministic for equal inputs. */
  step(state: S, params: P, dt: number): S;
  /** Output paths readable by $sim bindings, e.g. "angle", "bodies[0].position". */
  outputs: { path: string; type: 'number' | 'vec3' | 'boolean' | 'string'; summary: string }[];
  read(state: S, path: string): SimValue;
  /** Optional conservative bounds for camera framing. */
  bounds?(state: S): { min: Vec3; max: Vec3 };
  /** Optional closed-form state at time t; if present, used instead of replay. */
  atTime?(params: P, seed: number, t: number): S;
}
```

`SimSnapshot` (in `FrameState.sim[simId]`): `{ simId, step, time, paramsHash, outputs: Record<string, SimValue> }`. The raw state is kept internal in the runtime; `evaluate_at` (AI tool) exposes `outputs` only, plus a small debug summary.

### 10.3 Stepping, checkpoints, determinism

- Time to step count: `n = clamp(floor(t / dt), 0, maxSteps)`. Step count is **always derived from absolute time**, never from accumulated wall-clock deltas. Live playback uses the same formula, so pausing and seeking cannot drift.
- Checkpoints: state every `checkpointEvery` steps (default 120), cached per `(simId, paramsHash)`. Evaluating `t` replays from the nearest checkpoint `≤ n`, so cost is bounded by one checkpoint interval.
- Parameter changes: `paramsHash` changes, so checkpoints for the old parameters are dropped. The simulation recomputes from step 0. For educational systems (seconds long, `maxSteps` default 36000) this stays cheap and always correct. Cached checkpoints are not reused across different parameters.
- Pure steps only: no `Date.now`, no `Math.random` (a seeded PRNG lives inside the state), no DOM. Input state objects are never mutated (structural sharing or deep copies are allowed).
- Budget: exceeding `maxSteps` freezes the simulation at `maxSteps` and emits `SIM_BUDGET_EXCEEDED`. Per-evaluate work budget is also checked; `evaluate_at` reports step count and time.
- Determinism boundary (honest statement): JavaScript floating point is deterministic per engine and build. `Math.sin`, `Math.exp` and `**` can differ in the last bits between browsers. Determinism tests compare within tolerance across runs in one browser. Export runs in one browser session. Cross-browser bitwise equality is not promised.
- Third-party engines: if a physics module uses Rapier, determinism is per pinned library version and platform class. PHYS-001 decided own fixed-step semi-implicit Euler integrators for Phase 11 (ADR-017); the physics module adds no third-party engine.

### 10.4 How simulations cooperate with animation

Evaluation order is fixed (Section 9.3): parameters → animation tracks → simulation steps → `$sim` bindings → expansion/transforms → text. Consequences:

- An animated transform on a container group moves simulated visuals. An animation cannot target a simulation ID (`ANIM_TARGET_INVALID`).
- Node properties that read simulation outputs are recomputed every frame in step 5. Example: a graph node has `props.position: { "$sim": { "sim": "bodies", "path": "bodies[0].position" } }`.
- `draw`/`reveal` animations on simulated nodes are allowed only on paths the simulation does not own (declared by the node type). Validation enforces this.

### 10.5 Interactions

Parameters are the single bridge between user input and the scene. Controls are generated from `doc.parameters` + `doc.interactions`.

| Control | Writable parameter | Behavior |
|---|---|---|
| `slider` | number (with min/max/step) | Continuous drag; DOM range input; value formatted with locale and unit |
| `toggle` | boolean | On/off |
| `select` | enum | Options from `ParameterDef.options` |
| `button` | — | Runs `actions` (set parameter, reset simulation, play/pause/seek, toggle node visibility) |
| `drag` | number or vec3 | Pointer ray intersects the chosen plane through the target; delta maps to the parameter, clamped to range |
| `click` / `hover` | — | Triggers actions or highlight animation on the target node |

Runtime behavior:

- Present mode: user changes go into `ParamOverrides`. Paused → `evaluate(currentTime, overrides)` recomputes the frame (text, simulation, bindings). Playing → the next frame uses the new overrides; simulation checkpoints invalidate as described.
- Param overrides are session state. They are not written to the document, not exported, and not visible to the AI unless the user explicitly saves them as new defaults.
- Picking: the Threlte binder raycasts against render items of interactive targets only; it returns the semantic `nodeId` (for derived items, the owner). Interaction mapping uses node IDs, never Three.js objects.
- Controls are DOM (Svelte) for accessibility: labels, keyboard, ARIA. They are not canvas-drawn in preview. Optional burn-in for video (`showInVideo: true`) is a later overlay feature; default export shows no controls.
- Every control and parameter label is `LocalizedText`; Persian controls use RTL layout and Persian digits.

AI usage pattern: the model adds `parameters` with ranges, then writes bindings in node props (for example `props.end: { "$expr": "scale(parameter.a, 1)" }`), then adds `interactions`. Validation checks parameter references, ranges (default inside min/max), type match, and unused parameters (info).

---

## 11. Text and Typography Architecture

### 11.1 Invariants

1. There is **one** layout result for a text node: bidi + HarfBuzz shaping + line layout. Canvas overlay, 3D mesh, preview and export all consume it.
2. Text is stored as logical Unicode. ZWNJ (U+200C), Persian letters (پ چ ژ گ ک ی), Persian digits (۰-۹), diacritics and punctuation are preserved exactly.
3. Direction is explicit (`lang`/`dir` from the IR and document locale). It is never guessed at render time.
4. Layout is computed in **em units** (1 em = 1 unit), independent of the final size. Scaling to world or screen pixels multiplies positions, so one cached layout serves every size.
5. No browser text APIs (`fillText`, `measureText`) shape scene text. They are used only for the app UI.
6. No per-code-point glyph mapping (no `TextGeometry`). Glyphs are positioned from HarfBuzz output with clusters.

### 11.2 Pipeline

```mermaid
flowchart LR
  I["IR: text segments + Typography"] --> IT["Itemize: text/math segments, script + font runs"]
  IT --> BD["bidi-js: embedding levels, runs, mirroring"]
  BD --> SH["HarfBuzz shaping per run (RTL/LTR, script, lang)"]
  SH --> LB["Line breaking + wrap (no-break rules, ZWNJ kept)"]
  LB --> AL["Alignment + line boxes + cluster map"]
  AL --> L["TextLayoutData (em units, cached)"]
  L --> C2D["Canvas2D overlay: glyph outlines via Path2D"]
  L --> M3D["3D mesh: glyph outlines -> extrude"]
  L --> EXP["Export canvas: same as overlay"]
```

| Stage | Module | Input | Output | Key rules |
|---|---|---|---|---|
| Itemize | `text/itemize.ts` | text segments, lang, dir | runs with script guess | script from Unicode ranges (`arab` includes Persian; `latn`; common characters inherit the previous strong script); math segments become atomic LTR boxes |
| Bidi | `text/bidi.ts` (`bidi-js`) | logical text, base dir | embedding levels, visual run order, mirrored characters | UAX #9; explicit base direction; mirror `()[]` in odd levels via `getMirroredCharacter` |
| Shape | `text/shape.ts` (`harfbuzzjs`) | run text, direction, script, language, font | glyph IDs, advances, offsets, clusters | `RTL`/`LTR` direction, script `arab`/`latn`, language `fa`/`en`; default features (`kern`, `liga`, `calt`, `mark`, `mkmk`); never reorder glyphs after shaping |
| Line break | `text/linebreak.ts` | shaped runs + maxWidth | line break positions | break at spaces and allowed punctuation; ZWNJ does **not** allow a break; no break before closing punctuation |
| Layout | `text/layout.ts` | lines | `TextLayoutData` | align `start/center/end` resolved by paragraph direction; baseline math; cluster map |
| Draw | `overlay/canvasText.ts`, `geometry/` | layout + placement | pixels or mesh | glyph outlines from HarfBuzz (`glyphToPath` → `Path2D`; `glyphToJson` → mesh) |

### 11.3 Types

```ts
// core/text/types.ts
export type TextSegment =
  | { kind: 'text'; text: string }
  | { kind: 'math'; source: MathSource };   // inline math box (Section 13)

export interface Typography {
  size: number;                 // local units (world units, or px for space:"screen")
  weight: 300 | 400 | 500 | 600 | 700;
  fontFamily?: string;          // font registry id; default "vazirmatn"
  lineHeight?: number;          // multiplier, default 1.5
  letterSpacing?: number;       // em, default 0
  align?: 'start' | 'center' | 'end'; // logical alignment, default "start"
  maxWidth?: number;            // local units; enables wrapping
  wrap?: boolean;               // default true when maxWidth is set
  lang?: LocaleCode;            // default document content locale
  dir?: TextDirection;          // default from locale registry
  segments?: TextSegment[];     // optional mixed text + math content
}

export interface TextBox {
  anchorX?: 'start' | 'center' | 'end';       // default "center"
  anchorY?: 'top' | 'middle' | 'bottom' | 'baseline'; // default "middle"
  anchor?: [number, number];                  // screen: normalized 0..1 position inside node space
  billboard?: boolean;                        // world: face the camera
}

/** Layout output. All lengths are in em units (1 em = typography.size local units). */
export interface GlyphPosition {
  gid: number;
  x: number; y: number;         // pen position + offsets
  advance: number;
  cluster: number;              // UTF-16 index into the logical run text
}
export interface GlyphRun {
  fontId: string;               // resolved font face (family + weight)
  direction: 'ltr' | 'rtl';
  level: number;                // bidi embedding level
  fontSize: number;             // em scale, normally 1
  glyphs: GlyphPosition[];
  width: number;
}
export interface PlacedMathBox {
  kind: 'math';
  mathKey: string;              // cache key of MathLayout
  x: number; y: number;         // top-left in line em units
  width: number; height: number; depth: number;
}
export interface LaidOutLine {
  dir: 'ltr' | 'rtl';
  runs: GlyphRun[];             // visual order, left to right
  boxes: PlacedMathBox[];       // visually placed among runs
  width: number; ascent: number; descent: number;
  logicalStart: number; logicalEnd: number; // UTF-16 range in the logical text
  x: number; y: number;         // line box origin in the block
}
export interface TextLayoutData {
  lines: LaidOutLine[];
  width: number; height: number;
  missing: { char: string; codePoint: number; index: number; fontId: string }[];
  /** reveal units in logical order: words or graphemes with their ranges */
  units: { kind: 'word' | 'grapheme'; start: number; end: number }[];
  version: string;              // layout algorithm version, part of cache key
}
```

### 11.4 Bidi, itemization and inline math

Order inside the text service:

1. Split the logical content into segments: natural text and inline math (`Typography.segments` or `\(...\)` in text, parsed once at compile).
2. For bidi, build a bidi input string in which each math segment is replaced by an **LTR isolate containing one object replacement character**: `U+2066` + `U+FFFC` + `U+2069`. The `U+FFFC` is treated as a neutral atomic character; the isolate keeps surrounding RTL order unchanged. The math box is later placed at the resolved position of that character with level 0 (LTR).
3. Run `bidi.getEmbeddingLevels(input, baseDir)` with base direction from `lang`/`dir` (never heuristic). Split level runs; get reorder segments with `getReorderSegments` for visual order (same approach as the spike).
4. Apply mirroring for odd levels to bracket characters before shaping.
5. Verification item for MATH-001: confirm `bidi-js` handles isolate initiators/terminators (X5a–X5c, N0) as expected in mixed strings such as `معادله \(E = mc^2\) است`. Fallback if a case fails: treat the math box as an atomic run with explicit level computed by the surrounding run level and place it in run order without sending U+2066/U+2069 to bidi-js. The fallback is covered by the same fixtures.

### 11.5 Shaping details

- One HarfBuzz buffer per `(bidi run × script × resolved font)`.
- `buffer.addText(runText)`, `setDirection(RTL|LTR)`, `setScript('arab'|'latn')`, `setLanguage(locale)` ('fa' or 'en'), `hb.shape(font, buffer)`.
- Keep glyph order as returned. Reordering again after shaping breaks Arabic-script joining and mark placement.
- Advances and offsets are scaled from font units by `upem` (Vazirmatn: 2048). Marks get zero advance and `x/y` offsets from GPOS; they stay in the run with their base cluster.
- ZWNJ: HarfBuzz stops joining across it; the glyph list contains the boundary forms. Do not delete it during normalization. It is preserved and it is part of the cluster map.
- Missing glyphs: check coverage before shaping (HarfBuzz nominal glyph lookup; exact API verified in TEXT-003). A `.notdef` (gid 0) result for a non-control character is a `TEXT_GLYPH_MISSING` error in strict mode (default for scene text).
- Input normalization for `lang: "fa"` (compile step, optional and documented): map Arabic yeh U+064A → Persian yeh U+06CC and Arabic kaf U+0643 → Persian kaf U+06A9 when the content locale is `fa`. Never apply NFKC (it changes math symbols and Persian forms). Preserve diacritics; do not strip them.

### 11.6 Line breaking, wrapping, alignment

- Break opportunities come after spaces (U+0020) and after allowed punctuation; **no break** inside a word, before a space, before closing punctuation (`، ؛ ؟ ! . : ) ] }`), or at ZWNJ.
- Wrapping measures shaped advances (not code point counts). A word wider than `maxWidth` overflows as one unit and emits `TEXT_OVERFLOW` (warning) with the overflowing width.
- `align: "start"` is right for RTL and left for LTR lines; `center` is centered; `end` is the opposite side. Alignment uses the paragraph base direction.
- Each line records its logical `[start, end)` range. This map drives reveal animation and debug overlays.
- Future: full UAX #14 via the `linebreak` package if the subset fails the fixture list (TEXT-002). The line break algorithm version is part of the layout cache key.

### 11.7 Layout cache

- Cache key: `hash(fontFaces + weight + text logical + lang + dir + maxWidthEm + align + wrap + segments + layoutVersion)`.
- Because layout is in em units, changing `size` does not invalidate entries.
- LRU by bytes (default 8 MB). Prefix layouts for reveal are cached by `(text, unitCount)`.
- Shaping is synchronous and fast per line. The font bytes are loaded once per runtime (WebAssembly module initialized lazily).

### 11.8 Rendering targets

| Target | Method | Notes |
|---|---|---|
| **Canvas2D overlay** (screen-space, and 2D export) | For each glyph: `ctx.translate(x, y); ctx.scale(em, -em); ctx.fill(path2d)` | `Path2D` per `(fontId, gid)` built from `glyphToPath` (spike-validated). Crisp at device pixel ratio. Same code draws preview and export frames. |
| **3D mesh** (world-space text) | Glyph outlines → closed contours → triangulate + extrude (`earcut`, Phase 3) | Phase 1 uses the spike path (`ShapePath` + `ExtrudeGeometry`) behind `GeometryBackend` (ADR-003). Depth default `0.04 × size`, no bevel. Merged into one mesh per text node. |
| **Math boxes** | Rendered from `MathLayout` (Section 13) into the same canvas or mesh | Uses the same line box and transform; no DOM in the draw path |
| **DOM/HTML** | App UI only (menus, panels, labels of the studio) | Browser shaping is correct for UI; UI never generates scene content |
| **SDF/MSDF atlas** | Deferred. If adopted: glyphs come from the shaped glyph list; no re-shaping by the atlas library. | Only if mesh vertex counts or update cost become a measured bottleneck (PERF-003). |

### 11.9 Text animation and shaping safety

Reveal (`reveal` animation kind) works on **units**, never raw UTF-16 code units:

- `unit: "word"` (default for AI-generated scenes): tokens separated by whitespace. ZWNJ stays inside a word. Each unit is a contiguous logical range `[start, end)` from the layout.
- `unit: "grapheme"`: clusters from `Intl.Segmenter(undefined, { granularity: 'grapheme' })`. A base letter with its marks is one unit; ZWNJ is its own unit and never splits a letter.
- Reveal always reveals a **logical prefix** in reading order (for RTL that means from the right). Given `k` units revealed, the visible text is the logical substring covering units `0..k-1`.
- Because joining changes at the reveal boundary (final form ↔ medial form), the visible prefix is **re-shaped** with HarfBuzz. The prefix line is anchored at the logical start edge of the full line (right edge for RTL). Word positions inside the prefix match the full layout; only the last visible glyph can change form as new letters appear, which is the correct behaviour.
- Hidden remainder keeps its reserved space, so the paragraph does not reflow during reveal.
- Implemented in `core/animation/reveal.ts` with prefix layout caching. Tests include Persian words with ZWNJ, marks, mixed English words and a 3-line RTL paragraph.
- Moving, scaling, rotating and fading act on the whole shaped block's transform or opacity. They never re-shape. A single word inside a translated label is not animated by transform in MVP.

### 11.10 Fonts and glyph coverage

```ts
// core/text/fonts/registry.ts
export interface FontAsset {
  id: string;                    // "vazirmatn"
  family: string;                // "Vazirmatn"
  files: { weight: number; style: 'normal'; url: string; file: string; sha256: string }[];
  upem: number;                  // 2048 for Vazirmatn
  scripts: string[];             // ["arab", "latn"]
  fallback: string[];            // other font ids tried before failing
  license: string;
}
```

- Fonts are self-hosted in `static/fonts/` (Vazirmatn Regular/Medium/Bold TTF). No network fonts, no system font reliance.
- Loading (browser): `FontFace` for DOM UI + `fetch` bytes for HarfBuzz. The runtime receives a loaded `FontProvider`; `compileScene` / `evaluate` fail with `TEXT_FONT_NOT_LOADED` if a needed face is absent. Export preflight checks the same condition.
- Missing glyph policy: scene text is strict by default. Fallback fonts are tried in order; if none has the glyph, compile fails with character, code point and index. A per-node `strictGlyphs: false` downgrades to a warning (for author previews only).
- Math fonts: math glyphs come from the math backend (Section 13.4); Vazirmatn is not assumed to be a math font.
- Typography quality notes for Persian: use `lineHeight ≥ 1.6` for Persian paragraphs (diacritics and descenders need room); default Persian size slightly above Latin (`+1` step) when both appear in one block; never letter-space Arabic script (letterSpacing is ignored for RTL runs).

## 12. English/Persian Internationalization Architecture

### 12.1 Two independent language settings

| Setting | Values | Affects | Stored in |
|---|---|---|---|
| **UI language** | `en` (LTR), `fa` (RTL) | Menus, buttons, tooltips, notifications, validation messages, docs | User preference; reactive in the app |
| **Content language** | `en`, `fa` | Text created by AI and shown in the scene; localized labels; number digits | `document.defaultLocale` (authoring default) and runtime `contentLocale` (viewer switch) |

The user can run the Persian UI while viewing an English lesson, and the reverse. Both settings switch at runtime without a reload.

### 12.2 Application i18n (`core/i18n` + `ui/i18n.svelte.ts`)

- **Locale registry:** `{ code, name, nativeName, direction, fontStack, numberLocale, digits }`. Adding a language = add a catalog file + one registry entry. No other code changes.
- **Typed catalogs:** `core/i18n/catalogs/en.ts` is the source of type `MessageKey`. `fa.ts` is typed against it, so a missing Persian key is a compile error. A runtime parity test checks keys and placeholders (`{name}`) match in both catalogs.
- **`t(key, params?)`** in the UI layer with reactive `locale` state. Missing key in a non-English locale falls back to English and logs once in dev.
- **No dependency:** plain objects + `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.RelativeTimeFormat`, `Intl.PluralRules`. Add only if catalogs need more than `Intl` gives.
- **Numbers and dates:** all displayed numbers use the active locale (`fa` → Persian digits ۰-۹, `en` → Latin). A user setting overrides the digit style. Inside scenes, `document.settings.digits` governs numeric labels (`latin` or `native`); text authored with specific digits is never rewritten.
- **Direction:** root layout sets `<html lang dir>` from the UI locale. Layouts use CSS logical properties (`margin-inline-start`, `padding-inline`, `inset-inline`), not physical left/right. Icons that imply direction (arrows, chevrons) are mirrored for RTL; media and scene canvases are not mirrored.
- **Messages with markup:** validation diagnostics localize by `code` + params via catalog keys (`diag.<CODE>`). Buttons, toasts, tooltips, export messages: all from catalogs. No hard-coded UI strings (lint check in tests).

### 12.3 Content language in the IR

- Each text node has `lang` (default `document.defaultLocale`) and `dir` (default from the locale registry: `fa` → `rtl`). Mixed content is visible in the IR: Persian labels and English axis names can be separate nodes or separate text segments with their own `lang`.
- `LocalizedText` with `{ localized: { en, fa } }` lets one scene hold both languages. The viewer switches `contentLocale`; the runtime resolves and re-lays out without recompiling. Missing locale → fallback to `defaultLocale` + warning `TEXT_LOCALE_FALLBACK`.
- The AI writes the language the user asked for. It may write bilingual scenes on request. It never invents a direction that contradicts `lang`, unless the node explicitly needs it.
- Scene world coordinates are never mirrored by direction. RTL changes logical alignment, text order, panel side, and control order, not geometry.

### 12.4 Persian content rules (compile-time, documented for AI and humans)

| Rule | Behavior |
|---|---|
| ZWNJ `U+200C` | Preserved. Marks a half-space inside a word (`می‌رود`). Never breaks joining inside the word and never allows a line break. |
| Arabic vs Persian yeh/kaf | When `lang: "fa"`: U+064A ي → U+06CC ی and U+0643 ك → U+06A9 ک at compile (documented normalization, applied to text segments only, not math). Full progress in TEXT/PERSIAN tests. |
| Diacritics (harakat) | Preserved with their base letters in grapheme clusters and GPOS placement. Not stripped. |
| Digits | As authored. Numbers computed by the engine (ticks, measurements) are formatted with `Intl.NumberFormat(locale)` + `settings.digits`. |
| Punctuation | Persian `، ؛ ؟` preserved. Bracket mirroring in RTL runs handled by bidi, including `(` → `)` in visual order. |
| Mixed text | Bidi runs keep English phrases, digits and math in correct visual order; math is an isolated LTR box. |
| Line height | Persian paragraphs default to `lineHeight: 1.6` or more. |
| Letter spacing | Ignored for RTL runs (it breaks joining visually if applied). |
| Tashkil input | Typed with keyboard order; shaping handles logical order. Tests cover `مُعَلِّم`. |

### 12.5 Required acceptance fixtures (`core/text/__fixtures__`)

1. `سلام دنیا` - connected letters, one ligature.
2. `می‌رود، پژوهشگر چابک` - ZWNJ and Persian-specific letters.
3. `معادله E = mc² است` - mixed Persian + English, visual run order.
4. `۱۲۳۴۵ 12345` - Persian and Latin digits in one line.
5. `مُعَلِّم` - marks placed on the correct base.
6. A three-line Persian paragraph with English words and digits - wrap, alignment, line ranges.
7. `x = (-b ± √(b² − 4ac)) / 2a` in LTR and inside an RTL sentence via inline math - layout, isolate behavior.
8. The same paragraph with a 3D mesh target and with the overlay canvas target - same glyph order and positions within tolerance.
9. A reveal animation over fixture 2 and 6 - joining stays correct at every step.
10. Switching `contentLocale` between `en` and `fa` on a scene with `localized` text - correct re-layout, no font boxes.

### 12.6 Export and headless text

- Fonts are committed files; the export worker and headless browser use the same files with checksum verification. No system fonts.
- Preflight refuses to export when any required font face or glyph is missing.
- Shaping is JavaScript/WASM in the browser, so the headless Chromium export path uses the identical pipeline. There is no FreeType/Pango difference to debug.
- Persian UI itself (Svelte DOM) relies on the browser shaping engine with Vazirmatn via `@font-face`; DOM apply is only for app UI, never for scene content.

---

## 13. Mathematical Rendering

### 13.1 The problem

Math must render in: overlay canvas, 3D world, inline inside RTL Persian text, animated (reveal, highlight, transform), preview and video export. KaTeX outputs HTML + CSS and depends on DOM layout and CSS fonts. It cannot feed canvas, 3D or deterministic export. The solution keeps TeX source in the IR and emits a renderer-neutral **`MathLayout`** from a math backend. KaTeX stays as the studio UI renderer (equation editor preview, docs).

### 13.2 Math IR

```ts
// core/ir/math.ts
export interface MathSource {
  tex: string;                  // TeX source (subset or full, depends on backend)
  display?: boolean;            // block math vs inline
  fallback?: string;            // plain Unicode linear form, always renderable
}
export interface MathStyle {
  size?: number;                // em units (same convention as Typography)
  color?: Color;                // default inherited from material
  align?: 'start' | 'center' | 'end';
}
```

`MathLayout` is in em units, with the baseline at y = 0 and y up:

```ts
export interface MathLayout {
  width: number; height: number; depth: number; // depth below baseline
  items: MathItem[];
  parts: Record<string, { x: number; y: number; width: number; height: number }>; // named parts for animation
  backend: 'own' | 'mathjax-svg';
  version: string;
}
export type MathItem =
  | { kind: 'glyphs'; fontId: string; fontSize: number; glyphs: GlyphPosition[]; x: number; y: number }
  | { kind: 'rule'; x: number; y: number; width: number; height: number }        // fraction bars, radical bars
  | { kind: 'path'; d: string; x: number; y: number; fill?: boolean; stroke?: boolean; part?: string }
  | { kind: 'group'; x: number; y: number; items: MathItem[]; part?: string };
```

Both backends produce this same type, so text layout, animation, canvas drawing and 3D conversion treat math identically. `parts` (for example `frac:numerator`, `sup:1`, `matrix:r1c2`, or TeX `\htmlId`-like markers) enable part-level highlight and reveal.

### 13.3 Backend options

| Option | Coverage | Output | Pros | Cons | Role |
|---|---|---|---|---|---|
| **A. KaTeX** | Large TeX subset, macros, fast | HTML + CSS | Fast, accessible, already installed | DOM/CSS bound, cannot feed canvas/mesh/export | Studio UI only (equation editor preview, docs). Never in scene pipeline. |
| **B. MathJax SVG** | Full TeX via MathJax | SVG with embedded glyph paths | Full coverage, deterministic vector output, no font dependency for output, scalable | Bundle size (lazy-load, worker), SVG parsing (transforms, `<use>`, units) needed, slower first render, no part metadata by default (outerHTML grouping can help) | Candidate scene backend (Phase 4/5 spike) |
| **C. Own typesetter (subset)** | Fractions, roots, scripts, delimiters, matrices, accents, operators, sums/integrals | `MathLayout` boxes + glyph runs | Same glyph pipeline as text, natural part animation, small, no new dependency | Real work, limited TeX coverage, math font needed | Candidate scene backend for MVP constructs and animated equations |

### 13.4 Recommendation after the spike (decision in MATH-001)

1. **MVP (before MATH-001):** simple formulas use **C subset** through the text engine with a math-capable font (Vazirmatn covers `= ± √ ² − / ( )` and Latin letters; otherwise a fallback math font is registered). Example: `x = (-b ± √(b² − 4ac)) / 2a` linear form, vector norm bars, subscripts for `proj_b a` via `math.proj` semantic helper if needed.
2. **After MATH-001:** pick B or C for full structures (fraction, root, matrix), or both: C for constructs that must animate part-by-part, B as coverage fallback for any TeX that C cannot parse. Both emit `MathLayout`, so the choice is reversible per node (`backend: "auto"`).
3. **3D math:** `MathLayout` → canvas texture (rendered at 2× scale, cached) for complex layouts; simple glyph runs → glyph mesh. Text in 3D math uses the same shaped glyphs, never troika. **Decision (ADR-016, Phase 6):** the MVP uses option C (own typesetter subset, `backend: "own"`); glyphs and rule bars build the 3D mesh. MathJax SVG remains a future coverage backend behind the same `MathLayout`.
4. **Math fonts:** option C registers a math font asset (STIX Two Math or similar with Latin Math and symbols, OFL). Option B uses embedded SVG paths (no font asset). Font coverage is checked by the backend.
5. **No CAS in the platform.** The AI emits TeX source or structured numbers. The system never parses arbitrary TeX into semantic algebra or solves equations.

### 13.5 Inline math in RTL text

- Inline math is an atomic LTR box. Section 11.4 describes the isolate placeholder approach (`U+2066` + `U+FFFC` + `U+2069`) for bidi, with a deterministic fallback.
- The line breaks do not occur inside an inline math box. A box wider than `maxWidth` moves to its own line and emits `TEXT_OVERFLOW` if still too wide.
- Paragraph `align` applies to the whole line (the math box moves with its line). Math box internal layout is always LTR, left-to-right symbols, conventional spacing.
- Display equations are their own `core.math` node with `align` resolved by content direction (default center).
- Axis labels, tick values and measurement values use the localized number formatter; symbol names (x, y, θ) stay as authored.

### 13.6 Equation animation

| Operation | Supported | Notes |
|---|---|---|
| Reveal parts | Yes via `parts` + `reveal` with `part` selector | Backend must provide part metadata (C always; B via TeX markers). Phase 6 wires `part` on `reveal` and `highlight` tracks: overlay fades the part and the 3D mesh splits into per-part child meshes; a prefix selector such as `frac` selects all matching parts |
| Highlight a term | Yes via `highlight` op (color/box overlay) | Uses part bounds; with `part` the overlay and 3D part blend toward white |
| Move/scale whole equation | Yes | Node transform |
| Morph between equations | No (MVP) | Use crossfade + transform |
| Perspective transform | Yes | Node transform in 3D; math box projected as a mesh/texture |

## 14. Domain Module Architecture

### 14.1 Principles

1. Modules add **namespaced vocabulary**: node types, expression functions, animation operations, simulation types, validators, examples and docs. IDs look like `<module>.<name>`, for example `math.vector`, `cs.graphEdge`, `simulation: physics.pendulum`.
2. Modules are **compiled into the app bundle**. There is no remote code loading and no runtime `eval` of module code. Third-party modules are npm packages installed at build time. This is a safety and determinism requirement.
3. **Declarative-first.** A node type expands to core nodes with bindings (preferred) or implements a pure evaluator. Module code never touches Three.js, DOM or Svelte (boundary rule, Section 5.1).
4. A scene declares the modules it uses (`doc.modules`). Validation and the AI capability catalog are scoped to those modules plus dependencies, so a physics lesson does not see chemistry vocabulary.
5. Core IDs are built-in node types in module `core`: `core.group`, `core.text`, `core.math`, `core.camera`, `core.light`, `core.mesh`, presentation types (`core.label`, `core.caption`, ...) and atomic primitive nodes `primitive.<kind>` that wrap one geometry primitive (for example `primitive.arrow`, `primitive.sphere`, `primitive.line`). `primitive.*` is the only core namespace without the `core.` prefix; it is reserved.

### 14.2 Manifest and module shape

```ts
// core/module/sdk.ts
export interface ModuleManifest {
  id: string;                     // "math" (lowercase, no dots)
  version: string;                // semver "0.1.0"
  title: string;                  // English
  titleFa?: string;               // Persian
  summary: string;                // one line, English, token-efficient
  dependencies: Record<string, string>; // { core: "^1.0.0" }
  namespace: string;              // must equal id
}

export interface DomainModule {
  manifest: ModuleManifest;
  nodes?: NodeTypeDef[];
  expressions?: ExpressionFunctionDef[];
  animations?: AnimationOpDef[];   // extra animation kinds beyond the core set
  simulations?: SimulationTypeDef[];
  validators?: SceneValidator[];
  examples?: ModuleExample[];      // full SceneDocument examples; must compile and render in CI
  docs?: ModuleDocs;               // long-form markdown per id (optional)
}
```

### 14.3 Node types

```ts
export interface NodeTypeDef<P = Record<string, unknown>> {
  id: NodeTypeId;                  // "math.vector"
  title: string; titleFa?: string;
  summary: string;
  tags: string[];
  container?: boolean;             // may have children
  animatable?: string[];           // extra dot paths animations may write
  schema: ZodType<P>;              // props schema; unknown props rejected
  /** Preferred: static derived render nodes bound to `self.props.*` expressions. */
  expand?: (node: SceneNode, ctx: ExpansionContext) => SceneNode[];
  /** Data-driven: returns concrete derived render items per frame. */
  evaluate?: (node: SceneNode, input: NodeEvalInput) => DerivedItem[];
  /** Optional conservative bounds when geometry is computed dynamically. */
  bounds?: (node: SceneNode, input: NodeEvalInput) => { min: Vec3; max: Vec3 } | null;
}

export interface ExpansionContext {
  /** Deterministic derived id: node.id + "/" + slot */
  derivedId(slot: string): SceneId;
  /** Wrap an expression string in `{ $expr }` */
  expr(source: string): ExprString;
  /** Localized number formatting (document locale + digits) at compile time */
  formatNumber(value: number, count?: number): string;
}

export interface NodeEvalInput {
  time: number; duration: number;
  props: Record<string, unknown>;   // resolved (bindings applied) props
  params: Record<string, unknown>;   // resolved parameter values
  sim(simId: string, path: string): SimValue | undefined;
}

export interface DerivedItem {
  slot: string;                    // "shaft", "head", "tick:3", "body"
  geometry?: GeometrySpec;
  instances?: Mat4[];
  material?: MaterialSpec;
  transform?: { position?: Vec3; rotation?: Vec3; scale?: Vec3 };
  opacity?: number; visible?: boolean;
}

export type SceneValidator = (doc: SceneDocument, ctx: ValidationContext) => Diagnostic[];
```

Binding rules inside expansions:

- An expanded derived node addresses its owner with `self.<path>` (for example `self.props.end`, `self.transform.position`). `self` is read-only and resolved from the semantic node after animation tracks.
- Cross-node reads use `node["some-id"].<path>`. Bracket syntax keeps IDs with hyphens valid. References are checked at compile; cycles are `EXPR_CYCLE`.
- `evaluate` returns values in the semantic node's local space. The runtime applies the node's world transform, opacity and visibility on top.

### 14.4 Expression functions

```ts
export interface ExpressionFunctionDef {
  name: string;                    // "cross" -> called as math.cross(a, b) or alias cross
  args: number;                    // fixed arity (or { min, max })
  returns: 'number' | 'vec3' | 'vec2' | 'boolean' | 'color';
  summary: string; tags?: string[];
  /** Pure, deterministic. Must not throw on valid typed input; return NaN or raise a diagnostic on domain errors. */
  evaluate: (args: Value[]) => Value;
}
```

### 14.5 Example module (mathematics)

```ts
// src/lib/modules/math/index.ts
import { defineModule } from '#lib/core/module/sdk.ts';
import { vectorDef } from './nodes/vector.ts';
import { axesDef } from './nodes/axes.ts';
import { vectorProjectionExample } from './examples/vectorProjection.ts';

export default defineModule({
  manifest: {
    id: 'math', version: '0.1.0', title: 'Mathematics', titleFa: 'ریاضیات',
    summary: 'Vectors, coordinate axes, function graphs, matrices and calculus visuals.',
    dependencies: { core: '^1.0.0' }, namespace: 'math'
  },
  nodes: [vectorDef, axesDef],
  expressions: [
    { name: 'cross', args: 2, returns: 'vec3', summary: 'Cross product', evaluate: ([a, b]) => cross3(a, b) },
    { name: 'project', args: 2, returns: 'vec3', summary: 'Projection of a onto b', evaluate: ([a, b]) => project3(a, b) },
  ],
  examples: [vectorProjectionExample]
});
```

```ts
// src/lib/modules/math/nodes/vector.ts
export const vectorDef: NodeTypeDef<VectorProps> = {
  id: 'math.vector',
  title: 'Vector', summary: 'Arrow from start to end with an optional label.',
  tags: ['vector', 'arrow', 'linear algebra'],
  animatable: ['props.start', 'props.end', 'material.color', 'opacity'],
  schema: z.object({
    start: vec3.default([0, 0, 0]),
    end: bindableVec3,
    color: hexColor.optional(),
    label: z.string().optional(),
    labelOffset: vec3.default([0, 0.25, 0]),
    flat: z.boolean().default(false)
  }),
  expand(node, ctx) {
    const id = ctx.derivedId('arrow');
    return [{
      id, type: 'primitive.arrow',
      props: {
        from: ctx.expr('self.props.start'),
        to: ctx.expr('self.props.end'),
        flat: ctx.expr('self.props.flat')
      },
      material: { color: ctx.expr('self.props.color'), unlit: true }
    }];
    // A label child is added when label is present (omitted here for brevity).
  }
};
```

### 14.6 Registry

```ts
export interface ModuleRegistry {
  register(module: DomainModule): Diagnostic[];   // empty = success
  unregister(id: string): void;
  /** Topological order; checks semver ranges and duplicates. */
  resolve(requirements: ModuleRequirement[]): { order: string[]; issues: Diagnostic[] };
  getNodeType(id: NodeTypeId): NodeTypeDef | undefined;
  getExpressionFunction(name: string): ExpressionFunctionDef | undefined;
  capabilityDescriptor(): CapabilityDescriptor;   // compact index for AI
  describe(id: string): CapabilityDetail;         // JSON Schema + docs + examples
  listExamples(query?: string): ExampleSummary[];
}
export function createRegistry(modules: DomainModule[], env: { engineVersion: string; irVersion: number }): ModuleRegistry;
```

Dependency and conflict rules (all tested):

| Case | Code | Behavior |
|---|---|---|
| Missing dependency or module | `MODULE_MISSING` | Compile fails; diagnostic lists the missing id and required range |
| Version range not satisfied | `MODULE_VERSION` | Compile fails; lists installed vs required |
| Dependency cycle | `MODULE_CYCLE` | Registration error; the cycle path is printed |
| Duplicate type/function/sim id | `MODULE_CONFLICT` | Registration error; both modules listed |
| Type prefix differs from manifest namespace | `MODULE_CONFLICT` | Registration error |
| Third-party module using reserved `core.` or `primitive.` prefix | `MODULE_CONFLICT` | Registration error |
| Scene uses a type from a module not in `doc.modules` | `NODE_TYPE_UNKNOWN` | Error with hint to add the module |

Semver: a small in-core matcher supports `^x.y.z`, `>=x.y.z`, exact `x.y.z` (`core/module/semver.ts`, about 60 lines, unit tested). No dependency needed. Ranges outside this subset are `MODULE_VERSION` with an explanation.

Lifecycle:

- Registration happens at app bootstrap for enabled modules. Disabling a module unregisters it and reports scenes that need it. Scenes compile against the subset of their declared modules.
- Hot reload (dev) creates a fresh registry and drops runtimes; caches are content-keyed, so they stay valid.
- Each module's examples are compiled and smoke-rendered in CI (`tests/modules/examples.test.ts`). An example that fails blocks the module.
- Capability descriptor is generated from manifests and node/expression metadata. Module docs are required for every registered capability (completeness test): title, summary, tags; schema comes from Zod.

### 14.7 SDK contracts fixed in Phase 1

Freeze these in Phase 1, before the math module is written. Changing them later needs an ADR.

| Contract | Why early |
|---|---|
| `ModuleManifest`, `DomainModule`, `defineModule` | Every module and the registry depend on it |
| `NodeTypeDef` (schema, `expand`, `evaluate`, animatable paths, bounds) | Semantic and dynamic nodes are built on it |
| `SimulationTypeDef` | Physics and ODE simulations depend on it |
| `ExpressionFunctionDef` | Math operations are exposed through it |
| Animation op contract (`AnimationOpDef` + property path rules) | Domain animations (reveal part, highlight) plug in here |
| Diagnostic registration (`DIAGNOSTIC_CODES`, `messageKey`) | Modules emit diagnostics |
| Capability descriptor and describe output shape | AI tools and the registry share one format |
| Budget/limit reporting hooks | Modules report resource estimates at compile |

Deferred on purpose (not Phase 1): custom rendering hooks, custom UI control components, module settings panels, marketplace metadata, server-side module loading.

### 14.8 Third-party module workflow (post-M5)

1. Author installs the SDK package (after workspace extraction, Section 20) and creates a package named `edu-module-<id>` depending on `@edu-studio/sdk`.
2. Module exports `defineModule({...})` with manifest, types, examples and docs.
3. App registers the module in `src/lib/modules/index.ts` (`appModules()`, static import). Build checks validate: boundary imports, unique IDs, required docs, examples compiling and rendering, and no `Math.random`/`Date.now` in module code. The author guide is `docs/modules/sdk.md`.
4. The module appears in the capability catalog and the AI can use it immediately. No core change is needed.

---

## 15. Mathematics Module Design

### 15.1 Role

Mathematics is the first full domain module and the reference implementation of the SDK. It depends on `core` only. Version stays `0.x` until its types and examples are stable (after M4). It must not become a list of fixed demos: every capability is a reusable node type or expression function with parameters and bindings.

### 15.2 Capability map

| Area | Node types | Expression functions | Phase |
|---|---|---|---|
| **Coordinate systems** | `math.axes` (2D/3D, ticks, labels, grid option), `math.numberLine`, `math.grid` | — | MVP |
| **Vectors** | `math.vector`, `math.vectorSum` (tip-to-tail), `math.projection` (vector + dashed drop line + right-angle mark), `math.rightAngle`, `math.vectorField` | `add`, `sub`, `scale`, `dot`, `cross`, `length`, `normalize`, `project`, `reject`, `angleBetween`, `rotate` | MVP (vector, vectorSum, projection, rightAngle), field later |
| **Functions** | `math.functionGraph` (y = f(x), draw by x), `math.parametricCurve`, `math.polarCurve`, `math.piecewiseGraph` (multiple segments), `math.surface3d` | `sample`: internal per-graph evaluator; no function-valued expressions | v0: functionGraph, parametric, polar |
| **Calculus** | `math.tangent` (point + slope follows x), `math.secant`, `math.integralRegion` (area + Riemann rectangles), `math.riemannSum`, `math.slopeField`, `math.limitTable` | numeric helper `nDeriv` only inside calculus evaluators | v0: tangent, integralRegion, riemannSum; ODE later |
| **Differential equations** | simulation type `math.ode` (fixed-step Euler/RK4 on an expression), `math.slopeField` bound to it | — | v0 done (MATH-008) |
| **Linear algebra** | `math.matrix` (values, brackets, row/column highlight), `math.linearTransform` (warped grid + basis vectors + tracked points) | `det2`, `det3`, `matVec`, `matMul`, `transpose`, `identity`, `eigen2` (2×2 only, returns values and vectors as numbers) | v0: matrix, linearTransform (2D), det/matVec/matMul/transpose/identity/eigen2 |
| **Trigonometry** | `math.unitCircle`, `math.angleArc` | `deg`, `rad`, `sin/cos/tan` (built-in) | v0: unitCircle, angleArc |
| **Complex numbers** | `math.complexPlane`, `math.complexNumber` (point from a+bi), `math.complexTransform` | `re`, `im`, `abs`, `arg`, `conj` | later |
| **Sequences and series** | `math.sequencePlot`, `math.seriesBars` | — | later |
| **Probability and statistics** | `math.histogram`, `math.distribution` (pdf/pmf curve + shaded area), `math.boxPlot` | `comb`, `perm`, `factorial`, `random` (seeded) | later |
| **Graph theory** | Graph vocabulary lives in the CS module (`cs.graphNode`, `cs.graphEdge`, `cs.graph`) to avoid a cross-domain dependency. Math scenes can draw graphs with core primitives. | — | Phase 12 (CS) |

Graph theory is intentionally not duplicated in `math`. One vocabulary, one owner.

### 15.3 MVP capability detail (needed for the vector projection demo)

| Type | Props (main) | Implementation | Animations |
|---|---|---|---|
| `math.axes` | `span: [xMin,xMax,yMin,yMax]`, `step`, `labels: true`, `grid: false`, `origin: [0,0]` | Compile-time expansion: axis lines + tick marks + numeric labels (`core.text`) + optional origin label. Static range in MVP; bindable range in v0 via evaluator. | `create`, `draw`, `reveal` labels |
| `math.vector` | `start`, `end` (bindable), `label?`, `flat?` | Expansion: `primitive.arrow` + optional label at midpoint + `labelOffset`. | `draw` (shaft grows from start to end), `keys` on `props.end` |
| `math.vectorSum` | `a`, `b` (Vec3 bindable) | Expansion: vector a, vector b from a's end, resultant arrow in a different color. | `draw`, property tracks |
| `math.projection` | `vector`, `onto`, `color?`, `showDrop: true` | Expansion: projected vector `project(vector, onto)` (bound), dashed drop line from vector end to projection end, right-angle mark at the foot. | `draw`, `reveal` |
| `math.rightAngle` | `at`, `dirA`, `dirB`, `size` | Expansion: two short lines + square mark | `create` |
| `math.functionGraph` | `of` (expression in `x`), `domain: [x0,x1]`, `samples: 128`, `color`, `lineWidth` | Evaluator: samples `of` at `samples` points, returns line/polyline geometry. Jump detection warning. | `draw` (by x progress), `keys` on props |
| `math.equation` | `tex`, `display`, `align` | Wraps `core.math` with math defaults; inline math in `core.text` uses the same backend. | `create`, `highlight` parts (after MATH-001) |

Expression helpers available in MVP: `add`, `sub`, `scale`, `dot`, `cross`, `length`, `normalize`, `project`, `reject`, `angleBetween`, `rotate`, `midpoint`, `lerp`, and the built-in trig/vector functions from Section 6.4.

### 15.4 Design notes

- **Axes and ticks.** Tick count = `floor((max − min) / step) + 1` (bounded to 200). Labels are formatted with the document locale and digit setting. `step` must be positive (`MATH_AXES_STEP`). Label overlap: if tick spacing in world units is below a threshold relative to font size, labels are thinned by 2 and an info diagnostic is added.
- **Function graphs.** Sampling is uniform in `x`. For discontinuities or vertical asymptotes, a jump larger than `jumpThreshold × (yRange or 1)` starts a new polyline segment instead of drawing a near-vertical line. `draw` reveals by increasing the visible x-range, not by vertex count.
- **Tangent and derivatives.** `math.tangent` has `function` (expression), `at` (bindable x, can be a parameter), `length`. The slope comes from the analytic derivative if given, otherwise central difference with `h = 1e-4`. The tangent line follows the point; the point and line are separate derived items for animation.
- **Integral region.** Build a polygon from sampled points and the axis, triangulated with `earcut`. Riemann rectangles use the same samples and mode (`left`, `right`, `midpoint`) with `rectangles` count. Bindable `a`, `b`, `count` recompute per frame within the sample budget.
- **Linear transforms.** `math.linearTransform` takes a 2×2 (or 3×3) matrix and draws a warped grid through a parametric evaluator with fixed grid line counts. The origin and basis vectors are emphasized. Points or shapes can read the transformed coordinates with `matVec` in expressions, so the demo is not a special renderer:warped grid + transformed vectors are separate reusable nodes.
- **Matrices.** `math.matrix` renders rows of values using the number formatter or expressions, with brackets from rules. Highlight of a row/column is a part address usable by `highlight`.
- **Statistics and random.** `random(seed)` and noise functions are deterministic. Distribution shading reuses the integral region evaluator.
- **Numbers.** No symbolic algebra, no arbitrary TeX semantics, no units rewriting. TeX is a rendering format; structure comes from node types and expressions.

### 15.4a Implemented v0 contract notes (Phase 7, MATH-003..008)

- Module `math` version `0.1.0`, depends on `core`. Expansion nodes: `math.axes`, `math.numberLine`, `math.vector`, `math.vectorSum`, `math.projection`, `math.rightAngle`, `math.matrix`. Evaluator nodes: `math.functionGraph`, `math.tangent`, `math.integralRegion`, `math.riemannSum`, `math.linearTransform`. Details in `docs/modules/math.md`.
- Derived nodes of an expansion read the authored props with `$expr` bindings (`node["id"].props.<name>`), so property tracks on the authored node reach the expansion. If an optional prop is absent at compile time its fallback is baked into the expansion.
- `math.matrix` cells are static numbers in v0 (formatted with the document locale and digits); bindable cells and row/column highlight parts are deferred.
- Function strings (`of`, `derivative`) are expressions in `x` compiled per evaluation with the built-in functions plus the math module functions. `math.functionGraph` splits a curve when a step exceeds `jumpThreshold` times a robust y range (5th to 95th percentile, at least 1).
- Expression functions: `deg`, `rad`, `reject`, `angleBetween`, `midpoint`, `rotate` (z axis), `det2` (two vec2 rows or 4 numbers), `det3` (three vec3 rows or 9 numbers), `matVec` (rows then vector, 2D or 3D). Size-polymorphic functions declare `returns: 'unknown'` so vec2 and vec3 results both type-check. `matMul` and `transpose` accept rows of a 2x2 or 3x3 matrix (or 4 / 9 numbers for `transpose`); `identity` takes the size 2 or 3; `eigen2` takes a 2x2 matrix and returns `[[lambda1, lambda2], vector1, vector2]` with unit eigenvectors and `NaN` for complex eigenvalues. Matrix results are nested arrays of numbers that expressions index (`matMul(...)[0]`), because the expression value type has no matrix form.
- MATH-006 evaluator nodes: `math.parametricCurve` (`x`, `y` in `t`), `math.polarCurve` (`r` in `theta`), `math.unitCircle` (`radius`, bindable `angle`, radius line and dashed sine/cosine projections, optional `showPoint`), `math.angleArc` (`at`, `radius`, `from`, `to`, optional rays) and `math.vectorField` (`fx`, `fy` in `x` and `y`, `nx` × `ny` arrows at cell centers, optional `normalize`). Parametric and polar curves split on non-finite samples and on steps larger than `jumpThreshold` times the larger 5th-95th percentile span of x and y (at least 1). All items lie in the XY plane.
- MATH-007 examples: `math.vector-projection`, `math.unit-circle`, `math.polar-curves`, `math.vector-field` and `math.slope-field` (EN/FA). Math AI eval fixtures `en-math-unit-circle`, `fa-math-curves`, `en-vector-projection`, `fa-vector-projection` and `en-math-graph-matrix` use a small fixture math module (`ai/evals/fixtureRegistry.ts`) and also run against the real app registry in `tests/unit/ai/evals.test.ts`. The vector projection fixtures keep `$expr` bindings from the projection node to the vector nodes; the test also evaluates the runtime to check the projected point. Fixtures may list required `modules` for the default blank document (`ai/evals/runner.ts`). The `en-oscillator-interactive` fixture builds a Phase 9 interactive `core.oscillator` scene with parameters and interactions; the fixture registry mirrors the `core.oscillator` simulation, and `assertions.ts` adds `hasParameter`, `hasInteraction` and `hasSimulation` checks. The same script is replayed in the studio browser test through the AI panel and mocked proxy.
- MATH-008: `math.ode` simulation (`fx`, `fy` in `x`, `y`, `t`; `x0`, `y0`; `method` `rk4` default or `euler`; outputs `x`, `y`, `t`, `position`) and `math.slopeField` evaluator node (unit direction arrows by default, optional `point` bound to a simulation). Core simulation stepping lives in `core/scene/simulate.ts`: fixed steps from absolute time (`floor(t / dt)` capped at `maxSteps`), checkpoints every `checkpointEvery` steps cached per simulation and parameter hash, non-finite steps freeze the state. `evaluateFrame` resolves `$sim` bindings and `sim["id"]` expressions from `FrameState.sim`, passes an output lookup to evaluator nodes, and fills `FrameState.sim` snapshots `{ simId, step, time, paramsHash, outputs }`. `runtime.inspectSimulations(time, params)` returns those snapshots. The `math.slope-field` example document (EN/FA) pairs a slope field of `x' = -y, y' = x` with an `ode` simulation and binds the field `point` to its `position` output with `$sim`. Visual test `tests/visual/studio.spec.ts` ("renders the slope-field example in English and Persian") checks the 120 arrows, the moving point at t = 0 and t = 1, the EN/FA captions, frame difference from the moving point and goldens `slope-field-en-t1.png` and `slope-field-fa-t1.png`.

### 15.4b Implemented contract notes (Phase 8, SDK-002..005)

- SDK-002 capability and docs gate (`tests/contracts/module-gates.test.ts`, 6 tests): every app registry node, simulation and operation entry has descriptor fields, `describe` output, docs that start with `# ` and, for nodes and simulations, a JSON schema. Animation entries are checked when present. Docs keys must match known capability ids, registry lookups must equal descriptor entries, unknown describe ids return undefined, and all app module requirements resolve to `core`, `math`, `physics`, `sample`.
- SDK-003 example gate (`tests/contracts/module-gates.test.ts`): all registered module examples validate, compile and evaluate through the runtime at t = 0 and t = 1.4 in English and Persian. Items must be non-empty, world matrices and opacity must be finite, and text must be non-empty. Examples are also checked in `listExamples()` and module descriptor examples.
- SDK-004 `sample` module (`src/lib/modules/sample/index.ts`, `0.1.0`, depends on `core`): evaluator node `sample.marker` (bindable `at` and `radius`, `shape` sphere | box, `color`), expression function `sample.twice` with the `twice` alias, example `marker-demo` (EN/FA) and docs. `src/lib/modules/index.ts` exports `appModules()` (core, math, physics, sample), `createAppRegistry()` and `getAppRegistry()`. Tests in `tests/unit/module/sampleModule.test.ts` (9 tests).
- SDK-005 module author guide in `docs/modules/sdk.md` and sample reference in `docs/modules/sample.md`. The visual suite has 10 tests; the new slope-field EN/FA goldens were reviewed.

### 15.4c Implemented contract notes (Phase 9, INTERACT-001..005)

- INTERACT-001 parameter helpers in `core/scene/parameters.ts`: `sanitizeParameterValue` (clamp numbers, require boolean/vec3/color/enum values), `sanitizeParameterOverrides`, `resolveParametersFromDefinitions`, `snapParameterNumber` and `dragParameterValue`. `resolveParameters()` in `evaluate.ts` sanitizes declared parameters and keeps unknown override keys for callers. Overrides are session-only. Simulation `params` values can be `$expr` bindings to document parameters; `resolveSimulationParams()` evaluates them with the current overrides at runtime (compile validates the schema with default parameter values), and the resolved values feed the parameter hash so overrides invalidate checkpoints.
- INTERACT-002 `buildControls(document)` returns one control per parameter (explicit `slider`/`toggle`/`select` interactions supply label/id, otherwise the natural control by type) plus one `button` control per button interaction. `ui/ControlsPanel.svelte` renders range/number/checkbox/select/vec3/color/button controls with labels, localized option text and locale number formatting. Studio aside includes the panel.
- INTERACT-003 `core/scene/picking.ts` (`rayPlaneIntersection`, `dragPlaneDelta`, `scalarDragDelta`); `core/scene/interactions.ts` (`findPointerInteraction`, `pointerTargetIds`, session state, `applyInteractionAction(s)`, effects `play`/`pause`/`seek`/`resetSimulation`). `SceneBinder.pick(raycaster, nodeIds)` raycasts visible entries filtered by semantic `nodeId` and returns the nearest id; `SceneContent`/`SceneView` expose `pickNode` and `ray`. Studio wires pointer drag (plane default `xz` through the picked target's world position, total delta from drag start so step snapping accumulates), click (under 4 px movement) and hover entry. `evaluateFrame` accepts `hidden` node ids and sets node/derived items invisible, and `highlight` node ids and sets node/derived items `highlight = 1`; runtime and the scene view pass both through.
- INTERACT-004 `SimulationRunner.reset(simId?)` and `runtime.resetSimulations(simId?)` clear checkpoints; evaluation stays a pure function of absolute time and parameters. Live playback and seek share the fixed-step formula.
- INTERACT-005 `core.oscillator` simulation in `modules/core/simulations.ts` (params `k`, `mass`, `damping`, `x0`, `v0`; default dt 1/120; semi-implicit Euler; outputs `x`, `v`, `t`, `position`, `energy`), registered in the core module with docs and descriptor entry. The interactive demo `core.oscillator-demo` (`createOscillatorDemoDocument` in `modules/core/example.ts`, EN/FA) binds sliders, a toggle, a drag target and buttons to the simulation; the module example gate now covers 8 examples.
- Validation: interaction controls must reference a parameter of the right type (`slider` number, `toggle` boolean, `select` enum, `drag` number or vec3) and pointer controls need a target; wrong types report the new error `INT_PARAM_TYPE` (diagnostic catalog 65 codes). Tests in `tests/unit/scene/interactionPhase9.test.ts` (24 tests, includes parameter-driven simulation checkpoints, the demo example and live-vs-evaluated playback) and the browser tests in `tests/visual/studio.spec.ts` (controls panel, visibility button, hover highlight, pointer drag; and the interactive oscillator example in English and Persian with reviewed goldens `oscillator-demo-en-t1.png` and `oscillator-demo-fa-t1.png`; visual suite 12 tests with the export spike). Contract notes in `docs/modules/interactions.md`.

### 15.4d Implemented contract notes (Phase 11, PHYS-001..PHYS-004)

- PHYS-001 decision: own fixed-step semi-implicit Euler integrators, no Rapier (`docs/spike-2-physics.md`, `docs/decisions/0017-physics-integrators.md`). Rapier `@dimforge/rapier3d-compat@0.21.0` measured at 15,038,573 bytes unpacked (~14.4 MB `dist/`, ~1.6 MB gzip `rapier.mjs`); its determinism holds only per pinned build and platform. PHYS-004 rigid bodies are deferred; `physics.collisions` covers the M9 collision case as a 1D two-body impulse collision with restitution. The module source is ~67 KB in six files under `src/lib/modules/physics/` and adds no dependency.
- PHYS-002: module `physics` `0.1.0`, depends on `core`. Evaluator nodes `physics.kinematics` (closed-form motion with velocity and acceleration arrows), `physics.forces` (free-body arrows, zero forces skipped), `physics.wave` (closed-form traveling wave, `draw` reveals the curve), `physics.optics` (thin lens, real and virtual images, up to three principal rays), `physics.field` (electric, gravity and magnetic superposition on a grid, near-source cells skipped). Expression functions `physics.weight`, `physics.kinetic`, `physics.springPotential`, `physics.gravitationalPotential`, `physics.friction`, `physics.snell`, `physics.speed`, `physics.springPeriod`, `physics.pendulumPeriod` (short aliases resolve; invalid input gives `NaN`). Details in `docs/modules/physics.md`.
- PHYS-003: simulations `physics.spring` (k, mass, damping, x0, v0; outputs x, v, t, position, velocity, acceleration, force, potential, kinetic, energy, period), `physics.pendulum` (length, gravity, damping, theta0, omega0; nonlinear equation; outputs theta, omega, t, position, velocity, potential, kinetic, energy, period) and `physics.collisions` (m1, m2, u1, u2, x1, x2, radius, restitution; outputs x1, x2, v1, v2, t, position1, position2, momentum, kinetic, collisions). Default dt is 1/120; stepping uses the core fixed-step contract (absolute time, parameter-hash checkpoints, `maxSteps`, non-finite freeze, reset). View nodes `physics.pendulumView`, `physics.springView` and `physics.collisionView` read simulation outputs through the runtime `sim` lookup and fall back to the rest pose without a simulation.
- M9 examples and fixtures: eight EN/FA examples (`physics.kinematics-demo`, `physics.forces-demo`, `physics.wave-demo`, `physics.lens-demo`, `physics.field-demo`, `physics.spring-demo`, `physics.pendulum-demo`, `physics.collision-demo`) pass the shared example gate (now 16 examples); app registry order is `['core', 'math', 'physics', 'sample']`. AI eval fixtures `en-physics-pendulum` and `fa-physics-waves` use `fixturePhysicsModule()`/`createPhysicsFixtureRegistry()` and also run against the real app registry. Tests: `tests/unit/physics/physicsModule.test.ts` (13), `tests/unit/ai/evals.test.ts` (11 fixtures), `tests/contracts/module-gates.test.ts`. Visual test "renders the pendulum example in English and Persian" checks the bob at t = 0 and t = 1, EN/FA captions, RTL and goldens `physics-pendulum-en-t1.png` and `physics-pendulum-fa-t1.png` (both reviewed). Known limits: no rigid bodies/joints/3D rotation, 1D collisions, XY-plane diagrams, small-angle `period` outputs, per-browser determinism.

### 15.5 Vector projection example (MVP target)

Scene shape (English variant; the Persian variant only changes `title`/labels and `defaultLocale`):

| Node | Type | Key props |
|---|---|---|
| `axes` | `math.axes` | span `[0,5,0,4]`, step 1, labels |
| `vec-a` | `math.vector` | start `[0,0,0]`, end `[4,3,0]`, color `#f87171`, label `a` |
| `vec-b` | `math.vector` | start `[0,0,0]`, end `[4,1,0]`, color `#60a5fa`, label `b` |
| `proj` | `math.projection` | vector `{ "$expr": "node[\"vec-a\"].props.end" }`, onto `{ "$expr": "node[\"vec-b\"].props.end" }`, color `#34d399` |
| `label-proj` | `core.label` | text localized `projection of a onto b` / `تصویر a روی b`, attached to `proj` |
| `caption` | `core.caption` | localized two-line explanation |

| Animation | Kind | Time |
|---|---|---|
| axes fade/draw | `draw` | 0–1.0 s |
| `vec-b` draw | `draw` | 0.6–1.6 s |
| `vec-a` draw | `draw` | 1.2–2.2 s |
| drop line + right angle | `create` | 2.2–2.8 s |
| `proj` draw | `draw` | 2.4–3.4 s |
| labels and caption | `create` | 3.0–3.8 s |
| camera gentle move (optional) | `keys` on camera | 0–4 s |

Example binding for the projection vector:

```json
{ "$expr": "project(node[\"vec-a\"].props.end, node[\"vec-b\"].props.end)" }
```

Because `proj` is bound to `vec-a` and `vec-b`, changing those vectors (by animation or interaction) updates the projection. This demonstrates composability instead of a hard-coded demo.

## 16. AI Integration and Tool Contracts

### 16.1 Shape of the AI layer

```mermaid
flowchart LR
  U["User prompt (en/fa)"] --> UI["Studio AI panel"]
  UI -->|messages + tool defs| Proxy["SvelteKit server proxy /api/ai"]
  Proxy -->|provider API key stays server-side| LLM["LLM provider"]
  LLM -->|tool calls| UI
  UI --> TS["Tool server (client)"]
  TS --> DOC["SceneDocument + runtime"]
  TS --> REN["Renderer / preview"]
  REN -->|frame image + issues| TS
  TS -->|tool results| UI
  UI -->|tool results| Proxy
  Proxy --> LLM
```

Decision: the **tool loop executes in the browser**, next to the runtime and renderer. The server route is a thin proxy that holds API keys and forwards streaming requests. Reasons:

- `render_preview` needs the live WebGL renderer. The preview the AI sees is the preview the user sees.
- Patch → compile → evaluate happens synchronously against the same runtime. No state sync problem between server and client.
- One execution path for desktop, future Electron, and tests (a fake provider drives the same loop).
- Server/headless export or batch generation later runs the same app in headless Chromium (Section 18.5).

Provider interface (thin, no SDK dependency):

```ts
export interface AiProvider {
  /** Streams text deltas and tool calls, or returns a final message. */
  chat(req: {
    system: string;
    messages: ChatMessage[];
    tools: ToolDefinition[];
    signal: AbortSignal;
  }): AsyncIterable<ModelEvent>; // { type:'text'|'toolCall'|'done', ... }
}
```

A server route `/api/ai/chat` implements this against the chosen provider. Provider choice is configuration, not architecture: the tool contracts and loop do not depend on it. Tests use `MockProvider` with recorded tool calls.

### 16.2 Context assembly (keep prompts small)

| Part | Content | Size target |
|---|---|---|
| System prompt (static, versioned file) | Rules: build scenes with tools, never guess capabilities, use declared modules, set `lang`/`dir` for text, respect budgets, patch atomically, inspect before fixing | under 900 tokens |
| Capability index | Generated from `registry.capabilityDescriptor().kinds`: one line per type (`id - summary - tags`), grouped by module, filtered by scene modules | under 2500 tokens for core+math |
| Scene summary | Small `read_scene` result (settings, node tree with types and IDs, params, animations) | under 1200 tokens |
| On-demand details | Only `describe(id)` results the model asks for (schema + docs + one example) | variable, typically 300–800 tokens per type |
| User message | The prompt, plus content language | — |

Rules:

- The full catalog and full schemas are **never** in the system prompt. The index has IDs and one-line summaries; schemas come through `describe`.
- `describe` results are cached per session and per capability id.
- Tool results are compact: arrays are summarized (counts, first N items), diagnostics are limited to 20 items with a "more" flag.

### 16.3 Tool contracts (8 tools)

| # | Tool | Input | Output | Notes |
|---|---|---|---|---|
| 1 | `discover_capabilities` | `{ modules?: string[], kinds?: ('node'\|'animation'\|'simulation'\|'interaction'\|'operation')[], query?: string, mvpOnly?: boolean }` | `{ modules: [...], entries: [{id, kind, title, summary, tags, mvp}] }` | Compact search over the generated index. No side effects. |
| 2 | `describe` | `{ id: string, includeExamples?: boolean }` | `{ id, kind, jsonSchema, docs, animatablePaths, constraints, examples?: [{title, summary, document}] }` | One capability at a time. Errors suggest close IDs. |
| 3 | `search_examples` | `{ query: string, module?: string, limit?: number }` | `{ examples: [{ id, title, module, summary, document? }] }` | Few-shot material from registered module examples. Documents returned only when requested. |
| 4 | `read_scene` | `{ include?: ('tree'\|'animations'\|'params'\|'interactions'\|'simulations'\|'issues'\|'settings')[] }` | `{ revision, settings, nodes (tree), animations, parameters, interactions, simulations, issues, duration }` | Default: everything except `issues` and raw definitions. Compact formatting. |
| 5 | `apply_patch` | `{ baseRevision: number, ops: ScenePatchOp[], minSeverity?: 'error'\|'warning' }` | `{ ok, revision, createdIds?, issues }` | **The only write tool.** Atomic. `baseRevision` must match the current revision. |
| 6 | `validate_scene` | `{}` | `{ ok, issues, stats }` | Runs schema, reference, semantic and budget validation (no render). |
| 7 | `evaluate_at` | `{ time: number, nodes?: string[] }` | `{ time, camera, items: [{ key, nodeId, world (TRS), visible, opacity, bounds, text?: {width,height,lines} }], sim?: [{ id, step, outputs }], params }` | Debugging: positions, text sizes, simulation values at time t. Compact, rounded numbers. |
| 8 | `render_preview` | `{ time: number, width?: number, height?: number, contentLocale?: string }` | `{ image: { ref, mime }, issues, stats, ms }` | Renders through the real Threlte + overlay pipeline. The model receives a downscaled JPEG/PNG; the full image is shown to the user. |

Tool design rules:

- **One write path.** Create, update, animation, interactions, parameters, settings are all `apply_patch` operations. No separate `create_scene` / `add_animation` / `create_geometry` tools.
- **Atomic.** A failed patch changes nothing. The model gets all diagnostics and fixes them in one new patch.
- **No silent success.** `ok:true` still includes warnings. The model should read warnings and decide.
- **Stale revisions** fail with `PATCH_BASE_REVISION_STALE` and the current revision. The model calls `read_scene` and retries.
- **`render_preview` is the only visual tool.** It is not called on every patch; the guide tells the model to preview after completing a coherent step.
- **Limits.** Max 16 tool calls per user turn by default, configurable. Infinite loops are stopped by the loop budget, not by the model.

Tool schemas are generated from Zod in `src/lib/ai/tools/toolSchemas.ts` and exported as JSON Schema. A golden test checks tool schemas stay stable and under the token budget.

### 16.4 Example tool interaction

User: `«تصویر بردار a روی b را نشان بده»` (Show the projection of vector a onto b), UI language English, content language Persian.

```text
1. discover_capabilities({ modules: ["math"], query: "vector projection", mvpOnly: true })
   -> entries: math.vector, math.projection, math.axes, math.equation, core.label, core.caption
2. describe({ id: "math.projection" })
   -> schema { vector: vec3 (bindable), onto: vec3 (bindable), showDrop: boolean, color }
3. apply_patch({
     baseRevision: 0,
     ops: [
       { op: "setModules", modules: [{ id: "core", range: "^1.0.0" }, { id: "math", range: "^0.1.0" }] },
       { op: "setSettings", patch: { background: "#0f172a" } },
       { op: "setMeta", patch: { title: { localized: { en: { text: "Projection of a onto b" },
                                                         fa: { text: "تصویر a روی b" } } } } },
       { op: "setDefaultLocale", locale: "fa" },
       { op: "addNode", node: { id: "axes", type: "math.axes", props: { span: [0,5,0,4], step: 1 } } },
       { op: "addNode", node: { id: "vec-a", type: "math.vector",
           props: { end: [4,3,0], color: "#f87171", label: "a" } } },
       { op: "addNode", node: { id: "vec-b", type: "math.vector",
           props: { end: [4,1,0], color: "#60a5fa", label: "b" } } },
       { op: "addNode", node: { id: "proj", type: "math.projection",
           props: { vector: { "$expr": "node[\"vec-a\"].props.end" },
                    onto: { "$expr": "node[\"vec-b\"].props.end" },
                    color: "#34d399" } } },
       { op: "addAnimation", animation: { id: "anim-1", target: "vec-a", kind: "draw", start: 0.4, duration: 1.2 } },
       { op: "addAnimation", animation: { id: "anim-2", target: "proj", kind: "draw", start: 1.4, duration: 1.2 } }
     ]
   })
   -> { ok: true, revision: 1, issues: [ { code: "ANIM_PROPERTY_WRITE_CONFLICT", severity: "warning", ... } ] }
4. render_preview({ time: 1.0 })
   -> image, stats { items: 14, glyphs: 32 }
5. apply_patch({ baseRevision: 1, ops: [ { op: "updateAnimation", id: "anim-2",
     patch: { start: 1.8 } } ] })
   -> { ok: true, revision: 2, issues: [] }
6. Final answer to user in Persian, short, with what changed.
```

The example shows the intended discipline: discover, describe, patch, check diagnostics, preview, fix with a new patch on the current revision. The model never sends HTML, JavaScript or TeX as executable input.

### 16.5 Validation and recovery

Every `apply_patch` result passes through the same pipeline as loading a file:

| Stage | Checks | Example codes |
|---|---|---|
| 1. Patch syntax | op names, fields, types, limits | `PATCH_OP_INVALID`, `PATCH_LIMIT_EXCEEDED` |
| 2. Revision | `baseRevision === current` | `PATCH_BASE_REVISION_STALE` |
| 3. Schema | Zod validation of the resulting document | `IR_SCHEMA`, `NODE_TYPE_UNKNOWN_PROP` |
| 4. References | IDs exist, no cycles, module set covers types, animation targets/paths exist, `$sim` outputs exist | `IR_REF_MISSING`, `ANIM_PROPERTY_UNKNOWN`, `EXPR_UNKNOWN_REF` |
| 5. Semantics + budgets | ranges, conflicts, budgets, text/math preflight (fonts, glyphs, TeX parse) | `ANIM_PROPERTY_WRITE_CONFLICT`, `TEXT_GLYPH_MISSING`, `MATH_PARSE`, `LIMIT_NODES` |

Recovery loop (implemented in the AI session, not in the model):

1. On `ok:false`, return all error diagnostics (max 20) with `path`, `hint` and `suggestion`. The model sends a corrected patch.
2. On repetitive failures (same code three times), stop and show the user a clear message with the diagnostic. Never loop forever.
3. On `render_preview` failure (runtime exception), return a `PREVIEW_FAILED` diagnostic with the error class and node id when known; the renderer state is rebuilt from the last good revision.
4. The document is immutable: a failed patch cannot leave partial nodes, orphan animations or half-updated text.

### 16.6 Safety and reliability

- **No generated code execution.** Scene expressions use the restricted AST evaluator (Section 6.4). No `eval`, `new Function`, script nodes, or raw JavaScript in scenes.
- **No HTML injection.** Scene text is drawn by the glyph pipeline, never through `innerHTML`. Studio panels that show scene strings use text interpolation only.
- **Capability gate.** The model can only reference registered types and functions in declared modules. Unknown types fail validation.
- **Budgets.** Nodes ≤ 2000, glyphs ≤ 8000 per scene, animations ≤ 200, patch ops ≤ 64, simulation steps ≤ `maxSteps`, expressions ≤ 256 AST nodes. The limits are in the capability descriptor and in the tool docs.
- **Resource references.** Assets must be registered `AssetRef`s to local files. Remote URLs in scene data are rejected (no AI-chosen network fetches during render or export).
- **Prompt boundaries.** User text can ask for anything; the system prompt and tool schemas define the only actions. Tool results never contain instructions; model output is treated as data.
- **Provider keys** live only in the server environment (`.env`), never in the browser bundle.
- **Cancellation.** Each turn has an `AbortSignal`.

### 16.7 Prompts, evals and versioning

- Prompts are files (`src/lib/ai/prompts/system.md`, `sceneGuide.md`, `persianGuide.md`) with a version header. Changing them is a reviewed change with an eval run.
- Evals (`src/lib/ai/evals/`): recorded fixtures of provider tool-call streams plus assertions, not prose snapshots. Assertions check: tools called within budget, patch valid, validation passes, scene contains expected types, `defaultLocale` matches the request, text `lang`/`dir` correct, preview rendered. The eval suite runs with `MockProvider` in CI; live provider evals run manually.
- Failed generation tests become new fixtures (regression set).

### 16.8 Language generation rules embedded in the prompt and validators

- The user's requested content language sets `defaultLocale` and the `lang` of all explanatory text. UI language does not affect content.
- Persian prompts produce Persian titles, labels, captions. Technical terms may stay Latin where conventional (`E = mc²`), each as its own text segment/node with `lang: "en"`.
- `dir` defaults from `lang`; explicit mismatch is allowed but validated (`TEXT_DIR_LANG_MISMATCH` warning) unless `dir` is intentional on a quoted word.
- AI must not write Persian digits inside TeX; numbers in math stay standard. Computed labels (ticks, measurements) use the document digit setting.
- Bilingual requests may use `{ localized: { en, fa } }`; the model should not mix languages inside one string without separate segments.

## 17. Rendering Architecture

### 17.1 Adapter boundary

`src/lib/render/threlte/**` is the only place that imports `three` and `@threlte/*` for scene content. Its input is a `FrameState` plus asset providers. Its output is pixels on two layers: the WebGL canvas and the overlay canvas.

```ts
export interface SceneRenderer {
  /** Applies a frame state to the Three.js scene and draws the overlay. Does not present by itself. */
  apply(state: FrameState): void;
  /** Renders WebGL + overlay at the given size. `dpr` default 1. */
  render(size: { width: number; height: number; dpr?: number }): void;
  /** Full frame capture as an ImageBitmap/canvas source for export. */
  capture(): HTMLCanvasElement;
  pick(x: number, y: number): { nodeId: SceneId } | null;
  dispose(): void;
}
```

The Svelte component `<SceneView>` owns the Threlte `<Canvas autoRender={false}>`, the orbit controls and interaction wiring. Inside it:

- A task on Threlte's `renderStage` (`useTask(fn, { stage: renderStage, autoInvalidate: false })`) calls `apply` and `render` only when the runtime requests a frame. `useThrelte().advance()` or direct render is used for export frames.
- Player: a requestAnimationFrame loop maps wall time to scene time, calls `runtime.evaluate(t, params)`, then `renderer.apply(state)` and invalidates one frame. Paused/seeked: one evaluate + one render.
- Export: a separate loop steps frame index, calls evaluate and `renderer.render({width, height, dpr: 1})` per frame, then captures.
- `preserveDrawingBuffer: true` is set in the custom `createRenderer` (spike finding) so `drawImage(webglCanvas)` and `capture()` are reliable. Export capture is a deliberate feature, not a debugging hack.

### 17.2 Why an imperative binder with Threlte

Threlte remains the 3D integration (canvas lifecycle, stage, scheduler, controls, interactivity, pixel ratio and resize). Scene content sync is an imperative binder driven by stable IDs:

| Aspect | One Svelte component per node | Imperative binder in a Threlte task |
|---|---|---|
| Determinism | Reactivity timing affects frame | Frame is computed and applied synchronously |
| Performance | Component instance + effects per node | Map lookup + property writes; `InstancedMesh` for repeats |
| Export | Hard to pause/capture exact frames | Same `apply`/`render` calls per frame |
| Text/math | Svelte wrappers per item | Cached geometry/material assets |

Cost: the binder must be written and tested carefully (dispose, updates, instance matrices). This is a core task (RENDER-001) with explicit tests.

### 17.3 Binder behavior

```mermaid
flowchart LR
  FS["FrameState.items"] --> DIFF["Map key -> Object3D"]
  DIFF -->|"new key"| NEW["create mesh/line/text mesh/InstancedMesh from caches"]
  DIFF -->|"existing"| UPD["write world matrix, opacity, visible, color, instances, text reveal"]
  DIFF -->|"missing key"| REM["remove from scene, release ref"]
  NEW --> SCENE["Three.js scene + overlay"]
  UPD --> SCENE
  REM --> DISPOSE["dispose geometry/material when refcount 0"]
```

- Keys are stable (`nodeId` or `nodeId/slot`). Geometry and materials are cached by hash/spec and shared.
- Items with `space: "world"`: Three.js objects in the scene. Items with `space: "screen"`: drawn on the overlay canvas after WebGL.
- `world` matrices from the frame state are written directly; the binder does not recompute transforms. Children follow because the runtime already composed world matrices.
- Text items: the binder asks the text layout service for the node's `TextPlacement` (layout key + reveal state + transform), then either (a) draws glyphs on the overlay canvas, or (b) uses the cached text mesh for world text. Geometry for text is cached by layout key + depth.
- Math items: `MathPlacement` uses the cached `MathLayout`; overlay drawing uses vector paths; world math uses cached mesh or texture per backend choice (Section 13.4).
- Picking: raycast only against meshes of interactive nodes, plus an optional overlay-label hit test from layout line boxes. Result is mapped to the owning semantic `nodeId`.
- Disposal: every removed item drops its refs. Runtime replacement disposes resources not shared with the new runtime.

### 17.4 Camera, controls, lighting, materials

| Element | Mapping |
|---|---|
| Camera | `PerspectiveCamera` or `OrthographicCamera` from `CameraState`; one active camera; aspect from viewport/export size |
| Orbit controls | `@threlte/extras` `OrbitControls`, enabled in Present mode when `controls: "free"`; disabled during camera animation and export |
| Lights | Ambient/Directional/Hemisphere/Point; default rig when the scene has no light: one ambient + one directional |
| Unlit materials | `MeshBasicMaterial` (default for diagrams): predictable colors, no lighting dependence, matches 2D |
| Lit materials | `MeshStandardMaterial` with tone mapping `NoToneMapping` and sRGB output; lighting comes from node lights |
| Lines | `Line2` / `LineMaterial` from Three.js examples when width > 1 px; thin lines use `LineBasicMaterial`; dashed via material spec |
| Text | Unlit mesh or glyph canvas fill; color from material; opacity multiplies glyph alpha |
| Colors | IR colors are sRGB `#rrggbb`; Three.js color management enabled with output `SRGBColorSpace`; no tone mapping so preview and export match |
| Background | `scene.background` cleared to document background color on both WebGL and overlay canvases |

### 17.5 Overlay layer

The overlay is a 2D canvas sized to the render target, placed exactly over the WebGL canvas (`position: absolute; inset: 0; pointer-events: none`).

- Screen-space nodes: fixed positions in normalized document units (0..1) scaled to output size. Alignment uses logical start/end so RTL titles align right.
- World-anchored labels (for example a label tied to a vector): the runtime projects the anchor point with the camera matrix into normalized coordinates; the overlay draws the text there in screen pixels, so text stays crisp and does not tilt. This is deterministic given the camera state (no DOM measurement).
- Draw order: world items in WebGL depth order (plus renderOrder from document order); screen items in document order on the overlay. Screen items are always above world items.
- In export, the same overlay renderer draws at export size on the compose canvas. No DOM, no CSS.

### 17.6 Frame lifecycle and determinism

One frame is: `state = runtime.evaluate(t, params)` → `binder.apply(state)` → `overlay.draw(state)` → `renderer.render(scene, camera)`. Nothing depends on previous frames except caches. Preview dpr is capped (`settings.pixelRatio`, max 2). Export uses `dpr = 1` at the exact target size.

Pixel equality is guaranteed within the same browser/GPU/driver. Across GPUs, anti-aliasing and float rounding differ, so visual tests use tolerance (Section 21).

### 17.7 SSR and module loading

- Routes that host the canvas are client-only (`browser` from `$app/env`, dynamic imports for the render modules). Rendering on the server does not exist.
- `vite.config.ts` keeps `ssr.noExternal: ['three']`; add any Three.js addon package there if SSR fails.
- `harfbuzzjs` is loaded with a dynamic `import()` only in browser code; `optimizeDeps.exclude` stays.
- The studio shell (panels, catalogs) can still render on the server.

### 17.8 Debug and test hooks

In dev and test builds, `<SceneView>` exposes `window.__eduStudio = { runtime, renderer, renderAt(t), capture() }`. Playwright tests and the AI preview tool use the same API. The hook is stripped in production builds.

---

## 18. Video Export Architecture

### 18.1 Goals

1. Exported video matches the preview at the same timestamp, including Persian shaping, RTL layout, math and fonts.
2. Frame timing is exact: frame `i` is evaluated at `t = i / fps`, regardless of how long rendering takes.
3. Long exports report progress and can be cancelled.
4. No network fonts, no system fonts, no DOM text in the video path.

### 18.2 Options

| Option | Determinism | Speed | Codec/container | Complexity | Verdict |
|---|---|---|---|---|---|
| **`MediaRecorder` + `captureStream`** (spike prototype) | Real-time; dropped/late frames possible | Real time | Browser-chosen (WebM VP9/VP8; MP4 where supported) | Low | **Fallback only** (short preview clips, no WebCodecs environments) |
| **WebCodecs `VideoEncoder` + `mediabunny`** | Frame-by-frame, exact timestamps | Faster than real time on hardware encoders; slower on software | H.264 (MP4) or VP9/AV1 (MP4/WebM); AAC/Opus audio later | Medium | **Primary** |
| **ffmpeg.wasm** | Deterministic with pinned core | Slow (CPU, large download) | Almost anything | Medium-high | Emergency fallback / offline conversion, not default |
| **Server / headless Chromium + ffmpeg** | Same browser pipeline when running the same app; pinned browser | Parallel workers, long jobs | Any via ffmpeg | High (infrastructure) | Later, for batch and 4K |

Note: `mp4-muxer` (used in many examples) is deprecated by its author in favor of `mediabunny`, which handles WebCodecs frames and containers together. Confirm the exact API in the EXPORT-001 pre-spike.

### 18.3 Recommended client export pipeline

```mermaid
sequenceDiagram
  participant E as Exporter
  participant R as SceneRuntime
  participant B as Renderer (WebGL + overlay)
  participant V as VideoEncoder (WebCodecs)
  participant M as mediabunny Output
  E->>E: preflight (fonts, glyphs, codec support, budgets)
  loop for frame i = 0 .. totalFrames-1
    E->>R: evaluate(i / fps)
    R-->>E: FrameState
    E->>B: apply + render at (width, height, dpr 1)
    B-->>E: composited canvas (WebGL + overlay)
    E->>V: new VideoFrame(canvas, timestamp = i*1e6/fps)
    V-->>M: encoded chunk (with metadata on first frame)
    E->>E: backpressure wait (encodeQueueSize) + progress
  end
  E->>V: flush
  E->>M: finalize
  M-->>E: file bytes -> download / project asset
```

Steps and rules:

1. **Preflight:** all font faces loaded and glyph coverage checked with the export locale; `VideoEncoder.isConfigSupported()` / mediabunny `canEncodeVideo()` for the chosen codec; renderer resized to target; simulation budgets; estimate frames and memory. Failure stops before any encoding.
2. **Render target:** a separate render call at exact export size (not an upscale of the preview canvas). Preview dpr cap does not apply; export uses `dpr = 1` in export pixels.
3. **Compose:** one 2D canvas per frame, or a reused canvas: fill background, `drawImage(webglCanvas)`, draw overlay at export size. The spike proved `preserveDrawingBuffer: true` makes this reliable.
4. **Encode:** `VideoFrame` with `timestamp = round(i * 1e6 / fps)` and `duration = round(1e6 / fps)`; keyframe every `2 × fps` frames; close every frame after encode. Use `VideoEncoder` directly or mediabunny's `CanvasSource` (API confirmed in EXPORT-001).
5. **Backpressure:** wait while `encoder.encodeQueueSize > 8` (or the mediabunny equivalent). Rendering is allowed to be slower than real time; the output timing stays exact.
6. **Finish:** flush encoder, finalize muxer, create Blob, hand to download or project storage. Report final duration, resolution, fps, codec, bytes.
7. **Cancel:** `AbortSignal` checked every frame; on cancel close the encoder, discard partial output, release the export canvas and resize preview back.
8. **Recovery:** a failed frame restarts the export from frame 0 (state is deterministic, so no resume state is stored). After two failures, offer PNG-sequence export and `MediaRecorder` fallback.

### 18.4 Presets

| Preset | Resolution | FPS | Codec | Target tier | Notes |
|---|---|---|---|---|---|
| Standard landscape | 1920×1080 | 30 | H.264 MP4 (VP9 WebM fallback) | First production release | Default |
| Smooth | 1920×1080 | 60 | H.264 | First production release | Twice the frames |
| Cinema | 1920×1080 | 24 | H.264 | First production release | — |
| QHD | 2560×1440 | 30/60 | H.264 (if supported) else VP9 | First production release | Check WebGL max texture/renderbuffer limits |
| 4K | 3840×2160 | 30/60 | HEVC/AV1/H.264 depending on browser | Future | Prefer server worker; memory and encoder limits |
| Portrait (future) | 1080×1920 | 30 | H.264 | Future | For short lessons |

Duration limits: in-memory MP4 output keeps encoded chunks in memory. Default warning above 5 minutes at 1080p; streaming targets (`FileSystemWritableFileStream` via mediabunny stream target) are a later enhancement.

### 18.5 Client vs server rendering

| Criterion | Client (browser) | Server / headless |
|---|---|---|
| Determinism with preview | Exact: same session, same pipeline | Same code path if headless Chromium runs the same app; different GPU/driver from the user's preview -> tolerance only |
| Cost | User's machine | GPU/CPU workers, queue, storage |
| Speed | Hardware encoder usually fast; slow machines take longer | Parallel, predictable |
| Large exports (4K, long) | Memory limited | Better |
| Fonts | Bundled, verified | Same bundled files |
| Setup | None | Chromium + ffmpeg + orchestration |

Recommendation: **client export first** (Phase 10, M8). Add a server worker after M8 only if users need long or 4K exports. The server worker runs the studio in an export-only route in headless Chromium and captures frames to ffmpeg; it must use pinned Chromium and the same `static/fonts` checksums.

### 18.6 Export tests (acceptance)

- A 3-second scene with Persian 3D text, Persian overlay title with English term, inline math, a moving vector and a reveal animation exports to MP4 (or WebM on a fallback browser).
- Decode with ffmpeg: duration = frames / fps within one frame; resolution and codec correct.
- Compare decoded frames at t = 0.5, 1.0, 2.0 with preview captures at the same t: mean absolute pixel difference under a fixed threshold (fonts and layout must match; anti-aliasing may differ).
- Shaping assertions on decoded frames are covered by the same frame comparison; the visual golden for the Persian scene is also stored from the export.
- Cancel at 40%: no output blob, preview restored, encoder closed.
- Missing glyph or missing font at preflight: export blocked with a clear localized error.

## 19. Performance and Scalability

### 19.1 Targets (measurable)

| Metric | Target | How measured |
|---|---|---|
| Preview frame rate | 60 fps at 1080p for a 500-item scene on a mid-range laptop GPU | Perf harness scene, frame time log |
| `evaluate(t)` | ≤ 2 ms for 1000 nodes, 200 tracks, no simulation | Benchmark script in Node (pure core) |
| Text layout | ≤ 1 ms cached lookup; ≤ 10 ms uncached for a 3-line Persian paragraph | Benchmark |
| Shape/layout cache hit | > 95% during playback | Runtime counters |
| Patch apply | ≤ 5 ms for one patch on 500 nodes | Benchmark |
| Compile | ≤ 150 ms for 500 nodes | Benchmark |
| Memory | < 300 MB GPU buffers for typical scenes; LRU caps enforced | Dev stats panel |
| Export | 1080p30 export of a 10 s scene faster than real time on a machine with hardware H.264 | Export timing report |
| Bidi/shaping unit suite | < 2 s | CI |

### 19.2 Early optimizations (build them with the feature)

| Optimization | Why early | Where |
|---|---|---|
| Geometry cache by hash + refcounted disposal | Without it, every patch rebuilds buffers and leaks GPU memory | `core/geometry/cache.ts`, binder |
| Material cache | Same material spec reused across many nodes | binder |
| Text layout cache in em units + prefix cache | Shaping is the most expensive per-frame work | `core/text/cache.ts` |
| Binder diff by stable ID (no rebuild per frame) | Frame time and export speed | RENDER-001 |
| Instancing for `core.repeat` and `instances` | One draw call instead of hundreds | binder |
| Zero allocation in `evaluate` steady state (scratch vectors/matrices reused) | GC pauses during playback | `core/util/scratch.ts` |
| Lazy module loading (HarfBuzz WASM, math backend) | Startup time | loaders |
| LRU caps + budget diagnostics | Predictable memory | caches, validation |
| Pixel ratio cap 2 for preview | 4K screens otherwise render 3× pixels | `<SceneView>` |

### 19.3 Later optimizations (only with measurements)

| Optimization | Trigger | Notes |
|---|---|---|
| MSDF/SDF glyph atlas for 3D text | Text mesh vertex count or update time becomes a measured bottleneck (hundreds of dynamic labels) | Must consume shaped glyph list (Section 11.8) |
| Web Workers for geometry/simulation | Evaluate time above budget on heavy scenes | Keep determinism; workers return buffers |
| Level of detail for dense parametric surfaces | > 500k triangles scenes | Deterministic LOD table |
| Texture/buffer streaming for assets | Large models with textures | `static/models/` |
| OffscreenCanvas in export worker | Export blocks UI for long videos | Same renderer code in worker |
| WebGPU renderer | Measured WebGL bottleneck + text library support | Not planned |

### 19.4 Anti-patterns to reject in review

- Creating Three.js objects inside `evaluate` or in render loops.
- Per-frame `JSON.parse`/`stringify` of documents or frame states.
- Re-shaping text every frame without cache lookup.
- Unbounded arrays from AI documents (budgets in validation).
- Rebuilding geometry for edits that did not change geometry (hash must stay equal).
- Export using preview-size canvas upscaled (blurry text).

---

## 20. Monorepo Structure

### 20.1 Recommendation: modular monolith now, workspace later

edu-studio starts as one SvelteKit package with strict internal boundaries. Splitting into many packages before the contracts settle would add workspace resolution, cross-package builds and versioning work for no current benefit, and would slow down AI agents. The folder layout maps 1:1 to future packages, so extraction is mechanical.

Current structure: see Section 5.4 (`src/lib/core`, `src/lib/modules`, `src/lib/render`, `src/lib/ai`, `src/lib/ui`).

### 20.2 Extraction criteria (when to move to a Bun workspace)

Extract when at least one of these is true:

1. An external module author must depend on the SDK without depending on the app.
2. A headless export worker, CLI, or test runner must use pure core code outside SvelteKit.
3. CI time or agent confusion is dominated by unrelated files in one package.

### 20.3 Target workspace (after extraction)

```
apps/
  studio/                  SvelteKit app (routes, UI, player, studio panels)
packages/
  sdk/                     Module SDK + IR contracts + diagnostics codes (the only public API)
  core/                    IR schema, expression, geometry, text, math layout,
                           animation, simulation, validation, runtime, i18n
  renderer-threlte/        Threlte binder, overlay, SceneView.svelte, picking
  exporter/                Frame stepping, WebCodecs/mediabunny, MediaRecorder fallback
  ai/                      Tool server, tool schemas, prompts, provider adapter, evals
  modules-core/            core node types, primitives, presentations
  modules-math/            math module
  modules-physics/         physics module
  modules-cs/ modules-chemistry/ modules-biology/ modules-engineering/
  testkit/                 Fixtures, golden helpers, mock provider, perf scenes
docs/
  architecture/  decisions/  roadmap/  modules/  development/
```

Mapping:

| Current folder | Future package |
|---|---|
| `src/lib/core/ir`, `core/module`, `core/i18n` contracts | `packages/sdk` (public) |
| `src/lib/core/**` | `packages/core` |
| `src/lib/modules/core` | `packages/modules-core` |
| `src/lib/modules/math` | `packages/modules-math` |
| `src/lib/modules/physics` | `packages/modules-physics` |
| `src/lib/modules/sample` | `packages/modules-sample` |
| `src/lib/render/**` | `packages/renderer-threlte` + `packages/exporter` |
| `src/lib/ai/**` | `packages/ai` |
| `src/routes/**`, `src/lib/ui/**` | `apps/studio` |

Rules for the workspace phase:

- Dependency direction stays the same as Section 2.1. `sdk` and `core` have no Svelte/Three dependencies.
- Modules depend only on `sdk` and `core`. `ai` and `renderer-threlte` never import module internals; they use the registry.
- Versions stay in lockstep (one repo version) until third-party modules exist; then `sdk` follows semver strictly.
- Avoid one-package-per-folder fragmentation. Extract groups only when a consumer needs the boundary.

## 21. Testing Strategy

### 21.1 Tools and layout

| Tool | Use |
|---|---|
| Vitest | Unit and integration tests (pure core, registry, tools with mock provider) |
| Vitest browser mode + Playwright provider | Component/renderer tests that need WebGL/Canvas |
| Playwright (Chromium pinned, SwiftShader for goldens) | E2E, visual regression, export checks |
| Node scripts | Benchmarks, semantic checks (no `Math.random`/`Date.now` in core), boundary checks |
| ffmpeg CLI | Independent decode of exported videos in export tests (optional; skipped when ffmpeg/ffprobe are not on PATH) |
| `svelte-check` + `bun run check` | Types and Svelte diagnostics (existing scripts) |
| `svelte-autofixer` | Required after `.svelte` edits (project rule) |

```
tests/
  contracts/      boundaries.test.ts, schema-golden.test.ts, diagnostic-catalog.test.ts
  unit/           mirrors core/ (expr, geometry, text, animation, simulation, i18n)
  fixtures/       documents, golden frames, shaping snapshots, .eduscene.json files
  integration/    runtime, renderer, tools, export, i18n
  visual/         Playwright specs + golden images
  perf/           scene generators + benchmark thresholds
```

### 21.2 Test layers

| Layer | What it checks | Examples | Runs |
|---|---|---|---|
| **Unit** | Pure logic, deterministic output | Expression parser precedence/limits; vec/color interpolation; easing curves; bidi runs and mirroring; shaping glyph counts/order for fixtures; line breaking and alignment; cluster maps; geometry buffers (counts, bounds, winding, hash stability); validation codes and messages; patch atomicity/rollback/cascade; semver matcher; registry conflicts; parameter formatting en/fa | Vitest, fast |
| **Contract** | Frozen interfaces and schemas | Generated JSON Schema equals committed golden; every diagnostic has en/fa messages; capability descriptor shape; every registered capability has title+summary+docs; no `three`/`svelte` imports in core | Vitest |
| **Integration** | Components working together | `compile → evaluate → binder.apply` under headless Chromium; text layout → canvas pixels vs glyph mesh bounds; runtime with two revisions; restore from JSON → same frames; module examples compile and render smoke frames; AI tools with `MockProvider` recorded streams | Vitest browser + Playwright |
| **Visual regression** | Pixels | Golden frames for curated scenes (EN and FA, 2D overlay and 3D text, math, animation at fixed t). Pixel diff: fail when more than 0.5% of pixels differ by more than 8/255 (tunable per scene) | Playwright, pinned Chromium + SwiftShader |
| **Determinism** | Same input → same output | `evaluate(t)` twice; t1/t2 order independence; seek vs step; round-trip; replay after cache clear; export frame vs preview frame at same t | Vitest + Playwright |
| **Performance** | Budgets from Section 19 | `evaluate` ≤ 2 ms on perf doc; frame time target on CI hardware recorded, not enforced strictly; export timing report | Bench scripts, non-blocking trend |
| **AI behavior** | Tool usage and validity | Fixture prompts → asserted tool sequence → valid patch → validation passes → expected types/locales → preview rendered. No prose snapshots | Vitest + MockProvider; live eval manual |
| **Manual** | Typography quality | A Persian reader reviews the golden gallery (screenshots and exported frames) each milestone | Human review |

### 21.3 Persian and i18n acceptance tests (must run in CI)

The fixtures from Section 12.5 are implemented as tests in `tests/unit/text/` and `tests/visual/persian.spec.ts`:

1. Shaping snapshots: glyph count, cluster order and visual run order for the six spike samples (already measured in `docs/spike-0/README.md`; the counts become assertions).
2. Bidi order: mixed Persian-English sentence and digits produce the same visual runs as the spike report.
3. Wrapping and alignment: the 3-line paragraph produces the expected line count, line ranges and right alignment; ZWNJ never breaks a line.
4. Missing glyph: an unsupported character fails compile with `TEXT_GLYPH_MISSING` and a localized message.
5. Math in RTL: inline `E = mc²` stays LTR in visual order; fraction equation keeps structure inside an RTL paragraph (HTML UI via KaTeX and scene via `MathLayout`).
6. 3D Persian text: mesh text matches overlay text order and cluster mapping; golden screenshot.
7. Animated Persian: reveal by word and grapheme keeps joining at every frame (check frames 0..N via layout snapshots and screenshots of 3 keys frames).
8. Export with Persian: decoded frame matches preview frame within threshold; RTL title on the correct side.
9. Switching `contentLocale` en ↔ fa on localized text re-renders without missing glyphs or font boxes; switching UI locale keeps scene unchanged.
10. Font failure: simulate font fetch failure → UI shows localized error; export preflight blocks.

### 21.4 Visual golden policy

- Goldens are generated only in one pinned environment (Chromium version + SwiftShader flags recorded in `docs/development/environment.md`).
- Every `.svelte` or renderer change that alters pixels requires intentional golden updates with a short note in the PR/commit.
- Golden scenes live as `.eduscene.json` files under `tests/fixtures/scenes/`, so they double as IR round-trip fixtures.
- Text goldens include a side-by-side overlay mode in the test report for human review.

### 21.5 Definition of "tested" for a task

A task is done only when: its unit tests exist for new pure logic; at least one integration or visual test covers the user-visible behavior; determinism tests exist if it touches evaluate/render/export; `bun run check` and the relevant tests pass; Persian fixtures pass if it touches text, layout, math, rendering or export.

---

## 22. Implementation Roadmap

### 22.1 Phase ordering and rationale

The phase order changes the suggested one in three ways:

1. **AI vertical slice moves earlier (Phase 3)**. The runtime, patches and preview are the contracts the AI depends on. Proving the loop with core primitives right after M1 finds contract errors before geometry, animation and math are built.
2. **Math layout comes before the math module (Phase 6 before 7)**. Math node types (equations, matrices, axes labels) need a working `MathLayout`. Building vectors and graphs first would bake in text-only math that has to be replaced.
3. **A video export pre-spike runs in Phase 3, full export in Phase 10**. The MVP promises "export eventually". A two-day spike with WebCodecs + mediabunny early de-risks the plan without blocking the engine.

Phases are sequential for dependencies, but Phase 5 (animation) and Phase 4 (geometry) can overlap with different agents once Phase 2 contracts freeze. Phase 6 (text/presentation) and Phase 4/5 touch different files. The integration agent keeps the order.

```mermaid
flowchart LR
  P0["P0 spike (done)"] --> P1["P1 contracts + text core + slice"]
  P1 --> P2["P2 runtime + persistence"]
  P2 --> P3["P3 AI vertical slice + export pre-spike"]
  P2 --> P4["P4 geometry engine"]
  P2 --> P5["P5 animation engine"]
  P3 --> P7["P7 math module + MVP"]
  P4 --> P7
  P5 --> P7
  P6["P6 presentation + math layout + reveal"] --> P7
  P5 --> P6
  P7 --> P8["P8 SDK hardening"]
  P7 --> P9["P9 interactions + simulation"]
  P7 --> P10["P10 video export"]
  P8 --> P11["P11 physics"]
  P9 --> P11
  P10 --> P11
  P11 --> P12["P12 CS, chemistry, biology, engineering"]
  P8 --> P12
  P10 --> P13["P13 studio + ecosystem"]
  P12 --> P13
```

### 22.2 Phase table

| Phase | Milestone(s) | Goal | Exit criteria (demonstrable) | Riskiest part |
|---|---|---|---|---|
| **P0** | — | Persian text spike (done) | Decision record with screenshots and chosen tools (`docs/spike-0/README.md`) | — |
| **P1** (done 2026-12-25) | M1 part | Contracts, text core, thin renderer slice | A hand-written `.eduscene.json` with group, sphere, arrow and text renders in Threlte + overlay in English and Persian; shaping/layout unit tests green; boundary test green | Binder + moving spike text code into a reusable service |
| **P2** (done 2026-12-25; review fixes and P2 gap fixes committed 2026-12-26) | M1 | Scene runtime and persistence | Patch ops work (atomic, revisions); compile/evaluate; save/load round trip; transforms and hierarchy; full text wrap/align; `bun run check` and tests green | Circular references, default handling, cache invalidation |
| **P3** (done 2026-12-26; real-provider run passed with `comp/deepseek-v4-flash`; re-run with `bun run test:live`, see `docs/development/ai-live-run.md`) | M6 (part) | AI vertical slice v0 + export pre-spike | With a real provider, the app builds a scene (sphere, arrow vector, label, one animation) in EN or FA through tools, previews it, repairs one injected error; mock eval suite green; 2-day WebCodecs+mediabunny spike recorded | Provider tool-calling reliability; preview latency |
| **P4** (done 2026-12-26: GEOM-001..007, RENDER-007) | M2 | Geometry composition engine | Curves, extrusion (earcut) rendered, instancing, `core.repeat`, caching/disposal, budgets; text mesh moved to neutral extrusion; golden geometry tests | Neutral extrusion correctness vs Three.js results |
| **P5** (done 2026-12-27: ANIM-003..007, PERF-002) | M3 | Animation engine | Tracks, keys, groups, easing, camera focus, conflicts; `evaluate(t)` deterministic tests pass; timeline scrub UI shows correct frames | Conflict semantics, camera framing bounds |
| **P6** | M11 (core) | Presentation, math layout, text reveal | Labels, captions, callouts, measurements, legends work EN/FA; MATH-001 decision recorded and applied; equations render in overlay and 3D; reveal keeps Persian joining; Persian golden gallery reviewed | Math backend choice and SVG/path conversion |
| **P7** (done 2026-12-28: MATH-003..008, five examples, five math AI eval fixtures, 591 unit tests) | M4, MVP | Math module v0 | Vector projection demo produced by AI in EN and FA: axes, vectors, projection, labels, animations; graphs, tangent, integral, matrix, linear transform examples pass; module examples CI green | Evaluator nodes (graphs, transforms) and parameterizations |
| **P8** (done 2026-12-29: SDK-002..005, `sample` module, capability and example gates, 630 unit tests with P9) | M5 | Module SDK hardening | A second module (a small internal `sample` module) registers without touching core; dependency/conflict errors tested; docs generated; capability catalog complete; example CI gates | Deciding what is public API |
| **P9** (done 2026-12-29: INTERACT-001..005, controls panel, picking/drag, hover highlight, simulation reset, parameter-driven simulation, `core.oscillator`, interactive demo example with EN/FA goldens, 630 unit tests, 12 visual tests) | M7 | Interactions and simulation | Sliders, toggles, drag, buttons drive a demo; fixed-step simulation with checkpoints passes determinism tests; live vs evaluated states match at same t (basic stepping and checkpoints landed in P7 with MATH-008; P9 adds interactions, more simulation types and resets) | Live/evaluate equivalence, checkpoint invalidation |
| **P10** | M8 | Video export | 1080p MP4 (or WebM fallback) with Persian text, math and animation matches preview frames within threshold; progress and cancel; presets 24/30/60 fps | Codec support, frame capture at exact size |
| **P11** | M9 | Physics module | Kinematics, forces, waves, optics, fields examples; one simulated system (spring or pendulum); rigid bodies only if PHYS-001 passes | Determinism of third-party physics |
| **P12** | Domain milestones | CS → Chemistry → Biology → Engineering | Each module: capability catalog, docs, examples, visual tests, AI can generate a lesson in EN and FA | Domain data/assets and scope creep |
| **P13** | M10, M11 | Studio and ecosystem | Scene explorer, inspector, timeline editor, spec editor, debug console, module browser, project save/load, export UI; SDK package extraction; third-party module guide | UI scope; avoid editor before engine features settle |

### 22.3 Continuous tracks

- **English/Persian (M11):** not one phase. Every phase that touches text, layout, math, rendering, AI or export includes the Persian fixtures and goldens. M11 closes after P13 (whole app and exports).
- **Determinism:** every engine phase adds determinism tests to its module; a single determinism suite runs in CI.
- **Performance:** benchmark scenes exist from P4; thresholds reviewed at P7, P10, P13.
- **Docs:** each phase updates this blueprint's status and adds ADRs for decisions it makes.

### 22.4 What not to build early

- No physics engine before P10 (export) is done, unless the team is larger.
- No Studio panels beyond a debug tree/timeline before P8. The engine and AI loop are the risk.
- No multi-user cloud, accounts, database, or sharing in MVP. Local save (file/IndexedDB) is enough.
- No third-party marketplace, auth, or payments.
- No MSDF atlas, 4K, audio, or 3D booleans before measured need.

## 23. MVP Definition

The MVP is deliberately small. Its purpose is to prove the **whole real architecture** (IR, validation, patches, text pipeline, Threlte renderer, deterministic animation, AI tool loop, English and Persian) on one lesson. It does not try to prove the breadth of the math or physics modules.

### 23.1 MVP-0 - thin vertical slice (inside Phase 3)

Scope: one hand-authored-then-AI-generated scene.

| Element | Requirement |
|---|---|
| Objects | One sphere (`primitive.sphere`), one vector (initially `primitive.arrow`, later `math.vector`), one text label in English and Persian |
| Animation | One simple animation (sphere or vector `create`/`draw`/move) |
| AI | The model discovers capabilities, describes primitives, applies one patch, validates, renders one preview |
| Renderer | Real Threlte canvas + real overlay canvas through the real binder |
| Persistence | Save the document JSON and reload it with identical frames |

Exit: this scene is generated through tools in both `en` and `fa`, renders correctly, and can be saved and reloaded. No export, no math module, no interactions.

### 23.2 MVP-1 - vector projection (target for M4)

User story: a teacher asks for a visualization of the projection of vector **a** onto vector **b**. The AI builds the scene in the requested content language. The user plays, scrubs, edits a label, and saves it.

| Step from the prompt's MVP list | Must be real in MVP | Notes |
|---|---|---|
| 1. AI discovers math capabilities | Real | `discover_capabilities` over the registry, filtered by module `math` |
| 2. AI creates a declarative scene specification | Real | Only through `apply_patch`; validated against Zod |
| 3. Specification is validated | Real | Schema, references, semantics, budgets, font/glyph preflight |
| 4. IR is generated | Real | Document → compile → FrameState |
| 5. Threlte renders the scene | Real | Real binder, real overlay; no mock renderer |
| 6. AI adds animations | Real | Core tracks (`draw`, `create`, `keys`); deterministic |
| 7. Animation plays | Real | Player with play, pause, scrub |
| 8. User previews | Real | Same canvas as renderer output |
| 9. Scene saves and reloads | Real | JSON file download/upload (and IndexedDB optional); identical frames after reload |
| 10. Scene exports as video | **Later (M8)** | Not required for MVP; pre-spike done in Phase 3 |

Scene content (see Section 15.5): axes, vectors a and b, projection bound by expression, drop line and right-angle mark, localized labels, caption, 4-animation timeline. English version and Persian version must both work; one scene can also hold both in `localized` fields.

### 23.3 Real vs mocked in MVP

| Part | Status in MVP |
|---|---|
| Scene IR, schema, patch engine, revisions | Real |
| Runtime compile/evaluate, geometry, text pipeline, Persian shaping | Real |
| Threlte binder, overlay, camera | Real |
| Core primitives and math module v0 (axes, vector, projection, labels) | Real |
| Animation tracks and timeline player | Real (core kinds only) |
| AI tool server + one real provider + prompt files | Real |
| AI provider in CI tests | Mocked with recorded tool-call streams (`MockProvider`) |
| Save/load | Real local JSON; projects/accounts not present |
| Export | Not in MVP (Phase 10) |
| Physics, CS, chemistry, biology, engineering | Not in MVP |
| Simulation, interactions | Not in MVP (Phase 9) |
| Studio panels | Minimal debug sidebar only (scene tree, play/scrub, diagnostics) |
| Auth, cloud, sharing, database | Not present |

### 23.4 MVP acceptance (demonstrable)

1. Fresh app: user enters `«تصویر بردار a روی b را نشان بده»` with content language Persian. Within the turn budget, the AI produces a valid scene. Overlay title and labels are Persian and shaped correctly. Math symbols and the vector labels keep LTR math layout.
2. Same with an English prompt; labels switch to English.
3. Timeline plays; scrubbing to any time gives the same frame as reaching it by playback.
4. Reloading the saved `.eduscene.json` gives identical frames at t = 0, 1, 2 (tolerance test).
5. Every diagnostic the AI triggers is localized in the UI (en/fa catalog) and readable by the model (code + hint).
6. A second, unrelated capability request (for example a sphere with a label) still works; the system is not hard-wired to one demo.

---

## 24. Milestones and Acceptance Criteria

Milestones are defined by **demonstrable functionality**, not by merged code. Each milestone is "done" only when its acceptance scenario works in the running app (or CLI, for engine-only milestones) and its tests pass in CI.

| Milestone | Title | Phase(s) | Prerequisites |
|---|---|---|---|
| M1 | Scene graph renders through Threlte | P1, P2 | P0 |
| M2 | Complex geometry can be composed | P4 | M1 |
| M3 | Deterministic animation timeline works | P5 | M1 |
| M4 | Mathematics visualizations work (done 2026-12-28) | P6, P7 | M2, M3, P3 |
| M5 | Domain modules register independently (done 2026-12-29) | P8 | M4 |
| M6 | AI generates scenes through structured tools (complete 2026-12-28 with P7 math eval fixtures) | P3 (v0), P7 (complete) | M1 |
| M7 | Interactive demonstrations work (done 2026-12-29) | P9 | M3, M6 |
| M8 | Video export works | P10 | M3, M7 |
| M9 | Physics module works | P11 | M2, M3, M7, M8 |
| M10 | Studio editor is functional | P13 | M7, M8 |
| M11 | English and Persian text rendering works throughout the app and exported videos | Continuous; closes at P13 | M4, M8, M10 |

### M1 - Scene graph renders through Threlte

- **Objective:** a validated document compiles and renders in real Threlte with correct transforms and text.
- **Deliverables:** IR schema + diagnostics; patch engine; compile/evaluate; Threlte binder + overlay; text core (bidi, HarfBuzz, wrap, align); core nodes; save/load.
- **Acceptance:** a document with nested groups, sphere, arrow, and localized text renders in `en` and `fa`; moving a parent transform moves children; patching a node updates the next frame without rebuild leaks; save → load → same frames; Persian paragraph wraps and right-aligns.
- **Tests:** unit (IR, expr, text, transforms), integration (runtime ↔ binder in headless Chromium), visual golden for EN/FA scene, determinism of `evaluate(t)`.
- **Risks:** binder disposal bugs; cache invalidation.
- **Definition of done:** demo runs, goldens approved, `bun run check` and tests green, boundary test green.

### M2 - Complex geometry can be composed

- **Objective:** geometry is built from primitives + composition, inside a renderer-independent engine.
- **Deliverables:** neutral `GeometryData` builders; curves with arc-length; earcut extrusion; instancing; `core.repeat`; geometry cache/disposal; budgets; neutral text mesh (ADR-003 migration).
- **Acceptance:** a composed scene (extruded polygon, swept path or helix tube, instanced grid, draw animation on a curve) renders correctly; geometry hashes are stable; repeated patches do not grow GPU resources; example from Section 7.3 (spring, gear, histogram) works with existing ops.
- **Tests:** buffer-level unit tests (bounds, triangle counts, winding, hash); visual goldens; disposal test (refcounts return to zero); budget error tests.
- **Risks:** extrusion correctness, curve flattening tolerance.
- **Definition of done:** the composed scene golden is approved; 3D text uses the neutral path only.

### M3 - Deterministic animation timeline works

- **Objective:** `evaluate(t)` is a pure function and the timeline is editable data.
- **Deliverables:** track kinds `keys`, `set`, `create`, `destroy`, `draw`, `highlight`, `camera.focus`; groups; easing; conflict validation; player hooks (play, pause, seek, speed, loop/reverse as document data); timeline debug panel.
- **Acceptance:** any timestamp reproduces the same frame; seek equals playback; overlapping conflicting tracks are warned and resolved deterministically; camera focus frames a target group; draw reveals a curve at constant arc-length speed.
- **Tests:** determinism suite (repeat, order, round-trip), conflict unit tests, integration seek-vs-play, golden frames at 3 timestamps.
- **Risks:** floating-point drift in seek comparison (use tolerance); bounds for camera focus.
- **Definition of done:** the acceptance scenario passes in the app; determinism tests in CI.

### M4 - Mathematics visualizations work

- **Objective:** the math module produces real lessons; the vector projection MVP works end to end.
- **Deliverables:** `MathLayout` + chosen backend; math module v0 (axes, vectors, projection, function graph, tangent, integral region, matrix, linear transform, equations); presentation nodes; reveal animation; vector projection generated by AI in EN and FA.
- **Acceptance:** the six MVP acceptance items (Section 23.4) pass; a function graph with tangent and an integral region demo animate with parameters; equations render in overlay and 3D; Persian explanatory text with inline math is correct.
- **Tests:** math layout unit tests; math module evaluator tests; visual goldens (EN/FA); AI eval fixtures for projection prompt in both languages.
- **Risks:** math backend coverage and part animation (MATH-001); evaluator performance.
- **Definition of done:** MVP demo recorded in both languages; docs for every math type; goldens approved.

### M5 - Domain modules register independently

- **Objective:** the SDK is real: a module can be added without touching core.
- **Deliverables:** `ModuleRegistry` with dependency resolution and conflict detection; capability descriptor + `describe`; docs generation; example CI gate; a second internal module (`sample`) proving the contract; module author guide.
- **Acceptance:** registering `sample` (with a node type, expression function, example) adds it to the AI catalog and renders its example with zero changes under `core/`; removing a dependency produces a clear `MODULE_MISSING`; duplicate IDs fail with both module names.
- **Tests:** registry unit tests (range, cycle, conflict, unregister), example compile/render CI, capability completeness test.
- **Risks:** accidentally making core APIs public too early.
- **Definition of done:** second module demo works; SDK contracts documented in `docs/modules/`.

### M6 - AI generates scenes through structured tools

- **Objective:** the model creates and repairs scenes reliably within budgets.
- **Deliverables:** 8 tools; tool schemas; prompt files; server proxy; mock and real provider; repair loop; eval suite; capability index within token budget; preview images.
- **Acceptance:** for a fixed set of 10 prompts (EN and FA, mixed domains available at that phase), the model produces valid scenes within the tool budget; injected validation errors are repaired; no arbitrary code or HTML path exists.
- **Tests:** mock-provider evals in CI; manual live runs with model version recorded; schema golden; token-budget test.
- **Risks:** provider behavior changes; repair loops.
- **Definition of done:** eval suite green, manual run log attached, loop budget evidenced.

### M7 - Interactive demonstrations work

- **Objective:** users change parameters and see deterministic results.
- **Deliverables:** parameters + controls (DOM, accessible, localized); drag picking; actions; bindings; simulation engine with checkpoints and budgets; one built-in simulation type; demo (for example a parameterized function or a particle/oscillator system) generated by AI.
- **Acceptance:** slider changes update the scene while paused and playing; simulation output at a given `(t, params)` equals the reference `evaluate` within tolerance; reset/seek returns to the same state; controls are fully usable by keyboard; Persian controls are RTL.
- **Tests:** simulation determinism tests (checkpoint vs replay vs `atTime`), interaction integration test in Playwright, AI fixture with parameters.
- **Risks:** live/seek divergence, control accessibility.
- **Definition of done:** interactive demo recorded in EN and FA; no divergence in tests.

### M8 - Video export works

- **Objective:** deterministic, correct video files from scenes.
- **Deliverables:** frame-stepping exporter; WebCodecs + mediabunny; MediaRecorder fallback; presets; progress/cancel; preflight (fonts, glyphs, codec); PNG-sequence last resort.
- **Acceptance:** Section 18.6 tests pass; exported Persian scene matches preview frames; exact duration and fps; cancel leaves no file; missing glyph blocks export with a localized message.
- **Tests:** export integration + frame comparison; ffmpeg decode; cancel test; fallback test.
- **Risks:** browser codec differences; memory for long videos.
- **Definition of done:** 1080p30 and 1080p60 files produced and reviewed; tests in CI (Chromium).

### M9 - Physics module works

- **Objective:** physics concepts are represented without core changes.
- **Deliverables:** physics module: kinematics, forces, waves, optics, electric/magnetic fields (evaluator-based), spring/pendulum simulation, rigid bodies only if PHYS-001 passes; examples and docs.
- **Acceptance:** an AI-generated physics lesson (for example a pendulum with energy labels, or wave parameters) runs in EN and FA; simulated motion is deterministic within a browser; no core patches needed.
- **Tests:** simulation determinism, example CI, visual goldens, AI eval fixture.
- **Risks:** Rapier determinism/size; scope.
- **Definition of done:** module catalog complete, physics examples gated in CI.

### M10 - Studio editor is functional

- **Objective:** a human can edit AI-created scenes directly.
- **Deliverables:** scene explorer, property inspector (schema-driven forms from node schemas, localized labels), timeline editor (tracks, keys, duration), scene spec editor (JSON with schema diagnostics), debug console (diagnostics, frame stats, `evaluate_at` view), module browser, project save/load (files + IndexedDB), export dialog.
- **Acceptance:** a user edits a generated scene without AI: changes color/position/text, retimes an animation, adds a label, fixes a validation error from the editor, saves, reloads and exports; undo/redo for edits (patch-based).
- **Tests:** Playwright editor flows; inspector generated from schema test; undo/redo patch tests.
- **Risks:** editor scope; schema-driven forms need good schemas.
- **Definition of done:** editor acceptance flow recorded; no engine changes needed for edits.

### M11 - English and Persian work throughout the app and exported videos

- **Objective:** the mandatory bilingual requirement is complete and verified.
- **Deliverables:** UI catalogs complete (`en`, `fa`) with parity; runtime switch; RTL layouts via logical CSS; localized diagnostics; content language vs UI language matrix tested; Persian scene gallery; Persian export test; font failure handling.
- **Acceptance:** all acceptance criteria in `PLAN.md` section 7 and Section 12.5 fixtures pass; a native Persian reviewer signs off the gallery and an exported video; no hard-coded UI strings.
- **Tests:** catalog parity, i18n integration (switch language), Persian shaping/visual goldens, export-with-Persian frame comparison, missing font test.
- **Risks:** late UI strings; hidden physical CSS left/right.
- **Definition of done:** sign-off recorded in `docs/roadmap/` with the reviewed gallery links; M11 closes.

## 25. Detailed Task Backlog

Every task below has a unique ID, a phase, dependencies and a size (S ≤ 0.5 day, M ≤ 2 days, L ≤ 5 days). Detailed implementation cards follow for the critical-path tasks. A task is implementable without architectural invention: the card references the contract sections.

### 25.1 Epics

| Epic | Scope | Tasks | Phase span |
|---|---|---|---|
| FOUND | Repo contracts, tooling, docs skeleton | 4 | P1 |
| IR | IR schema, validation, patches, serialization, compile | 7 | P1–P2 |
| EXPR | Expression language | 3 | P1–P2 |
| TEXT | Text pipeline, fonts, layout, rendering, reveal | 9 | P1–P6 |
| PERSIAN | Persian/bidi acceptance suite and gallery | 3 | P1–P6 |
| I18N | App internationalization | 4 | P1–P2 |
| RENDER | Threlte binder, overlay, camera, picking | 9 | P1–P9 |
| GEOM | Geometry and composition engine | 7 | P4 |
| ANIM | Timeline and animation evaluation | 8 | P2–P6 |
| MATH | Math layout and math module | 8 | P6–P9 |
| SDK | Module registry, discovery, examples, guides | 5 | P1, P8 |
| AI | AI gateway, tools, prompts, evals | 7 | P3, P8 |
| INTERACT | Parameters, controls, simulation | 5 | P9 |
| EXPORT | Video export | 6 | P3, P10 |
| PERF | Measurement and optimization | 3 | P4+ |
| TEST | Test infrastructure and static checks | 4 | P1+ |
| STUDIO | Studio UI and projects | 7 | P2, P13 |
| PHYS | Physics module | 4 | P11 |
| DOMAIN | CS, chemistry, biology, engineering | 5 | P12 |

### 25.2 Task summary tables

**FOUND / TEST**

| ID | Task | Depends on | Size | Phase |
|---|---|---|---|---|
| FOUND-001 | Boundary rules test and import check script | — | S | P1 |
| FOUND-002 | Add `zod`, `vitest`, `@playwright/test`; configure test projects | — | S | P1 |
| FOUND-003 | Docs skeleton (`docs/decisions`, `roadmap`, `modules`, `development`) + ADR template | — | S | P1 |
| FOUND-004 | Package scripts: `test`, `test:visual`, `bench`, `check` | FOUND-002 | S | P1 |
| TEST-001 | Vitest + Playwright config and CI pipeline (check, unit, visual) | FOUND-002 | M | P1 |
| TEST-002 | Golden scene harness + pixel diff tooling | TEST-001, RENDER-003 | M | P1–P2 |
| TEST-003 | Determinism test suite scaffolding (reused by ANIM/GEOM/SIM/EXPORT) | TEST-001, IR-006 | S | P2 |
| TEST-004 | Static checks: no `Math.random`/`Date.now` in core, no hard-coded UI strings, diagnostic message parity | FOUND-001 | S | P1 |

**IR / EXPR**

| ID | Task | Depends on | Size | Phase |
|---|---|---|---|---|
| IR-001 | IR v1 types, Zod schemas, JSON Schema export + golden | FOUND-002 | M | P1 |
| IR-002 | Diagnostic catalog + en/fa message keys | FOUND-002 | S | P1 |
| IR-003 | Validation pipeline (schema, refs, module caps) | IR-001, IR-002, SDK-001 | M | P1 |
| IR-004 | Patch engine: atomic ops, revisions, cascade, limits | IR-003 | M | P2 |
| IR-005 | Canonical serialization + migration framework | IR-001 | S | P2 |
| IR-006 | Compile pipeline: normalize, expand, flatten, budgets | IR-003, SDK-001, EXPR-003 | L | P2 |
| IR-007 | Capability descriptor generator | IR-001, SDK-001 | S | P1 |
| EXPR-001 | Lexer, parser, AST with positions | FOUND-002 | M | P1 |
| EXPR-002 | Evaluator, type checker, builtins, limits | EXPR-001 | M | P1 |
| EXPR-003 | `self`, `node[id]`, `$sim` refs, cycle detection | EXPR-002, IR-006 | M | P2 |

**TEXT / PERSIAN / I18N**

| ID | Task | Depends on | Size | Phase |
|---|---|---|---|---|
| TEXT-001 | Move spike shaping into `core/text`: itemize → bidi → shape → single-line layout + shaping fixtures | FOUND-003 | L | P1 |
| TEXT-002 | Font registry, browser loader (`FontFace` + bytes), preflight | TEXT-001 | M | P1 |
| TEXT-003 | Glyph coverage, missing-glyph diagnostics, `fa` normalization rules | TEXT-002 | M | P1 |
| TEXT-004 | Line breaking, wrap, alignment for LTR/RTL | TEXT-001 | L | P2 |
| TEXT-005 | Layout cache (em units) + LRU + prefix cache | TEXT-001 | S | P2 |
| TEXT-006 | Canvas glyph renderer from `TextLayoutData` (`Path2D` cache) | TEXT-001, RENDER-004 | M | P1 |
| TEXT-007 | 3D glyph mesh via `GeometryBackend` (adapter path first) | TEXT-001, GEOM-001 | M | P1 |
| TEXT-008 | Reveal: units, clusters, prefix re-shaping, cache | TEXT-004, ANIM-008 | L | P6 |
| TEXT-009 | Overflow and sample diagnostics | TEXT-004 | S | P2 |
| PERSIAN-001 | Shaping/bidi fixture suite in CI (10 fixtures, snapshot glyph counts/runs) | TEXT-001 | M | P1 |
| PERSIAN-002 | Bracket mirroring + mixed digit checks | PERSIAN-001 | S | P1 |
| PERSIAN-003 | Persian visual gallery (overlay, 3D, reveal, math, export) + reviewer sign-off | TEXT-006, TEXT-007, TEXT-008, EXPORT-003 | M | P6, P10 |
| I18N-001 | Locale registry, en/fa catalogs, `t()`, key parity test | FOUND-002 | M | P1 |
| I18N-002 | Root dir/lang, logical CSS, runtime language switch | I18N-001 | M | P2 |
| I18N-003 | `Intl` formatters, digits, scene number formatting | I18N-001 | S | P2 |
| I18N-004 | Diagnostic localization plumbing | I18N-001, IR-002 | S | P1 |

**RENDER**

| ID | Task | Depends on | Size | Phase |
|---|---|---|---|---|
| RENDER-001 | Binder v0: create/update mesh from `RenderItem`, geometry bridge, material cache | IR-006 | L | P1 |
| RENDER-002 | Binder full: diff by key, visibility/opacity, removal, refcount disposal | RENDER-001 | M | P2 |
| RENDER-003 | `SceneView.svelte`: `<Canvas autoRender={false}>`, render task, `renderAt`, debug hook | RENDER-001 | M | P1 |
| RENDER-004 | Overlay canvas: screen items, draw order, resize/dpr | TEXT-006 | M | P1 |
| RENDER-005 | Camera nodes, default camera, OrbitControls, single-active validation | RENDER-003 | M | P2 |
| RENDER-006 | Line rendering (`Line2`/dashed) and unlit/lit material mapping | RENDER-001 | M | P2 |
| RENDER-007 | `InstancedMesh` support + matrix updates | RENDER-002, GEOM-004 | M | P4 |
| RENDER-008 | Picking/raycast + semantic node mapping | RENDER-002 | M | P9 |
| RENDER-009 | World-anchored label projection onto overlay | RENDER-004, RENDER-005 | M | P6 |

**GEOM / ANIM**

| ID | Task | Depends on | Size | Phase |
|---|---|---|---|---|
| GEOM-001 | Neutral primitive builders + `GeometryData` + bounds + hash | IR-001 | L | P4 |
| GEOM-002 | Curve evaluator: flatten, arc-length LUT, function curves | GEOM-001, EXPR-002 | M | P4 |
| GEOM-003 | Neutral extrusion: flatten → earcut → caps + walls | GEOM-002, FOUND-002 | L | P4 |
| GEOM-004 | Instancing + `core.repeat` expansion | GEOM-001 | M | P4 |
| GEOM-005 | Merge/transform, geometry cache, disposal, budgets | GEOM-001 | M | P4 |
| GEOM-006 | Move 3D text to neutral extrusion, delete adapter shortcut | GEOM-003, TEXT-007 | M | P4 |
| GEOM-007 | Revolve, sweep, loft, tube, points, parametricSurface, parametric | GEOM-002 | L | P4 |
| ANIM-001 | Timeline compile: flatten groups, resolve paths, sort tracks | IR-006 | M | P2 |
| ANIM-002 | Key evaluation, interpolators (incl. OKLab, slerp), easing library | ANIM-001 | M | P5 |
| ANIM-003 | Conflict detection + deterministic resolution | ANIM-002 | S | P5 |
| ANIM-004 | `create`, `destroy`, `draw`, `highlight` operations | ANIM-002, GEOM-002 | M | P5 |
| ANIM-005 | `camera.focus` with bounds + padding | ANIM-002, RENDER-005 | M | P5 |
| ANIM-006 | `morph` with topology checks (basic) | ANIM-002, GEOM-003 | M | P5 |
| ANIM-007 | Playback controller: wall clock → scene time, speed, pause, seek, loop/reverse | TEST-003 | M | P5 |
| ANIM-008 | Reveal operation wiring (layout units → prefix reshape → placement) | TEXT-008 | M | P6 |

**MATH**

| ID | Task | Depends on | Size | Phase |
|---|---|---|---|---|
| MATH-001 | `MathLayout` IR + MATH-001 spike (own subset vs MathJax SVG), bidi isolate check | TEXT-001 | L | P6 |
| MATH-002 | Math engine: canvas draw, 3D mesh/texture, parts metadata | MATH-001, RENDER-004 | L | P6 |
| MATH-003 | Math module: axes, numberLine, vector, vectorSum, projection, rightAngle | SDK-001, MATH-001 | L | P7 |
| MATH-004 | Math module: functionGraph, tangent, integralRegion, riemannSum | MATH-003 | L | P7 |
| MATH-005 | Math module: matrix, linearTransform, det/matVec | MATH-003 | M | P7 |
| MATH-006 | Math module: parametric/polar curves, unitCircle, angleArc | MATH-004 | M | P7 |
| MATH-007 | Math examples + vector projection document (en/fa) + AI eval fixtures | MATH-003, AI-006 | M | P7 |
| MATH-008 | `math.ode` simulation + slopeField | MATH-004, INTERACT-004 | M | P7 (pulled forward from P9) |

MATH-003..008 are done and tested (section 15.4a, `docs/roadmap/status.md`). MATH-008 does not depend on INTERACT-004 yet because the simulation pulls parameters from the document.

**SDK / AI**

| ID | Task | Depends on | Size | Phase |
|---|---|---|---|---|
| SDK-001 | Registry: register, resolve, semver subset, deps, conflicts (skeleton P1) | IR-001 | M | P1 |
| SDK-002 | Capability descriptor, `describe`, docs completeness test | SDK-001 | M | P8 |
| SDK-003 | Example compile + smoke render CI gate | SDK-001, RENDER-003 | M | P8 |
| SDK-004 | `sample` module proving the SDK | SDK-002 | M | P8 |
| SDK-005 | Module author guide + boundaries + troubleshooting | SDK-004 | S | P8 |
| AI-001 | `AiProvider`, `/api/ai/chat` proxy, `MockProvider` | FOUND-002 | M | P3 |
| AI-002 | Tool schemas + `discover_capabilities`, `describe`, `read_scene`, `validate_scene`, `evaluate_at` | AI-001, IR-003 | L | P3 |
| AI-003 | `apply_patch` tool + model-facing diagnostics | AI-002, IR-004 | M | P3 |
| AI-004 | `render_preview` tool (downscaled image + issues) | AI-002, RENDER-003 | M | P3 |
| AI-005 | System/tools prompts + repair loop + turn budget | AI-003, AI-004 | M | P3 |
| AI-006 | Eval fixtures (en/fa) + assertions + schema golden | AI-005 | M | P3 |
| AI-007 | `search_examples`, capability index token budget, describe cache | AI-002, SDK-003 | M | P3/P8 |

**INTERACT / EXPORT / PERF**

| ID | Task | Depends on | Size | Phase |
|---|---|---|---|---|
| INTERACT-001 | Parameters, overrides, `$expr` bindings in props, evaluation integration | IR-006, EXPR-002 | M | P9 |
| INTERACT-002 | DOM controls (slider/toggle/select/button): accessible, localized, RTL | INTERACT-001, I18N-002 | M | P9 |
| INTERACT-003 | Picking, drag on plane, click/hover, actions | INTERACT-002, RENDER-008 | M | P9 |
| INTERACT-004 | Simulation engine: fixed step, checkpoints, budgets, `$sim` bindings | ANIM-001, EXPR-003 | L | P9 |
| INTERACT-005 | Built-in simulation type (particle/oscillator) + determinism tests | INTERACT-004 | M | P9 |
| EXPORT-001 | Pre-spike: WebCodecs + mediabunny in target browsers; API + limits notes | — | S | P3 |
| EXPORT-002 | Export runtime: exact-size render, compose canvas, `renderAt` stepping | RENDER-003, EXPORT-001 | M | P10 |
| EXPORT-003 | Encode/mux: H.264 MP4 + VP9 WebM, presets, backpressure, keyframes | EXPORT-002 | L | P10 |
| EXPORT-004 | Progress, cancel, retries, MediaRecorder fallback, PNG sequence | EXPORT-003 | M | P10 |
| EXPORT-005 | Export dialog + localized preflight errors | EXPORT-003, I18N-004 | M | P10 |
| EXPORT-006 | Export tests: frame compare (preview vs decode), ffmpeg, cancel | EXPORT-003, TEST-002 | M | P10 |
| PERF-001 | Perf scenes + `bench` scripts (evaluate, compile, patch, layout) | IR-006, TEXT-005 | S | P4 |
| PERF-002 | Profiling pass: frame time, allocations, cache hit rates; fixes | PERF-001, RENDER-002 | M | P5 |
| PERF-003 | MSDF atlas evaluation (only if triggered by measurements) | PERF-002 | M | later |

**STUDIO / PHYS / DOMAIN**

| ID | Task | Depends on | Size | Phase |
|---|---|---|---|---|
| STUDIO-001 | Minimal debug shell: scene tree, play/scrub, diagnostics list | RENDER-003, IR-004 | M | P2 |
| STUDIO-002 | Scene explorer + schema-driven property inspector | STUDIO-001, SDK-002 | L | P13 |
| STUDIO-003 | Timeline editor (tracks, keys, duration, groups) | STUDIO-002, ANIM-002 | L | P13 |
| STUDIO-004 | Spec editor (JSON + schema diagnostics) | STUDIO-001 | M | P13 |
| STUDIO-005 | Project save/load (file + IndexedDB) + undo/redo | IR-004, IR-005 | M | P2 (basic), P13 (undo) |
| STUDIO-006 | Module browser + docs viewer | SDK-002 | M | P13 |
| STUDIO-007 | Export dialog integration | EXPORT-005 | S | P10 |
| PHYS-001 | Physics spike: own integrators vs Rapier size/determinism | INTERACT-004 | M | P11 |
| PHYS-002 | Evaluators: kinematics, forces, waves, optics, fields | SDK-001, MATH-004 | L | P11 |
| PHYS-003 | Simulations: spring, pendulum, collisions (per PHYS-001) | PHYS-001, INTERACT-005 | L | P11 |
| PHYS-004 | Rigid bodies (conditional on PHYS-001) | PHYS-003 | L | P11 |
| DOMAIN-001 | CS module v0: graph nodes/edges, array cells, sorting visual | SDK-004, INTERACT-004 | L | P12 |
| DOMAIN-002 | Chemistry module v0: atom, molecule (data-driven, instanced bonds) | SDK-004, GEOM-004 | L | P12 |
| DOMAIN-003 | Biology module v0: cell/DNA diagrams with labels and assets | DOMAIN-002 | L | P12 |
| DOMAIN-004 | Engineering module v0: circuit components, control blocks, structures | PHYS-002, MATH-005 | L | P12 |
| DOMAIN-005 | Per-domain examples, docs, AI evals, visual goldens | DOMAIN-001..004 | M each | P12 |

### 25.3 Detailed task cards (critical path)

#### IR-001 - Scene IR v1 schema

| Field | Content |
|---|---|
| Description | Define TypeScript types and Zod schemas for `SceneDocument` v1 (Section 6): settings, parameters, definitions, nodes, simulations, animations, interactions, assets. Export JSON Schema and commit it as a golden file. |
| Motivation | Every layer and the AI tools depend on one schema. It must exist before runtime and tools. |
| Prerequisites | FOUND-002 (`zod` installed). |
| Dependencies | None. |
| Implementation | 1. Create `core/ir/types.ts` from Section 6.2–6.9. 2. Create `core/ir/schema.ts` with Zod schemas; keep them JSON-Schema-friendly (no transforms/refinements in exported schemas). 3. Implement `parseDocument(json): { ok, doc, issues }` and `exportJsonSchema(version)`. 4. `serializeDocument` with fixed key order. 5. Write `tests/contracts/schema-golden.test.ts` and round-trip tests. 6. Commit generated `docs/architecture/schema/edu-scene-v1.schema.json`. |
| Expected output | `core/ir/{types,schema,serialize}.ts`, golden schema file, unit tests. |
| Acceptance criteria | Valid example from Section 6.9 passes; unknown props fail with a path; missing required fields fail with a path; round trip serialize→parse is deep-equal; JSON Schema is deterministic. |
| Required tests | Round trip, invalid fixtures per node kind, golden schema comparison. |
| Complexity | M (2 days). |
| Risks | Zod schema becoming non-exportable; over-strict schema blocking additive fields. Mitigate with golden tests early. |

#### IR-003 - Validation pipeline (schema, references, modules)

| Field | Content |
|---|---|
| Description | Implement `validateDocument(doc, registry, env)` returning `ValidationResult` with diagnostics (Section 6.11). |
| Motivation | The AI, the editor and file loading all need one validator with stable codes and localized messages. |
| Prerequisites | IR-001, IR-002, SDK-001 skeleton. |
| Dependencies | IR-001, IR-002, SDK-001. |
| Implementation | 1. Collect checks: schema (IR-001), unique/invalid IDs, references (parents, refs, targets), tree cycles, module requirements via registry, node types and props via `NodeTypeDef.schema`, expression syntax/type, animation targets/paths (against core paths + `animatable`), `$sim` outputs, duplicate definitions, budgets. 2. Sort diagnostics deterministically (path, code). 3. Add `suggestion` for common fixes (did-you-mean for type ids). 4. Test every family with a fixture. |
| Expected output | `core/scene/validate.ts`, fixtures per diagnostic code, localized message keys. (Moved from `core/ir` because validation needs `core/expr` and the registry interface; `core/ir` may not import other core services.) |
| Acceptance criteria | Each documented code is produced by at least one fixture; validator never throws on malformed JSON; `ok=false` exactly when an error exists. |
| Required tests | Table-driven fixtures, snapshot of diagnostic ordering, test that every code has en/fa messages (TEST-004). |
| Complexity | M (2 days). |
| Risks | Scope creep into semantic validation. Keep semantic/domain checks in a second pass with module validators. |

#### IR-004 - Patch engine

| Field | Content |
|---|---|
| Description | Implement `applyPatch(doc, patch, registry)` with all `ScenePatchOp`s, atomicity, revisions, cascade removal, limits and diagnostics (Section 6.12). |
| Motivation | It is the only write path for AI and editor. Partial writes would corrupt documents and confuse repair loops. |
| Prerequisites | IR-003. |
| Dependencies | IR-003. |
| Implementation | 1. Clone-on-write working document. 2. Apply ops in order on the working copy (later ops see earlier results). 3. Generate IDs for `auto:true` nodes and record `createdIds`. 4. On any error: return original revision + all diagnostics. 5. On success: validate the result; if errors, roll back; set `revision = baseRevision + 1`. 6. Implement cascade removal for nodes (animations, interactions, children) with `PATCH_CASCADE_REMOVED` infos. 7. Enforce limits (64 ops, nodes, animations). 8. Replace stale `baseRevision` with `PATCH_BASE_REVISION_STALE`. |
| Expected output | `core/ir/patch.ts`, unit tests for each op. |
| Acceptance criteria | Failed patches leave the document byte-identical; successful patches increment revision once; cascade removes dependents; stale base fails; `replaceNode` cannot change ID. |
| Required tests | Op-by-op tests, atomicity test (one bad op among good ones), cascade test, stale revision test, limit tests, revision monotonic test. |
| Complexity | M (2 days). |
| Risks | Hidden references left after removal (handled by validation + cascade); performance of deep clone (use structural sharing for unchanged subtrees). |

#### EXPR-002 - Expression evaluator

| Field | Content |
|---|---|
| Description | Implement a safe expression language: tokenizer, Pratt/recursive-descent parser with positions, AST evaluator, static type checker, built-in functions, limits (Section 6.4). No `eval`, no `new Function`. |
| Motivation | Bindings are the composability mechanism for semantic primitives, graphs and interactions. Arbitrary JS is forbidden. |
| Prerequisites | EXPR-001 parser. |
| Dependencies | EXPR-001. |
| Implementation | 1. AST node kinds: literal, list, unary, binary, ternary, call, identifier, member, index. 2. Type inference over `number`, `boolean`, `vec3`, `vec2`, `color`, `string`. 3. Evaluator with an environment map (params, `time`, `self`, `node`, sim values); pre-allocated vector helpers. 4. Builtins from Section 6.4 plus vector math; deterministic `noise`. 5. Limits: 256 AST nodes, depth 32, no loops; errors as diagnostics `EXPR_*`. 6. Benchmarks: 10k evaluations of a typical binding under 5 ms. |
| Expected output | `core/expr/*`, AST snapshot tests, evaluator tests. |
| Acceptance criteria | All documented operators/functions work; type mismatch is caught at compile; malformed input returns diagnostics with index; evaluator is pure and deterministic. |
| Required tests | Precedence table, type checks, function tests (trig, vector, clamp, noise determinism), limit tests, fuzz with random strings (no throw). |
| Complexity | M (2 days). |
| Risks | Parser edge cases (unary minus, `^` precedence, implicit multiplication): fix precedence table in tests first. |

#### TEXT-001 - Move spike shaping into `core/text`

| Field | Content |
|---|---|
| Description | Refactor `src/lib/spike/{shaping,font,canvasText}.ts` into `core/text`: itemization, bidi runs, HarfBuzz shaping, single-line layout in em units, cluster map; Canvas drawing moves to the overlay module (TEXT-006). |
| Motivation | The spike proved the algorithm. The core needs a reusable, tested service that does not depend on Three.js or DOM. |
| Prerequisites | FOUND-003, TEXT-002 (font provider interface). |
| Dependencies | TEXT-002. |
| Implementation | 1. Define `TextLayoutData`, `GlyphRun`, `GlyphPosition` (Section 11.3). 2. Split itemization from shaping. 3. Keep the spike's bidi run split + mirroring + `getReorderSegments` logic; wrap it with explicit base direction (never heuristic). 4. Shape each run with HarfBuzz; scale by `upem` to em units. 5. Return `runs` in visual order, `logicalStart/End`, glyph clusters, `missing`. 6. Keep `harfbuzzjs` behind the injected `FontProvider`; no static import in core modules that run on SSR. 7. Port the six spike samples as fixture assertions. |
| Expected output | `core/text/{types,itemize,bidi,shape,layout}.ts`, shaping fixtures. |
| Acceptance criteria | Output matches the spike report (glyph counts, run order, advances) for the six samples; no `three` import; works in Node tests with font bytes loaded from `static/fonts/`. |
| Required tests | Fixtures from Section 12.5 items 1–5, `upem` scaling test, empty string, single char, very long line. |
| Complexity | L (3–4 days). |
| Risks | Porting mistakes: compare against spike code outputs on the same strings. HarfBuzz API differences: pin 1.3.0. |

#### TEXT-004 - Line breaking, wrap, alignment

| Field | Content |
|---|---|
| Description | Extend single-line layout to blocks: break opportunities, wrapping to `maxWidth`, multi-line blocks, logical alignment for LTR/RTL, line logical ranges (Section 11.6). |
| Motivation | Lessons need paragraphs and captions. Persian wrap and alignment cannot be done with browser APIs in canvas/3D/export. |
| Prerequisites | TEXT-001. |
| Dependencies | TEXT-001. |
| Implementation | 1. Implement break opportunity scan on logical text: after spaces; never before closing punctuation; never at ZWNJ; keep runs of non-breaking characters together. 2. Shape per line: shape candidate segments when splitting, using shaped widths (not char counts). 3. Build lines with `logicalStart/End`. 4. Alignment: `start` = right for RTL base; apply per line. 5. Emit `TextLayoutData.lines` with x/y positions in em. 6. Record `TEXT_OVERFLOW` for unbreakable tokens wider than `maxWidth`. 7. Optional: if fixtures fail, adopt `linebreak` package and re-run. |
| Expected output | `core/text/linebreak.ts`, multi-line layout tests, golden layout snapshots. |
| Acceptance criteria | The 3-line Persian paragraph fixture wraps into the same number of lines as the HTML reference in `math-rtl.png`; RTL lines align right; line ranges map correctly to logical text; ZWNJ never splits. |
| Required tests | Table of strings × widths × directions; unbreakable word; punctuation rules; trailing spaces; empty lines (`\n`); alignment en/fa. |
| Complexity | L (3 days). |
| Risks | UAX #14 edge cases. Start with the documented subset and fixtures; keep the algorithm swappable behind one function. |

#### TEXT-008 - Shaping-safe reveal animation

| Field | Content |
|---|---|
| Description | Implement reveal units (word/grapheme), cluster mapping, logical-prefix re-shaping, logical-start anchoring, prefix layout cache (Section 11.9). |
| Motivation | Per-character or naive reveal breaks Persian joining. This is a named mandatory requirement. |
| Prerequisites | TEXT-004, ANIM-008 wiring. |
| Dependencies | TEXT-004, ANIM-008. |
| Implementation | 1. Compute `units` during layout: words with `Intl.Segmenter('word')` merged across no-whitespace boundaries (so ZWNJ stays inside words), graphemes with `'grapheme'`. 2. Given revealed unit count `k`, compute visible logical substring. 3. Re-shape the visible substring with the same style and direction; place it at the logical start edge of the full line box; keep full-block height and hidden space. 4. Cache prefix layouts by `(layoutKey, k)` (LRU). 5. Return a `TextPlacement` with visible glyph list + transform; renderer draws only visible glyphs. 6. Test every intermediate `k` for fixtures 2, 3, 6 and mixed English words. |
| Safety | Reveal must never show isolated/unjoined forms or wrong forms at a boundary. |
| Expected output | `core/animation/reveal.ts`, prefix cache, unit + visual tests. |
| Acceptance criteria | At each step `k`, visible glyph sequence equals a fresh shape of the visible substring; no code unit inside a grapheme is ever split; ZWNJ words reveal as one word; RTL reveal grows from the right; text block does not reflow. |
| Required tests | Snapshot glyph IDs per step for Persian and mixed fixtures; layout unit tests; golden frames at 3 reveal steps. |
| Complexity | L (3 days). |
| Risks | `Intl.Segmenter` differences across engines (accept per-engine output; export in one session); performance for long paragraphs (prefix cache). |

#### PERSIAN-001 - Shaping and bidi fixture suite

| Field | Content |
|---|---|
| Description | Create `core/text/__fixtures__/` with the sample strings, expected visual run lists and glyph counts from `docs/spike-0/README.md`, plus visual reference images generated in the pinned Chromium environment. |
| Motivation | Persian correctness is the top early risk. Upgrade regressions in HarfBuzz or bidi must fail CI loudly. |
| Prerequisites | TEXT-001. |
| Dependencies | TEXT-001. |
| Implementation | 1. Write fixtures as JSON: text, dir, locale, expected runs, glyph count, key glyph IDs/advances for `سلام دنیا`, ZWNJ line, mixed sentence, digits, diacritics, equation. 2. Add tests in `tests/unit/text/persian.test.ts`. 3. Add visual golden test route using TEXT-006 overlay and TEXT-007 mesh with fixed camera/size. 4. Store reference PNGs with hash in a manifest. 5. Document how to regenerate goldens (only with reviewer approval). |
| Expected output | Fixture JSON, unit tests, visual test, golden images. |
| Acceptance criteria | Suite fails if shaping is replaced by per-codepoint mapping; passes with pinned 1.3.0; the six spike samples pass exactly. |
| Required tests | It is the test suite. Also verify harness catches a deliberately broken shaper. |
| Complexity | M (2 days). |
| Risks | Hardware-dependent goldens: pin Chromium/SwiftShader (Section 21.4). |

#### RENDER-001 - Threlte binder v0

| Field | Content |
|---|---|
| Description | Build the imperative scene binder: create and update Three.js objects from `FrameState.items`; geometry bridge (`GeometryData`/spec → `BufferGeometry` cache); material cache; disposal hooks (extend in RENDER-002). |
| Motivation | Rendering must be deterministic, fast and independent from Svelte reactivity. This is the adapter of Section 17. |
| Prerequisites | IR-006 (evaluate returns items), RENDER-003 skeleton. |
| Dependencies | IR-006, RENDER-003. |
| Implementation | 1. `Map<string, Object3D>` by item key. 2. Geometry bridge: request `GeometryData` by hash, cache `BufferGeometry`, refcount. 3. Material cache by resolved material key (color/opacity/unlit/side/line). 4. On apply: create missing, update matrix/opacity/visible on existing, hide missing (remove in RENDER-002). 5. Text/math items call registered renderers (overlay or mesh). 6. Wrap item apply in try/catch and report `RENDER_ITEM_FAILED` with item key to the runtime; do not crash the loop. 7. Unit-test the bridge with Three.js in Node (no WebGL needed for scene graph structure). |
| Expected output | `render/threlte/binder.ts`, `geometryBridge.ts`, `materials.ts`, tests. |
| Acceptance criteria | A FrameState with sphere/arrow/text produces the expected object count and matrices; same content hash reuses geometry; material reuse reduces material count; failure on one item does not break others. |
| Required tests | Binder unit tests (object graph, caches, refcounts), integration with RENDER-003, golden image. |
| Complexity | L (4 days). |
| Risks | Lifecycle bugs (dispose while used). Test refcounts strictly. |

#### RENDER-003 - `SceneView.svelte` manual rendering

| Field | Content |
|---|---|
| Description | Create the Threlte view component: `<Canvas autoRender={false}>`, render task on `renderStage`, `useTask(..., { autoInvalidate: false })`, `renderer` with `preserveDrawingBuffer: true`, overlay canvas stacking, `apply/render/renderAt/capture` API, debug hook. |
| Motivation | Manual frame control is required for determinism, seeking and export. Spike validated the renderer options. |
| Prerequisites | RENDER-001, RENDER-004. |
| Dependencies | RENDER-001, RENDER-004. |
| Implementation | 1. Client-only component; dynamic imports; no SSR access. 2. Create renderer via `<Canvas {createRenderer}>` with alpha/preserveDrawingBuffer. 3. Use `useThrelte()` to get `renderer`, `scene`, `camera`, `renderStage`; register a task with `autoInvalidate:false` that calls `apply` when a new state is set. 4. Overlay canvas absolutely positioned; resize observer keeps sizes and dpr (cap 2) in sync. 5. Expose `renderAt(t)` (evaluate + apply + render), `capture()`, and dev hook. 6. `dispose` on unmount. |
| Expected output | `render/threlte/SceneView.svelte`, `overlay/OverlayCanvas.svelte` integration. |
| Acceptance criteria | Setting a FrameState renders exactly one frame (no background loop); overlay aligns with WebGL at any container size; `capture()` returns a composed image with both layers; resize does not stretch text (re-render on resize). |
| Required tests | Playwright screenshot at fixed time, capture test, resize test, no-SSR test (`bun run build` + page load). |
| Complexity | M (2 days). |
| Risks | Threlte API details (`renderStage`, `autoRender`, `advance`): verify against installed 8.7 docs while implementing. |

#### GEOM-003 - Neutral extrusion and triangulation

| Field | Content |
|---|---|
| Description | Implement `extrude` in the geometry engine using `earcut`: flatten glyph/profile contours, handle holes, triangulate caps, generate walls, compute normals. Remove Three.js `ExtrudeGeometry` from the target path. |
| Motivation | Renderer independence (ADR-003) and neutral 3D text, gears, bars. Export/headless or future renderers must get identical geometry. |
| Prerequisites | GEOM-001, GEOM-002, `earcut` installed. |
| Dependencies | GEOM-001, GEOM-002, FOUND-002. |
| Implementation | 1. Define contour input: list of closed polygons with orientation (outer CCW, holes CW). 2. Flatten curves with fixed tolerance; close contours. 3. Detect and report degenerate/self-intersecting contours (`GEOM_*`). 4. Triangulate each cap with `earcut` (holes flattened into the index array). 5. Translate cap triangles to front/back z; build wall quads around each contour edge; handle holes' walls with reversed winding. 6. Compute smooth/flat normals per spec. 7. Build `GeometryData` with hash and bounds. 8. Test against Three.js `ExtrudeGeometry` reference for a set of polygons and a glyph set: compare bounds and volume within tolerance. |
| Expected output | `core/geometry/compose/extrude.ts`, tests, comparison report. |
| Acceptance criteria | Extruded square, polygon with hole, glyph set (e.g. `a`, `م`, Persian letter) produce closed shells: every edge shared by exactly two triangles; normals outward; bounds match expectation; deterministic hash. |
| Required tests | Unit geometry invariants (manifold edge count, volume via signed tetrahedra, normal direction), reference comparison, visual mesh render. |
| Complexity | L (4 days). |
| Risks | Hole handling and winding mistakes; self-intersecting glyph contours (rare; report error). |

#### ANIM-001 - Timeline compile

| Field | Content |
|---|---|
| Description | Flatten `doc.animations` and groups into sorted `ResolvedTrack[]` at compile: absolute times, canonical property paths, loop windows, validation of targets/paths (Section 9.1–9.2). |
| Motivation | Evaluation must be a simple, deterministic pass over a precomputed track list. |
| Prerequisites | IR-006. |
| Dependencies | IR-006. |
| Implementation | 1. Validate group graph (no cycles, existing children). 2. Resolve `sequence`/`parallel` offsets recursively. 3. Map `property` strings to canonical paths on semantic nodes and expanded slots. 4. Build track sort key `(start, priority, order)`. 5. Compute scene `duration` (explicit or max end; loop counts included or flagged). 6. Reject simulation/parameter targets. 7. Emit `ResolvedTrack[]` and `duration` on `CompiledScene`. |
| Expected output | `core/animation/compile.ts`, tests for nested groups and timing. |
| Acceptance criteria | Sequence and parallel groups produce exact start/end times; nested groups flatten correctly; unknown properties produce `ANIM_PROPERTY_UNKNOWN` with suggestions; duration matches the latest end. |
| Required tests | Group table tests, duration tests, invalid target tests. |
| Complexity | M (2 days). |
| Risks | Semantics of `delay` + `start` + group offsets: document once (delay adds to start before group offset) and test. |

#### ANIM-003 - Conflict detection and resolution

| Field | Content |
|---|---|
| Description | Detect overlapping writes to the same `(target, property)` and apply the deterministic order rule (Section 9.4); emit warnings with repair suggestions. |
| Motivation | The same timestamp must always produce the same frame; silent ambiguity would make AI output and manual edits unpredictable. |
| Prerequisites | ANIM-001. |
| Dependencies | ANIM-001. |
| Implementation | 1. Group tracks by `(target, canonical property)`. 2. For each pair, test interval overlap including `hold` tails and loop repetitions (bounded). 3. Emit `ANIM_PROPERTY_WRITE_CONFLICT` (warning) with both animation IDs, overlap range and a suggestion (shift start, raise priority, merge keys). 4. Evaluation order fixed by `(start, priority, order)`; document in code comment and tests. 5. Optional `strictAnimations` scene flag converts conflicts to errors (for tests/authoring). |
| Expected output | Conflict checker in `core/animation/validate.ts`, unit tests. |
| Acceptance criteria | Non-overlapping same-property tracks produce no warning; overlapping tracks warn deterministically; later track wins; `fill:'none'` reverts correctly; identical docs give identical results across runs. |
| Required tests | Ordered table tests, property-based test with random intervals checking determinism and no-crash. |
| Complexity | S (1 day). |
| Risks | Loop interval overlap complexity: cap loop expansion in validation and analyze modulo windows. |

#### ANIM-008 - Reveal operation wiring

| Field | Content |
|---|---|
| Description | Connect `reveal` animations to the text reveal engine: progress → unit count, target text node lookup, placement with prefix layout, renderer consumption. |
| Motivation | Text reveal is the main text animation and the highest shaping risk. |
| Prerequisites | TEXT-008. |
| Dependencies | TEXT-008, ANIM-002. |
| Implementation | 1. Resolve `units: 'word' \| 'grapheme'` in the animation spec. 2. At evaluate step 7, compute `k = round(progress × unitCount)` (with clamping and easing applied to progress). 3. Request prefix placement for `k` from the text service. 4. Put `reveal: { unitKind, revealed: k, total, prefixLayoutRef }` into `TextPlacement`. 5. Both canvas and mesh renderers use only the prefix glyphs. 6. Handle changing `maxWidth`/size during animation (invalidate prefix cache). |
| Expected output | `core/animation/reveal.ts` integration + renderer support. |
| Acceptance criteria | Progress 0 shows nothing, progress 1 equals the static text, intermediate states show correct logical prefixes with correct joining and no reflow; repeated `evaluate(t)` returns identical placements. |
| Required tests | Frame-by-frame glyph assertions for Persian and English fixtures; visual goldens at 3 steps; determinism test. |
| Complexity | M (2 days). |
| Risks | Renderer caching of full-layout meshes: prefix expressions must include `k` in cache keys. |

#### MATH-001 - MathLayout IR and backend spike

| Field | Content |
|---|---|
| Description | Define `MathLayout` (Section 13.2) and run a focused spike comparing (C) own subset typesetter on the text engine vs (B) MathJax SVG → path IR. Also verify bidi isolate behavior for inline math in RTL. |
| Motivation | Math rendering is a major effort and an unproven assumption. Decide before building math-heavy modules. |
| Prerequisites | TEXT-001, TEXT-004. |
| Dependencies | TEXT-001. |
| Implementation | 1. Implement `MathLayout` types + a canvas renderer for `glyphs`, `rule`, `path` items. 2. Spike C: fraction, square root, superscript, subscript, matrix, sum/integral limits; emit `parts` metadata. 3. Spike B: try `mathjax-full` TeX→SVG in a worker; parse SVG paths/transforms into `MathLayout.items`; measure bundle size and first-render time. 4. Bidi: test inline math with `U+2066`/`U+FFFC`/`U+2069` in `bidi-js` for mixed sentences; document fallback if needed. 5. Write a decision record (ADR-008 update) with measurements, coverage table and chosen default backend. 6. Add fixtures (`E = mc²`, quadratic formula, fraction inside RTL sentence, 2×2 matrix). |
| Expected output | `core/math/layout.ts`, backend prototypes, ADR update, fixtures. |
| Acceptance criteria | Both prototypes render the fixture set to `MathLayout`; measurements recorded (bundle kB, ms); a clear recommendation with coverage gaps; bidi isolate either verified or fallback specified with tests. |
| Required tests | Backend output snapshot tests, bidi inline math tests, visual golden with Persian paragraph + inline math. |
| Complexity | L (4–5 days). |
| Risks | MathJax SVG parsing complexity (transforms, `<use>`, `viewBox`), bundle size. Prototype time-boxed to 2 days each; if B is too heavy, C with graceful `MATH_UNSUPPORTED_CONSTRUCT` error is acceptable. |

#### AI-002 - Read/discovery tools

| Field | Content |
|---|---|
| Description | Implement tool schemas and handlers for `discover_capabilities`, `describe`, `search_examples`, `read_scene`, `validate_scene`, `evaluate_at` (Section 16.3). |
| Motivation | The model needs compact discovery and inspection; without it the prompt would carry the whole catalog. |
| Prerequisites | AI-001, IR-003, SDK-002 (for `describe`). |
| Dependencies | AI-001, IR-003. |
| Implementation | 1. Define Zod schemas for each tool input/output; export JSON Schema. 2. Implement handlers over `ModuleRegistry` + runtime: compact summaries, rounding, array truncation (max 50 items + `more`). 3. `describe` returns node schema, animatable paths, constraints, one example; caches per session; did-you-mean on unknown id. 4. `read_scene` builds compact tree text/JSON from the document. 5. `evaluate_at` returns rounded transforms/bounds/text block metrics/sim outputs. 6. Enforce output size caps. 7. Unit tests with a fixture document and a fixture registry. |
| Expected output | `ai/tools/toolSchemas.ts`, `ai/tools/toolServer.ts` (ADR-015), schema golden. |
| Acceptance criteria | Each tool returns valid output for the fixture; unknown ids give suggestions; output caps hold on large scenes; no tool mutates the document. |
| Required tests | Unit tests per tool, schema golden, token-size test on the capability index. |
| Complexity | L (3 days). |
| Risks | Output bloat for large scenes (caps + summaries). |

#### AI-003 - `apply_patch` tool and model-facing diagnostics

| Field | Content |
|---|---|
| Description | Implement the single write tool wrapper around `applyPatch` with compact diagnostics, created IDs, revision handling and suggestion replay (Section 16.3–16.5). |
| Motivation | The write path must be atomic, revisioned and easy for the model to repair. |
| Prerequisites | IR-004, AI-002. |
| Dependencies | IR-004, AI-002. |
| Implementation | 1. Handler: check session limit, call `applyPatch`, rebuild runtime on success (keep old runtime on failure). 2. Format diagnostics for the model: code, severity, path, hint, suggestion; max 20; a `truncated` flag. 3. Return `createdIds` map for generated IDs. 4. On stale base: return current revision and instruct `read_scene`. 5. Emit UI events (new revision, diff summary) for the studio. 6. Reject unknown op fields strictly. 7. Tests: success, single bad op rollback, cascade removal info, stale revision, loop limit. |
| Expected output | `ai/tools/definitions/applyPatch.ts`, integration tests with `MockProvider`. |
| Acceptance criteria | Failed patch leaves runtime/document unchanged; success updates revision and preview in one step; model-visible diagnostics are compact and actionable; suggestions are valid ops for the accepted patch format. |
| Required tests | Integration tests with runtime; eval fixture where model repairs an injected error. |
| Complexity | M (2 days). |
| Risks | Suggestion ops must themselves validate; test every suggestion from validation fixtures. |

#### AI-005 - Prompts, repair loop, turn budget

| Field | Content |
|---|---|
| Description | Write versioned system/tool prompts, implement the loop (stream, tool execution, max calls, stop conditions, cancel), repair behavior, and final summary generation. |
| Motivation | Reliability comes from loop control and structured diagnostics, not from prompt hope. |
| Prerequisites | AI-003, AI-004. |
| Dependencies | AI-003, AI-004. |
| Implementation | 1. `system.md`: role, tool discipline, modules, language rules, budgets, one-preview-after-coherent-step. 2. `sceneGuide.md`: coordinate conventions, text/math rules, common patterns (labels, captions, timing). 3. `persianGuide.md`: ZWNJ, digits, mixed terms, math stays LTR. 4. Loop: stream deltas to UI; execute tool calls in order; cap 16 calls; on error return diagnostics; stop on final message or budget; abort support. 5. Repair rule: repeated identical error code 3× → stop with diagnostic summary. 6. Final summary in the content language. 7. Record token usage and tool statistics. |
| Expected output | Prompt files with versions, `ai/session.ts` loop, tests. |
| Acceptance criteria | A fixture task completes within the budget; an injected validation error is repaired in the next patch; cancel stops within 100 ms; over-budget turns stop with a clear message. |
| Required tests | Mock-level loop tests, budget/cancel tests, eval fixtures en/fa. |
| Complexity | M (2 days). |
| Risks | Prompt drift vs evals. Change prompts only with eval runs. |

#### EXPORT-001 - WebCodecs + mediabunny pre-spike

| Field | Content |
|---|---|
| Description | Two-day spike: in this Chromium version, encode a canvas sequence to MP4 (H.264) and WebM (VP9) with WebCodecs + mediabunny; record API, limits, timing and pitfalls. |
| Motivation | Export is a hard MVP promise ("eventually") and browser codec support is not guaranteed. De-risk early. |
| Prerequisites | None. |
| Dependencies | None. |
| Implementation | 1. Add `mediabunny` in a temporary script/page. 2. Verify `Output` + `Mp4OutputFormat`/`WebmOutputFormat` + `CanvasSource`/`VideoEncoder` API from installed types. 3. Draw 90 synthetic frames with text; encode 1080p30 H.264 and VP9; decode with ffmpeg; check duration 3.0 s and frame count. 4. Try 60 fps and 1440p; record speed and queue limits. 5. Test `VideoEncoder.isConfigSupported` for avc/vp9/av1. 6. Write `docs/spike-1-export.md` with API excerpt, results and recommendation. |
| Expected output | Spike doc with numbers and a short sample snippet; dependency decision. |
| Acceptance criteria | At least one MP4 path works in the pinned Chromium; fallback list documented; exact API signatures recorded for EXPORT-003. |
| Required tests | Manual spike only; results feed EXPORT-006. |
| Complexity | S (2 days). |
| Risks | API changes between versions: read installed package types, do not guess. |

#### EXPORT-003 - Encode and mux pipeline

| Field | Content |
|---|---|
| Description | Implement the frame-stepping exporter: exact-size rendering, compose, encode/mux, backpressure, keyframes, presets (Sections 18.3–18.4). |
| Motivation | Deterministic video must not depend on real-time recording. |
| Prerequisites | EXPORT-001, EXPORT-002. |
| Dependencies | EXPORT-001, EXPORT-002. |
| Implementation | 1. `exportScene(runtime, opts: { preset, codec, signal, onProgress })`. 2. Preflight: fonts, glyphs, codec support, budgets. 3. Size renderer to preset, render each frame at `t = i/fps`. 4. `mediabunny` `Output` with browser codec selection: avc MP4 first, vp9 WebM fallback; `isConfigSupported` checked before start. 5. Timestamps in microseconds; keyframe every 2 s; close each `VideoFrame`. 6. Backpressure: wait while `encodeQueueSize > 8`. 7. Progress event per 1% or every 10 frames. 8. Finalize, return Blob + metadata. 9. Restore preview size in `finally`. |
| Expected output | `render/export/pipeline.ts`, `presets.ts`, integration tests. |
| Acceptance criteria | 1080p30 3 s scene exports in under 15 s on CI hardware; duration exact; frames match preview at t = 0.5, 1.0, 2.0 within threshold; preset 60 fps works. |
| Required tests | EXPORT-006 suite, memory sanity on 10 s scene, error path (unsupported config). |
| Complexity | L (4 days). |
| Risks | Codec availability (fallback tested), memory for long exports (warn + document), renderer resize side effects (restore in finally). |

#### SDK-001 - Module registry

| Field | Content |
|---|---|
| Description | Implement `ModuleRegistry`: registration, namespace checks, dependency resolution with semver subset, topological order, conflict diagnostics, lookup, unregister (Section 14.6). |
| Motivation | Modules, the validator, compile and AI discovery all resolve through one registry. It is a Phase 1 contract. |
| Prerequisites | IR-001, IR-002. |
| Dependencies | IR-001, IR-002. |
| Implementation | 1. `register(module)`: validate manifest (id format, namespace match), unique ids across nodes/expressions/sims, reserved prefixes, schema presence. 2. Semver matcher for `^`, `>=`, exact (unit tested). 3. `resolve(requirements)`: depth-first with cycle detection; return topological order or diagnostics. 4. `getNodeType`, `getExpressionFunction`, capability index generation hooks. 5. Unregister removes all entries and returns affected ids. 6. Phase 1 ships with the `core` module only and tests with fixture modules. |
| Expected output | `core/module/{sdk,registry,semver}.ts`, tests. |
| Acceptance criteria | Duplicate ids, namespace mismatch, missing dep, version mismatch, cycle all produce the documented codes; valid graphs resolve in topological order; unregister is clean. |
| Required tests | Table tests for every error; semver matcher table; fixture modules; registry snapshot. |
| Complexity | M (2 days). |
| Risks | Over-specifying semver ranges. Limit to documented subset and error clearly on others. |

#### INTERACT-004 - Simulation engine

| Field | Content |
|---|---|
| Description | Implement fixed-step simulation runtime: step count from absolute time, pure `step`, seeded state, checkpoints keyed by params hash, budgets, `$sim` binding resolution, `SimSnapshot` in `FrameState` (Section 10.2–10.3). |
| Motivation | Stateful systems must stay deterministic with seeking and parameter changes; this is the core contract for physics and interactive demos. |
| Prerequisites | ANIM-001, EXPR-003, SDK-001. |
| Dependencies | ANIM-001, EXPR-003, SDK-001. |
| Implementation | 1. `SimInstance` in runtime: compiled type, params hash, seed, checkpoint map. 2. `evaluate(t)`: `n = floor(t/dt)` clamped to `maxSteps`; find checkpoint ≤ n; replay steps; cache checkpoints every `checkpointEvery`; return snapshot with outputs via `read`. 3. Support `atTime` closed-form types. 4. Resolve `$sim` bindings in evaluate step 5 (after sims). 5. Budget diagnostics and determinism tests: evaluate(t) twice; after other times; after param change and change-back; checkpoint replay equals direct replay for small systems. 6. Freeze state at `maxSteps` with warning. |
| Expected output | `core/simulation/{step,checkpoint}.ts`, runtime integration, tests. |
| Acceptance criteria | For fixture sim types, state at t equals N-step replay exactly (deep equal); evaluation order independent; params change invalidates checkpoints; budget stops cleanly; no mutation of input state (test with `Object.freeze`). |
| Required tests | Unit tests with a deterministic fixture sim; purity tests; budget tests; integration with a bound node; perf test at maxSteps. |
| Complexity | L (3 days). |
| Risks | Accidental state mutation in step functions (enforce with frozen test inputs); checkpoint memory (cap count, LRU per sim). |

## 26. AI Coding-Agent Workflow

The project is implemented mainly by AI coding agents, sometimes several in parallel. The workflow protects architecture by making contracts explicit, tasks small, and reviews gated by roles (people or agent sessions).

### 26.1 Roles

| Role | Responsibilities | Outputs | Gate |
|---|---|---|---|
| **Architect** | Owns this blueprint, contracts, ADRs; approves contract changes; resolves design conflicts; prevents scope creep | Updated `docs/architecture`, ADR files, contract changes | Approves any change to contract files or dependencies; approves milestone completion |
| **Implementer** | Executes one task card at a time; follows existing interfaces; writes tests; does not touch unrelated code | Code + tests + task status update in one PR/branch | Checks green (`bun run check`, task tests, boundary test, autofixer for `.svelte`) |
| **Tester** | Reviews tests against acceptance criteria; adds missing determinism/Persian/failure tests; checks goldens are intentional; runs the relevant suite | Test additions, acceptance report | Milestone acceptance evidence |
| **Integrator** | Reviews cross-package compatibility after merged tasks; runs boundary + full unit + visual smoke; catches duplicate concepts (two text caches, two vector helpers) | Integration report, fixes or back-to-owner issues | Merge to main; weekly (or per batch) full run |

With one agent session, these are phases of work, not different actors. With several sessions, only the Architect may change contract files.

### 26.2 Task lifecycle

1. **Pick one task** from Section 25 (or the current phase table). Do not mix tasks.
2. **Read the referenced sections** and the contract files for that task. Read the relevant existing code and tests.
3. **Write or update tests first** for pure core logic (parser, geometry, interpolation, simulation, validation, reveal). For UI/adapters, write the acceptance test or golden scene definition first.
4. **Implement minimally** inside the folders allowed by the task. No new dependencies without FOUND/Architect approval + ADR note.
5. **Run the smallest checks:** targeted Vitest file(s), then `bun run check`. After a `.svelte` edit: `bunx @sveltejs/mcp svelte-autofixer <file>` (or the MCP tool when connected) and fix all issues. Run boundary test if imports changed.
6. **Record status** in `docs/roadmap/status.md` (task ID, date, branch/commit, test evidence). If the task produced a decision, update the ADR.
7. **Hand to Integrator** when the task is done. Integration runs the full unit suite + relevant visual goldens, then marks the task complete.

Rules: no drive-by refactors, no formatting sweeps, no unrelated renames, no editing generated golden files without a reviewer note.

### 26.3 Avoiding contract drift between agents

Section 26.3.1 Contract files (single writer, Architect approval):

- `src/lib/core/ir/types.ts`, `schema.ts`, `diagnostics.ts`, `patch.ts`
- `src/lib/core/module/sdk.ts`, `core/text/types.ts`, `core/math/layout.ts`
- `src/lib/ai/tools/toolSchemas.ts`
- `docs/architecture/schema/edu-scene-v1.schema.json`
- `DIAGNOSTIC_CODES` and its en/fa message keys

Section 26.3.2 Parallel work rules:

| Rule | Reason |
|---|---|
| Only one agent works on a contract file at a time | Prevents conflicting edits to the shared vocabulary |
| A task card lists the files/folders it may touch; stay inside them | Disjoint work makes parallel branches merge cleanly |
| Need a contract change? Stop and write an ADR note in the task output | The Architect updates the contract, then the task resumes |
| New concept? Search the capability list first (text cache, material cache, expression helper) | Prevents duplicate implementations by parallel agents |
| Phases P4/P5 and P6 can overlap only because their folders are disjoint | Geometry/animation vs text/math |
| Integration agent owns the merge order and resolves conflicts | Keeps the main branch runnable |
| Additive contract changes still need a test fixture update in the same PR | Schema goldens catch drift |

### 26.4 Task tracking

- Task IDs are used in branch names (`task/ANIM-003-conflicts`), commit messages and PR titles. One task per branch/PR.
- `docs/roadmap/status.md` lists: ID, status (`todo`, `in-progress`, `review`, `done`), owner, evidence (test names or golden file).
- `docs/roadmap/milestones.md` tracks the M1–M11 acceptance scenarios and links evidence.
- A task is `done` only when the Section 21.5 definition of tested holds.

### 26.5 Documentation process

| Directory | Content | Update trigger |
|---|---|---|
| `docs/architecture/README.md` (this file) | Blueprint: contracts, design, roadmap, backlog | Any contract or design change; phase completion |
| `docs/decisions/NNN-title.md` | ADRs with status, context, alternatives, decision, consequences, reversibility | Any non-trivial decision (new dependency, contract change, algorithm choice, spike outcome) |
| `docs/roadmap/status.md`, `milestones.md` | Task and milestone status | Every task completion |
| `docs/modules/<id>.md` | Module capabilities, examples, limits, version | Module registration or change |
| `docs/development/environment.md` | Tool versions, Chromium/Playwright pin, commands, fixture regeneration | Tooling changes |
| `docs/spike-0/`, `docs/spike-1-export/` | Spike records with measurements | Spikes |
| `docs/math-backend.md` | MATH-001 measurements and coverage table | MATH-001 and later backend updates |

ADR template: number, title, date, status (proposed/accepted/superseded), context, decision, alternatives with pros/cons, consequences, reversibility. An ADR is written **before** the implementing code when it changes a contract or adds a dependency, and in the same change otherwise.

## 27. Architecture Decision Records

Status of all decisions: **accepted for this blueprint** unless marked. Each decision becomes a file in `docs/decisions/NNN-title.md`. The table summarizes alternatives, reasoning, consequences and reversibility; the files carry the same text plus spike evidence.

| ADR | Decision | Alternatives (pros / cons) | Reasoning | Consequences | Reversibility |
|---|---|---|---|---|---|
| **ADR-001** Scene representation | Declarative JSON `SceneDocument` with restricted expression language; no arbitrary scripts | **Executable script** (like Manim): expressive, but unsafe, hard to validate/patch, non-deterministic and renderer-coupled. **JSON IR** (chosen): safe, diffable, validatable, AI-friendly; needs a designed vocabulary. | AI safety and deterministic evaluation are hard requirements. A script runtime would need a sandbox and would still be hard to patch incrementally. | The platform must grow vocabulary through modules instead of accepting arbitrary code; the expression language must cover numeric bindings. | Low for the format (migrations exist); high for adding node types. |
| **ADR-002** Renderer boundary | Core is pure TS; Threlte adapter with an imperative binder; `FrameState` is the only renderer input | **Svelte component per node**: idiomatic Threlte, but reactive timing and per-node overhead. **Direct Three.js without Threlte**: loses project stack. **Imperative binder inside Threlte** (chosen): deterministic frames, instancing, manual export; more adapter code. | Determinism, export and performance need exact frame control. Threlte still provides canvas, scheduler, controls and picking. | Binder must handle lifecycle and disposal carefully; tests cover it (RENDER-001/002). | Medium: renderer can be replaced because it consumes only `FrameState`. |
| **ADR-003** Geometry | Geometry engine emits renderer-neutral `GeometryData`; extrusion and triangulation live in core with `earcut`; adapter converts to `BufferGeometry` | **Adapter-side Three geometry** (fast start, spike approach): fast to build, but core depends on Three, export/headless and future renderers differ. **Prebuilt assets**: limited vocabulary. **Neutral buffers** (chosen): one geometry truth for all renderers; some extra work. | Renderer independence is an explicit constraint. Neutral geometry also lets Node tests check buffers without WebGL. | Phase 1 uses an adapter shortcut for text only; Phase 4 removes it (GEOM-006). `earcut` becomes a core dependency. | Medium: `GeometryData` contract stable; individual ops can move between core and adapter. |
| **ADR-004** Animation | Pure `evaluate(t)`: tracks compile to absolute times and are applied to base values in a fixed order; no accumulative state | **Frame-by-frame mutation** (classic Manim style): easy for simple scenes, but breaks seeking, export and testing. **Pure timeline** (chosen): same frame at any t, deterministic conflict rules; morph and stateful effects need care. | Arbitrary seeking, reproducible export and AI debugging all require `evaluate(t)`. | Conflict warnings and fixed ordering; no stateful animation; simulations are separate (ADR-005). | High: interpolation/ordering internals can change behind the same IR. |
| **ADR-005** Simulation | Fixed-step pure `step(state, params)`; step count from absolute time; seeded state; checkpoints keyed by params hash; external engines optional and pinned | **Accumulated real-time stepping**: smooth, but seek depends on history. **Authoritative external physics engine** everywhere: powerful, larger and less deterministic across platforms. **Pure fixed-step** (chosen): deterministic within a browser, bounded cost, simple tests. | Keeps simulation compatible with `evaluate(t)` and scrubbing while allowing stateful systems. | Parameter changes recompute from step 0; `maxSteps` caps budgets; cross-browser bitwise equality is not promised. Rapier allowed only behind the same contract (PHYS-001). | High: simulation types are modular behind `SimulationTypeDef`. |
| **ADR-006** Text pipeline | Own pipeline: bidi-js → HarfBuzz (pinned) → layout → glyph outlines for canvas and mesh; one layout for preview, 3D and export | **troika-three-text**: ready-made 3D text, but logs 17 unsupported lookups for Vazirmatn, separate pipeline from 2D, no shared layout. **DOM/SVG only**: cannot feed 3D/export. **MSDF atlas first**: quality/size tuning before proving need. **Own pipeline** (chosen): one truth for all targets; more code. | Persian correctness was validated in spike 0; the same shaped layout must drive preview and export. | Pinned `harfbuzzjs@1.3.0`; wasm lazy loading; layout cache; shaping fixtures in CI. | High for rendering targets (canvas/mesh/atlas) because `TextLayoutData` is stable. |
| **ADR-007** Bidi and line breaking | bidi-js for UAX #9 with explicit base direction; line breaking by a documented subset (spaces, punctuation, ZWNJ non-breaking), swappable behind one function | **CSS/browser bidi**: correct in DOM, unavailable in canvas/3D. **ICU WASM**: full UAX #14/#29, heavy. **Subset now** (chosen): small and testable; risk of edge cases covered by fixtures; `linebreak` package as fallback (TEXT-004). | Persian line breaks need control over ZWNJ and math boxes; full ICU is unnecessary weight for the first release. | Fixtures define required behavior; break algorithm version is in cache key. | High inside the text service. |
| **ADR-008** Math | TeX source in IR → renderer-neutral `MathLayout`; KaTeX only for studio UI; backend (own subset vs MathJax SVG) decided by MATH-001; inline math is an isolated LTR box | **KaTeX HTML in scenes**: good UI, impossible in canvas/3D/export. **MathJax SVG everywhere**: full coverage, large bundle, SVG parsing, weak part metadata. **Own typesetter**: consistent and animatable, limited coverage. **MathLayout + chosen backend** (chosen): one renderer contract; defer the hard choice to a measured spike. | Math must animate, sit inside RTL text and match in export. Keeping the backend behind `MathLayout` makes the choice reversible. | MATH-001 spike; `parts` metadata depends on backend; 3D complex math may use cached textures. | High per node (`backend: auto`), medium for `MathLayout` shape. |
| **ADR-009** Modules | Compiled-in modules, declarative-first node types (expand or pure evaluate), namespaced IDs, semver subset dependencies, no runtime remote code | **Dynamic plugin loading**: flexible, but security and determinism risks. **Forking core per domain**: unmaintainable. **Compiled-in modules** (chosen): safe, tree-shakeable, testable; third-party modules require a release/build step. | Safety and deterministic validation; module authors still get an SDK and examples. | Registry, dependency resolution and docs completeness tests; SDK package extraction later (ADR-015). | Medium: registration mechanism can change; SDK contracts need ADRs. |
| **ADR-010** AI interface | 8 compact tools; client-executed tool loop; server proxy holds keys; `apply_patch` is the only write path; atomic patches on revisions; preview through the real renderer | **12+ fine-grained tools**: more prompt surface, more partial-state cases. **Server-side loop**: keys stay server, but preview/patch state must sync to browser. **Code generation**: unsafe. **Client loop + proxy** (chosen): one runtime, live preview, simple key handling; relies on provider streaming tool calls. | AI must repair errors against the real validator and renderer; atomic patches make failures harmless. | Session loop logic, provider adapter, mock provider for CI; tool schemas versioned. | High: tools are versioned and provider-neutral. |
| **ADR-011** Serialization | JSON `.eduscene.json`; integer `irVersion`; additive fields don't bump; breaking changes add migrations; Zod is the single schema source that exports JSON Schema | **Protobuf/binary**: compact, but opaque to AI, diffs and debugging. **Ad-hoc JSON without schema**: fast start, no validation. **JSON + Zod + migrations** (chosen): readable, validatable, generates AI tool schemas; needs schema discipline. | AI and tests read JSON; schema export must stay automatic. | Golden JSON Schema; migrations tested; unknown future versions rejected. | Medium: migrations preserve old scenes; format changes need care. |
| **ADR-012** Video export | Client-side frame stepping with WebCodecs + `mediabunny` (H.264 MP4, VP9 WebM fallback); `MediaRecorder` and PNG sequence as fallbacks; server worker later for 4K/batch | **MediaRecorder**: simple, real-time and non-deterministic. **ffmpeg.wasm**: consistent, heavy and slow. **Server-first**: infrastructure before product. **Client WebCodecs** (chosen): deterministic, fast, same session; codec support varies by browser. | Frame-by-frame timing is required; browser support gaps are handled by preflight and fallbacks. Pre-spiked in EXPORT-001. | Preflight (codec, fonts, glyphs); memory warning for long videos; server path optional later. | High: exporter sits behind one interface; container/codecs can change. |
| **ADR-013** Fonts and assets | Self-hosted font files in `static/fonts/` with registry metadata and checksums; strict missing-glyph errors; no system or network fonts for scene content | **CDN/Google Fonts**: easy, but offline and export mismatch, network dependency. **System fonts**: shaping and metrics differ per machine. **Bundled fonts** (chosen): deterministic preview and export, OFL license. | Export must match preview; Persian shaping depends on the exact font bytes. | Fonts committed in repo; preflight blocks missing faces; sizes modest (TTFs). | High: registry entries can add fonts. |
| **ADR-014** Performance | Imperative binder, geometry/material/text caches, zero-allocation steady-state evaluate, instancing and `core.repeat` early; MSDF, LOD, workers only on measurement | **Optimize later**: simple start, likely rewrite. **Everything early** (workers, MSDF, LOD): risk and complexity before feedback. **Core early + measured extras** (chosen): predictable baseline; some binder/pool discipline needed from day 1. | Text shaping, geometry rebuilds and per-frame allocations are known costs; other optimizations are speculative. | Bench scenes from P4; thresholds reviewed per milestone; PERF-003 only if triggered. | High: caches and binder internals are replaceable behind the same contracts. |
| **ADR-015** Repository | Modular monolith with enforced folder boundaries now; extract to a Bun workspace when there is a real second consumer (SDK authors, headless worker, or CI/agent friction) | **Monorepo from day 1** (15 packages): clean boundaries, but workspace/build/version overhead before any code exists. **No boundaries** (all in one folder): fast start, architecture erodes. **Modular monolith → workspace** (chosen): fast now, mechanical extraction later; needs import rules and a boundary test. | The contracts, not the packaging, carry the architecture. The Section 20 folder map makes extraction mechanical. | Boundary test in CI; one package until extraction criteria are met. | High: folder layout maps 1:1 to packages. |

### 27.1 Riskiest assumptions and required spikes

| Assumption | Risk if false | Spike / decision point | When |
|---|---|---|---|
| The same shaped layout can render in canvas and 3D with acceptable quality and speed | Text looks different in 3D vs overlay, or mesh cost too high | Validated in spike 0 for samples; full wrap/grid of RTL paragraphs validated in TEXT-004/PERSIAN-003 | P1–P2 |
| `bidi-js` handles inline math isolates correctly | Inline math order is wrong in Persian sentences | MATH-001 bidi checks with fallback design | P6 (isolate check can run in P1 as a micro-spike) |
| Clustered reveal with prefix re-shaping is visually acceptable | Letters jump or shapes change noticeably during reveal | TEXT-008 visual review on real Persian words; fallback: word-by-word default only | P6 |
| A math backend can deliver full structures with usable part metadata inside our budget | Fractions/matrices need a bespoke typesetter or no part animation | MATH-001, time-boxed 2 days per option, decision record | P6 (do not build math module before it) |
| WebCodecs + `mediabunny` works in the target browsers with acceptable speed | Export depends on slow fallbacks or server workers | EXPORT-001 pre-spike | P3 |
| A model can reliably build scenes through 8 tools within budget | More prompting, examples or a planner step needed | AI eval suite with real prompts | P3, recheck P7 |
| Evaluator nodes (graphs, transforms) are fast enough per frame | Math scenes drop frames; need precomputation or caching strategy | PERF-001 benchmarks on math scenes | P7 |
| Rapier or own integrators give acceptable physics determinism | Physics scope changes; own integrators for educational cases | PHYS-001 spike | P11 |

## 28. Technical Risks and Mitigations

| # | Risk | Likelihood / impact | Early signal | Mitigation | Phase |
|---|---|---|---|---|---|
| R1 | `harfbuzzjs` upgrade or replacement breaks Persian shaping | Medium / high | Fixture glyph counts change; `.notdef` glyphs | Exact pin `1.3.0`; shaping fixtures in CI (PERSIAN-001); upgrade only with the full suite passing | P1+ |
| R2 | HarfBuzz WASM loading breaks in dev, build or SSR | Medium / medium | `harfbuzz.wasm` 404, SSR import error | Keep `optimizeDeps.exclude`; dynamic `import()` only in browser loader; build smoke test | P1 |
| R3 | Line breaking or bidi edge cases (mixed digits, punctuation, ZWNJ) | Medium / medium | Fixtures fail or visual review finds bad breaks | Documented subset + extensive fixtures; swap in `linebreak` within the same function if needed | P2 |
| R4 | Persian reveal animation shows broken joining or jumping glyphs | Medium / medium | Visual review of intermediate frames | Prefix re-shaping with logical-start anchor; word-by-word default; grapheme optional; reviewers check goldens | P6 |
| R5 | Math layout is much larger than estimated | High / high | MATH-001 needs more than the time box; many unsupported constructs | Time-boxed two-option spike; scope reduction: MVP needs only simple/linear math; complex TeX can show `MATH_UNSUPPORTED_CONSTRUCT` with linear fallback; part-level animation only where supported | P6 |
| R6 | MathJax bundle or SVG parsing too heavy | Medium / medium | > 1 MB transferred, slow first render, parsing gaps | Lazy worker loading; parse only the subset of SVG features MathJax emits (paths + transforms); C typesetter remains fallback | P6 |
| R7 | Video codec support differs by browser | High / medium | `isConfigSupported` false; export fails on a browser | EXPORT-001 pre-spike in P3; preflight; MP4 → WebM → MediaRecorder → PNG sequence fallback chain | P3 / P10 |
| R8 | Frame capture at 1440p/4K fails or is slow | Medium / medium | WebGL max size errors, memory spikes | Cap first-release presets at 1080p/1440p; 4K via server worker later; explicit memory warnings | P10 |
| R9 | GPU memory leaks across revisions | Medium / high | Resource counts grow in dev panel; slowdowns after many edits | Refcounted geometry/material caches; disposal tests; LRU caps; perf pass at P5 | P2 / P4 |
| R10 | Cross-browser/GPU determinism is assumed too strong | Medium / low | Pixel differences between machines | State the boundary (same session/engine exact; visual tests tolerant); export runs in one session; server export pins Chromium | P2 |
| R11 | Third-party physics engine is not deterministic enough | Medium / medium | Divergent trajectories across builds | PHYS-001 spike; own fixed-step integrators for simple educational systems; Rapier only with documented per-platform determinism | P11 |
| R12 | AI model fails to build valid scenes or burns tokens | Medium / high | Eval failures, repeated diagnostics, high token usage | 8 compact tools, capability index not full catalog, diagnostics with suggestions, repair limit, eval suite, few-shot examples via `search_examples` | P3 |
| R13 | Unsafe AI output (code, HTML, remote assets, huge scenes) | Low / high | Validation hits unknown types or limits | No eval/HTML path; capability gate; budgets; asset allowlist; prompt treats tool results as data | P3 |
| R14 | Contract drift with parallel agents | High / medium | Merge conflicts in contract files; duplicate helpers | Contract files single-writer + ADR rule; boundary test; integration agent merge ownership; tasks list allowed paths | All |
| R15 | Scope creep (physics, domains, studio too early) | High / high | Phase exit criteria skipped; blockers pile up | Phase order and section 22.4 "not early" list; milestone acceptance by demonstration; Architect gate | All |
| R16 | Font licensing or missing font files in export | Low / medium | Preflight fails; license review | OFL fonts committed with license notes; checksums in registry; preflight blocks export | P1 / P10 |
| R17 | SvelteKit 3 / Threlte 8 API differences (manual render, `$app/env`) | Medium / low | Build errors, render loop not stopping | Verify APIs against installed docs in RENDER-003; pin versions; integration test asserts exactly one render per state | P1 |
| R18 | Evaluator nodes (graphs, transforms) too slow per frame | Medium / medium | Frame time above budget on math scenes | Sample count budgets, layout/geometry caching in evaluators, benchmark scenes, numeric-only expressions | P7 |
| R19 | Accessibility regressions (canvas-only controls, low contrast) | Medium / low | Review findings | DOM controls with labels/ARIA/keyboard; contrast warning; scene text alternatives in captions | P9 / P13 |
| R20 | User loses edits (script crash, bad patch) | Low / high | Missing scenes after refresh | Atomic patches and rollback; save to file/IndexedDB; draft autosave timed to revision changes; undo/redo in studio | P2 / P13 |

Open questions (tracked in `docs/roadmap/`): which browsers are required for export in the first release; maximum supported scene duration and resolution; LLM provider choice and budget; whether a Persian typography reviewer is available for each milestone; whether server export is required at launch; whether the 3D glyph mesh stays within budget for large scenes (MSDF trigger).

---

## 29. Recommended First 30 Days of Development

Assumes spike 0 is done (it is) and one small team of agents works in the order below. Days are guidance; exit criteria matter more than dates.

| Days | Tasks | Deliverable / exit check |
|---|---|---|
| **1–2** | FOUND-001, FOUND-002, FOUND-004, FOUND-003, TEST-004, I18N-001 (registry skeleton + catalogs) | Boundary test passes on the current repo; `bun run test` runs; docs skeleton exists; UI catalog types compile |
| **3–5** | IR-001, IR-002, EXPR-001, EXPR-002, SDK-001, TEXT-002 | Schema golden committed; example document validates; evaluator tests pass; core module registers; Vazirmatn loads with a `FontProvider` interface |
| **6–8** | TEXT-001, PERSIAN-001, PERSIAN-002, TEXT-003, TEXT-006 | Shaping fixtures green in Node; canvas glyph renderer draws fixture lines; missing glyph diagnostics work |
| **9–10** | IR-003, IR-006 (minimal), I18N-004, ANIM-001 (start) | Validator + compiler produce derived nodes for a hand-written document |
| **11–15** | RENDER-001, RENDER-003, RENDER-004, RENDER-002, TEST-002 | **Mini-M1:** hand-written `.eduscene.json` (group, sphere, arrow, EN/FA text) renders via Threlte + overlay with manual rendering; overlay and 3D text goldens captured; exactly one render per state |
| **16–20** | IR-004, IR-005, TEXT-004, TEXT-005, I18N-002, I18N-003, STUDIO-001, STUDIO-005 (basic) | **M1 done:** patches atomic with revisions; save/load round trip identical frames; RTL wrap/align fixture green; debug shell shows tree and play/scrub; language switch works in UI |
| **21–24** | AI-001, AI-002, AI-003 | `MockProvider` drives discovery → patch → validation → read; `apply_patch` rollback and stale-revision tests pass |
| **25–27** | AI-004, AI-005, AI-006 | **AI slice:** real provider creates sphere + vector arrow + label + one animation in English and Persian through tools, previews, and repairs one injected error; eval fixtures green |
| **28–29** | EXPORT-001 pre-spike | `docs/spike-1-export.md` with measured MP4/WebM results and API notes for P10 |
| **30** | Integration pass | Full unit + visual smoke + boundary test green; `docs/roadmap/status.md` updated; P4 kickoff plan written |

Day-30 exit criteria:

1. M1 acceptance scenario works (hand-written document; AI slice works for core primitives).
2. Persian text renders correctly in overlay and 3D with the real pipeline (not spike code).
3. Shaping, bidi, boundary and schema goldens pass in CI.
4. Export feasibility is known with numbers, not assumptions.
5. No contract file is changed without an ADR note.

If time is short, cut STUDIO-001 polish and I18N-002/003, not PERSIAN-001, RENDER-002 or IR-004. Those three protect the architecture.

---

## 30. Final Recommended Implementation Order

1. **Freeze contracts and boundaries** (FOUND, IR-001/002/011/003, EXPR, SDK skeleton, text types, diagnostics).
2. **Text core with Persian fixtures** (TEXT-001/002/003/006, PERSIAN-001/002). Do not build UI before shaping tests pass.
3. **Thin renderer slice** (RENDER-001/003/004 + overlay). Prove IR → Threlte + overlay with English and Persian.
4. **Runtime and patches** (IR-004/005/006, ANIM-001, RENDER-002/005/006, save/load). This closes M1.
5. **AI vertical slice** (AI-001..006 with mock and real provider). Early proof of the AI → validation → preview loop.
6. **Export pre-spike** (EXPORT-001) before promising export dates.
7. **Geometry engine** (GEOM-001..006): neutral buffers, curves, extrusion, instancing, text mesh migration. Closes M2.
8. **Animation engine** (ANIM-002..007): easing, conflicts, camera, draw/create/destroy, playback controller. Closes M3.
9. **Presentation, text wrap and bilingual polish** (TEXT-004/005/009, I18N-002/003, presentation nodes, RENDER-009).
10. **Math layout spike and engine** (MATH-001/002, TEXT-008, ANIM-008). Decide the backend before math module breadth.
11. **Math module v0 and vector projection MVP** (MATH-003..008, AI eval fixtures). Done 2026-12-28. Closes M4 and M6.
12. **Module SDK hardening** (SDK-002..005 + a second module). Done 2026-12-29. Closes M5.
13. **Interactions and simulation** (INTERACT-001..005). Closes M7.
14. **Video export** (EXPORT-002..006, STUDIO-007). Closes M8.
15. **Physics module** (PHYS-001..004). Closes M9.
16. **Other domains in order CS → Chemistry → Biology → Engineering** (DOMAIN-001..005).
17. **Studio and ecosystem** (STUDIO-002..006, project management, SDK package extraction, module author guide). Closes M10.
18. **Bilingual close-out** (M11): full catalogs, RTL review, Persian gallery and export sign-off.

Guiding rules for every step:

- Build the smallest real path end to end before breadth. One working vector projection beats five half-built domains.
- Never add a dependency without a named need and an ADR note.
- Keep the core free of Three.js, Svelte and the DOM.
- Treat Persian shaping correctness as a release gate, not a feature.
- Let measurements choose optimizations (MSDF, workers, server export) and spikes choose risky backends (math, physics, export).
- Stop and fix contracts before working around them in modules or adapters.

---

## Appendix A - Diagnostic codes (initial set)

| Family | Codes |
|---|---|
| IR | `IR_SCHEMA`, `IR_VERSION_UNSUPPORTED`, `IR_ID_DUPLICATE`, `IR_ID_INVALID`, `IR_REF_MISSING`, `IR_TREE_CYCLE`, `IR_FIELD_REQUIRED` |
| Module/node | `MODULE_MISSING`, `MODULE_VERSION`, `MODULE_CONFLICT`, `MODULE_CYCLE`, `NODE_TYPE_UNKNOWN`, `NODE_TYPE_UNKNOWN_PROP`, `NODE_CONTAINER_INVALID` |
| Expression | `EXPR_SYNTAX`, `EXPR_TYPE`, `EXPR_LIMIT`, `EXPR_UNKNOWN_FUNCTION`, `EXPR_UNKNOWN_REF`, `EXPR_CYCLE`, `EXPR_DOMAIN` |
| Text/math | `TEXT_FONT_NOT_LOADED`, `TEXT_GLYPH_MISSING`, `TEXT_LOCALE_FALLBACK`, `TEXT_OVERFLOW`, `TEXT_DIR_LANG_MISMATCH`, `MATH_PARSE`, `MATH_UNSUPPORTED_CONSTRUCT`, `MATH_BACKEND_UNAVAILABLE` |
| Animation | `ANIM_TARGET_MISSING`, `ANIM_TARGET_INVALID`, `ANIM_PROPERTY_UNKNOWN`, `ANIM_PROPERTY_WRITE_CONFLICT`, `ANIM_BAD_RANGE`, `ANIM_GROUP_CYCLE`, `ANIM_MORPH_INCOMPATIBLE` |
| Simulation/interaction | `SIM_TYPE_UNKNOWN`, `SIM_PARAM_INVALID`, `SIM_BUDGET_EXCEEDED`, `SIM_OUTPUT_UNKNOWN`, `INT_PARAM_UNKNOWN`, `INT_PARAM_RANGE`, `INT_PARAM_TYPE`, `INT_TARGET_MISSING` |
| Geometry | `GEOM_DEGENERATE`, `GEOM_SELF_INTERSECTION`, `GEOM_SAMPLE_JUMP`, `GEOM_REF_MISSING` |
| Patch | `PATCH_BASE_REVISION_STALE`, `PATCH_OP_INVALID`, `PATCH_TARGET_MISSING`, `PATCH_LIMIT_EXCEEDED`, `PATCH_CASCADE_REMOVED` (info) |
| Limits/presentation/camera | `LIMIT_NODES`, `LIMIT_GLYPHS`, `LIMIT_TRIANGLES`, `LIMIT_ANIMATIONS`, `PRES_CONTRAST`, `CAM_MULTIPLE_ACTIVE`, `MATH_AXES_STEP` |
| Runtime/tools | `RENDER_ITEM_FAILED`, `PREVIEW_FAILED`, `EXPORT_PREFLIGHT_FAILED`, `AI_TURN_BUDGET` |

Every code has a default severity, an English and a Persian message key, and at least one fixture test (TEST-004).

---

## Document control

- This blueprint is the source of truth for implementation agents. Conflicts with `PLAN.md` phase order are resolved in favor of this document (`PLAN.md` remains the short product summary).
- Measured facts from `docs/spike-0/README.md` (shaping results, rejected troika, pinned versions, `preserveDrawingBuffer`) are binding.
- Changes to contracts, dependencies, phase order or milestone acceptance require an ADR and an update to this file in the same change.
- Next review: end of Phase 2 (M1), with real numbers for the binder, layout cache and AI slice.

