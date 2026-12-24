// Registry factory for the built-in core module. Tests, the preview route and
// tools use this so scene nodes validate and compile against core node types.

import { createRegistry } from '../../core/module/registry.ts';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import { CURRENT_IR_VERSION } from '../../core/ir/version.ts';
import coreModule from './index.ts';

export const ENGINE_VERSION = '0.1.0';

export function createCoreRegistry(): ModuleRegistry {
	return createRegistry([coreModule], {
		engineVersion: ENGINE_VERSION,
		irVersion: CURRENT_IR_VERSION,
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
