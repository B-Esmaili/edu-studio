<script lang="ts">
	// EXPORT-001 pre-spike: WebCodecs + mediabunny (H.264 MP4 / VP9 WebM).
	// Temporary spike page. Remove once EXPORT-002/EXPORT-003 replace it.
	import { browser } from '$app/env';
	import {
		ALL_FORMATS,
		BufferSource,
		BufferTarget,
		CanvasSource,
		Input,
		Mp4OutputFormat,
		Output,
		Quality,
		VideoSampleSink,
		WebMOutputFormat,
		canEncodeVideo
	} from 'mediabunny';
	import type { VideoCodec } from 'mediabunny';

	interface EncodeResult {
		label: string;
		ok: boolean;
		detail: string;
		ms: number;
		bytes: number;
		url: string;
	}

	const query = browser ? new URLSearchParams(location.search) : null;
	const queryNumber = (name: string, fallback: number): number => {
		const value = query?.get(name);
		const parsed = value !== null && value !== undefined ? Number(value) : Number.NaN;
		return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
	};

	let width = $state(queryNumber('width', 1920));
	let height = $state(queryNumber('height', 1080));
	let fps = $state(queryNumber('fps', 30));
	let seconds = $state(queryNumber('seconds', 3));
	let container = $state<'mp4' | 'webm'>(query?.get('container') === 'webm' ? 'webm' : 'mp4');
	let status = $state('Ready');
	let busy = $state(false);
	let support = $state<Record<string, string>>({});
	let results = $state<EncodeResult[]>([]);
	let autoran = false;

	const codecs: readonly VideoCodec[] = ['avc', 'vp9', 'av1', 'hevc'];

	async function checkSupport(): Promise<void> {
		const next: Record<string, string> = {};
		for (const codec of codecs) {
			try {
				const ok = await canEncodeVideo(codec, { width, height });
				next[codec] = ok ? 'yes' : 'no';
			} catch (error) {
				next[codec] = `error: ${error instanceof Error ? error.message : String(error)}`;
			}
		}
		support = next;
		status = `Support checked at ${width}x${height}`;
	}

	function createCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
		if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		return canvas;
	}

	function drawFrame(
		ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
		index: number,
		frames: number,
		w: number,
		h: number
	): void {
		const t = frames > 0 ? index / frames : 0;
		ctx.fillStyle = '#0f172a';
		ctx.fillRect(0, 0, w, h);
		ctx.fillStyle = '#60a5fa';
		ctx.beginPath();
		ctx.arc(w * (0.15 + 0.7 * t), h * 0.5, h * 0.12, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = '#f8fafc';
		ctx.font = `700 ${Math.round(h * 0.06)}px system-ui, sans-serif`;
		ctx.textBaseline = 'top';
		ctx.fillText(`Frame ${index + 1}/${frames}`, w * 0.05, h * 0.06);
		ctx.font = `400 ${Math.round(h * 0.045)}px system-ui, sans-serif`;
		ctx.fillText('بردار و کره', w * 0.05, h * 0.85);
	}

	async function encode(
		codec: VideoCodec,
		format: 'mp4' | 'webm',
		w: number,
		h: number,
		rate: number,
		dur: number
	): Promise<EncodeResult> {
		const label = `${format} ${codec} ${w}x${h}@${rate} ${dur}s`;
		const supported = await canEncodeVideo(codec, { width: w, height: h });
		if (!supported) {
			return { label, ok: false, detail: `canEncodeVideo(${codec}) is false`, ms: 0, bytes: 0, url: '' };
		}
		const started = performance.now();
		const canvas = createCanvas(w, h);
		const ctx = canvas.getContext('2d') as
			| CanvasRenderingContext2D
			| OffscreenCanvasRenderingContext2D
			| null;
		if (ctx === null) {
			return { label, ok: false, detail: '2D context is not available', ms: 0, bytes: 0, url: '' };
		}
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
		const frames = Math.round(rate * dur);
		const mime = format === 'mp4' ? 'video/mp4' : 'video/webm';
		try {
			await output.start();
			for (let i = 0; i < frames; i++) {
				drawFrame(ctx, i, frames, w, h);
				await source.add(i / rate, 1 / rate);
			}
			await output.finalize();
		} catch (error) {
			await output.cancel().catch(() => {});
			return {
				label,
				ok: false,
				detail: error instanceof Error ? error.message : String(error),
				ms: Math.round(performance.now() - started),
				bytes: 0,
				url: ''
			};
		}
		const ms = Math.round(performance.now() - started);
		const buffer = target.buffer;
		const bytes = buffer?.byteLength ?? 0;
		// Independent decode check with mediabunny (no ffmpeg on this machine):
		// decode every frame back and compare the decoded duration with the target.
		let decodedFrames = 0;
		let decodedDuration = 0;
		let decodeError = '';
		try {
			const copy = buffer ? buffer.slice(0) : new ArrayBuffer(0);
			const input = new Input({ source: new BufferSource(copy), formats: ALL_FORMATS });
			const track = await input.getPrimaryVideoTrack();
			if (track) {
				const sink = new VideoSampleSink(track);
				for await (const sample of sink.samples()) {
					decodedFrames++;
					sample.close();
				}
			}
			decodedDuration = await input.computeDuration();
			input.dispose();
		} catch (error) {
			decodeError = error instanceof Error ? error.message : String(error);
		}
		const decodedOk =
			decodeError === '' && decodedFrames === frames && Math.abs(decodedDuration - dur) < 0.15;
		const detail =
			decodeError !== ''
				? `${mime}; decode failed: ${decodeError}`
				: `${mime}, ${frames} encoded, ${decodedFrames} decoded, ${decodedDuration.toFixed(2)} s`;
		const url = buffer ? URL.createObjectURL(new Blob([buffer], { type: mime })) : '';
		return { label, ok: decodedOk, detail, ms, bytes, url };
	}

	interface EncodeCase {
		codec: VideoCodec;
		format: 'mp4' | 'webm';
		w: number;
		h: number;
		rate: number;
		dur: number;
	}

	function matrixCases(): EncodeCase[] {
		const mainCodec: VideoCodec = container === 'mp4' ? 'avc' : 'vp9';
		const fallbackCodec: VideoCodec = container === 'mp4' ? 'vp9' : 'avc';
		const fallbackFormat = container === 'mp4' ? 'webm' : 'mp4';
		return [
			{ codec: mainCodec, format: container, w: width, h: height, rate: fps, dur: seconds },
			{ codec: mainCodec, format: container, w: width, h: height, rate: 60, dur: seconds },
			{ codec: mainCodec, format: container, w: 2560, h: 1440, rate: fps, dur: seconds },
			{ codec: fallbackCodec, format: fallbackFormat, w: width, h: height, rate: fps, dur: seconds }
		];
	}

	async function runEncode(): Promise<void> {
		if (busy) return;
		busy = true;
		results = [];
		const cases = matrixCases();
		const rows: EncodeResult[] = [];
		try {
			status = 'Checking codec support...';
			await checkSupport();
			let keptUrl = false;
			for (let i = 0; i < cases.length; i++) {
				const item = cases[i]!;
				status = `Encoding ${i + 1}/${cases.length}...`;
				const row = await encode(item.codec, item.format, item.w, item.h, item.rate, item.dur);
				if (row.ok && row.url.length > 0 && keptUrl) row.url = '';
				if (row.url.length > 0) keptUrl = true;
				rows.push(row);
				results = [...rows];
			}
			status = `Done: ${rows.filter((row) => row.ok).length}/${rows.length} encodes succeeded`;
		} catch (error) {
			status = `Error: ${error instanceof Error ? error.message : String(error)}`;
		} finally {
			busy = false;
		}
	}

	$effect(() => {
		if (autoran || !browser) return;
		autoran = true;
		if (new URLSearchParams(location.search).has('autorun')) {
			void checkSupport().then(() => {
				void runEncode();
			});
		}
	});
</script>

<svelte:head>
	<title>EXPORT-001 spike - WebCodecs + mediabunny</title>
</svelte:head>

<main>
	<h1>EXPORT-001: WebCodecs + mediabunny spike</h1>
	<p class="status" data-testid="status">Status: {status}</p>

	<section class="controls">
		<label>Width <input type="number" bind:value={width} min="64" max="3840" /></label>
		<label>Height <input type="number" bind:value={height} min="64" max="2160" /></label>
		<label>FPS <input type="number" bind:value={fps} min="1" max="120" /></label>
		<label>Seconds <input type="number" bind:value={seconds} min="1" max="10" /></label>
		<label>
			Container
			<select bind:value={container}>
				<option value="mp4">MP4 (H.264 avc)</option>
				<option value="webm">WebM (VP9 vp9)</option>
			</select>
		</label>
	</section>

	<div class="actions">
		<button type="button" onclick={() => void checkSupport()} disabled={busy}>Check codec support</button>
		<button type="button" onclick={() => void runEncode()} disabled={busy}>Encode test matrix</button>
	</div>

	<section>
		<h2>Support at {width}x{height}</h2>
		<ul>
			{#each codecs as codec (codec)}
				<li>{codec}: {support[codec] ?? 'not checked'}</li>
			{/each}
		</ul>
	</section>

	<section>
		<h2>Results</h2>
		{#if results.length === 0}
			<p>No encodes yet.</p>
		{:else}
			<table>
				<thead>
					<tr><th>Case</th><th>Result</th><th>Time</th><th>Size</th><th>File</th></tr>
				</thead>
				<tbody>
					{#each results as row (row.label)}
						<tr>
							<td>{row.label}</td>
							<td>{row.ok ? 'ok' : 'failed'}: {row.detail}</td>
							<td>{row.ms} ms</td>
							<td>{row.bytes} bytes</td>
							<td>
								{#if row.url}
									<a href={row.url} download={row.label.replaceAll(' ', '_')}>download</a>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
</main>

<style>
	main {
		margin: 0 auto;
		max-width: 1100px;
		padding: 24px;
		font-family: system-ui, sans-serif;
	}
	h1 {
		font-size: 1.5rem;
	}
	.status {
		padding: 8px 12px;
		background: #0f172a;
		color: #fde68a;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		margin: 12px 0;
	}
	.controls label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 0.85rem;
	}
	.controls input,
	.controls select {
		padding: 4px 6px;
	}
	.actions {
		display: flex;
		gap: 12px;
		margin: 12px 0;
	}
	table {
		border-collapse: collapse;
		width: 100%;
		font-size: 0.85rem;
	}
	th,
	td {
		border: 1px solid #cbd5e1;
		padding: 6px 8px;
		text-align: left;
	}
</style>
