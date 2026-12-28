// Boundary test: core stays pure TypeScript; adapters own Three.js/Threlte/DOM.
// Rules are from docs/architecture/README.md section 5.1 (FOUND-001).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const LABEL = join(process.cwd(), 'src', 'lib');

type PathTest = (relPath: string) => boolean;

interface ZoneRule {
	name: string;
	test: PathTest;
	/** Allowed package names ('*' = any). A package covers its subpaths. */
	packages: string[] | '*';
	/** Allowed path prefixes under src/lib ('*' = any). Relative imports must land inside one. */
	internal: string[] | '*';
	legacy?: boolean;
}

const inFolder = (folder: string): PathTest => (p) => p === folder || p.startsWith(`${folder}/`);

// More specific zones first. Anything not matched by a zone is a violation.
const ZONES: ZoneRule[] = [
	{ name: 'core/util', test: inFolder('core/util'), packages: [], internal: ['core/util'] },
	{ name: 'core/ir', test: inFolder('core/ir'), packages: ['zod'], internal: ['core/ir', 'core/util'] },
	{ name: 'core/expr', test: inFolder('core/expr'), packages: [], internal: ['core/expr', 'core/ir', 'core/util'] },
	{
		name: 'core/geometry',
		test: inFolder('core/geometry'),
		packages: ['earcut'],
		internal: ['core/geometry', 'core/ir', 'core/util']
	},
	{
		name: 'core/text',
		test: inFolder('core/text'),
		packages: ['bidi-js', 'harfbuzzjs', 'linebreak'],
		internal: ['core/text', 'core/ir', 'core/util']
	},
	{
		name: 'core/math',
		test: inFolder('core/math'),
		packages: ['mathjax-full', '@mathjax/src'],
		internal: ['core/math', 'core/ir', 'core/util', 'core/text']
	},
	{
		name: 'core/animation',
		test: inFolder('core/animation'),
		packages: [],
		internal: ['core/animation', 'core/ir', 'core/expr', 'core/util']
	},
	{
		name: 'core/simulation',
		test: inFolder('core/simulation'),
		packages: [],
		internal: ['core/simulation', 'core/ir', 'core/util']
	},
	{ name: 'core/scene', test: inFolder('core/scene'), packages: [], internal: ['core'] },
	{
		name: 'core/module',
		test: inFolder('core/module'),
		packages: ['zod'],
		internal: ['core/module', 'core/ir', 'core/scene', 'core/util']
	},
	{ name: 'core/i18n', test: inFolder('core/i18n'), packages: [], internal: ['core/i18n', 'core/util', 'core/ir'] },
	{ name: 'core/export', test: inFolder('core/export'), packages: [], internal: ['core/export', 'core/ir', 'core/util'] },
	// New core services start strict. Widen the rules only with an ADR.
	{ name: 'core (unlisted)', test: inFolder('core'), packages: [], internal: ['core'] },
	// Modules define Zod prop schemas (SDK-004, docs 5.1). No renderer or UI packages.
	{ name: 'modules', test: inFolder('modules'), packages: ['zod'], internal: ['modules', 'core'] },
	{
		name: 'render',
		test: inFolder('render'),
		packages: ['three', '@threlte/core', '@threlte/extras', 'svelte', '$app'],
		internal: ['core', 'render']
	},
	{
		name: 'ai',
		test: inFolder('ai'),
		// zod for tool schemas (docs 16.3); render only for preview (docs 5.1 table).
		packages: ['$app', 'zod'],
		internal: ['core', 'ai', 'render']
	},
	{ name: 'ui', test: inFolder('ui'), packages: '*', internal: '*' },
	// Starter demo component is UI layer.
	{ name: 'components (starter UI)', test: inFolder('components'), packages: '*', internal: '*' },
	// Temporary spike prototypes. Must be removed once core/text and render land.
	{ name: 'spike (legacy, temporary)', test: inFolder('spike'), packages: '*', internal: '*', legacy: true },
	{ name: 'lib entry', test: (p) => p === 'index.ts', packages: '*', internal: '*' }
];

function findZone(relPath: string): ZoneRule | undefined {
	return ZONES.find((zone) => zone.test(relPath));
}

function allowsPrefix(list: string[] | '*', path: string): boolean {
	if (list === '*') return true;
	return list.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

function packageName(spec: string): string {
	const parts = spec.split('/');
	return spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? spec);
}

function isSpikePath(path: string): boolean {
	return path === 'spike' || path.startsWith('spike/');
}

function checkSpecifier(relPath: string, spec: string): string | null {
	const zone = findZone(relPath);
	if (!zone) return `file "${relPath}" is not assigned to a layer`;

	// Internal path: relative imports, #lib/* package imports, $lib/* alias.
	let internalTarget: string | null = null;
	if (spec.startsWith('.')) {
		internalTarget = posix.normalize(posix.join(posix.dirname(relPath), spec));
		if (internalTarget.startsWith('..')) return `import "${spec}" leaves src/lib`;
	} else if (spec === '#lib' || spec.startsWith('#lib/') || spec === '$lib' || spec.startsWith('$lib/')) {
		internalTarget = spec === '#lib' || spec === '$lib' ? 'index.ts' : spec.replace(/^(#lib|\$lib)\//, '');
	}

	if (internalTarget !== null) {
		// Only the legacy spike folder may import itself.
		if (!zone.legacy && isSpikePath(internalTarget)) {
			return `internal import "${spec}" reaches into the legacy spike folder`;
		}
		if (allowsPrefix(zone.internal, internalTarget)) return null;
		const allowed = zone.internal === '*' ? '*' : zone.internal.join(', ');
		return `internal import "${spec}" -> "${internalTarget}" is outside the allowed paths for ${zone.name} (${allowed})`;
	}

	if (zone.packages === '*') return null;
	const pkg = packageName(spec);
	if (!zone.packages.includes(pkg)) {
		const allowed = zone.packages.length ? zone.packages.join(', ') : 'none';
		return `package "${pkg}" (from "${spec}") is not allowed in ${zone.name}; allowed packages: ${allowed}`;
	}
	return null;
}

const STATIC_IMPORT_RE = /\b(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

function extractSpecifiers(source: string): string[] {
	const specs = new Set<string>();
	for (const re of [STATIC_IMPORT_RE, DYNAMIC_IMPORT_RE]) {
		re.lastIndex = 0;
		for (const match of source.matchAll(re)) {
			const spec = match[1];
			if (spec) specs.add(spec);
		}
	}
	return [...specs];
}

function checkSource(relPath: string, source: string): string[] {
	const problems: string[] = [];
	for (const spec of extractSpecifiers(source)) {
		const problem = checkSpecifier(relPath, spec);
		if (problem) problems.push(`${relPath}: ${problem}`);
	}
	return problems;
}

function toPosix(path: string): string {
	return path.split(sep).join('/');
}

function listLibFiles(): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir)) {
			const full = join(dir, entry);
			if (statSync(full).isDirectory()) walk(full);
			else if (/\.(ts|svelte)$/.test(entry)) out.push(full);
		}
	};
	walk(LABEL);
	return out;
}

describe('layer boundaries (docs section 5.1)', () => {
	it('extracts static, type, re-export and dynamic imports', () => {
		const source = `
			import { a } from 'three';
			import type { B } from './b.ts';
			export { c } from '../c.ts';
			export type { D } from './d.ts';
			const e = await import('harfbuzzjs');
			import './side-effect.ts';
		`;
		expect(extractSpecifiers(source).sort()).toEqual(
			['./b.ts', './side-effect.ts', '../c.ts', './d.ts', 'harfbuzzjs', 'three'].sort()
		);
	});

	it('has no boundary violations in src/lib', () => {
		const violations: string[] = [];
		for (const full of listLibFiles()) {
			const rel = toPosix(relative(LABEL, full));
			const source = readFileSync(full, 'utf8');
			violations.push(...checkSource(rel, source));
		}
		expect(violations).toEqual([]);
	});

	it('rejects framework and renderer imports in core', () => {
		expect(checkSource('core/ir/bad.ts', `import * as THREE from 'three';`)).toHaveLength(1);
		expect(checkSource('core/text/bad.ts', `import { mount } from 'svelte';`)).toHaveLength(1);
		expect(checkSource('core/ir/bad.ts', `import { browser } from '$app/env';`)).toHaveLength(1);
		expect(checkSource('core/scene/bad.ts', `import { Canvas } from '@threlte/core';`)).toHaveLength(1);
		expect(checkSource('core/util/bad.ts', `export { z } from 'zod';`)).toHaveLength(1);
	});

	it('allows the declared packages for each service', () => {
		expect(checkSource('core/ir/ok.ts', `import { z } from 'zod';`)).toEqual([]);
		expect(checkSource('core/ir/ok.ts', `import type { SceneDocument } from './types.ts';`)).toEqual([]);
		expect(checkSource('core/geometry/ok.ts', `import earcut from 'earcut';`)).toEqual([]);
		expect(checkSource('core/text/ok.ts', `const hb = await import('harfbuzzjs');`)).toEqual([]);
		expect(checkSource('core/module/ok.ts', `import { z } from 'zod';`)).toEqual([]);
		expect(checkSource('modules/sample/ok.ts', `import { z } from 'zod';`)).toEqual([]);
	});

	it('rejects cross-layer imports and escapes', () => {
		expect(checkSource('core/ir/bad.ts', `import type { X } from '../scene/runtime.ts';`)).toHaveLength(1);
		expect(checkSource('modules/math/bad.ts', `import { binder } from '../../render/x.ts';`)).toHaveLength(1);
		expect(checkSource('modules/math/bad.ts', `import * as THREE from 'three';`)).toHaveLength(1);
		expect(checkSource('render/bad.ts', `import { vectorDef } from '../modules/math/x.ts';`)).toHaveLength(1);
		expect(checkSource('render/bad.ts', `import { x } from '../../routes/page.ts';`)).toHaveLength(1);
		expect(checkSource('random/bad.ts', `import { x } from './x.ts';`)).toHaveLength(1);
		expect(checkSource('core/util/bad.ts', `import { x } from '../spike/text.ts';`)).toHaveLength(1);
		expect(checkSource('ui/bad.ts', `import { x } from '#lib/spike/text.ts';`)).toHaveLength(1);
	});

	it('allows adapters and UI to use their tools', () => {
		expect(checkSource('render/ok.ts', `import * as THREE from 'three';`)).toEqual([]);
		expect(checkSource('render/ok.ts', `import { Canvas, useTask } from '@threlte/core';`)).toEqual([]);
		expect(checkSource('render/ok.ts', `import { OrbitControls } from '@threlte/extras';`)).toEqual([]);
		expect(checkSource('ui/ok.svelte', `import { browser } from '$app/env';\nimport x from '#lib/core/i18n/catalog.ts';`)).toEqual([]);
		expect(checkSource('ai/ok.ts', `import { evaluateFrame } from '#lib/core/scene/evaluate.ts';`)).toEqual([]);
		expect(checkSource('ai/ok.ts', `import { z } from 'zod';`)).toEqual([]);
		expect(checkSource('ai/ok.ts', `import type { SceneViewApi } from '#lib/render/threlte/sceneViewApi.ts';`)).toEqual([]);
		expect(checkSource('ai/bad.ts', `import * as THREE from 'three';`)).toHaveLength(1);
	});

	it('handles #lib internal imports against the zone rules', () => {
		expect(checkSource('core/expr/ok.ts', `import type { Vec3 } from '#lib/core/ir/ids.ts';`)).toEqual([]);
		expect(checkSource('core/animation/bad.ts', `import { layoutText } from '#lib/core/text/layout.ts';`)).toHaveLength(1);
	});

	it('keeps the expression engine and validation in their layers', () => {
		// core/expr may use core/ir and core/util, nothing else.
		expect(checkSource('core/expr/ok.ts', `import { createDiagnostic } from '../ir/diagnostics.ts';`)).toEqual([]);
		expect(checkSource('core/expr/bad.ts', `import { validateDocument } from '../scene/validate.ts';`)).toHaveLength(1);
		expect(checkSource('core/expr/bad.ts', `import { z } from 'zod';`)).toHaveLength(1);
		// core/scene may import other core services, but not packages directly.
		expect(checkSource('core/scene/ok.ts', `import { evaluateExpression } from '../expr/evaluate.ts';`)).toEqual([]);
		expect(checkSource('core/scene/ok.ts', `import { SceneDocumentSchema } from '../ir/schema.ts';`)).toEqual([]);
		expect(checkSource('core/scene/bad.ts', `import { z } from 'zod';`)).toHaveLength(1);
		expect(checkSource('core/scene/bad.ts', `import * as THREE from 'three';`)).toHaveLength(1);
	});

	it('confines the legacy spike folder to itself', () => {
		expect(checkSource('spike/ok.ts', `import { x } from './samples.ts';`)).toEqual([]);
		expect(checkSource('spike/ok.ts', `import { x } from '#lib/spike/font.ts';`)).toEqual([]);
	});
});
