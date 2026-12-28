// Live provider acceptance run for the P3 exit criteria (docs section 22.2).
// Usage: AI_API_KEY=... bun run ai:live [-- --scenario en-scene]
// Optional: AI_BASE_URL (or OPENAI_BASE_URL), AI_MODEL, OPENAI_API_KEY.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	FONT_ASSETS,
	createFontProvider,
	loadHarfBuzzFont
} from '../src/lib/core/text/index.ts';
import { createDefaultRegistry } from '../src/lib/modules/registry.ts';
import { resolveProviderConfig } from '../src/lib/ai/server/providerConfig.ts';
import {
	LIVE_SCENARIOS,
	createProxyProvider,
	runAcceptanceScenario
} from '../src/lib/ai/evals/live.ts';

async function loadFonts() {
	const asset = FONT_ASSETS.vazirmatn!;
	const loaded = [];
	for (const file of asset.files) {
		const bytes = readFileSync(join(process.cwd(), 'static', 'fonts', file.file));
		loaded.push(
			await loadHarfBuzzFont(bytes, { id: asset.id, family: asset.family, weight: file.weight })
		);
	}
	return createFontProvider(loaded);
}

const config = resolveProviderConfig({
	AI_API_KEY: process.env.AI_API_KEY,
	OPENAI_API_KEY: process.env.OPENAI_API_KEY,
	AI_BASE_URL: process.env.AI_BASE_URL,
	OPENAI_BASE_URL: process.env.OPENAI_BASE_URL,
	AI_MODEL: process.env.AI_MODEL
});
if (!config) {
	console.error(
		'No AI provider key. Set AI_API_KEY (or OPENAI_API_KEY), optional AI_BASE_URL and AI_MODEL, then run: bun run ai:live'
	);
	process.exit(1);
}

const args = process.argv.slice(2);
const onlyIndex = args.indexOf('--scenario');
const only = onlyIndex >= 0 ? args[onlyIndex + 1] : undefined;
const scenarios = only ? LIVE_SCENARIOS.filter((scenario) => scenario.id === only) : LIVE_SCENARIOS;
if (scenarios.length === 0) {
	console.error(
		`Unknown scenario "${only}". Known: ${LIVE_SCENARIOS.map((scenario) => scenario.id).join(', ')}`
	);
	process.exit(1);
}

const fonts = await loadFonts();
const registry = createDefaultRegistry();
const provider = createProxyProvider(config);
console.log(`Provider: ${config.model} at ${config.baseUrl}`);

let failed = 0;
for (const scenario of scenarios) {
	console.log(`\n[${scenario.id}] ${scenario.title}`);
	const result = await runAcceptanceScenario(scenario, { fonts, registry, provider });
	console.log(
		`  passed: ${result.passed} | revision ${result.revision} | previews ${result.previews} | tool calls ${result.toolCalls}`
	);
	for (const entry of result.toolLog) {
		console.log(`  tool: ${entry.name} ${entry.ok ? 'ok' : `error ${entry.errorCode ?? ''}`}`);
	}
	for (const failure of result.failures) console.log(`  failure: ${failure}`);
	if (result.finalText) console.log(`  reply: ${result.finalText}`);
	if (!result.passed) failed += 1;
}

if (failed > 0) {
	console.error(`\n${failed} live scenario(s) failed.`);
	process.exit(1);
}
console.log('\nAll live scenarios passed.');
