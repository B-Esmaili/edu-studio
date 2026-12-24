// HarfBuzz shaping for one itemized run. Positions are scaled to em units.

import type { GlyphPosition, GlyphRun, TextDirection, TextScript } from './types.ts';
import type { LoadedFont } from './fonts/provider.ts';

export interface ShapeInput {
	/** UTF-16 range in the normalized logical text. */
	start: number;
	end: number;
	level: number;
	dir: TextDirection;
	script: TextScript;
	/** BCP 47 language tag, e.g. "fa" or "en". */
	lang: string;
	/**
	 * Logical text of the run. HarfBuzz applies bracket mirroring itself for
	 * RTL buffers, so this must not be pre-mirrored.
	 */
	text: string;
}

export function shapeRun(font: LoadedFont, input: ShapeInput): GlyphRun {
	const hb = font.hb;
	const buffer = new hb.Buffer();
	buffer.addText(input.text);
	buffer.setDirection(input.dir === 'rtl' ? hb.Direction.RTL : hb.Direction.LTR);
	buffer.setScript(input.script);
	buffer.setLanguage(input.lang);
	hb.shape(font.font, buffer);

	const infos = buffer.getGlyphInfos();
	const positions = buffer.getGlyphPositions();
	const toEm = 1 / font.upem;
	const glyphs: GlyphPosition[] = [];
	let pen = 0;

	for (let k = 0; k < infos.length; k++) {
		const info = infos[k]!;
		const pos = positions[k]!;
		const cluster = Math.min(input.text.length, Math.max(0, info.cluster));
		glyphs.push({
			gid: info.codepoint,
			x: (pen + pos.xOffset) * toEm,
			y: pos.yOffset * toEm,
			advance: pos.xAdvance * toEm,
			cluster: input.start + cluster
		});
		pen += pos.xAdvance;
	}

	return {
		fontId: font.id,
		direction: input.dir,
		level: input.level,
		fontSize: 1,
		glyphs,
		width: pen * toEm,
		text: input.text,
		start: input.start,
		end: input.end
	};
}
