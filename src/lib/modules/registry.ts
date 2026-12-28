// Default application registry (SDK-004): every built-in module with locale
// and font metadata for the capability descriptor. Tests that need core only
// still use createCoreRegistry.

import { createRegistry } from '../core/module/registry.ts';
import type { DomainModule, ModuleRegistry } from '../core/module/sdk.ts';
import { CURRENT_IR_VERSION } from '../core/ir/version.ts';
import { ENGINE_VERSION } from './core/registry.ts';
import { BUILTIN_MODULES } from './index.ts';

export function createDefaultRegistry(
	modules: readonly DomainModule[] = BUILTIN_MODULES
): ModuleRegistry {
	return createRegistry(modules, {
		engineVersion: ENGINE_VERSION,
		irVersion: CURRENT_IR_VERSION,
		locales: [
			{ code: 'en', name: 'English', direction: 'ltr', digits: 'latin' },
			{ code: 'fa', name: 'Persian', direction: 'rtl', digits: 'native' }
		],
		fonts: [
			{
				id: 'vazirmatn',
				family: 'Vazirmatn',
				scripts: ['arab', 'latn'],
				weights: [400, 500, 700]
			}
		]
	});
}
