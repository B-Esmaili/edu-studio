// bun run bench - core pipeline benchmark (compile, evaluate, text layout).
// Pure Node/Bun, no browser. Numbers are a local smoke check, not a CI gate.

import { performance } from 'node:perf_hooks';
import { compileScene } from '../src/lib/core/scene/compile.ts';
import { createSceneRuntime } from '../src/lib/core/scene/runtime.ts';
import { createDemoDocument } from '../src/lib/modules/core/index.ts';
import { getAppRegistry } from '../src/lib/modules/index.ts';
import { loadNodeFonts } from '../tests/helpers/fonts.ts';
import type { FontProvider } from '../src/lib/core/text/types.ts';

function measure(label: string, iterations: number, fn: (index: number) => void): number {
	for (let i = 0; i < Math.min(5, iterations); i++) fn(i);
	const started = performance.now();
	for (let i = 0; i < iterations; i++) fn(i);
	const total = performance.now() - started;
	const avg = total / iterations;
	console.log(`${label.padEnd(40)} ${avg.toFixed(3)} ms/op  (${iterations} iters, ${total.toFixed(1)} ms)`);
	return avg;
}

const registry = getAppRegistry();
const fonts: FontProvider = await loadNodeFonts();
const document = createDemoDocument();
const duration = 2.6;

console.log('edu-studio bench (demo scene, 1280x720, 30 fps plan)');

const compileAvg = measure('compileScene', 100, () => {
	const result = compileScene(document, { registry });
	if (!result.ok) throw new Error('demo scene failed to compile');
});

const runtime = createSceneRuntime(document, { registry, fonts });
const evaluateAvg = measure('evaluateFrame en (t sweep)', 300, (i) => {
	runtime.evaluate((i / 300) * duration, undefined, { contentLocale: 'en' });
});
measure('evaluateFrame fa (t sweep)', 300, (i) => {
	runtime.evaluate((i / 300) * duration, undefined, { contentLocale: 'fa' });
});

// Fresh runtime per evaluation = compile + first layout (cache cold).
measure('createSceneRuntime + first frame (cold)', 20, () => {
	const fresh = createSceneRuntime(document, { registry, fonts });
	fresh.evaluate(1.2, undefined, { contentLocale: 'en' });
});

const frameBudget = 1000 / 30;
console.log(`\ncompile avg ${compileAvg.toFixed(3)} ms, evaluate avg ${evaluateAvg.toFixed(3)} ms, frame budget @30fps ${frameBudget.toFixed(1)} ms`);
console.log(evaluateAvg < frameBudget ? 'OK: evaluate fits in one frame budget.' : 'WARN: evaluate is over one frame budget.');

// PERF-002: profiling pass over one full playback sweep. Reports frame time
// (avg and p95) plus geometry cache and build cache hit counters. Prime the
// shared build cache through geometry diagnostics, as the studio does.
runtime.geometryDiagnostics(1.2, undefined, { contentLocale: 'en' });
const frameTimes: number[] = [];
for (let i = 0; i < 120; i++) {
	frameTimes.push(runtime.profile((i / 119) * duration, undefined, { contentLocale: 'en' }).evaluateMs);
}
frameTimes.sort((a, b) => a - b);
const avgMs = frameTimes.reduce((sum, value) => sum + value, 0) / frameTimes.length;
const p95Ms = frameTimes[Math.min(frameTimes.length - 1, Math.floor(frameTimes.length * 0.95))]!;
const profile = runtime.profile(1.2, undefined, { contentLocale: 'en' });
console.log(
	`\nprofile: frame avg ${avgMs.toFixed(3)} ms, p95 ${p95Ms.toFixed(3)} ms` +
		`\ngeometry build cache: ${profile.geometryBuild.entries} entries, ${profile.geometryBuild.hits} hits, ${profile.geometryBuild.misses} misses` +
		`\ngeometry diagnostics cache: ${profile.geometryDiagnostics.entries} entries` +
		`\nframe items ${profile.items}, glyphs ${profile.glyphs}, instances ${profile.instances}`
);
