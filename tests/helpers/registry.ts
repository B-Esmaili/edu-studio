// Registry helpers for tests: the core module plus the math module.

import { createRegistry } from '../../src/lib/core/module/registry.ts';
import type { ModuleRegistry } from '../../src/lib/core/module/sdk.ts';
import { coreModule } from '../../src/lib/modules/core/index.ts';
import { mathModule } from '../../src/lib/modules/math/index.ts';

export const TEST_REGISTRY_ENV = { engineVersion: '0.0.1', irVersion: 1 } as const;

export function createSceneRegistry(): ModuleRegistry {
	return createRegistry([coreModule(), mathModule()], TEST_REGISTRY_ENV);
}
