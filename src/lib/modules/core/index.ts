// Core module. Phase 1 scaffold: manifest only; core node types, animations and
// simulations are added by their own tasks.

import { defineModule } from '../../core/module/sdk.ts';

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
	nodes: [],
	expressions: [],
	animations: [],
	simulations: [],
	examples: []
});
