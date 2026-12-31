// Deterministic video export pipeline (EXPORT-002..004, docs sections 18.3-18.4).
//
// Frames are stepped at t = i / fps with exact export size rendering (dpr 1).
// Video uses mediabunny CanvasSource + Output: H.264 in MP4 first, VP9 in WebM
// fallback. PNG sequence (ZIP, store method) and MediaRecorder are fallbacks.
// All browser APIs are only touched inside functions, so importing this module
// during SSR is safe.

import {
	BufferTarget,
	CanvasSource,
	Mp4OutputFormat,
	Output,
	Quality,
	WebMOutputFormat,
	canEncodeVideo
} from 'mediabunny';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import type { SceneRuntime } from '../../core/scene/runtime.ts';
import type { FontProvider } from '../../core/text/types.ts';
import {
	checkExportPreflight,
	type ExportIssueCode,
	type ExportMode,
	type ExportPreflightIssue,
	type ExportPreflightResult
} from '../../core/export/preflight.ts';
import {
	resolveExportPreset,
	type ExportPreset,
	type ExportPresetId
} from '../../core/export/presets.ts';
import { runExportAttempts } from '../../core/export/retry.ts';
import {
	KEYFRAME_INTERVAL_SECONDS,
	createExportPlan,
	frameTime,
	type ExportPlan
} from '../../core/export/timing.ts';
import { createZip, pngSequenceName, type ZipEntry } from '../../core/export/zip.ts';
import { createExportFrameRenderer } from './frameRenderer.ts';

export type ExportVideoCodec = 'avc' | 'vp9';
export type ExportContainer = 'mp4' | 'webm';
export type ExportFileContainer = ExportContainer | 'zip' | 'recorder';

export interface ExportProgress {
	phase: 'preflight' | 'rendering' | 'finalizing' | 'recording' | 'retry' | 'done';
	frame: number;
	totalFrames: number;
	ratio: number;
	attempt: number;
	elapsedMs: number;
}

export interface ExportRequest {
	runtime: SceneRuntime;
	fonts: FontProvider;
	registry?: ModuleRegistry;
	preset: ExportPresetId | ExportPreset;
	/** Default 'video' (MP4 H.264, then WebM VP9 fallback). */
	mode?: ExportMode;
	signal?: AbortSignal;
	onProgress?: (progress: ExportProgress) => void;
	contentLocale?: string;
	params?: Record<string, unknown>;
	hidden?: readonly string[];
	/** Export duration in seconds. Default: runtime.duration. */
	duration?: number;
	/** Retries after a failed attempt; each retry restarts from frame 0. Default 1. */
	retries?: number;
}

export interface ExportSuccess {
	ok: true;
	cancelled: false;
	mode: ExportMode;
	blob: Blob;
	mime: string;
	container: ExportFileContainer;
	codec: string;
	width: number;
	height: number;
	fps: number;
	frameCount: number;
	duration: number;
	bytes: number;
	elapsedMs: number;
	attempts: number;
	plan: ExportPlan;
	warnings: ExportPreflightIssue[];
}

export interface ExportFailure {
	ok: false;
	cancelled: boolean;
	mode: ExportMode;
	code: ExportIssueCode | 'EXPORT_CANCELLED' | 'EXPORT_FAILED';
	detail?: string;
	issues: ExportPreflightIssue[];
	elapsedMs: number;
	attempts: number;
}

export type ExportResult = ExportSuccess | ExportFailure;

export interface ExportPreflightOptions {
	runtime: SceneRuntime;
	preset: ExportPresetId | ExportPreset;
	mode?: ExportMode;
	duration?: number;
	contentLocale?: string;
	params?: Record<string, unknown>;
}

export interface ExportPreflightReport {
	preflight: ExportPreflightResult;
	preset: ExportPreset;
	plan: ExportPlan;
	mode: ExportMode;
	codec?: ExportVideoCodec;
	container?: ExportContainer;
}

class ExportCancelledError extends Error {
	constructor() {
		super('Export cancelled.');
		this.name = 'ExportCancelledError';
	}
}

/** Best MediaRecorder MIME type available in this browser, if any. */
export function chooseRecorderMime(): string | undefined {
	if (typeof MediaRecorder === 'undefined') return undefined;
	const candidates = [
		'video/webm;codecs=vp9',
		'video/webm;codecs=vp8',
		'video/webm',
		'video/mp4'
	];
	return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

function hasCanvas2d(): boolean {
	if (typeof document === 'undefined') return false;
	try {
		return document.createElement('canvas').getContext('2d') !== null;
	} catch {
		return false;
	}
}

async function canEncode(codec: ExportVideoCodec, width: number, height: number): Promise<boolean> {
	if (typeof VideoEncoder === 'undefined') return false;
	try {
		return await canEncodeVideo(codec, { width, height });
	} catch {
		return false;
	}
}

/**
 * Preflight: font/glyph and scene checks, frame plan, and browser codec
 * detection. No encoding starts before this returns ok.
 */
export async function preflightExport(options: ExportPreflightOptions): Promise<ExportPreflightReport> {
	const mode = options.mode ?? 'video';
	const preset = resolveExportPreset(options.preset);
	const duration = options.duration ?? options.runtime.duration;
	const plan = createExportPlan(preset, duration);
	const canvas2d = hasCanvas2d();

	let codec: ExportVideoCodec | undefined;
	let container: ExportContainer | undefined;
	let browserSupported = false;
	let codecSupported = false;
	let mediaRecorder = false;

	if (mode === 'video') {
		browserSupported = typeof VideoEncoder !== 'undefined';
		if (browserSupported) {
			if (await canEncode('avc', preset.width, preset.height)) {
				codec = 'avc';
				container = 'mp4';
			} else if (await canEncode('vp9', preset.width, preset.height)) {
				codec = 'vp9';
				container = 'webm';
			}
		}
		codecSupported = codec !== undefined;
	} else if (mode === 'png') {
		browserSupported =
			typeof HTMLCanvasElement !== 'undefined' &&
			typeof HTMLCanvasElement.prototype.toBlob === 'function';
		codecSupported = browserSupported && canvas2d;
	} else {
		mediaRecorder = typeof MediaRecorder !== 'undefined';
		browserSupported =
			mediaRecorder &&
			typeof HTMLCanvasElement !== 'undefined' &&
			typeof HTMLCanvasElement.prototype.captureStream === 'function';
		codecSupported = browserSupported && chooseRecorderMime() !== undefined;
	}

	const textDiagnostics = options.runtime.textDiagnostics(0, options.params, {
		...(options.contentLocale ? { contentLocale: options.contentLocale } : {})
	});
	const missingGlyphs = textDiagnostics.filter((item) => item.code === 'TEXT_GLYPH_MISSING').length;
	const sceneIssues = [
		...options.runtime.issues,
		...textDiagnostics.filter((item) => item.code !== 'TEXT_GLYPH_MISSING')
	];
	const preflight = checkExportPreflight({
		preset,
		duration,
		mode,
		capabilities: { browserSupported, codecSupported, canvas2d, mediaRecorder },
		sceneIssues,
		missingGlyphs
	});
	return {
		preflight,
		preset,
		plan,
		mode,
		...(codec !== undefined ? { codec } : {}),
		...(container !== undefined ? { container } : {})
	};
}

function formatOf(container: ExportContainer): Mp4OutputFormat | WebMOutputFormat {
	return container === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat();
}

function progressReporter(
	onProgress: ExportRequest['onProgress'],
	phase: ExportProgress['phase'],
	totalFrames: number,
	attempt: number,
	startedAt: number
): (frame: number) => void {
	const step = Math.max(1, Math.min(10, Math.floor(totalFrames / 100) || 1));
	return (frame: number) => {
		if (onProgress === undefined) return;
		if (frame % step !== 0 && frame !== totalFrames - 1) return;
		onProgress({
			phase,
			frame: Math.min(totalFrames, frame + 1),
			totalFrames,
			ratio: totalFrames === 0 ? 0 : (frame + 1) / totalFrames,
			attempt,
			elapsedMs: Math.round(performance.now() - startedAt)
		});
	};
}

async function encodeVideoOnce(
	request: ExportRequest,
	preset: ExportPreset,
	plan: ExportPlan,
	codec: ExportVideoCodec,
	container: ExportContainer,
	attempt: number,
	startedAt: number
): Promise<{ blob: Blob; mime: string; bytes: number }> {
	const renderer = createExportFrameRenderer({
		runtime: request.runtime,
		fonts: request.fonts,
		...(request.registry ? { registry: request.registry } : {}),
		width: plan.width,
		height: plan.height,
		...(request.contentLocale ? { contentLocale: request.contentLocale } : {}),
		...(request.params ? { params: request.params } : {}),
		...(request.hidden ? { hidden: request.hidden } : {})
	});
	const target = new BufferTarget();
	const output = new Output({ format: formatOf(container), target });
	const source = new CanvasSource(renderer.canvas, {
		codec,
		quality: new Quality('medium'),
		keyFrameInterval: KEYFRAME_INTERVAL_SECONDS,
		sizeChangeBehavior: 'deny'
	});
	output.addVideoTrack(source, { frameRate: plan.fps });
	const report = progressReporter(request.onProgress, 'rendering', plan.frameCount, attempt, startedAt);
	const frameDuration = 1 / plan.fps;
	try {
		await output.start();
		for (let i = 0; i < plan.frameCount; i++) {
			if (request.signal?.aborted) throw new ExportCancelledError();
			const t = frameTime(i, plan.fps);
			renderer.renderAt(t);
			// CanvasSource.add resolves when the encoder and muxer can take more
			// samples, which is the backpressure gate for the frame loop.
			await source.add(t, frameDuration);
			report(i);
			if (request.signal?.aborted) throw new ExportCancelledError();
		}
		if (request.signal?.aborted) throw new ExportCancelledError();
		request.onProgress?.({
			phase: 'finalizing',
			frame: plan.frameCount,
			totalFrames: plan.frameCount,
			ratio: 1,
			attempt,
			elapsedMs: Math.round(performance.now() - startedAt)
		});
		await output.finalize();
	} catch (error) {
		await output.cancel().catch(() => {});
		throw error;
	} finally {
		renderer.dispose();
	}
	const buffer = target.buffer;
	if (!buffer) throw new Error('The encoder returned no data.');
	const mime = container === 'mp4' ? 'video/mp4' : 'video/webm';
	return { blob: new Blob([buffer], { type: mime }), mime, bytes: buffer.byteLength };
}

async function encodePngOnce(
	request: ExportRequest,
	plan: ExportPlan,
	attempt: number,
	startedAt: number
): Promise<{ blob: Blob; bytes: number }> {
	const renderer = createExportFrameRenderer({
		runtime: request.runtime,
		fonts: request.fonts,
		...(request.registry ? { registry: request.registry } : {}),
		width: plan.width,
		height: plan.height,
		...(request.contentLocale ? { contentLocale: request.contentLocale } : {}),
		...(request.params ? { params: request.params } : {}),
		...(request.hidden ? { hidden: request.hidden } : {})
	});
	const entries: ZipEntry[] = [];
	const report = progressReporter(request.onProgress, 'rendering', plan.frameCount, attempt, startedAt);
	try {
		for (let i = 0; i < plan.frameCount; i++) {
			if (request.signal?.aborted) throw new ExportCancelledError();
			renderer.renderAt(frameTime(i, plan.fps));
			const blob = await new Promise<Blob>((resolve, reject) => {
				renderer.canvas.toBlob((result) => {
					if (result) resolve(result);
					else reject(new Error('PNG frame encoding failed.'));
				}, 'image/png');
			});
			entries.push({
				name: pngSequenceName(i, plan.frameCount),
				data: new Uint8Array(await blob.arrayBuffer())
			});
			report(i);
		}
	} finally {
		renderer.dispose();
	}
	const zip = createZip(entries);
	return {
		blob: new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }),
		bytes: zip.byteLength
	};
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new ExportCancelledError());
			return;
		}
		const id = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, Math.max(0, ms));
		const onAbort = (): void => {
			clearTimeout(id);
			reject(new ExportCancelledError());
		};
		signal?.addEventListener('abort', onAbort, { once: true });
	});
}

async function recordOnce(
	request: ExportRequest,
	plan: ExportPlan,
	mime: string,
	attempt: number,
	startedAt: number
): Promise<{ blob: Blob; bytes: number }> {
	const renderer = createExportFrameRenderer({
		runtime: request.runtime,
		fonts: request.fonts,
		...(request.registry ? { registry: request.registry } : {}),
		width: plan.width,
		height: plan.height,
		...(request.contentLocale ? { contentLocale: request.contentLocale } : {}),
		...(request.params ? { params: request.params } : {}),
		...(request.hidden ? { hidden: request.hidden } : {})
	});
	const stream = renderer.canvas.captureStream(plan.fps);
	const recorder = new MediaRecorder(stream, { mimeType: mime });
	const chunks: BlobPart[] = [];
	recorder.ondataavailable = (event) => {
		if (event.data.size > 0) chunks.push(event.data);
	};
	try {
		renderer.renderAt(0);
		const recordingStart = performance.now();
		recorder.start();
		const report = progressReporter(request.onProgress, 'recording', plan.frameCount, attempt, startedAt);
		for (let i = 0; i < plan.frameCount; i++) {
			if (request.signal?.aborted) throw new ExportCancelledError();
			const due = recordingStart + (i / plan.fps) * 1000;
			const delay = due - performance.now();
			if (delay > 0) await wait(delay, request.signal);
			renderer.renderAt(frameTime(i, plan.fps));
			report(i);
		}
		const tail = recordingStart + plan.duration * 1000 - performance.now();
		if (tail > 0) await wait(tail, request.signal);
		await new Promise<void>((resolve) => {
			recorder.onstop = () => resolve();
			recorder.stop();
		});
		const blob = new Blob(chunks, { type: mime });
		return { blob, bytes: blob.size };
	} catch (error) {
		if (recorder.state !== 'inactive') recorder.stop();
		throw error;
	} finally {
		for (const track of stream.getTracks()) track.stop();
		renderer.dispose();
	}
}

/**
 * Run a deterministic export. Preflight errors return `ok: false` before any
 * frame is rendered. Aborts return `cancelled: true` and discard partial output.
 */
export async function exportScene(request: ExportRequest): Promise<ExportResult> {
	const mode = request.mode ?? 'video';
	const preset = resolveExportPreset(request.preset);
	const startedAt = performance.now();
	const report = await preflightExport({
		runtime: request.runtime,
		preset,
		mode,
		...(request.duration !== undefined ? { duration: request.duration } : {}),
		...(request.contentLocale ? { contentLocale: request.contentLocale } : {}),
		...(request.params ? { params: request.params } : {})
	});
	const { preflight, plan } = report;
	if (!preflight.ok) {
		const firstError = preflight.issues.find((item) => item.severity === 'error');
		return {
			ok: false,
			cancelled: false,
			mode,
			code: firstError?.code ?? 'EXPORT_FAILED',
			issues: preflight.issues,
			elapsedMs: Math.round(performance.now() - startedAt),
			attempts: 0
		};
	}
	const warnings = preflight.issues.filter((item) => item.severity === 'warning');
	const retries = request.retries ?? 1;
	let attempts = 0;
	try {
		const result = await runExportAttempts(
			async (attemptNumber) => {
				attempts = attemptNumber;
				if (request.signal?.aborted) throw new ExportCancelledError();
				if (mode === 'video') {
					const encoded = await encodeVideoOnce(
						request,
						preset,
						plan,
						report.codec ?? 'avc',
						report.container ?? 'mp4',
						attemptNumber,
						startedAt
					);
					return {
						blob: encoded.blob,
						mime: encoded.mime,
						bytes: encoded.bytes,
						container: (report.container ?? 'mp4') as ExportFileContainer,
						codec: report.codec ?? 'avc'
					};
				}
				if (mode === 'png') {
					const encoded = await encodePngOnce(request, plan, attemptNumber, startedAt);
					return {
						blob: encoded.blob,
						mime: 'application/zip',
						bytes: encoded.bytes,
						container: 'zip' as ExportFileContainer,
						codec: 'png'
					};
				}
				const recorderMime = chooseRecorderMime() ?? 'video/webm';
				const recorded = await recordOnce(request, plan, recorderMime, attemptNumber, startedAt);
				return {
					blob: recorded.blob,
					mime: recorderMime,
					bytes: recorded.bytes,
					container: 'recorder' as ExportFileContainer,
					codec: recorderMime
				};
			},
			retries,
			(failedAttempt) => {
				request.onProgress?.({
					phase: 'retry',
					frame: 0,
					totalFrames: plan.frameCount,
					ratio: 0,
					attempt: failedAttempt + 1,
					elapsedMs: Math.round(performance.now() - startedAt)
				});
			},
			(error) => !(error instanceof ExportCancelledError) && !request.signal?.aborted
		);
		const elapsedMs = Math.round(performance.now() - startedAt);
		request.onProgress?.({
			phase: 'done',
			frame: plan.frameCount,
			totalFrames: plan.frameCount,
			ratio: 1,
			attempt: result.attempts,
			elapsedMs
		});
		return {
			ok: true,
			cancelled: false,
			mode,
			blob: result.value.blob,
			mime: result.value.mime,
			container: result.value.container,
			codec: result.value.codec,
			width: plan.width,
			height: plan.height,
			fps: plan.fps,
			frameCount: plan.frameCount,
			duration: plan.duration,
			bytes: result.value.bytes,
			elapsedMs,
			attempts: result.attempts,
			plan,
			warnings
		};
	} catch (error) {
		const elapsedMs = Math.round(performance.now() - startedAt);
		if (error instanceof ExportCancelledError || request.signal?.aborted) {
			return {
				ok: false,
				cancelled: true,
				mode,
				code: 'EXPORT_CANCELLED',
				issues: [],
				elapsedMs,
				attempts
			};
		}
		return {
			ok: false,
			cancelled: false,
			mode,
			code: 'EXPORT_FAILED',
			detail: error instanceof Error ? error.message : String(error),
			issues: [],
			elapsedMs,
			attempts
		};
	}
}
