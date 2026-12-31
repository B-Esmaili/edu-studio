// Minimal deterministic ZIP writer (store method, no compression) for PNG
// sequences (EXPORT-004). Entries use a fixed DOS date (1980-01-01 00:00), so
// the same frame names and bytes always produce the same archive bytes.

export interface ZipEntry {
	name: string;
	data: Uint8Array;
}

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

export function crc32(data: Uint8Array): number {
	let crc = 0xffffffff;
	for (let i = 0; i < data.length; i++) {
		crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function writeU16(view: DataView, offset: number, value: number): void {
	view.setUint16(offset, value & 0xffff, true);
}

function writeU32(view: DataView, offset: number, value: number): void {
	view.setUint32(offset, value >>> 0, true);
}

const DOS_TIME = 0; // 00:00:00
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
const UTF8_FLAG = 0x0800;

/** Build an uncompressed ZIP archive with a central directory. */
export function createZip(entries: readonly ZipEntry[]): Uint8Array {
	const encoder = new TextEncoder();
	const prepared = entries.map((entry) => {
		const name = encoder.encode(entry.name);
		return { name, data: entry.data, crc: crc32(entry.data) };
	});
	let localSize = 0;
	let centralSize = 0;
	for (const entry of prepared) {
		localSize += 30 + entry.name.length + entry.data.length;
		centralSize += 46 + entry.name.length;
	}
	const out = new Uint8Array(localSize + centralSize + 22);
	const view = new DataView(out.buffer);
	let offset = 0;
	const localOffsets: number[] = [];

	for (const entry of prepared) {
		localOffsets.push(offset);
		writeU32(view, offset, 0x04034b50);
		writeU16(view, offset + 4, 20); // version needed
		writeU16(view, offset + 6, UTF8_FLAG);
		writeU16(view, offset + 8, 0); // store
		writeU16(view, offset + 10, DOS_TIME);
		writeU16(view, offset + 12, DOS_DATE);
		writeU32(view, offset + 14, entry.crc);
		writeU32(view, offset + 18, entry.data.length);
		writeU32(view, offset + 22, entry.data.length);
		writeU16(view, offset + 26, entry.name.length);
		writeU16(view, offset + 28, 0);
		out.set(entry.name, offset + 30);
		out.set(entry.data, offset + 30 + entry.name.length);
		offset += 30 + entry.name.length + entry.data.length;
	}

	const centralOffset = offset;
	prepared.forEach((entry, index) => {
		writeU32(view, offset, 0x02014b50);
		writeU16(view, offset + 4, 20); // version made by
		writeU16(view, offset + 6, 20); // version needed
		writeU16(view, offset + 8, UTF8_FLAG);
		writeU16(view, offset + 10, 0); // store
		writeU16(view, offset + 12, DOS_TIME);
		writeU16(view, offset + 14, DOS_DATE);
		writeU32(view, offset + 16, entry.crc);
		writeU32(view, offset + 20, entry.data.length);
		writeU32(view, offset + 24, entry.data.length);
		writeU16(view, offset + 28, entry.name.length);
		writeU16(view, offset + 30, 0); // extra
		writeU16(view, offset + 32, 0); // comment
		writeU16(view, offset + 34, 0); // disk
		writeU16(view, offset + 36, 0); // internal attrs
		writeU32(view, offset + 38, 0); // external attrs
		writeU32(view, offset + 42, localOffsets[index]!);
		out.set(entry.name, offset + 46);
		offset += 46 + entry.name.length;
	});

	writeU32(view, offset, 0x06054b50);
	writeU16(view, offset + 4, 0);
	writeU16(view, offset + 6, 0);
	writeU16(view, offset + 8, prepared.length);
	writeU16(view, offset + 10, prepared.length);
	writeU32(view, offset + 12, offset - centralOffset);
	writeU32(view, offset + 16, centralOffset);
	writeU16(view, offset + 20, 0);
	return out;
}

/** Frame file name for a PNG sequence: frame-00001.png (1-based, stable width). */
export function pngSequenceName(index: number, totalFrames: number): string {
	const width = Math.max(5, String(Math.max(1, totalFrames - 1)).length);
	return `frame-${String(index + 1).padStart(width, '0')}.png`;
}
