# Phase 0 - Persian text spike: decision record

Date: 2026-12-23. Route: `/spike` (temporary test route). Browser: Chromium 159 (`chrome-win64` from the Playwright cache), headless with SwiftShader. Platform: Windows, Bun 1.3.14.

## Decisions

| Area | Chosen tool / method | Result |
|---|---|---|
| Bidi (UAX #9) | `bidi-js` 1.1.0 | Pass. Mixed sentence runs come out in the right visual order, digits too. |
| Shaping | `harfbuzzjs` **1.3.0 (exact pin)** | Pass. Joining, ligatures, ZWNJ, marks and bidi runs shape correctly. |
| 3D text | Own mesh: HarfBuzz glyph outlines → `THREE.ShapePath` → `ExtrudeGeometry` | Pass. Used for 3D text in the stage and for the 2D overlay canvas. |
| troika (`@threlte/extras` `Text`) | Rejected as the core 3D text renderer | Partial. Renders joined Persian, but its own font parser logs 17 unsupported GPOS/GSUB lookup messages for Vazirmatn. It is not the same pipeline as 2D and export. |
| MSDF/SDF atlas | Deferred | Not tested. The glyph mesh is correct and fast enough for text blocks. Revisit only if glyph count or memory needs it, and only from the shaped glyph list. |
| Math (2D/HTML) | `katex` 0.19.1 with Unicode isolates (U+2066 / U+2069) and `dir="ltr"` + `unicode-bidi: isolate` | Pass. Inline and block math keep math layout inside a Persian RTL paragraph. |
| Math (3D) | Linear formula `x = (-b ± √(b² − 4ac)) / 2a` through the HarfBuzz glyph mesh (Vazirmatn has ± √ ² − = / ( ) and Latin letters) | Pass for a linear formula. Fraction/root layout in 3D (KaTeX output to mesh/texture) was not tested. Phase 4 task. |
| Fonts | Vazirmatn TTF (`vazirmatn` 33.0.3) copied to `static/fonts/` (Regular, Medium, Bold). DOM: `FontFace`. HarfBuzz: raw TTF bytes. upem 2048. | Pass. No missing glyphs in the samples. Self-hosted; no network font. |
| Export | Composite 2D canvas (WebGL canvas + overlay canvas) → `canvas.captureStream(30)` → `MediaRecorder` WebM VP9 | Pass for the prototype. 1280×720, 513,812 bytes, 2.90 s, plays in the browser and a frame decodes with ffmpeg. |
| WebCodecs | `VideoEncoder` exists in Chromium 159; `MediaRecorder` also reports `video/mp4` support | Not wired to a muxer in the spike. Phase 6 must test frame-by-frame WebCodecs + muxer (candidate: `mediabunny`) because MediaRecorder is real-time and does not step frames deterministically. |

## Evidence per sample (HarfBuzz 14.2.1 in harfbuzzjs 1.3.0, Vazirmatn Regular)

| Sample | Chars | Glyphs | Visual runs (left to right) |
|---|---|---|---|
| `سلام دنیا` | 9 | 8 | `rtl:"سلام دنیا"` (joining, one ligature) |
| `می‌روم، پژوهشگر چابک` (ZWNJ U+200C) | 20 | 20 | `rtl:"می‌روم، پژوهشگر چابک"` |
| `معادله E = mc² است` | 18 | 18 | `rtl:" است"` → `ltr:"E = mc²"` → `rtl:"معادله "` |
| `۱۲۳۴۵ 12345` | 11 | 11 | `ltr:"12345"` → `rtl:" "` → `ltr:"۱۲۳۴۵"` |
| `مُعَلِّم` (damma, fatha, shadda, kasra) | 8 | 7 | `rtl:"مُعَلِّم"` |
| `x = (-b ± √(b² − 4ac)) / 2a` (LTR) | 27 | 27 | `ltr:"x = (-b ± √(b² − 4ac)) / 2a"` |

3D mesh geometry: 86,988 vertices for the six lines above.

## What the screenshots show

- `3d-text.png` - stage. Blue: custom HarfBuzz mesh (6 lines). Orange: troika `Text` with the same font (3 lines). Right top: 2D overlay canvas drawn with the shaped glyph pipeline (title, mixed sentence, digits). Bottom left: equation.
- `3d-text.png` / `export-video-frame.png` - the blue 3D text shows joined letters, the ZWNJ gap in `می‌روم`, the RTL run order of `معادله E = mc² است`, Persian digits right of Latin digits, marks on `مُعَلِّم`, and the LTR equation.
- `math-rtl.png` - HTML + KaTeX in `dir="rtl"` with Vazirmatn: three-line RTL paragraph with an English word and ۱۲۳ / 456, inline `E = mc²` in the RTL sentence (isolated LTR), block fraction equation.
- `math-ltr.png` - the same math in an English LTR paragraph with Persian digits in an inline RTL span.
- `export-video-frame.png` and `export-frame-ffmpeg.png` - decoded frame from `export-sample.webm` (independent ffmpeg decode). The same text, shaping, fonts and layout as the preview frame. The video frame has a small control overlay because it is a browser screenshot of the `<video>` element; the ffmpeg frame has no controls.

## Findings that change the plan

1. **harfbuzzjs version.** `harfbuzzjs@1.6.4` (latest) returned unshaped code points and zero advances in our Node test with Vazirmatn: `سلام` gave codepoints 1587, 1604, 1575, 1605 (clusters 0..3) and all advances 0; `font.glyphHAdvance()` was 0 too. `1.3.0` gave glyphs 718, 1302, 1218 with advances 1218, 1234, 1615. The API is the same, but in 1.3.0 `Direction` is a numeric enum (`hb.Direction.LTR` / `.RTL`). `package.json` pins `"harfbuzzjs": "1.3.0"` (no caret). Recheck newer versions in phase 2; switch only after the same samples pass.
2. **Wasm loading with Vite.** harfbuzzjs loads `harfbuzz.wasm` with `new URL('harfbuzz.wasm', import.meta.url)`. `vite.config.ts` has `optimizeDeps.exclude: ['harfbuzzjs']` so the dev server serves the module unchanged. On the server, never import harfbuzzjs: load it with a dynamic `import('harfbuzzjs')` in browser-only code.
3. **WebGL capture needs `preserveDrawingBuffer: true`.** Pass `createRenderer` to `<Canvas>` with that flag, or `drawImage(webglCanvas)` gives an empty frame.
4. **Troika is partial.** troika-three-text (bundled with `@threlte/extras` 9.25.1, 0.54.x) includes Arabic joining and bidi-js, but its bundled font parser logged these messages with Vazirmatn: `unsupported GPOS table LookupType 1 format 2`, `8 format 3`; `unsupported GSUB table LookupType 1 format 2`, `5 format 1`, `6 format 2`. The samples looked visually correct, but coverage depends on the font's lookup types and it does not share the pipeline with 2D and export. Do not use it for production text.
5. **SvelteKit 3 module names.** This project uses SvelteKit 3.7: `browser` comes from `$app/env` (not `$app/environment`). Path aliases come from `package.json` `imports` (`#lib/*`); a `.ts` import needs the extension (`#lib/spike/font.ts`), `allowImportingTsExtensions` is already on.
6. **Troika-style notes on text layout.** The spike shapes single lines only. Wrapping and alignment of shaped RTL paragraphs (3D and canvas overlay) are phase 2 tasks. The 3D block centers each line; real alignment (right for RTL) is phase 2.

## Dependencies (changed in package.json)

- Added (runtime): `bidi-js@1.1.0`, `harfbuzzjs@1.3.0` (exact), `katex@0.19.1`, `vazirmatn@33.0.3`.
- Removed: `opentype.js`, `@fontsource-variable/vazirmatn` (HarfBuzz gives glyph outlines directly; the fontsource WOFF2 files are not usable for HarfBuzz/HarfBuzz TTF path in this setup).
- Lockfile: `bun.lock` only. `package-lock.json` was removed; package manager is Bun.
- Fonts committed: `static/fonts/Vazirmatn-Regular.ttf`, `-Medium.ttf`, `-Bold.ttf` (SIL OFL, see `node_modules/vazirmatn/OFL.txt` if needed in phase 1).

## Spike files (removed in Phase 1)

The temporary `/spike` route and `src/lib/spike/**` are removed. The good parts now live in:

- `src/lib/core/text/` - font registry/browser loader, itemize, bidi, HarfBuzz shaping, single-line layout, coverage, Persian fixtures.
- `src/lib/render/overlay/` - canvas glyph renderer and overlay renderer.
- `src/lib/render/threlte/` - text mesh, geometry/material bridge, binder, `SceneView.svelte`.
- `tests/fixtures/scenes/phase1-slice.eduscene.json` - hand-written Phase 1 slice scene (sphere, arrow, English and Persian text).

The prototype files were `src/routes/spike/+page.svelte`, `src/lib/spike/SpikeContent.svelte`, `SpikeScene.svelte`, `font.ts`, `shaping.ts`, `canvasText.ts`, `threeText.ts`, `samples.ts`; see git history before this change for their source.

## Open items for later phases

- Phase 2: RTL line wrapping and alignment, multi-line layout, missing-glyph detection, fallback font stack, RTL parentheses test (mirroring is implemented via `bidi.getMirroredCharacter` but no sample contains brackets inside RTL text).
- Phase 4: 3D math with proper layout (fractions, roots) - KaTeX output to texture or shaped mesh.
- Phase 5: letter/word reveal animations from shaped clusters.
- Phase 6: frame-by-frame WebCodecs + muxer vs MediaRecorder; verify exported frames match preview frames.
- Phase 2: recheck harfbuzzjs > 1.3.0.
