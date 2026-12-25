// Static checks (TEST-004): no Math.random/Date.now in pure core or modules,
// UI text goes through the message catalogs, and used keys exist in en + fa.

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import en from '../../src/lib/core/i18n/catalogs/en.ts';
import fa from '../../src/lib/core/i18n/catalogs/fa.ts';

const ROOT = process.cwd();

function collectFiles(dir: string, extensions: readonly string[]): string[] {
	const out: string[] = [];
	const walk = (current: string): void => {
		for (const name of readdirSync(current).sort()) {
			const full = join(current, name);
			if (statSync(full).isDirectory()) walk(full);
			else if (extensions.some((ext) => name.endsWith(ext))) out.push(full);
		}
	};
	walk(dir);
	return out;
}

function stripComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function stripMarkupBlocks(source: string): string {
	return source
		.replace(/<script[\s\S]*?<\/script>/g, '')
		.replace(/<style[\s\S]*?<\/style>/g, '')
		.replace(/<!--[\s\S]*?-->/g, '');
}

/** Remove Svelte {expression} blocks, including nested braces. */
function stripExpressions(markup: string): string {
	let out = '';
	let depth = 0;
	for (let i = 0; i < markup.length; i++) {
		const ch = markup[i]!;
		if (ch === '{') {
			depth++;
			continue;
		}
		if (ch === '}') {
			if (depth > 0) depth--;
			continue;
		}
		if (depth === 0) out += ch;
	}
	return out;
}

describe('static checks (TEST-004)', () => {
	it('core and modules do not use Math.random or Date.now', () => {
		const files = [
			...collectFiles(join(ROOT, 'src', 'lib', 'core'), ['.ts']),
			...collectFiles(join(ROOT, 'src', 'lib', 'modules'), ['.ts'])
		];
		expect(files.length).toBeGreaterThan(10);
		const bad: string[] = [];
		for (const file of files) {
			const source = stripComments(readFileSync(file, 'utf8'));
			if (/\bMath\.random\s*\(/.test(source)) bad.push(`${relative(ROOT, file)}: Math.random`);
			if (/\bDate\.now\s*\(/.test(source)) bad.push(`${relative(ROOT, file)}: Date.now`);
		}
		expect(bad).toEqual([]);
	});

	it('every i18n key used in code exists in en and fa', () => {
		const files = [
			...collectFiles(join(ROOT, 'src', 'lib', 'ui'), ['.svelte', '.ts']),
			...collectFiles(join(ROOT, 'src', 'lib', 'render'), ['.svelte', '.ts']),
			...collectFiles(join(ROOT, 'src', 'routes'), ['.svelte', '.ts'])
		];
		const used = new Set<string>();
		const pattern = /\bi18n\.t\(\s*'([a-zA-Z0-9_.]+)'/g;
		for (const file of files) {
			const source = readFileSync(file, 'utf8');
			for (const match of source.matchAll(pattern)) used.add(match[1]!);
		}
		expect(used.size).toBeGreaterThan(20);
		const missing: string[] = [];
		for (const key of [...used].sort()) {
			if (!(key in en)) missing.push(`${key} (en)`);
			if (!(key in fa)) missing.push(`${key} (fa)`);
		}
		expect(missing).toEqual([]);
	});

	it('studio UI templates have no hard-coded text or text attributes', () => {
		const files = [
			join(ROOT, 'src', 'routes', '+page.svelte'),
			join(ROOT, 'src', 'routes', '+layout.svelte'),
			...collectFiles(join(ROOT, 'src', 'lib', 'ui'), ['.svelte']),
			...collectFiles(join(ROOT, 'src', 'lib', 'render'), ['.svelte'])
		];
		const hasLetters = /[A-Za-z\u0600-\u06FF]/;
		const bad: string[] = [];
		for (const file of files) {
			const markup = stripExpressions(stripMarkupBlocks(readFileSync(file, 'utf8')));
			for (const match of markup.matchAll(/>([^<>]*)</g)) {
				const text = match[1]!.trim();
				if (text.length > 0 && hasLetters.test(text)) {
					bad.push(`${relative(ROOT, file)}: text "${text.slice(0, 40)}"`);
				}
			}
			for (const match of markup.matchAll(/\b(placeholder|aria-label|title|alt)="([^"]*)"/g)) {
				const text = match[2]!.trim();
				if (text.length > 0 && hasLetters.test(text)) {
					bad.push(`${relative(ROOT, file)}: ${match[1]}="${text.slice(0, 40)}"`);
				}
			}
		}
		expect(bad).toEqual([]);
	});
});
