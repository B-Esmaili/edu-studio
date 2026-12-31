# Deterministic video export (Phase 10)

Phase 10 implements EXPORT-002..006 and STUDIO-007: exact-size deterministic
frame stepping, H.264 MP4 encoding with VP9 WebM fallback (mediabunny +
WebCodecs), PNG sequence (ZIP) and MediaRecorder fallbacks, progress, cancel,
retries, localized preflight errors, the studio export dialog, tests and docs.
The temporary `/spike-export` page and spike test were removed.

## Source files

| File | Role |
|---|---|
| `src/lib/core/export/presets.ts` | Presets (`standard` 1080p30, `smooth` 1080p60, `cinema` 1080p24, `qhd` 1440p30, `qhd60` 1440p60), `getExportPreset`, `resolveExportPreset` |
| `src/lib/core/export/timing.ts` | `frameCountFor`, `frameTime`, `frameTimestampUs`, `frameDurationUs`, `keyFrameIntervalFrames`, `isKeyFrame`, `createExportPlan`, `KEYFRAME_INTERVAL_SECONDS = 2`, `LONG_EXPORT_SECONDS = 300` |
| `src/lib/core/export/preflight.ts` | `checkExportPreflight` with `ExportMode` (`video`, `png`, `recorder`), issue codes and localized `messageKey` |
| `src/lib/core/export/retry.ts` | `runExportAttempts(attempt, retries, onRetry, shouldRetry)`; retries are clamped to `MAX_EXPORT_RETRIES = 2` |
| `src/lib/core/export/zip.ts` | Deterministic store-method ZIP writer (`crc32`, `createZip`) and `pngSequenceName` (`frame-00001.png`) |
| `src/lib/render/export/frameRenderer.ts` | Exact-size renderer (`dpr = 1`): Three `WebGLRenderer` (`preserveDrawingBuffer`), `SceneBinder`, overlay canvas and compose canvas; `renderAt(t)` uses `runtime.evaluate(t, params, { contentLocale, hidden })` |
| `src/lib/render/export/pipeline.ts` | `preflightExport`, `exportScene`, `chooseRecorderMime`; modes `video` (MP4 H.264 then WebM VP9), `png`, `recorder`; progress, abort and retries |
| `src/lib/render/export/verify.ts` | mediabunny decode helpers for tests (`decodeExport`, `decodeExportFrame`) |
| `src/lib/ui/ExportDialog.svelte` | Studio dialog: preset, format, preflight summary/errors/warnings, progress, Start/Cancel/Close, download link |
| `src/routes/+page.svelte` | Header "Export video" button and dialog wiring (runtime, fonts, registry, locale, parameters, hidden nodes) |
| `src/lib/core/i18n/catalogs/{en,fa}.ts` | `export.*` keys (both catalogs) |

## EXPORT-002: export runtime

- Every frame renders at exact export pixels (`preset.width × preset.height`,
  `setPixelRatio(1)`), composed from the WebGL canvas and overlay canvas.
- Stepping is `t = i / fps` for `i = 0 .. frameCount - 1`, with
  `frameCount = max(1, round(duration * fps))`; keyframes are placed every 2 s.
- The renderer is disposed in `finally` on success, error and cancel. The live
  preview canvas is not resized; preview state is untouched by export.

## EXPORT-003: encode and mux

- `preflightExport` checks scene errors, missing glyphs, browser support, canvas
  2D support, codec support and duration before any encoding starts.
- Codec order: `canEncodeVideo('avc', { width, height })` → MP4; else
  `canEncodeVideo('vp9', { width, height })` → WebM.
- `mediabunny` `Output` + `CanvasSource` with `Quality('medium')`,
  `keyFrameInterval: 2`, `sizeChangeBehavior: 'deny'`. `source.add(t, 1/fps)` is
  awaited per frame, which is the encoder/muxer backpressure gate.
- `await output.getMimeType()` is not called before frames are added (hangs in
  headless Edge, see `docs/spike-1-export.md`). The blob MIME is fixed by
  container (`video/mp4` / `video/webm`).
- Progress events report `phase`, `frame`, `totalFrames`, `ratio`, `attempt` and
  `elapsedMs`; at most 10-frame steps (or every 1 % for long exports).
- Boundary: `render/export` may import `mediabunny`; `core/export` may import
  `core/i18n` for typed message keys (`tests/contracts/boundaries.test.ts`).

## EXPORT-004: progress, cancel, retries and fallbacks

- AbortSignal cancels before/after each frame and inside waits; partial encoder
  output is cancelled and discarded. A cancelled export returns
  `{ ok: false, cancelled: true, code: 'EXPORT_CANCELLED' }` with no blob.
- `retries` (default 1) restarts an attempt from frame 0; progress reports
  `phase: 'retry'` with the next attempt number.
- PNG sequence mode writes `frame-00001.png …` into a deterministic ZIP (store
  method, fixed DOS date 1980-01-01) with CRCs.
- Recorder mode uses `canvas.captureStream(fps)` and `MediaRecorder` in real
  time with the first supported MIME type (`vp9`, `vp8`, `webm`, `mp4`).

## EXPORT-005 / STUDIO-007: export dialog and preflight errors

- The studio header opens `ExportDialog.svelte`. The dialog runs preflight on
  open and on preset/format change and disables Start while checking or after
  any error.
- Issue codes: `EXPORT_BROWSER_UNSUPPORTED`, `EXPORT_CODEC_UNSUPPORTED`,
  `EXPORT_CANVAS_UNAVAILABLE`, `EXPORT_NO_FRAMES`, `EXPORT_SCENE_ERRORS`,
  `EXPORT_MISSING_GLYPHS` (errors) and `EXPORT_LONG` (warning, non-blocking).
  Messages use `export.error*` / `export.warnLong` keys in English and Persian.
- Start shows a progress bar and localized phase text; Cancel aborts; Close is
  disabled while busy. On success a download link appears (`scene.mp4`,
  `scene.webm` or `scene.zip`).

## EXPORT-006: tests and evidence

- Unit (`tests/unit/export/export.test.ts`, 13 tests): presets, frame timing and
  keyframes, preflight error/warning paths, retry helper, CRC32/ZIP determinism,
  PNG names.
- Browser (`tests/visual/export.spec.ts`, 7 tests):
  1. 1080p30, 3 s scene through the dialog: 90 decoded frames, duration 3.0 s
     (±0.06), 1920×1080, codec `avc`, blob ~212 KB. Decoded frames vs preview
     downscaled to 320×180 differ on ~0.8 % of pixels (RGB sum delta > 72,
     limit 0.12) with mean absolute per-channel difference 0.52–0.63 of 255
     (limit 8) at t = 0.5, 1.0 and 2.0 s. Wall time in headless Edge with
     SwiftShader: **10.6–13.3 s** (test asserts < 15 s).
  2. Section 18.6 Persian scene (Persian 3D text, overlay title with an English
     term, inline math, a moving vector, a draw and a reveal) in `fa` content
     language: 90 decoded frames, 3.00 s, 1920×1080, `avc`; decoded frames match
     the preview at t = 0.5, 1.0 and 2.0 s (ratio ~0.006–0.009, mean abs
     0.46–0.54); the visual golden `tests/visual/__goldens__/export-fa-t1.0.png`
     is stored from the decoded export frame at t = 1.0.
  3. 60 fps preset: 60 decoded frames at 1.0 s, 1920×1080; then WebCodecs removed
     (`VideoEncoder = undefined`) shows the localized preflight error and
     disables Start.
  4. VP9 WebM fallback: `VideoEncoder.isConfigSupported` rejects `avc` before the
     page loads; the dialog exports `scene.webm` with codec `vp9`, 30 frames at
     1.0 s, 1920×1080.
  5. Missing glyphs: a title with characters absent from the loaded fonts blocks
     export with the localized `EXPORT_MISSING_GLYPHS` message ("Export blocked:
     … character(s) have no glyph in the loaded fonts.") and disables Start.
  6. Cancel at ≥ 40 %: status shows "Export cancelled.", no download link, dialog
     closes and the preview still renders.
  7. PNG sequence ZIP contains `frame-00001.png … frame-00030.png`;
     MediaRecorder fallback produces a `video/*` blob.
- Verification uses mediabunny decode in the same browser (`verify.ts`). The
  MP4 and WebM tests also run independent checks with ffmpeg/ffprobe 6.1.1
  (available from the Freebuff runtime PATH on this machine) and skip them with
  a test annotation when the tools are not on PATH: codec (`h264` / `vp9`),
  resolution, fps, frame count, `duration = frames / fps` within one frame, a
  full `ffmpeg` decode frame count, and a frame extracted at 2.0 s compared to
  the preview (ratio 0.0080, mean abs 0.83 for the English MP4). A non-headless
  hardware-encoder run was not done. Hardware notes: headless Edge 158 with
  software WebGL and WebCodecs.
- Full checks run on 2026-12-31: `bun run check` 0 errors/warnings; Vitest 645
  tests passed; Playwright 21 tests passed (14 studio + 7 export).
