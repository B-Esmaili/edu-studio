// App module registry: core plus the domain modules enabled in the studio.
// Registration is pure; tests use createCoreRegistry or createRegistry directly.

import { createRegistry } from '../core/module/registry.ts';
import type { DomainModule, ModuleRegistry, RegistryEnv } from '../core/module/sdk.ts';
import type { SceneDocument } from '../core/ir/types.ts';
import { coreModule, CORE_REGISTRY_ENV } from './core/index.ts';
import { mathModule } from './math/index.ts';
import { physicsModule } from './physics/index.ts';
import { sampleModule } from './sample/index.ts';

export { createOscillatorDemoDocument } from './core/example.ts';
export { createVectorProjectionDocument } from './math/example.ts';
export {
	createCollisionDocument,
	createFieldDocument,
	createForcesDocument,
	createKinematicsDocument,
	createOpticsDocument,
	createPendulumDocument,
	createSpringDocument,
	createWaveDocument
} from './physics/example.ts';
export { createSampleDocument } from './sample/index.ts';

/** Domain modules registered in the app, in dependency order. */
export function appModules(): DomainModule[] {
	return [coreModule(), mathModule(), physicsModule(), sampleModule()];
}

export function createAppRegistry(env: RegistryEnv = CORE_REGISTRY_ENV): ModuleRegistry {
	return createRegistry(appModules(), env);
}

/**
 * Find a built-in example document by its registry key (`<module>.<example>` or
 * a full example id). Returns a fresh document object, or undefined.
 */
export function findExampleDocument(id: string): SceneDocument | undefined {
	for (const module of appModules()) {
		const moduleId = module.manifest.id;
		for (const example of module.examples ?? []) {
			const key = example.id.includes('.') ? example.id : `${moduleId}.${example.id}`;
			if (key === id) return example.document;
		}
	}
	return undefined;
}

let defaultRegistry: ModuleRegistry | null = null;

/** Shared app registry (core, math, physics and sample modules). */
export function getAppRegistry(): ModuleRegistry {
	if (!defaultRegistry) defaultRegistry = createAppRegistry();
	return defaultRegistry;
}
