# Module author guide (SDK-005)

Last update: 2026-12-28

This guide explains how to add a domain module to edu-studio. It covers the
module shape, the authoring paths, the boundary rules, the tests every module
must pass, and common errors. The `sample` module in `src/lib/modules/sample/`
is the small reference implementation.

## 1. Rules

1. **Namespaced vocabulary.** Every node type, simulation, animation op and
   qualified expression name starts with the module id: `sample.marker`,
   `sample.distance`. `core.*` and `primitive.*` are reserved for the core
   module.
2. **Static, compiled-in modules.** Modules are TypeScript files in
   `src/lib/modules/<id>/`. Registration uses a static import list in
   `src/lib/modules/index.ts`. There is no remote loading and no runtime `eval`.
3. **Declarative first.** Prefer `expand` (returns derived core nodes with
   `self.props.*` bindings). Use `evaluate` only when per-frame code is needed.
   Use a simulation type only when the state must advance with fixed steps.
4. **Pure and deterministic.** Module code must not use `Math.random`,
   `Date.now`, `new Date()`, `performance.now`, `eval` or `new Function`.
   `tests/contracts/static-checks.test.ts` fails the build when it finds them.
5. **No renderer, DOM or UI imports.** `src/lib/modules/**` may import
   `core/**` and `zod` (for prop schemas) only. Do not import `three`,
   `@threlte/*`, `svelte` or `ui/**`.
   `tests/contracts/boundaries.test.ts` enforces this.
6. **Schema and docs are required.** Node and simulation schemas are Zod
   object schemas with strict unknown-key rejection. Every capability id needs
   a markdown entry in `docs` (title heading and useful text).

## 2. Quick start: the `sample` module

```
src/lib/modules/sample/
  index.ts        manifest and defineModule(...)
  nodes.ts        sample.marker (expand) and sample.dots (evaluate)
  expressions.ts  sample.distance (pure expression function)
  examples.ts     sample.markers example document
  docs.ts         markdown per capability id
```

```ts
// src/lib/modules/sample/index.ts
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
  examples: SAMPLE_EXAMPLES,
  docs: SAMPLE_DOCS
});
```

Register the module in `src/lib/modules/index.ts`:

```ts
export const BUILTIN_MODULES: readonly DomainModule[] = [coreModule, sampleModule];
```

`createDefaultRegistry()` in `src/lib/modules/registry.ts` builds the app
registry from that list. The studio, the preview route and the live AI runner
use it. No core module file changes are needed.

## 3. Manifest and dependencies

| Field | Rule |
|---|---|
| `id` | Lowercase letters and digits, no dots (`MODULE_ID_PATTERN`) |
| `version` | Semver `x.y.z` (`0.1.0` while the API is unstable) |
| `namespace` | Must equal `id` |
| `title`, `titleFa?` | Short English title, optional Persian title |
| `summary` | One English line for the AI capability index |
| `dependencies` | Module id to range. Supported ranges: `^x.y.z`, `>=x.y.z`, `x.y.z` |

Resolution (`registry.resolve`) reads `doc.modules` and checks every declared
requirement and module dependency. Missing modules report `MODULE_MISSING`,
version mismatches `MODULE_VERSION`, dependency cycles `MODULE_CYCLE`.

## 4. Node types

```ts
export const sampleDotsDef: NodeTypeDef<DotsProps> = {
  id: 'sample.dots',
  title: 'Dots',
  titleFa: 'نقطه‌ها',
  summary: 'Row of evenly spaced spheres built by a pure evaluator.',
  tags: ['sample', 'dots', 'evaluator', 'row'],
  schema: z.strictObject({
    count: z.number().int().min(1).max(12),
    spacing: z.number().positive(),
    radius: z.number().positive(),
    color: ColorSchema.optional()
  }),
  evaluate(node) {
    // return DerivedItem[] in the node's local space
  }
};
```

### Expansion (`expand`)

`expand(node, ctx)` returns derived `SceneNode` objects. Use `ctx.derivedId(slot)`
for deterministic ids (`parentId/slot`), `ctx.expr(source)` for `{ $expr }`
bindings, and `ctx.formatNumber(value, count?)` for localized numbers. Derived
nodes address their owner with `self.props.*` and `self.transform.*`.

### Evaluator (`evaluate`)

`evaluate(node, input)` returns `DerivedItem[]` per frame. `input` gives
`time`, `duration`, resolved `props`, `params` and `sim(simId, path)`. Put
geometry, optional material, transform, opacity and visibility on each item.
The runtime adds the node transform, opacity and visibility on top. Do not
mutate input values and do not keep state across calls.

### Schema and animatable paths

- Use strict object schemas so unknown props fail with `NODE_TYPE_UNKNOWN_PROP`.
- Defaults are applied by compile, not by schema parse; do not rely on Zod
  defaults inside module code.
- List extra animatable dot paths (for example `props.radius`) in
  `animatable`. Core paths such as `opacity`, `transform.position` and
  `material.color` are always allowed.

## 5. Expression functions

```ts
{
  name: 'distance',            // registered as sample.distance and alias distance
  args: 2,                     // number, or { min, max }
  returns: 'number',           // number | boolean | string | vec2 | vec3 | color
  summary: 'Euclidean distance between two 3D points.',
  tags: ['sample', 'vector', 'distance'],
  evaluate: (args) => { /* pure; return NaN on invalid input */ }
}
```

Functions are pure and deterministic. Return `NaN` for invalid input; never
throw on valid typed input. Namespaced calls (`sample.distance(...)`) and the
plain alias (`distance(...)`) both resolve through the registry.

## 6. Examples, docs and capability descriptor

- Every module needs at least one `ModuleExample` with `id`, `title`, `summary`
  and a full `SceneDocument`. The document must declare the module in
  `doc.modules`.
- The example gate (`tests/modules/examples.test.ts`) validates, compiles and
  evaluates deterministic smoke frames for every example. The browser gate
  (`tests/visual/modules.spec.ts`) loads every example into the studio and
  checks a non-empty captured frame.
- `ModuleDocs` maps each capability id (`sample.marker`, `sample.distance`)
  to markdown. The docs completeness contract
  (`tests/contracts/module-docs.test.ts`) checks one doc entry per capability
  id, non-empty title/summary/tags, schema export through `describe()`, and
  that every capability appears in `capabilityDescriptor()`.
- `capabilityDescriptor()` returns compact `CapabilityEntry` rows for the AI
  index. `describe(id)` returns JSON Schema, docs, constraints and examples.

## 7. Boundary and static checks

| Rule | Enforced by | Fix |
|---|---|---|
| Modules import only `modules/**`, `core/**` and `zod` | `tests/contracts/boundaries.test.ts` | Move logic to an injected service or core API |
| No `Math.random`, `Date.now`, `eval`, `new Function` in modules | `tests/contracts/static-checks.test.ts` | Use seeded hash helpers or deterministic inputs |
| No DOM globals in modules | `tests/contracts/static-checks.test.ts` | Keep browser code in adapters |
| Capability ids use the module namespace | Registry `register()` | Rename ids to `<module>.<name>` |
| Schema rejects unknown props | Validator | Use `z.strictObject` |
| Docs and metadata complete | `tests/contracts/module-docs.test.ts` | Add missing docs, tags or summaries |
| Examples compile and smoke-render | `tests/modules/examples.test.ts`, `tests/visual/modules.spec.ts` | Fix the example document or node schema |

## 8. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `MODULE_CONFLICT` with `manifest namespace` | `manifest.namespace` differs from `manifest.id` | Set `namespace` equal to `id` |
| `MODULE_CONFLICT` with a capability id | Duplicate id, wrong prefix or a reserved `core.`/`primitive.` id | Use `<module>.<name>` and a unique name |
| `MODULE_CONFLICT` with `expression ...` | Plain alias collides with another module alias | Rename the function or use a qualified name |
| `MODULE_MISSING` at compile | `doc.modules` lacks the module, or a dependency module is not registered | Add the requirement or register the dependency |
| `MODULE_VERSION` | Required range does not match the installed version, or the range syntax is outside `^`, `>=`, exact | Align versions or use a supported range |
| `MODULE_CYCLE` | Two modules depend on each other | Move shared vocabulary to a third module |
| `NODE_TYPE_UNKNOWN` | Document uses the type but does not declare the module in `doc.modules` | Add `{ id, range }` to `doc.modules` |
| `NODE_TYPE_UNKNOWN_PROP` | Prop is missing from the schema or schema is not strict | Update the Zod schema |
| `EXPR_UNKNOWN_FUNCTION` | Expression uses a function that is not registered or the module is missing | Register the expression in the module and declare the module |
| `ANIM_PROPERTY_UNKNOWN` | Animation writes a module prop that is not in `animatable` | Add the `props.*` path to `animatable` |
| Capability is missing from `describe` or the descriptor | Def is not exported from `defineModule` or docs key does not match the id | Add the def to `nodes`/`expressions` and the docs entry |
| Docs completeness test fails with a missing doc | Capability id has no entry in `docs` | Add markdown starting with `# <title>` |
| Example gate fails with `TEXT_FONT_NOT_LOADED` | Example text uses a font weight not in the font registry | Use Vazirmatn weights 400, 500 or 700 |
| Example gate fails with `TEXT_GLYPH_MISSING` | Example text uses a character outside Vazirmatn | Use supported characters or set `strictGlyphs: false` only for preview |
| Static check fails | Module uses `Date.now`, `Math.random`, DOM or dynamic code | Replace with deterministic pure code |
| Boundary test fails | Module imports `render/**`, `ui/**`, `three` or `svelte` | Return data (`DerivedItem`) and let adapters render it |
| `register()` fails for a field | Required title, summary, tags, schema or evaluate is missing | Fill every required field from `NodeTypeDef` |

## 9. Commands

```
bun run check                         # Svelte + TypeScript
bunx vitest run tests/contracts       # boundaries, docs completeness, static checks
bunx vitest run tests/modules         # example compile and smoke gate
bunx vitest run tests/unit/module     # registry, semver and sample module tests
bun run test:visual                   # browser gates (module examples, studio, goldens)
```

## 10. Checklist for a new module

- [ ] Folder `src/lib/modules/<id>/` with `index.ts`, nodes/expressions, docs, examples.
- [ ] Manifest id, semver version, namespace equal to id, summary, dependencies.
- [ ] Strict Zod schemas; extra animatable paths declared.
- [ ] Pure deterministic logic; no DOM, renderer or UI imports.
- [ ] Docs entry for every capability id.
- [ ] At least one example document declaring the module.
- [ ] Added to `BUILTIN_MODULES` in `src/lib/modules/index.ts`.
- [ ] `bunx vitest run tests/contracts tests/modules tests/unit/module` passes.
- [ ] `bun run check` and `bun run build` pass.
