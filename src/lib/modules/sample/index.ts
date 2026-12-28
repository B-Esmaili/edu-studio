// Sample module (SDK-004): a small internal module that proves the SDK without
// changes to the core module. It registers like any third-party module.

import { defineModule } from '../../core/module/sdk.ts';
import { sampleNodes } from './nodes.ts';
import { sampleExpressions } from './expressions.ts';
import { SAMPLE_EXAMPLES } from './examples.ts';
import { SAMPLE_DOCS } from './docs.ts';

export default defineModule({
	manifest: {
		id: 'sample',
		version: '0.1.0',
		title: 'Sample',
		titleFa: 'نمونه',
		summary: 'Small reference module with a marker, a dot row and a distance function.',
		dependencies: { core: '^1.0.0' },
		namespace: 'sample'
	},
	nodes: sampleNodes,
	expressions: sampleExpressions,
	animations: [],
	simulations: [],
	examples: SAMPLE_EXAMPLES,
	docs: SAMPLE_DOCS
});
