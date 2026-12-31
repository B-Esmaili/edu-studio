// Export decode helpers for tests and verification (EXPORT-006).
// mediabunny decodes the exported bytes back in the same browser; no ffmpeg.

import { ALL_FORMATS, BufferSource, Input, VideoSampleSink } from 'mediabunny';

export interface DecodedExportInfo {
	frames: number;
	duration: number;
	width: number | null;
	height: number | null;
	codec: string | null;
}

export async function decodeExport(blob: Blob): Promise<DecodedExportInfo> {
	const input = new Input({ source: new BufferSource(await blob.arrayBuffer()), formats: ALL_FORMATS });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track) return { frames: 0, duration: 0, width: null, height: null, codec: null };
		const width = track.displayWidth;
		const height = track.displayHeight;
		const codec = track.codec ?? null;
		let frames = 0;
		const sink = new VideoSampleSink(track);
		for await (const sample of sink.samples()) {
			frames++;
			sample.close();
		}
		const duration = await input.computeDuration();
		return { frames, duration, width, height, codec };
	} finally {
		input.dispose();
	}
}

/** Decode one frame near `time` (seconds) and return it as a PNG data URL. */
export async function decodeExportFrame(blob: Blob, time: number): Promise<string | null> {
	const input = new Input({ source: new BufferSource(await blob.arrayBuffer()), formats: ALL_FORMATS });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track) return null;
		const sink = new VideoSampleSink(track);
		const sample = await sink.getSample(time);
		if (!sample) return null;
		try {
			const source = sample.toCanvasImageSource();
			const width = 'displayWidth' in source ? source.displayWidth : sample.displayWidth;
			const height = 'displayHeight' in source ? source.displayHeight : sample.displayHeight;
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			const ctx = canvas.getContext('2d');
			if (!ctx) return null;
			ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);
			return canvas.toDataURL('image/png');
		} finally {
			sample.close();
		}
	} finally {
		input.dispose();
	}
}
