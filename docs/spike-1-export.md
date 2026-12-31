# Spike 1: WebCodecs + mediabunny (EXPORT-001)

Date: 2026-12-24 (decode check added 2026-12-25)
Package: `mediabunny@1.66.8` (added to `dependencies`)
Spike page: `src/routes/spike-export/+page.svelte` (removed in Phase 10, 2026-12-30, when EXPORT-002/003 landed)
Automated check: `tests/visual/export-spike.spec.ts` (removed with the page; replaced by `tests/visual/export.spec.ts`)
Superseded by: `docs/modules/export.md` (Phase 10 pipeline, dialog and tests)

## Question

Can the target Chromium encode a canvas frame sequence to MP4 (H.264) and WebM (VP9) with WebCodecs + `mediabunny`, at 1080p30, 1080p60 and 1440p30, with acceptable speed? Which API signatures and limits must EXPORT-003 use?

## API verified from installed types

Signatures read from `node_modules/mediabunny/dist/modules/src/*.d.ts` (v1.66.8):

- `new Output({ format: new Mp4OutputFormat() | new WebMOutputFormat(), target: new BufferTarget() })`
  - `Output.start(): Promise<void>`, `Output.finalize(): Promise<void>`, `Output.cancel(): Promise<void>`, `Output.getMimeType(): Promise<string>`
  - `Output.addVideoTrack(source: VideoSource, metadata?: VideoTrackMetadata): OutputVideoTrack`
  - `VideoTrackMetadata` includes `frameRate?: number`
  - `BufferTarget.buffer: ArrayBuffer | null` is set after `finalize()`
- `new CanvasSource(canvas: HTMLCanvasElement | OffscreenCanvas, encodingConfig: VideoEncodingConfig)`
  - `CanvasSource.add(timestamp: number, duration?: number, encodeOptions?: VideoEncoderEncodeOptions): Promise<void>`
  - Timestamps and durations are in **seconds** (not microseconds); `add` resolves when the encoder can take more frames (backpressure).
  - `VideoEncodingConfig`: `codec: VideoCodec` (`'avc' | 'hevc' | 'vp9' | 'av1' | 'vp8' | 'prores'`), `quality?: Quality` (for example `new Quality('medium')`), `keyFrameInterval?: number` (seconds, default 2), `sizeChangeBehavior?: 'deny' | 'passThrough' | 'fill' | 'contain' | 'cover'`.
- Support checks: `canEncodeVideo(codec, { width, height }): Promise<boolean>`, `getFirstEncodableVideoCodec(codecs, options)`.
- `Mp4OutputFormat` supports `avc`; `WebMOutputFormat` supports `vp9`. MIME strings in the spike are `video/mp4` and `video/webm`.
- Decode check APIs used by the spike page: `new Input({ source: new BufferSource(buffer), formats: ALL_FORMATS })`, `Input.getPrimaryVideoTrack()`, `new VideoSampleSink(track).samples()`, `sample.close()`, `Input.computeDuration()`, `Input.dispose()`.

Minimal snippet used by the spike page:

```ts
const target = new BufferTarget();
const output = new Output({
	format: format === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(),
	target
});
const source = new CanvasSource(canvas, {
	codec,
	quality: new Quality('medium'),
	keyFrameInterval: 2,
	sizeChangeBehavior: 'deny'
});
output.addVideoTrack(source, { frameRate: rate });
await output.start();
for (let i = 0; i < frames; i++) {
	drawFrame(ctx, i, frames, w, h);
	await source.add(i / rate, 1 / rate);
}
await output.finalize();
const buffer = target.buffer!;
const blob = new Blob([buffer], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' });
```

## Environment

- Headless Edge `158.0.0.0` (`HeadlessChrome/158.0.0.0`, Windows) driven through the Chrome DevTools Protocol (spike) and Playwright (`channel: 'msedge'`, flags `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`).
- Flags: `--headless=new --disable-gpu --enable-unsafe-swiftshader` (software WebCodecs).
- `typeof VideoEncoder === 'undefined'` is false, `typeof OffscreenCanvas === 'undefined'` is false.
- No ffmpeg/ffprobe were on PATH during the spike. Independent decode was done with mediabunny's own decoder (see below). In Phase 10 the Freebuff runtime provides ffmpeg/ffprobe 6.1.1; `tests/visual/export.spec.ts` now runs independent ffprobe/ffmpeg checks when they are on PATH.

## Results

Codec support at 1920x1080 (`canEncodeVideo`):

| Codec | Supported |
|---|---|
| avc (H.264) | yes |
| vp9 | yes |
| av1 | yes |
| hevc | no |

Encode matrix (synthetic frames: moving circle, frame counter, Persian text `بردار و کره`, 2 s keyframe interval, medium quality):

| Case | Frames | Time | Output size | MIME |
|---|---|---|---|---|
| mp4 avc 1920x1080@30, 3 s | 90 | 801 ms | 304,159 bytes | video/mp4 |
| mp4 avc 1920x1080@60, 3 s | 180 | 1,225 ms | 613,137 bytes | video/mp4 |
| mp4 avc 2560x1440@30, 3 s | 90 | 1,226 ms | 351,923 bytes | video/mp4 |
| webm vp9 1920x1080@30, 3 s | 90 | 893 ms | 86,673 bytes | video/webm |

Small check run (640x360, 1 s): avc@30 67 ms / 29,260 bytes; avc@60 74 ms / 47,294 bytes; avc 2560x1440@30 693 ms / 172,234 bytes; vp9@30 133 ms / 9,118 bytes.

All 4/4 cases of the default matrix succeeded. The spike page reports `Done: 4/4 encodes succeeded`.

### Independent decode check (2026-12-25)

The spike page now decodes each finished buffer back with mediabunny (`Input` + `VideoSampleSink`), counts the decoded frames and computes the decoded duration with `computeDuration()`. A case is `ok` only when the decoded frame count equals the encoded frame count and the decoded duration is within 0.15 s of the target.

Run `bunx playwright test tests/visual/export-spike.spec.ts` (640x360, 1 s, headless Edge, software WebCodecs):

| Case | Encoded | Decoded | Duration | Time | Size |
|---|---|---|---|---|---|
| mp4 avc 640x360@30, 1 s | 30 | 30 | 1.00 s | 282 ms | 29,260 bytes |
| mp4 avc 640x360@60, 1 s | 60 | 60 | 1.00 s | 441 ms | 47,094 bytes |
| mp4 avc 2560x1440@30, 1 s | 30 | 30 | 1.00 s | 1,823 ms | 159,023 bytes |
| webm vp9 640x360@30, 1 s | 30 | 30 | 1.00 s | 246 ms | 9,584 bytes |

All 4/4 cases encode and decode back with the right frame count and duration. The test asserts `Done: 4/4 encodes succeeded` and the decoded counts.

## Pitfalls found

- `await output.getMimeType()` before any frames are added hung in headless Edge in this setup (the precise codec string never resolved before encoding started). Do **not** await it before adding frames in EXPORT-003; use the fixed format MIME (`video/mp4` / `video/webm`) or call it after `finalize()` where needed. This matches the type comment: the promise resolves only once the precise codec strings of all tracks are known.
- Timestamps passed to `CanvasSource.add` are **seconds**. The blueprint's microsecond frame timestamps are the WebCodecs `VideoFrame` convention; mediabunny converts them internally.
- `BufferTarget.buffer` is `null` until `finalize()` resolves.
- OffscreenCanvas works and avoids DOM layout side effects.
- `Input` needs its own copy of the buffer (`buffer.slice(0)`) for the decode check; it does not take ownership of the encoder's buffer.
- In the Playwright test, wait for `page.waitForLoadState('networkidle')` before the first click. SvelteKit shows the server-rendered button before hydration, so an early click does nothing.

## Recommendation

- Use `mediabunny@1.66.8` + `CanvasSource` for EXPORT-002/003 as planned (ADR-012). Keep the H.264 MP4 path first and VP9 WebM as fallback; check `canEncodeVideo(codec, { width, height })` in preflight before creating the output.
- Feature-detect `VideoEncoder`, `OffscreenCanvas` and `canEncodeVideo`; show a localized preflight error when unsupported.
- Keep a decode/duration check in EXPORT-006. The mediabunny decode check above needs no ffmpeg. An ffmpeg/ffprobe check is still useful on machines that have it.

## Status

- EXPORT-001 acceptance: at least one MP4 path works in the pinned Chromium (yes), fallback list documented (MP4 H.264 -> WebM VP9 -> future MediaRecorder/PNG), API signatures recorded (above), independent decode/frame-count/duration check passes for MP4 H.264 and WebM VP9 in headless Edge (above).
- Phase 10 closed the ffmpeg item: `tests/visual/export.spec.ts` decodes the exported MP4 and WebM with ffprobe/ffmpeg 6.1.1 (codec, resolution, fps, frame count, duration, full decode, frame compare at 2.0 s) and skips those checks with a test annotation when ffmpeg is not on PATH. Frame counts and durations are also verified with mediabunny in the browser. Open: no real non-headless browser run with hardware encoders.
