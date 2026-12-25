// Project save/load helpers (STUDIO-005 P2 basic): JSON file download and
// IndexedDB autosave slot. Loads go through `loadSceneDocument` (migrate and
// validate), so a saved or edited file never bypasses the schema.

import type { SceneDocument } from '../../core/ir/types.ts';
import { serializeDocument } from '../../core/ir/serialize.ts';

export const PROJECT_DB_NAME = 'edu-studio';
export const PROJECT_DB_VERSION = 1;
export const PROJECT_STORE = 'projects';
export const PROJECT_KEY = 'current';

interface StoredProject {
	id: string;
	revision: number;
	title: string;
	text: string;
}

function titleText(title: SceneDocument['meta']['title']): string {
	if (typeof title === 'string') return title;
	if ('text' in title) return title.text;
	const entries = Object.entries(title.localized);
	const english = entries.find(([locale]) => locale === 'en');
	return english?.[1].text ?? entries[0]?.[1].text ?? 'scene';
}

/** Stable file name from the scene title (ASCII slug, fallback "scene"). */
export function projectFileName(doc: SceneDocument): string {
	const slug = titleText(doc.meta.title)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48);
	return `${slug || 'scene'}.eduscene.json`;
}

/** Serialize a document for file download or browser storage. */
export function serializeProject(doc: SceneDocument): string {
	return serializeDocument(doc);
}

function openProjectDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === 'undefined') {
			reject(new Error('IndexedDB is not available'));
			return;
		}
		const request = indexedDB.open(PROJECT_DB_NAME, PROJECT_DB_VERSION);
		request.onupgradeneeded = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(PROJECT_STORE)) {
				db.createObjectStore(PROJECT_STORE, { keyPath: 'id' });
			}
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
	});
}

/** Save the scene text to the browser's current project slot. */
export async function saveProjectToDb(doc: SceneDocument): Promise<void> {
	const db = await openProjectDb();
	try {
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(PROJECT_STORE, 'readwrite');
			const record: StoredProject = {
				id: PROJECT_KEY,
				revision: doc.revision,
				title: projectFileName(doc),
				text: serializeProject(doc)
			};
			tx.objectStore(PROJECT_STORE).put(record);
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
			tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
		});
	} finally {
		db.close();
	}
}

/** Read the saved scene text from the browser, or null when nothing is saved. */
export async function loadProjectFromDb(): Promise<string | null> {
	const db = await openProjectDb();
	try {
		return await new Promise<string | null>((resolve, reject) => {
			const tx = db.transaction(PROJECT_STORE, 'readonly');
			const request = tx.objectStore(PROJECT_STORE).get(PROJECT_KEY);
			request.onsuccess = () => {
				const record = request.result as StoredProject | undefined;
				resolve(record?.text ?? null);
			};
			request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed'));
		});
	} finally {
		db.close();
	}
}

/** Download the serialized scene as `<title>.eduscene.json`. */
export function downloadProjectFile(doc: SceneDocument): void {
	if (typeof document === 'undefined') return;
	const blob = new Blob([serializeProject(doc)], { type: 'application/json' });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = projectFileName(doc);
	anchor.style.display = 'none';
	document.body.append(anchor);
	anchor.click();
	anchor.remove();
	URL.revokeObjectURL(url);
}
