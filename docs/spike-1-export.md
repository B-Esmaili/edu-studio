# Spike 1: WebCodecs + mediabunny export pre-spike (EXPORT-001)

Date: 2026-12-25. Result: **primary path works**. `mediabunny@1.66.8` (added as a dependency) encodes a canvas sequence to H.264 MP4 and VP9 WebM with WebCodecs in the pinned Playwright Chromium. The temporary spike page and runner were removed after the measurements.

## Environment

- Browser: Playwright Chromium `Chrome/161.0.8219.4` on Windows, headless, software rendering (`--use-angle=swiftshader`, `--enable-unsafe-swiftshader`). No hardware encoder.
- Package: `mediabunny@1.66.8`. API read from `node_modules/mediabunny/dist/modules/src/*.d.ts` (not from memory).
- Verification: `ffprobe` (FFmpeg 9.0.2) on the written files.
- Frames: 1920x1080 synthetic canvas with changing gradient, circle, progress bar and text per frame.

## API excerpt (installed types, mediabunny 1.66.8)

```ts
import {
  Output, BufferTarget, CanvasSource, Mp4OutputFormat, WebMOutputFormat,
  QUALITY_HIGH, canEncodeVideo, getFirstEncodableVideoCodec
} from 'mediabunny';

const format = container === 'mp4'
  ? new Mp4OutputFormat({ fastStart: 'in-memory' })
  : new WebMOutputFormat();
const target = new BufferTarget();
const output = new Output({ format, target });
const source = new CanvasSource(canvas, {
  codec: 'avc',                 // 'avc' | 'vp9' | 'av1'
  quality: QUALITY_HIGH,        // replaces deprecated `bitrate`
  keyFrameInterval: 2           // seconds (default 2)
});
output.addVideoTrack(source, { frameRate: fps });
await output.start();
for (let i = 0; i < frames; i++) {
  drawFrame(ctx, i);
  // add(timestampSeconds, durationSeconds): mediabunny creates the VideoFrame,
  // encodes it, timestamps it and resolves when ready for the next sample.
  await source.add(i / fps, 1 / fps);
}
await output.finalize();
const bytes = new Uint8Array(target.buffer!); // ArrayBuffer | null -> set on finalize
```

Signatures checked in the installed `.d.ts` files:

- `new Output({ format, target })`; `output.addVideoTrack(source, metadata?)`; `output.start(): Promise<void>`; `output.finalize(): Promise<void>`; `format.mimeType: string`.
- `new CanvasSource(canvas, config)`; `source.add(timestamp: number, duration?: number): Promise<void>` (seconds, not microseconds).
- `canEncodeVideo(codec, { width, height, quality?, bitrate?, frameRate? })` and `getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], options)`.
- `new BufferTarget({})` holds the whole file in memory (`buffer` is `null` until `finalize()`).

## Support results (measured in pinned Chromium)

| Check | Result |
|---|---|
| `typeof VideoEncoder` | present |
| `canEncodeVideo('avc' / 'vp9' / 'av1')` 1920x1080@30 | true / true / true |
| `canEncodeVideo(...)` 1920x1080@60 | true / true / true |
| `canEncodeVideo(...)` 2560x1440@30 | true / true / true |
| `getFirstEncodableVideoCodec(['avc','vp9','av1'])` 1080p30 | `avc` |
| `VideoEncoder.isConfigSupported('avc1.42001f')` | **false** |
| `VideoEncoder.isConfigSupported('vp09.00.10.08')` | true |
| `VideoEncoder.isConfigSupported('av01.0.08M.08')` | true |
| `MediaRecorder.isTypeSupported('video/webm;codecs=vp9')` | true |
| `MediaRecorder.isTypeSupported('video/webm;codecs=vp8')` | true |
| `MediaRecorder.isTypeSupported('video/mp4;codecs=avc1.42E01E')` | true |

Pitfall: do not use `VideoEncoder.isConfigSupported` with a baseline H.264 string (`avc1.42001f`) as the export gate. It reports `false` here although mediabunny encodes H.264 High fine. Use mediabunny `canEncodeVideo` / `getFirstEncodableVideoCodec` instead.

## Encode results (software encoder, headless Chromium)

| Run | Frames | Output bytes | Encode time | Speed | ffprobe check |
|---|---|---|---|---|---|
| H.264 MP4 1920x1080@30, 3.0 s | 90 | 284,795 | 7,256 ms | ~12.4 fps (80.6 ms/frame) | `h264`, profile High, 30/1 fps, 90 frames, duration **3.000000 s** |
| VP9 WebM 1920x1080@30, 3.0 s | 90 | 134,710 | 7,219 ms | ~12.5 fps (80.2 ms/frame) | `vp9`, profile 0, 30/1 fps, 90 frames |
| H.264 MP4 1920x1080@60, 2.0 s | 120 | 375,553 | 9,873 ms | ~12.2 fps (82.3 ms/frame) | `h264`, 60/1 fps, 120 frames, duration **2.000000 s** |
| H.264 MP4 2560x1440@30, 1.0 s | 30 | 198,179 | 4,039 ms | ~7.4 fps (134.6 ms/frame) | `h264`, 30/1 fps, 30 frames, duration **1.000000 s** |

- Output MIME types from `format.mimeType`: `video/mp4`, `video/webm`.
- Container durations from frame timestamps are exact (`i / fps`); no dropped frames. VP9 WebM shows `duration=N/A` in ffprobe's per-stream fields (WebM duration lives in the Segment Info element; the decoded frame count is 90).
- Speed is software encoding only (SwiftShader, no GPU). 3 s of 1080p30 encodes in ~7.3 s, inside the EXPORT-003 acceptance target (under 15 s on CI hardware). A GPU encoder should be faster.
- Backpressure: `await source.add(...)` is the backpressure point. `CanvasSource` keeps its encoder internal (`encodeQueueSize` is not exposed on the source), so the spike could not read a queue depth; EXPORT-003 should rely on awaiting `add()` and, if a depth is needed, use `VideoSampleSource`/a direct `VideoEncoder` wrapper.
- Keyframes: `keyFrameInterval` is in seconds (2 = the `2 × fps` frames rule in section 18.3).

## Recommendation for EXPORT-003

1. Use `mediabunny` as the primary encoder/muxer (keep the dependency, version `1.66.8` in `package.json`).
2. Preflight with `getFirstEncodableVideoCodec(['avc', 'vp9'], { width, height, frameRate })` (H.264 MP4 first, VP9 WebM fallback). Add AV1 only as an explicit option.
3. Build one `Output` per export with `Mp4OutputFormat({ fastStart: 'in-memory' })` or `new WebMOutputFormat()`, a `BufferTarget`, and one `CanvasSource` on the composed export canvas. Step `t = frame / fps`, call `await source.add(t, 1 / fps)` for backpressure, then `finalize()` and read `target.buffer`.
4. Keep the fallback list: WebCodecs + mediabunny (works here) -> `MediaRecorder` (supported MIME types listed above) -> PNG sequence -> ffmpeg.wasm (emergency).
5. Memory: `BufferTarget` keeps the whole file in memory; keep the 5 minute warning for 1080p and plan a stream target later.
