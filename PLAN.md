# edu-studio - Implementation Plan

> Full architecture and roadmap: [`docs/architecture/README.md`](docs/architecture/README.md). That blueprint extends this short plan and replaces the phase order in section 5.

## 1. Goal

Build a studio that makes 3D educational scenes. Users write lessons, animate them, and export video. The application supports English (LTR) and Persian (RTL) from day one. Persian text must look correct in 2D labels, 3D scenes, math, animations and exported video.

Current state: a SvelteKit + Svelte 5 + Threlte starter with one demo scene (one rotating, clickable box). No i18n, no text system, no IR, no export.

## 2. Architecture

All shared logic lives in `src/lib/core/`. Domain modules use these services. They never copy the logic.

### 2.1 i18n service (`core/i18n/`)

- Locale registry. Each locale has: code (`en`, `fa`), direction (`ltr`, `rtl`), font stack, number/date format.
- Typed message catalogs (`en.ts`, `fa.ts`). Add a new language by adding one catalog and one registry entry.
- `t(key, params)` function and a reactive `locale` state.
- `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.RelativeTimeFormat` for numbers and dates. Also support Persian digits where the user asks for them.
- `dir` attribute on the root layout and on every text container. Layouts use CSS logical properties (`margin-inline-start`, not `margin-left`).
- Runtime switch: change `locale` state, no reload.

### 2.2 Text rendering service (`core/text/`)

One pipeline, many output targets. Steps:

1. **Normalize**: keep the original Unicode text. Do not strip ZWNJ (U+200C) or Persian letters (پ چ ژ گ ک ی).
2. **Bidi**: apply the Unicode Bidirectional Algorithm (UAX #9). Candidate: `bidi-js`. Text direction comes from the scene IR, not from guessing.
3. **Shape**: apply HarfBuzz (candidate: `harfbuzzjs` WebAssembly build) to each bidi run. HarfBuzz gives correct joining, ligatures, marks and glyph positions for Persian and Arabic script. Word wrap and line break use the shaped output, not raw code points.
4. **Lay out**: produce line boxes with glyph IDs, positions, advances, and cluster maps (glyph to source character).
5. **Draw**: convert shaping output to a target format:
   - 2D overlay: SVG paths or HTML text with the browser's own shaping, plus `dir` and `unicode-bidi`. Use this where the browser is enough.
   - 3D text: glyph outlines with three.js `ShapePath`/`ExtrudeGeometry`, or a glyph mesh/atlas. Do not use `TextGeometry` with plain fonts: it maps one glyph per code point and breaks Persian joining.
   - SDF/MSDF: allowed only if it consumes the shaped glyph list from this pipeline. Check it in the spike before use.
6. **Clusters**: animations use shaped clusters (graphemes), not code points. A Persian letter can change shape when its neighbors appear. Use per-word animation by default; per-letter animation re-shapes the full word for each step and animates whole shaped words.

Fonts: put Vazirmatn (and an English font) in `static/fonts/`. Load with `FontFace` and wait for `document.fonts.ready` before any layout, render or export.

### 2.3 Math service (`core/math/`)

- Use KaTeX for 2D and overlay math. Check MathJax as a fallback in the spike.
- Math is always LTR-embedded and laid out by the math renderer, even inside an RTL sentence. Wrap inline math in Unicode isolates (U+2066...U+2069) or explicit LTR spans, so the bidi pass does not reorder it.
- For 3D math, turn KaTeX output (SVG/DOM) into a texture or a mesh, or send symbols through the text pipeline. Pick one in the spike.
- The scene IR stores math as source text + format, never as a rendered object.

### 2.4 Scene IR (`core/scene/`)

A versioned, serializable JSON description. It does not depend on three.js or KaTeX types.

- Nodes: group, mesh, camera, light, label, math, shape.
- Text fields: `text`, `locale`, `dir`, `typography` (font, size, weight, line height, align), optional `messageKey`.
- Math fields: `source`, `inline` flag.
- Animations: keyframes on transforms, opacity, text reveal (cluster or word step).
- Localized content: a scene holds one IR per locale or one IR with `messageKey` entries. Decide in phase 4; prefer message keys for UI text and per-locale fields for lesson text.

### 2.5 Renderer (`src/lib/render/`)

- Threlte components read the IR and build the scene.
- 2D overlay as a DOM/SVG layer over the canvas (labels, callouts, captions, HUD). It uses HTML shaping and CSS `dir`.
- 3D text as a mesh from the text service.
- Camera moves and animations run from a timeline service. The timeline can step to any time (needed for export).

### 2.6 Animation and export (`core/timeline/`, `core/export/`)

- Timeline service owns time. Render is a function of time, not of wall-clock deltas.
- Export steps frame by frame at a fixed rate (for example 30 fps): render frame N, compose canvas + 2D overlay into an export canvas, send frame to the encoder.
- Encoder candidates: `MediaRecorder` (simple, lower quality control), WebCodecs + a muxer, or frame dump to ffmpeg.wasm. Pick in the spike.
- Export runs with the same text pipeline and the same fonts as preview. Load fonts first. Do not use `system-ui` or network fonts in export.

### 2.7 AI generation (`core/ai/`)

- The generator outputs scene IR JSON, never renderer calls.
- A capability descriptor (locales, directions, fonts, math support, node types) goes into the model prompt and tool schema.
- The model can write `en`, `fa`, or both. It must set `locale` and `dir` on text nodes, and `messageKey` for reusable labels.
- Output validation: JSON schema check, then a render dry-run that fails on missing glyphs or missing fonts.

## 3. Technical decisions to validate first (spike)

Status: done. Results and chosen tools are in `docs/spike-0/README.md` (screenshots, exported sample video, decisions).

Persian text is the top early risk. Do a short spike before building features. Test each item with real Persian content: `سلام دنیا`, `می‌روم` (ZWNJ), `پژوهشگر چابک`, mixed `معادله E = mc² است`, Persian and Latin digits, a three-line RTL paragraph, and the equation `x = (-b ± √(b² - 4ac)) / 2a`.

| Question | Candidates | Pass condition |
|---|---|---|
| 3D text with Persian | custom glyph mesh from HarfBuzz; @threlte/extras `Text` (troika); MSDF atlas | letters join, marks sit in place, ZWNJ works |
| Bidi in 3D lines | `bidi-js` before shaping | mixed sentence order is correct |
| Math in RTL | KaTeX with isolates; MathJax | equations stay LTR and inline math does not reorder |
| Export | WebCodecs; MediaRecorder; ffmpeg.wasm | shaped Persian text matches the preview frame |
| Font pipeline | Vazirmatn via `FontFace` + running from HarfBuzz | no missing glyphs, no fallback boxes |

Write a one-page decision record with a screenshot per candidate. Do not pick a renderer that fails these checks.

## 4. Dependencies (decided in phase 0, see `docs/spike-0/README.md`)

- i18n: `Intl` (built in), no library at first. Add one only if catalogs need plural rules beyond `Intl.PluralRules`.
- Bidi: `bidi-js`.
- Shaping: `harfbuzzjs` (WebAssembly).
- Math: `katex`.
- Fonts: Vazirmatn (SIL OFL) and one Latin font such as Inter, self-hosted.
- Export: WebCodecs, or `mediabunny`/`mp4-muxer` if WebCodecs is chosen. No dependency until the spike picks one.
- Keep `three` in `vite.config.ts` `ssr.noExternal`.

## 5. Phases

### Phase 0 - Accessibility and Persian text spike (risk gate)
- Test the table in section 3 in the starter scene. Add a temporary `/spike` route.
- Record the decisions and the selected dependencies.
- Done when every pass condition has a screenshot and a written choice.

### Phase 1 - i18n foundation
- Locale registry, catalogs, `t()`, `dir` handling, `Intl` formatters, runtime switch, logical CSS properties.
- Language switch in the UI shell.
- Tests: key parity between `en` and `fa`, missing key fallback, direction per locale, number and date format per locale.

### Phase 2 - Text rendering core
- Normalize -> bidi -> shape -> layout -> draw for 2D first, then the 3D target chosen in phase 0.
- Font loading service with `FontFace`. Fail loudly on missing glyphs.
- Line breaking and wrapping for RTL, alignment, mixed runs, digits, punctuation.
- Tests: shaping output for connected words, ZWNJ, Persian-specific letters, mixed sentences, long paragraphs.

### Phase 3 - Scene IR and renderer
- IR schema with text fields (locale, dir, typography), math fields, nodes, camera, lights.
- Threlte renderer from IR. 2D overlay layer. Labels, callouts, captions, legends.
- Tests: IR validate and round-trip; a scene renders in both locales.

### Phase 4 - Math
- KaTeX in overlay and 2D. Math in 3D by the chosen method.
- RTL paragraph with inline and block math. Axis titles, vectors, matrices.
- Tests: equation layout inside Persian sentences, mixed digits, math symbols in both directions.

### Phase 5 - Animation
- Timeline service with time as the render input.
- Transform, opacity, camera, text reveal (word and cluster step), equation transforms.
- Shaping-safe letter animation. Tests for shaping during reveal and movement.

### Phase 6 - Video export
- Frame-by-frame export with fonts preloaded. Compare export frames to preview frames.
- Tests: export a scene with Persian labels, 3D text, math and animation in both locales.

### Phase 7 - AI generation
- IR output tool schema with locale, direction, fonts and math in the capability descriptor.
- English, Persian and bilingual generation. Validate, dry-run render, reject missing glyphs.
- Tests: generated Persian scene renders correctly; generated English scene renders correctly.

### Phase 8 - i18n and typography test phase
Run the full acceptance list below in CI and in manual review. Add screenshots to the repo.

## 6. Test strategy

- Unit: bidi runs, shaping clusters, line breaks, formatters, IR schema, font fallback.
- Component: 2D and 3D text with golden snapshots for both locales.
- Scene: render the same IR in `en` and `fa`, check direction, alignment, axis placement.
- Export: decode exported frames and compare with preview frames (tolerance-based).
- AI: schema and dry-run checks for generated IR.
- Manual visual review with a native Persian reader for typography quality.

## 7. Acceptance criteria

A feature is complete only when all these pass. Unicode characters appearing on screen is not enough.

- Persian words with connected letters look correct, with correct joining.
- Persian sentences with English words follow the bidi algorithm.
- Persian text with equations and math symbols keeps equations in correct math layout.
- Persian and Latin digits look correct and stay inside their run.
- Long RTL paragraphs and multi-line labels wrap, align and space correctly.
- Persian text in 3D scenes shapes correctly (joining, marks, ZWNJ, bidi).
- Animated Persian text stays correct during creation, removal, letter/word reveal, movement, scale, rotation and camera moves.
- Exported video matches preview Persian text, fonts and direction.
- Switching English to Persian and back does not break existing scenes.
- All UI strings, menus, tooltips, errors and notifications come from the i18n catalogs.
- Scene IR carries locale, direction, typography and math without renderer-specific types.
- AI tools expose language and direction to the model and produce valid content in both languages.

## 8. Risks

- **Shaping in 3D**: most Three.js text helpers ignore HarfBuzz. Mitigation: own glyph path from shaped output; validated in phase 0.
- **Per-letter animation breaks joining**: mitigation: cluster-based reveal and re-shaping.
- **Font loss in export**: mitigation: self-hosted fonts, preload, block export until fonts are ready.
- **Math reordering in RTL**: mitigation: isolates and a separate math layout pass.
- **WebCodecs browser support**: mitigation: fallback encoder chosen in phase 0.
