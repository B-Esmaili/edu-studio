// Registry helpers for tests: the core module plus a tiny math-module stub
// (the math node type is owned by Phase 4; this stub only proves unknown-type
// handling and capability discovery).

import { z } from 'zod';
import { createRegistry } from '../../src/lib/core/module/registry.ts';
import { defineModule, type ModuleRegistry } from '../../src/lib/core/module/sdk.ts';
import { coreModule } from '../../src/lib/modules/core/index.ts';

export const TEST_REGISTRY_ENV = { engineVersion: '0.0.1', irVersion: 1 } as const;

export function createSceneRegistry(): ModuleRegistry {
	return createRegistry(
		[
			coreModule(),
			defineModule({
				manifest: {
					id: 'math',
					version: '0.1.0',
					title: 'Mathematics',
					summary: 'Math vocabulary (test stub).',
					dependencies: { core: '^1.0.0' },
					namespace: 'math'
				},
				nodes: [
					{
						id: 'math.vector',
						title: 'Vector',
						summary: 'A vector from a start point to an end point.',
						tags: ['math', 'vector'],
						mvp: true,
						schema: z.strictObject({}),
						expand: () => []
					}
				]
			})
		],
		TEST_REGISTRY_ENV
	);
}
