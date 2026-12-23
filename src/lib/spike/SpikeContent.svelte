<script lang="ts">
	import { Canvas } from '@threlte/core';
	import { WebGLRenderer, type BufferGeometry } from 'three';
	import katex from 'katex';
	import 'katex/dist/katex.min.css';
	import SpikeScene from './SpikeScene.svelte';
	import type { HarfBuzzFont } from './font';
	import { shapeLine, type ShapedLine } from './shaping';
	import { drawShapedLine } from './canvasText';
	import { textBlockGeometry } from './threeText';
	import { samples } from './samples';

	let { font, caps }: { font: HarfBuzzFont; caps: Record<string, boolean> | null } = $props();

	const STAGE_W = 1280;
	const STAGE_H = 720;
	const RECORD_MS = 3000;
	// Unicode isolates keep inline math LTR inside an RTL sentence.
	const LRI = String.fromCharCode(0x2066);
	const PDI = String.fromCharCode(0x2069);

	const katexAttach = (tex: string, display = false) => (node: HTMLElement) => {
		katex.render(tex, node, { throwOnError: false, displayMode: display });
	};

	interface OverlayTexts {
		greeting: ShapedLine;
		mixed: ShapedLine;
		digits: ShapedLine;
		equation: ShapedLine;
		customNote: ShapedLine;
		troikaNote: ShapedLine;
	}

	let stageEl: HTMLDivElement | undefined;
	let recording = $state(false);
	let videoUrl = $state('');
	let exportInfo = $state.raw<{ mime: string; bytes: number } | null>(null);
	let exportError = $state('');

	const shaped = $derived.by(() => {
		const rtl = (text: string) => shapeLine(font, text, 'rtl', 'fa');
		const ltr = (text: string, locale = 'en') => shapeLine(font, text, 'ltr', locale);
		const lines3d = [
			rtl(samples.greeting),
			rtl(samples.zwnjLine),
			rtl(samples.mixedSentence),
			rtl(samples.digits),
			rtl(samples.diacritics),
			ltr(samples.equationLinear)
		];
		const [greeting, zwnjLine, mixed, digits, diacritics, equation] = lines3d;
		return {
			lines3d,
			greeting,
			zwnjLine,
			mixed,
			digits,
			diacritics,
			equation,
			customNote: ltr(samples.captionCustom),
			troikaNote: ltr(samples.captionTroika)
		};
	});

	const geometry = $derived.by<BufferGeometry>(() => {
		return textBlockGeometry(font, shaped.lines3d, { size: 0.38, depth: 0.05, lineHeight: 1.55 })
			.geometry;
	});

	const reportText = $derived.by(() => {
		const summarize = (line: ShapedLine) => ({
			chars: [...line.text].length,
			glyphs: line.glyphs.length,
			widthEm: Number((line.width / font.upem).toFixed(2)),
			visualRuns: line.runs.map((run) => `${run.dir}:"${run.text}"`)
		});
		return JSON.stringify(
			{
				harfbuzz: font.hb.versionString(),
				upem: font.upem,
				greeting: summarize(shaped.greeting),
				zwnj: summarize(shaped.zwnjLine),
				mixedSentence: summarize(shaped.mixed),
				digits: summarize(shaped.digits),
				diacritics: summarize(shaped.diacritics),
				equation: summarize(shaped.equation),
				geometryVertices: geometry.getAttribute('position')?.count ?? 0,
				capabilities: caps
			},
			null,
			2
		);
	});

	function paintOverlay(node: HTMLCanvasElement, hbFont: HarfBuzzFont, texts: OverlayTexts) {
		const ctx = node.getContext('2d');
		if (!ctx) return;

		ctx.clearRect(0, 0, STAGE_W, STAGE_H);
		const pad = 36;
		drawShapedLine(ctx, hbFont, texts.greeting, STAGE_W - pad, 92, 58, '#ffffff', 'right');
		drawShapedLine(ctx, hbFont, texts.mixed, STAGE_W - pad, 156, 34, '#e2e8f0', 'right');
		drawShapedLine(ctx, hbFont, texts.digits, STAGE_W - pad, 204, 34, '#e2e8f0', 'right');
		drawShapedLine(ctx, hbFont, texts.customNote, pad, 66, 20, '#94a3b8', 'left');
		drawShapedLine(ctx, hbFont, texts.troikaNote, pad, 452, 20, '#f59e0b', 'left');
		drawShapedLine(ctx, hbFont, texts.equation, pad, 704, 34, '#fde68a', 'left');
	}

	function createRenderer(canvas: HTMLCanvasElement) {
		return new WebGLRenderer({
			canvas,
			alpha: true,
			antialias: true,
			preserveDrawingBuffer: true,
			powerPreference: 'high-performance'
		});
	}

	async function record() {
		if (!stageEl) return;
		const glCanvas = stageEl.querySelector('canvas');
		const overlay = stageEl.querySelector('canvas.overlay');
		if (!(glCanvas instanceof HTMLCanvasElement)) return;
		if (!(overlay instanceof HTMLCanvasElement)) return;

		exportError = '';
		exportInfo = null;
		videoUrl = '';
		recording = true;

		try {
			const out = document.createElement('canvas');
			out.width = STAGE_W;
			out.height = STAGE_H;
			const ctx = out.getContext('2d');
			if (!ctx) throw new Error('Canvas 2D context is not available');

			const stream = out.captureStream(30);
			const mime =
				['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((type) =>
					MediaRecorder.isTypeSupported(type)
				) ?? '';
			const recorder = new MediaRecorder(stream, {
				videoBitsPerSecond: 4_000_000,
				...(mime ? { mimeType: mime } : {})
			});
			const chunks: Blob[] = [];
			recorder.ondataavailable = (event) => {
				if (event.data.size) chunks.push(event.data);
			};
			const stopped = new Promise<void>((resolve) => {
				recorder.onstop = () => resolve();
			});

			recorder.start();
			const start = performance.now();
			await new Promise<void>((resolve) => {
				const frame = () => {
					ctx.fillStyle = '#0f172a';
					ctx.fillRect(0, 0, STAGE_W, STAGE_H);
					ctx.drawImage(glCanvas, 0, 0, STAGE_W, STAGE_H);
					ctx.drawImage(overlay, 0, 0, STAGE_W, STAGE_H);
					if (performance.now() - start < RECORD_MS) requestAnimationFrame(frame);
					else resolve();
				};
				requestAnimationFrame(frame);
			});

			recording = false;
			recorder.stop();
			await stopped;
			stream.getTracks().forEach((track) => track.stop());

			const blob = new Blob(chunks, { type: mime });
			videoUrl = URL.createObjectURL(blob);
			exportInfo = { mime: recorder.mimeType || mime, bytes: blob.size };
		} catch (error) {
			recording = false;
			exportError = error instanceof Error ? error.message : String(error);
		}
	}
</script>

<main class="page">
	<header class="head">
		<h1>Phase 0 spike: Persian text</h1>
		<p>
			Temporary test route. Samples from <code>PLAN.md</code>. Pipeline: bidi-js (UAX #9) →
			harfbuzzjs (shaping) → glyph outlines. Font: Vazirmatn. Math: KaTeX.
		</p>
		<p class="status" data-testid="status">Status: ready</p>
	</header>

	<section class="card">
		<h2>1. 3D text shaping (HarfBuzz mesh) and troika comparison</h2>
		<div class="stage" {@attach (node) => { stageEl = node; }}>
			<Canvas {createRenderer}>
				<SpikeScene {geometry} />
			</Canvas>
			<canvas
				class="overlay"
				width={STAGE_W}
				height={STAGE_H}
				aria-label="2D overlay drawn with the shaped glyph pipeline"
				{@attach (node) => paintOverlay(node, font, shaped)}
			></canvas>
		</div>

		<div class="row">
			<button onclick={record} disabled={recording} data-testid="record">
				{recording ? 'Recording 3 s …' : 'Record 3 s (WebM)'}
			</button>
			{#if exportError}
				<span class="err" data-testid="export-error">{exportError}</span>
			{/if}
			{#if exportInfo}
				<span data-testid="export-info">
					Exported {exportInfo.bytes} bytes, {exportInfo.mime}
				</span>
			{/if}
		</div>

		{#if videoUrl}
			<video data-testid="export-video" src={videoUrl} controls playsinline>
				<track kind="captions" label="No captions" />
			</video>
		{/if}

		<details>
			<summary>Shaping report</summary>
			<pre data-testid="report">{reportText}</pre>
		</details>
	</section>

	<section class="card fa" dir="rtl" lang="fa">
		<h2>2. متن فارسی، جهت و ریاضی (HTML + KaTeX)</h2>
		<p class="big">{samples.greeting}</p>
		<p>{samples.mixedSentence}</p>
		<p>{samples.digits}</p>
		<p class="para">{samples.paragraph}</p>
		<p>
			در این رابطه، انرژی با نماد
			<span class="math-isolate" dir="ltr"
				>{LRI}<span {@attach katexAttach(samples.inlineTex)}></span>{PDI}</span
			>
			نمایش داده می‌شود و معادلهٔ کامل آن چنین است:
		</p>
		<div class="math-block" dir="ltr">
			<span {@attach katexAttach(samples.equationTex, true)}></span>
		</div>
	</section>

	<section class="card" dir="ltr" lang="en">
		<h2>3. English paragraph with the same math</h2>
		<p class="para">
			In this relation, energy is written as <span class="math-isolate" dir="ltr"
				><span {@attach katexAttach(samples.inlineTex)}></span></span
			>
			and the full equation is shown below. Persian digits <span lang="fa" dir="rtl">۱۲۳۴۵</span>
			and Latin digits 12345 are in the same line to check mixed digits.
		</p>
		<div class="math-block" dir="ltr">
			<span {@attach katexAttach(samples.equationTex, true)}></span>
		</div>
	</section>
</main>

<style>
	.page {
		background: #0b1220;
		color: #e2e8f0;
		font-family: system-ui, 'Segoe UI', sans-serif;
		min-height: 100vh;
		padding: 24px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.head h1 {
		margin: 0 0 8px;
		font-size: 24px;
	}

	.head p {
		margin: 4px 0;
		color: #94a3b8;
	}

	.status {
		color: #fde68a !important;
		font-weight: 600;
	}

	.card {
		background: #111c31;
		border: 1px solid #1e293b;
		border-radius: 12px;
		padding: 20px;
	}

	.card h2 {
		margin: 0 0 12px;
		font-size: 18px;
	}

	.stage {
		position: relative;
		width: 100%;
		max-width: 1080px;
		aspect-ratio: 16 / 9;
		background: #0f172a;
		border-radius: 8px;
		overflow: hidden;
	}

	.overlay {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		margin-top: 12px;
	}

	button {
		background: #2563eb;
		color: #fff;
		border: 0;
		border-radius: 8px;
		padding: 10px 16px;
		font-size: 15px;
		cursor: pointer;
	}

	button:disabled {
		background: #334155;
		cursor: not-allowed;
	}

	.err {
		color: #fca5a5;
	}

	video {
		display: block;
		margin-top: 12px;
		width: 100%;
		max-width: 640px;
		border-radius: 8px;
		background: #000;
	}

	details {
		margin-top: 12px;
	}

	pre {
		background: #0b1220;
		border-radius: 8px;
		padding: 12px;
		overflow: auto;
		font-size: 13px;
		line-height: 1.5;
	}

	.fa {
		font-family: 'Vazirmatn', sans-serif;
	}

	.big {
		font-size: 32px;
		margin: 8px 0;
	}

	.para {
		max-width: 52ch;
		line-height: 2;
	}

	.math-isolate {
		display: inline-block;
		direction: ltr;
		unicode-bidi: isolate;
		vertical-align: middle;
	}

	.math-block {
		direction: ltr;
		text-align: center;
		padding: 8px 0;
	}
</style>
