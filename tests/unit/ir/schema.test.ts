// IR v1 schema tests (IR-001): valid fixtures, recursive structures, strict
// rejection and JSON Schema export.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	CurveSpecSchema,
	GeometrySpecSchema,
	LocalizedTextSchema,
	SceneDocumentSchema,
	TransformSchema,
	TypographySchema,
	exportJsonSchema,
	parseSceneDocument
} from '../../../src/lib/core/ir/schema.ts';
import type { SceneDocument } from '../../../src/lib/core/ir/types.ts';

type Mutable = Record<string, any>;

function loadFixture(): Mutable {
	return JSON.parse(
		readFileSync(join(process.cwd(), 'tests', 'fixtures', 'ir', 'rotation-scene.json'), 'utf8')
	);
}

function failurePaths(input: unknown): (string | number)[][] {
	const result = SceneDocumentSchema.safeParse(input);
	expect(result.success).toBe(false);
	if (result.success) return [];
	return result.error.issues.map((issue) =>
		issue.path.map((segment): string | number =>
			typeof segment === 'symbol' ? String(segment) : segment
		)
	);
}

function hasPathPrefix(paths: (string | number)[][], prefix: (string | number)[]): boolean {
	return paths.some(
		(path) => path.length >= prefix.length && prefix.every((segment, i) => path[i] === segment)
	);
}

describe('SceneDocumentSchema - valid documents', () => {
	it('accepts the section 6.9 example (rotation scene)', () => {
		const input = loadFixture();
		const doc: SceneDocument = parseSceneDocument(input);
		expect(doc.format).toBe('edu-scene');
		expect(doc.irVersion).toBe(1);
		expect(doc.nodes).toHaveLength(3);
		expect(doc.nodes[0]?.type).toBe('math.axes');
		expect(doc.animations).toHaveLength(2);
		expect(doc.meta.title).toBe('Rotation of a vector');
		// Parsing must not inject defaults or rewrite the document.
		expect(doc).toEqual(input);
	});

	it('accepts a document that uses every feature group', () => {
		const doc = loadFixture();
		doc.parameters = [
			{
				id: 'scale_k',
				label: { localized: { en: { text: 'Scale' }, fa: { text: 'بزرگ‌نمایی' } } },
				type: 'number',
				default: 1,
				min: 0.1,
				max: 4,
				step: 0.1
			},
			{
				id: 'show_labels',
				label: 'Show labels',
				type: 'boolean',
				default: true
			},
			{
				id: 'mode',
				label: 'Mode',
				type: 'enum',
				default: 'normal',
				options: [
					{ value: 'normal', label: { text: 'Normal', lang: 'en' } },
					{ value: 'fast', label: { localized: { en: { text: 'Fast' }, fa: { text: 'سریع' } } } }
				]
			}
		];
		doc.simulations = [
			{ id: 'particles_sim', type: 'core.particles', dt: 0.01, seed: 7, params: { count: 50, spread: 2 } }
		];
		doc.timelineGroups = [
			{ id: 'intro', mode: 'sequence', start: 0, children: ['draw-a', 'title-in'] }
		];
		doc.interactions = [
			{
				id: 'slider_scale',
				control: 'slider',
				parameter: 'scale_k',
				label: { text: 'Scale k', lang: 'en', dir: 'ltr' }
			},
			{
				id: 'btn_play',
				control: 'button',
				actions: [
					{ action: 'play' },
					{ action: 'resetSimulation', sim: 'particles_sim' },
					{ action: 'seek', time: { $expr: 'time + 1' } },
					{ action: 'setParameter', parameter: 'show_labels', value: false },
					{ action: 'toggleVisibility', node: 'axes' }
				]
			}
		];
		doc.assets = [{ id: 'grid_tex', kind: 'texture', url: '/textures/grid.png' }];
		doc.definitions = {
			geometries: {
				bar: {
					kind: 'extrude',
					of: { kind: 'polygon', params: { points: [[0, 0], [1, 0], [1, 1], [0, 1]] } },
					depth: 0.2,
					bevel: 0
				},
				merged: {
					kind: 'merge',
					of: [
						{ kind: 'ref', ref: 'bar' },
						{ kind: 'sphere', params: { radius: 0.3 } }
					]
				},
				surface: {
					kind: 'parametric',
					position: { $expr: 'vec(u, v, 0.2 * sin(u * 3.14) * sin(v * 3.14))' },
					u: [0, 1],
					v: [0, 1],
					segments: [16, 16]
				}
			}
		};
		doc.meta = {
			title: { localized: { en: { text: 'Vector a on the plane' }, fa: { text: 'بردار a روی صفحه' } } },
			description: { text: 'A vector and a title.', lang: 'en', dir: 'ltr' },
			tags: ['vector', 'intro'],
			createdAt: '2026-12-23T10:00:00.000Z',
			generator: { kind: 'ai', prompt: 'Show a vector on a plane' }
		};
		doc.nodes.push({
			id: 'shape_1',
			type: 'primitive.sphere',
			props: { radius: 0.5 },
			transform: {
				position: { $expr: 'scale(parameter.scale_k, 1)' },
				rotation: [0, 0, 0],
				scale: 1
			},
			material: {
				color: '#34d399',
				opacity: 1,
				unlit: true,
				line: { width: 2, dashed: true, dashSize: 0.2, gapSize: 0.1 }
			},
			visible: true,
			children: [
				{
					id: 'note',
					type: 'core.text',
					props: { text: { text: 'نکته', lang: 'fa', dir: 'rtl' } },
					opacity: { $sim: { sim: 'particles_sim', path: 'count' } }
				}
			]
		});
		doc.animations.push(
			{
				id: 'move',
				target: 'shape_1',
				kind: 'keys',
				property: 'transform.position',
				start: 0,
				duration: 2,
				delay: 0.1,
				fill: 'none',
				priority: 1,
				group: 'intro',
				loop: { count: 2, mode: 'reverse' },
				keys: [
					{ at: 0.5, to: [2, 0, 0], ease: { name: 'easeOutCubic' } },
					{ at: 1, to: [1, 1, 0], ease: { cubicBezier: [0.25, 0.1, 0.25, 1] } }
				]
			},
			{ id: 'reveal_1', target: 'note', kind: 'reveal', start: 0.5, duration: 1, unit: 'grapheme' },
			{ id: 'focus_1', target: 'axes', kind: 'camera.focus', start: 1, duration: 0.5, padding: 0.2, instant: false }
		);

		const parsed = parseSceneDocument(doc);
		expect(parsed.nodes).toHaveLength(4);
		expect(parsed.nodes[3]?.children?.[0]?.id).toBe('note');
		expect(parsed.definitions.geometries?.['merged']).toBeDefined();
		expect(parsed.timelineGroups?.[0]?.mode).toBe('sequence');
		expect(parsed.parameters).toHaveLength(3);
		expect(parsed).toEqual(doc);

		// Types inferred from the schema accept the parsed document.
		const roundTripped: SceneDocument = parseSceneDocument(JSON.parse(JSON.stringify(parsed)));
		expect(roundTripped).toEqual(parsed);
	});

	it('throws on invalid input in parseSceneDocument', () => {
		expect(() => parseSceneDocument({})).toThrow();
	});
});

describe('SceneDocumentSchema - strict rejection', () => {
	const cases: Array<{ name: string; mutate: (doc: Mutable) => void; prefix: (string | number)[] }> = [
		{ name: 'missing nodes', mutate: (doc) => delete doc.nodes, prefix: ['nodes'] },
		{ name: 'missing settings', mutate: (doc) => delete doc.settings, prefix: ['settings'] },
		{ name: 'unsupported irVersion', mutate: (doc) => (doc.irVersion = 2), prefix: ['irVersion'] },
		{ name: 'wrong format', mutate: (doc) => (doc.format = 'other'), prefix: ['format'] },
		{ name: 'invalid document id', mutate: (doc) => (doc.id = 'not-a-uuid'), prefix: ['id'] },
		{ name: 'negative revision', mutate: (doc) => (doc.revision = -1), prefix: ['revision'] },
		{ name: 'invalid node id', mutate: (doc) => (doc.nodes[1].id = 'Vector A'), prefix: ['nodes', 1, 'id'] },
		{ name: 'invalid node type', mutate: (doc) => (doc.nodes[0].type = 'Math Vector'), prefix: ['nodes', 0, 'type'] },
		{ name: 'bad background color', mutate: (doc) => (doc.settings.background = '#zzzzzz'), prefix: ['settings', 'background'] },
		{
			name: 'nested extrude with zero depth',
			mutate: (doc) =>
				(doc.definitions.geometries = { shape: { kind: 'extrude', of: { kind: 'box' }, depth: 0 } }),
			prefix: ['definitions', 'geometries', 'shape', 'depth']
		},
		{
			name: 'unknown nested geometry kind',
			mutate: (doc) => (doc.definitions.geometries = { shape: { kind: 'blob' } }),
			prefix: ['definitions', 'geometries', 'shape']
		},
		{
			name: 'extrude of an invalid child geometry',
			mutate: (doc) =>
				(doc.definitions.geometries = {
					shape: { kind: 'extrude', of: { kind: 'sphere', params: { radius: -1 } }, depth: 1 }
				}),
			prefix: ['definitions', 'geometries', 'shape', 'of']
		},
		{
			name: 'cubicBezier with three numbers',
			mutate: (doc) => (doc.animations[0].ease = { cubicBezier: [0, 0, 1] }),
			prefix: ['animations', 0, 'ease']
		},
		{
			name: 'empty $expr string',
			mutate: (doc) => (doc.nodes[1].transform = { position: { $expr: '' } }),
			prefix: ['nodes', 1, 'transform', 'position']
		},
		{
			name: 'non-string $expr value',
			mutate: (doc) => (doc.nodes[1].transform = { position: { $expr: 5 } }),
			prefix: ['nodes', 1, 'transform', 'position']
		},
		{
			name: 'unknown binding object',
			mutate: (doc) => (doc.nodes[1].transform = { position: { $formula: 'x' } }),
			prefix: ['nodes', 1, 'transform', 'position']
		},
		{ name: 'invalid opacity type', mutate: (doc) => (doc.nodes[0].opacity = 'half'), prefix: ['nodes', 0, 'opacity'] },
		{
			name: 'invalid animation kind',
			mutate: (doc) => (doc.animations[0].kind = 'teleport'),
			prefix: ['animations', 0, 'kind']
		},
		{
			name: 'animation without target',
			mutate: (doc) => delete doc.animations[0].target,
			prefix: ['animations', 0, 'target']
		},
		{
			name: 'keyframe fraction outside [0,1]',
			mutate: (doc) => (doc.animations[0].keys = [{ at: 1.5, to: [1, 0, 0] }]),
			prefix: ['animations', 0, 'keys', 0, 'at']
		},
		{
			name: 'remote asset url',
			mutate: (doc) => (doc.assets = [{ id: 'tex', kind: 'texture', url: 'https://example.com/a.png' }]),
			prefix: ['assets', 0, 'url']
		},
		{
			name: 'simulation type without namespace',
			mutate: (doc) => (doc.simulations = [{ id: 's', type: 'pendulum' }]),
			prefix: ['simulations', 0, 'type']
		},
		{
			name: 'interaction with unknown control',
			mutate: (doc) => (doc.interactions = [{ id: 'i', control: 'knob' }]),
			prefix: ['interactions', 0, 'control']
		},
		{
			name: 'unknown node space',
			mutate: (doc) => (doc.nodes[0].space = 'overlay'),
			prefix: ['nodes', 0, 'space']
		},
		{
			name: 'unknown timeline group mode',
			mutate: (doc) => (doc.timelineGroups = [{ id: 'g', mode: 'shuffle', start: 0, children: ['draw-a'] }]),
			prefix: ['timelineGroups', 0, 'mode']
		}
	];

	for (const testCase of cases) {
		it(`rejects ${testCase.name}`, () => {
			const doc = loadFixture();
			testCase.mutate(doc);
			const paths = failurePaths(doc);
			expect(hasPathPrefix(paths, testCase.prefix), `paths: ${JSON.stringify(paths)}`).toBe(true);
		});
	}

	it('rejects unknown keys at the document root', () => {
		const doc = loadFixture();
		doc.extra = 1;
		const result = SceneDocumentSchema.safeParse(doc);
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(JSON.stringify(result.error.issues)).toContain('extra');
		}
	});

	it('rejects unknown keys inside typed objects', () => {
		const doc = loadFixture();
		doc.settings.unknownSetting = true;
		const result = SceneDocumentSchema.safeParse(doc);
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(JSON.stringify(result.error.issues)).toContain('unknownSetting');
		}
	});
});

describe('Sub-schemas', () => {
	it('Typographic values validate weights, sizes and math segments', () => {
		expect(
			TypographySchema.safeParse({
				size: 32,
				weight: 500,
				align: 'start',
				dir: 'rtl',
				lang: 'fa',
				segments: [
					{ kind: 'text', text: 'معادله ' },
					{ kind: 'math', source: { tex: 'E = mc^2' } },
					{ kind: 'text', text: ' است' }
				]
			}).success
		).toBe(true);
		expect(TypographySchema.safeParse({ size: 32, weight: 450 }).success).toBe(false);
		expect(TypographySchema.safeParse({ size: 0, weight: 400 }).success).toBe(false);
		expect(
			TypographySchema.safeParse({ size: 16, weight: 400, segments: [{ kind: 'math', source: {} }] }).success
		).toBe(false);
	});

	it('LocalizedText accepts shorthand, values and locale maps', () => {
		expect(LocalizedTextSchema.safeParse('Show labels').success).toBe(true);
		expect(LocalizedTextSchema.safeParse({ text: 'نمایش', lang: 'fa', dir: 'rtl' }).success).toBe(true);
		expect(
			LocalizedTextSchema.safeParse({ localized: { en: { text: 'A' }, fa: { text: 'الف' } } }).success
		).toBe(true);
		expect(LocalizedTextSchema.safeParse({ localized: { en: 'A' } }).success).toBe(false);
		expect(LocalizedTextSchema.safeParse({ text: 'A', dir: 'up' }).success).toBe(false);
	});

	it('CurveSpec validates curve variants', () => {
		expect(
			CurveSpecSchema.safeParse({ kind: 'function', of: 'sin(x)', range: [-3.14, 3.14], component: 'x' }).success
		).toBe(true);
		expect(CurveSpecSchema.safeParse({ kind: 'helix', radius: 1, pitch: 0.2, turns: 0 }).success).toBe(false);
		expect(CurveSpecSchema.safeParse({ kind: 'bezier', points: [[0, 0, 0], [1, 1, 0]] }).success).toBe(false);
		expect(
			CurveSpecSchema.safeParse({
				kind: 'bezier',
				points: [[0, 0, 0], [1, 1, 0], [2, 0, 0], [3, 1, 0]]
			}).success
		).toBe(true);
	});

	it('GeometrySpec validates primitives, refs and recursive composition', () => {
		expect(GeometrySpecSchema.safeParse({ kind: 'sphere' }).success).toBe(true);
		expect(GeometrySpecSchema.safeParse({ kind: 'ref', ref: 'bar' }).success).toBe(true);
		expect(
			GeometrySpecSchema.safeParse({
				kind: 'instances',
				of: { kind: 'arrow', params: { from: [0, 0, 0], to: [1, 0, 0] } },
				transforms: [{ position: [0, 1, 0], scale: 1 }]
			}).success
		).toBe(true);
		expect(
			GeometrySpecSchema.safeParse({
				kind: 'merge',
				of: [
					{ kind: 'extrude', of: { kind: 'polygon', params: { points: [[0, 0], [1, 0], [0, 1]] } }, depth: 0.1 },
					{ kind: 'cylinder', params: { radiusTop: 0, radiusBottom: 0.5, height: 1 } }
				]
			}).success
		).toBe(true);
		expect(
			GeometrySpecSchema.safeParse({ kind: 'extrude', of: { kind: 'box' } }).success
		).toBe(false);
		expect(
			GeometrySpecSchema.safeParse({ kind: 'sphere', params: { radius: 0, widthSegments: 2 } }).success
		).toBe(false);
		expect(
			GeometrySpecSchema.safeParse({ kind: 'box', params: { size: [1, 1] } }).success
		).toBe(false);
	});

	it('Transform accepts constants, expressions and simulation references', () => {
		expect(TransformSchema.safeParse({ position: [0, 0, 0] }).success).toBe(true);
		expect(TransformSchema.safeParse({ position: { $expr: 'vec(1, 2, 3)' } }).success).toBe(true);
		expect(TransformSchema.safeParse({ position: { $sim: { sim: 's', path: 'body.position' } } }).success).toBe(true);
		expect(TransformSchema.safeParse({ scale: 2 }).success).toBe(true);
		expect(TransformSchema.safeParse({ scale: true }).success).toBe(false);
		expect(TransformSchema.safeParse({ position: { $sim: { sim: 's' } } }).success).toBe(false);
		expect(TransformSchema.safeParse({ position: [1, 2] }).success).toBe(false);
	});
});

describe('exportJsonSchema', () => {
	it('exports an object schema with shared definitions', () => {
		const json = exportJsonSchema();
		expect(json.$schema).toBeTypeOf('string');
		expect(json.type).toBe('object');
		expect(json.properties).toBeTypeOf('object');
		expect(JSON.stringify(json)).toContain('"$defs"');
	});

	it('rejects unsupported versions', () => {
		expect(() => exportJsonSchema(2)).toThrow(/Unsupported IR version/);
	});
});
