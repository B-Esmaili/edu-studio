// Starter document for an empty AI session (fresh scene at revision 0).

import type { SceneDocument } from '../core/ir/types.ts';

export const BLANK_DOCUMENT_ID = '22222222-2222-4222-8222-222222222222';

export function createBlankDocument(defaultLocale = 'en'): SceneDocument {
	return {
		format: 'edu-scene',
		irVersion: 1,
		id: BLANK_DOCUMENT_ID,
		revision: 0,
		defaultLocale,
		meta: { title: 'New scene' },
		modules: [{ id: 'core', range: '^1.0.0' }],
		settings: { width: 1280, height: 720, fps: 30, background: '#0f172a' },
		parameters: [],
		definitions: {},
		nodes: [],
		simulations: [],
		animations: [],
		timelineGroups: [],
		interactions: [],
		assets: []
	} as SceneDocument;
}
