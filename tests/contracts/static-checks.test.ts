// TEST-004 static checks:
// - no Math.random / Date.now / new Date() / eval / new Function in core or modules
// - no DOM globals in core except the browser font loader
// - no hard-coded UI strings in active Svelte UI files
// Diagnostic message key/placeholder parity is checked in diagnostic-catalog.test.ts.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const LIB = join(process.cwd(), 'src', 'lib');
const ROUTES = join(process.cwd(), 'src', 'routes');

const BROWSER_LOADER = 'core/text/loaders/browser.ts';

function walk(dir: string, extensions: RegExp): string[] {
	const out: string[] = [];
	const visit = (current: string) => {
		for (const entry of readdirSync(current)) {
			const full = join(current, entry);
			if (statSync(full).isDirectory()) visit(full);
			else if (extensions.test(entry)) out.push(full);
		}
	};
	visit(dir);
	return out;
}

function toPosix(path: string): string {
	return path.split(sep).join('/');
}

function stripComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** Remove string literals so names inside messages do not look like code. */
function stripStrings(source: string): string {
	return source.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, "''");
}

function stripCode(source: string): string {
	return stripStrings(stripComments(source));
}

/** Forbidden nondeterministic or dynamic-code patterns in pure core code. */
function findCorePatterns(source: string): string[] {
	const code = stripCode(source);
	const patterns: [RegExp, string][] = [
		[/\bMath\s*\.\s*random\b/, 'Math.random'],
		[/\bDate\s*\.\s*now\b/, 'Date.now'],
		[/\bnew\s+Date\s*\(\s*\)/, 'new Date()'],
		[/\bperformance\s*\.\s*now\b/, 'performance.now'],
		[/(^|[^\w.])eval\s*\(/, 'eval()'],
		[/\bnew\s+Function\s*\(/, 'new Function()']
	];
	return patterns.filter(([re]) => re.test(code)).map(([, label]) => label);
}

const DOM_GLOBALS =
	/(?<![.\w])(?:document|window|navigator|localStorage|sessionStorage)\s*[.(]|(?<![.\w])new\s+FontFace\b/;

function findCoreFiles(): string[] {
	const roots = [join(LIB, 'core'), join(LIB, 'modules')];
	return roots.flatMap((root) => walk(root, /\.ts$/).filter((file) => !file.endsWith('.test.ts')));
}

function stripSvelteBlocks(source: string): string {
	return source
		.replace(/<script[\s\S]*?<\/script>/g, '')
		.replace(/<style[\s\S]*?<\/style>/g, '')
		.replace(/<!--[\s\S]*?-->/g, '');
}

/** Remove `{...}` expressions (repeatedly for nested braces). */
function stripExpressions(markup: string): string {
	let previous = '';
	let current = markup;
	while (current !== previous) {
		previous = current;
		current = current.replace(/\{[^{}]*\}/g, '');
	}
	return current;
}

/** Find literal visible text or literal UI attributes in a Svelte template. */
function findHardCodedUiStrings(source: string): string[] {
	const markup = stripSvelteBlocks(source);
	const problems: string[] = [];

	const withoutExpressions = stripExpressions(markup);
	for (const match of withoutExpressions.matchAll(/>([^<>]+)</g)) {
		const text = match[1]!.replace(/\s+/g, ' ').trim();
		if (/[\p{L}\p{N}]/u.test(text)) problems.push(`text "${text}"`);
	}

	const attrRe = /\b(aria-label|title|placeholder|alt)\s*=\s*"([^"]*)"/g;
	for (const match of markup.matchAll(attrRe)) {
		const value = match[2]!.trim();
		if (value.length > 0 && !value.includes('{')) {
			problems.push(`${match[1]}="${value}"`);
		}
	}
	return problems;
}

function activeUiFiles(): string[] {
	const files: string[] = [];
	for (const file of walk(ROUTES, /\.svelte$/)) {
		const rel = toPosix(relative(process.cwd(), file));
		if (rel.includes('/spike/')) continue;
		files.push(file);
	}
	for (const folder of [join(LIB, 'ui'), join(LIB, 'render'), join(LIB, 'components')]) {
		try {
			files.push(...walk(folder, /\.svelte$/));
		} catch {
			// Folder does not exist in this phase.
		}
	}
	return files;
}

describe('static checks (TEST-004)', () => {
	it('has no nondeterministic or dynamic-code patterns in core and modules', () => {
		const violations: string[] = [];
		for (const file of findCoreFiles()) {
			const rel = toPosix(relative(LIB, file));
			for (const label of findCorePatterns(readFileSync(file, 'utf8'))) {
				violations.push(`${rel}: ${label}`);
			}
		}
		expect(violations).toEqual([]);
	});

	it('catches forbidden patterns in a synthetic source', () => {
		expect(findCorePatterns('const x = Math.random();')).toEqual(['Math.random']);
		expect(findCorePatterns('const t = Date.now();')).toEqual(['Date.now']);
		expect(findCorePatterns('const d = new Date();')).toEqual(['new Date()']);
		expect(findCorePatterns('const f = new Function("return 1");')).toEqual(['new Function()']);
		// Comments are ignored.
		expect(findCorePatterns('// Date.now() is forbidden\nconst x = 1;')).toEqual([]);
	});

	it('keeps DOM globals out of core except the browser font loader', () => {
		const violations: string[] = [];
		for (const file of findCoreFiles()) {
			const rel = toPosix(relative(LIB, file));
			if (rel === BROWSER_LOADER) continue;
			if (DOM_GLOBALS.test(stripCode(readFileSync(file, 'utf8')))) {
				violations.push(rel);
			}
		}
		expect(violations).toEqual([]);
		expect(DOM_GLOBALS.test('document.fonts.add(face)')).toBe(true);
		expect(DOM_GLOBALS.test('const d = example.document;')).toBe(false);
		expect(DOM_GLOBALS.test('const face = new FontFace(family, url);')).toBe(true);
	});

	it('has no hard-coded UI strings in active Svelte UI files', () => {
		const violations: string[] = [];
		for (const file of activeUiFiles()) {
			const rel = toPosix(relative(process.cwd(), file));
			for (const problem of findHardCodedUiStrings(readFileSync(file, 'utf8'))) {
				violations.push(`${rel}: ${problem}`);
			}
		}
		expect(violations).toEqual([]);
	});

	it('catches hard-coded text and attributes but allows i18n expressions', () => {
		expect(findHardCodedUiStrings('<button>Save</button>')).toEqual(['text "Save"']);
		expect(findHardCodedUiStrings('<p aria-label="Close"></p>')).toEqual([
			'aria-label="Close"'
		]);
		expect(findHardCodedUiStrings('<button>{t(\'save\')}</button>')).toEqual([]);
		expect(findHardCodedUiStrings('<p title={label}>{"متن"}</p>')).toEqual([]);
		expect(
			findHardCodedUiStrings('<script>const x = "hello";</script>\n<style>.a{color:red}</style>')
		).toEqual([]);
	});
});
