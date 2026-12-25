// RENDER-005 validation test: only one camera node may be active.

import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../../src/lib/core/scene/validate.ts';
import { makeDoc } from './helpers.ts';

describe('camera validation (RENDER-005)', () => {
	it('reports a second camera node with CAM_MULTIPLE_ACTIVE', () => {
		const doc = makeDoc([
			{ id: 'cam-a', type: 'core.camera', props: {} },
			{ id: 'cam-b', type: 'core.camera', props: {} }
		]);
		const result = validateDocument(doc);
		expect(result.ok).toBe(false);
		const camera = result.issues.filter((issue) => issue.code === 'CAM_MULTIPLE_ACTIVE');
		expect(camera).toHaveLength(1);
		expect(camera[0]).toMatchObject({
			path: 'nodes/1',
			nodeId: 'cam-b',
			params: { id: 'cam-b' }
		});
	});

	it('accepts a single camera node', () => {
		const doc = makeDoc([
			{ id: 'cam-a', type: 'core.camera', props: {} },
			{ id: 'box', type: 'core.mesh', props: {} }
		]);
		const result = validateDocument(doc);
		expect(result.issues.filter((issue) => issue.code === 'CAM_MULTIPLE_ACTIVE')).toEqual([]);
	});
});
