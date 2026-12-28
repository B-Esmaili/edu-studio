// App module registry: core plus the domain modules enabled in the studio.
// Registration is pure; tests use createCoreRegistry or createRegistry directly.

import { createRegistry } from '../core/module/registry.ts';
import type { ModuleRegistry, RegistryEnv } from '../core/module/sdk.ts';
import { coreModule, CORE_REGISTRY_ENV } from './core/index.ts';
import { mathModule } from './math/index.ts';

export { createVectorProjectionDocument } from './math/example.ts';

export function createAppRegistry(env: RegistryEnv = CORE_REGISTRY_ENV): ModuleRegistry {
	return createRegistry([coreModule(), mathModule()], env);
}

let defaultRegistry: ModuleRegistry | null = null;

/** Shared app registry (core and math modules). */
export function getAppRegistry(): ModuleRegistry {
	if (!defaultRegistry) defaultRegistry = createAppRegistry();
	return defaultRegistry;
}
