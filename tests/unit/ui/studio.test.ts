// STUDIO-001 / STUDIO-005 tests: scene tree flattening, project file names,
// and serialization round trip through the load path.

import { describe, expect, it } from 'vitest';
import { flattenSceneTree } from '../../../src/lib/ui/studio/tree.ts';
import {
	projectFileName,
	serializeProject
} from '../../../src/lib/ui/studio/persistence.ts';
import { loadSceneDocument } from '../../../src/lib/core/scene/load.ts';
import { serializeDocument } from '../../../src/lib/core/ir/serialize.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import type { SceneNode } from '../../../src/lib/core/ir/types.ts';
import { fixture, makeDoc } from '../scene/helpers.ts';

const REGISTRY = createCoreRegistry();

describe('scene tree (STUDIO-001)', () => {
	it('flattens nested nodes depth-first with depth', () => {
		const nodes: SceneNode[] = [
			{
				id: 'group',
				type: 'core.group',
				children: [
					{ id: 'child-a', type: 'primitive.sphere' },
					{
						id: 'child-b',
						type: 'core.group',
						children: [{ id: 'grandchild', type: 'core.text' }]
					}
				]
			},
			{ id: 'root-b', type: 'core.camera' }
		];
		expect(flattenSceneTree(nodes)).toEqual([
			{ id: 'group', type: 'core.group', depth: 0 },
			{ id: 'child-a', type: 'primitive.sphere', depth: 1 },
			{ id: 'child-b', type: 'core.group', depth: 1 },
			{ id: 'grandchild', type: 'core.text', depth: 2 },
			{ id: 'root-b', type: 'core.camera', depth: 0 }
		]);
	});

	it('handles the phase 1 fixture and an empty scene', () => {
		const rows = flattenSceneTree(fixture().nodes);
		expect(rows[0]).toEqual({ id: 'scene', type: 'core.group', depth: 0 });
		expect(rows.some((row) => row.id === 'title-fa' && row.depth === 1)).toBe(true);
		expect(flattenSceneTree([])).toEqual([]);
	});
});

describe('project save/load helpers (STUDIO-005)', () => {
	it('builds a safe file name from string and localized titles', () => {
		expect(projectFileName(fixture())).toBe('phase-1-slice-sphere-arrow-and-text.eduscene.json');
		expect(
			projectFileName(
				makeDoc([], {
					meta: { title: { localized: { en: { text: 'My Lesson' }, fa: { text: 'درس' } } } }
				})
			)
		).toBe('my-lesson.eduscene.json');
		expect(projectFileName(makeDoc([], { meta: { title: 'درس فارسی' } }))).toBe(
			'scene.eduscene.json'
		);
		const long = projectFileName(makeDoc([], { meta: { title: 'A'.repeat(80) } }));
		expect(long.length).toBeLessThanOrEqual(48 + '.eduscene.json'.length);
	});

	it('round-trips through save text, load document and identical frames', () => {
		const doc = fixture();
		const saved = serializeProject(doc);
		expect(saved).toBe(serializeDocument(doc));
		expect(saved.endsWith('\n')).toBe(true);
		const loaded = loadSceneDocument(saved, { registry: REGISTRY });
		expect(loaded.ok).toBe(true);
		expect(loaded.document).toEqual(doc);
		expect(serializeProject(loaded.document!)).toBe(saved);
	});

	it('returns validation issues for broken files without throwing', () => {
		const bad = JSON.stringify({ format: 'edu-scene', irVersion: 1 });
		const loaded = loadSceneDocument(bad, { registry: REGISTRY });
		expect(loaded.ok).toBe(false);
		expect(loaded.issues.length).toBeGreaterThan(0);
	});
});
