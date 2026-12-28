// Core module: groups, text, mesh, camera, light, empty and primitive nodes.

import { defineModule } from '../../core/module/sdk.ts';
import { coreNodeTypes } from './nodes.ts';
import { CORE_EXAMPLES } from './examples.ts';
import { CORE_DOCS } from './docs.ts';

export default defineModule({
	manifest: {
		id: 'core',
		version: '1.0.0',
		title: 'Core',
		titleFa: 'هسته',
		summary: 'Core groups, text, math, camera, light and primitive nodes.',
		dependencies: {},
		namespace: 'core'
	},
	nodes: coreNodeTypes,
	expressions: [],
	animations: [],
	simulations: [],
	examples: CORE_EXAMPLES,
	docs: CORE_DOCS
});
