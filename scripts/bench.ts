// Benchmark script (FOUND-004). Usage: bun run bench
// Measures the pure-core hot paths from the blueprint targets (section 19.1):
// expression evaluation and text layout.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	FONT_ASSETS,
	createFontProvider,
	loadHarfBuzzFont,
	layoutText
} from '../src/lib/core/text/index.ts';
import { compileExpression, evaluateExpression } from '../src/lib/core/expr/index.ts';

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

function bench(name: string, iterations: number, fn: () => void): void {
	// Warm up once so JIT and WASM startup are not in the timing.
	fn();
	const start = performance.now();
	for (let i = 0; i < iterations; i++) fn();
	const elapsed = performance.now() - start;
	const perCall = elapsed / iterations;
	console.log(
		`${name}: ${iterations} calls in ${elapsed.toFixed(1)} ms (${perCall.toFixed(4)} ms/call)`
	);
}

const fonts = await loadFonts();

const compiled = compileExpression('dot(parameter.a, parameter.b) + time * 2');
const ast = compiled.ast;
if (!ast) throw new Error('Expression failed to parse');
bench('expression evaluate (10k)', 10_000, () => {
	evaluateExpression(ast, {
		params: { a: [1, 2, 3], b: [4, 5, 6] },
		time: 1.5
	});
});

const paragraph =
	'این یک بند سه خطی است که برای آزمون شکستن خط، تراز راست\u200Cبه\u200Cچپ و فاصله\u200Cگذاری در متن فارسی نوشته شده است. واژه\u200Cهای لاتین مانند English و اعداد ۱۲۳ و 456 در آن آمده\u200Cاند تا رفتار جهت متن روشن شود.';
bench('text layout Persian paragraph (100)', 100, () => {
	layoutText(fonts, paragraph, { lang: 'fa', dir: 'rtl' });
});
