# Spike 1: WebCodecs + mediabunny (EXPORT-001)

Date: 2026-12-24
Package: `mediabunny@1.66.8` (added to `dependencies`)
Spike page: `src/routes/spike-export/+page.svelte` (temporary; remove when EXPORT-002/003 land)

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
const blob = new Blob([target.buffer!], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' });
```

## Environment

- Headless Edge `158.0.0.0` (`HeadlessChrome/158.0.0.0`, Windows) driven through the Chrome DevTools Protocol.
- Flags: `--headless=new --disable-gpu --enable-unsafe-swiftshader` (software WebCodecs).
- `typeof VideoEncoder === 'undefined'` is false, `typeof OffscreenCanvas === 'undefined'` is false.
- No ffmpeg/ffprobe on this machine, so independent decode verification was **not** run.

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

## Pitfalls found

- `await output.getMimeType()` before any frames are added hung in headless Edge in this setup (the precise codec string never resolved before encoding started). Do **not** await it before adding frames in EXPORT-003; use the fixed format MIME (`video/mp4` / `video/webm`) or call it after `finalize()` where needed. This matches the type comment: the promise resolves only once the precise codec strings of all tracks are known.
- Timestamps passed to `CanvasSource.add` are **seconds**. The blueprint's microsecond frame timestamps are the WebCodecs `VideoFrame` convention; mediabunny converts them internally.
- `BufferTarget.buffer` is `null` until `finalize()` resolves.
- OffscreenCanvas works and avoids DOM layout side effects.

## Recommendation

- Use `mediabunny@1.66.8` + `CanvasSource` for EXPORT-002/003 as planned (ADR-012). Keep the H.264 MP4 path first and VP9 WebM as fallback; check `canEncodeVideo(codec, { width, height })` in preflight before creating the output.
- Feature-detect `VideoEncoder`, `OffscreenCanvas` and `canEncodeVideo`; show a localized preflight error when unsupported.
- Add a real decode/duration check (ffmpeg or browser `<video>`) in EXPORT-006; this spike could not run ffmpeg here, so duration 3.0 s and frame count were checked only by the encoder loop frame count, not by an independent decoder.

## Status

- EXPORT-001 acceptance: at least one MP4 path works in the pinned Chromium (yes), fallback list documented (MP4 H.264 -> WebM VP9 -> future MediaRecorder/PNG), API signatures recorded (above).
- Open: independent decode verification with ffmpeg (not installed on this machine) and a real non-headless browser run with hardware encoders.
