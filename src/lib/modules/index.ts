// Built-in module list (docs section 14.8, SDK-004). Registration is a static
// import list at build time; there is no remote module loading.

import coreModule from './core/index.ts';
import sampleModule from './sample/index.ts';
import type { DomainModule } from '../core/module/sdk.ts';

export const BUILTIN_MODULES: readonly DomainModule[] = [coreModule, sampleModule];
