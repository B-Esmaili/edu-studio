# Module SDK and author guide (Phase 8, SDK-002..005)

This guide shows how to add a domain module to edu-studio without changing
`core/`. The `sample` module (`src/lib/modules/sample/index.ts`,
`docs/modules/sample.md`) is the small reference module for this guide. The
`math` module is the full reference module.

## 1. Boundaries

- A module imports `core` (`../../core/...`) and its own folder only. It must
  not import `modules/other`, `render`, `ai`, `ui` or Svelte files.
  `tests/contracts/boundaries.test.ts` enforces the layer rules.
- Module code must be pure and deterministic: no `Math.random`, no `Date.now`,
  no DOM, no network. `tests/contracts/static-checks.test.ts` checks this.
- No module-specific renderer path. A node type either expands to core nodes
  (`expand`) or returns renderer-neutral geometry items (`evaluate`).
- Register the module in `src/lib/modules/index.ts` (`appModules`). No file
  under `src/lib/core/` changes when you add a module.

## 2. Module shape

```ts
import { defineModule } from '../../core/module/sdk.ts';

export function sampleModule() {
  return defineModule({
    manifest: {
      id: 'sample',
      version: '0.1.0',
      title: 'Sample',
      titleFa: 'نمونه',
      summary: 'Small reference module.',
      dependencies: { core: '^1.0.0' },
      namespace: 'sample'
    },
    nodes: [...],
    expressions: [...],
    examples: [...],
    docs: { 'sample.marker': '# sample.marker\n...' }
  });
}
```

Manifest rules:

- `id` matches `[a-z][a-z0-9]*` and must be unique. `namespace` must equal `id`.
- `version` is semver. `dependencies` maps module ids to ranges (`^1.0.0`,
  `>=1.2.0`, `1.2.3`). Every module depends on `core` with `^1.0.0`.
- Capability ids use the namespace: `sample.marker`. The prefixes `core.` and
  `primitive.` are reserved for the core module.
- `title`, `titleFa` and `summary` are required strings (Persian title is
  recommended for discovery).

## 3. Node types

A node type has `id`, `title`, `titleFa`, `summary`, `tags`, `schema`, optional
`animatable` paths, and either `expand` or `evaluate`.

- Use the schemas from `core/ir/schema.ts` and the `z` export from
  `core/ir/z.ts`. Use `z.strictObject` so unknown props fail with
  `NODE_TYPE_UNKNOWN_PROP`.
- Bindable props use `BindableNumberSchema`, `BindableVec3Schema`,
  `BindableColorSchema` and so on. They accept a literal, `{ "$expr": "..." }`
  or `{ "$sim": { "sim": "...", "path": "..." } }`.
- Expansion nodes (`expand`) return `SceneNode[]` with derived ids from
  `ctx.derivedId(slot)` (`node.id + "/" + slot`). Derived nodes read authored
  props with `ctx.expr(...)` so `keys` animations follow automatically.
- Evaluator nodes (`evaluate`) return `DerivedItem[]`: `slot`, optional
  `geometry`, `instances`, `material`, `transform`, `opacity`, `visible`. The
  runtime names each item `<node.id>/<slot>`. Use `input.props` (resolved
  bindings), `input.params` and `input.sim(simId, path)`. Read values with type
  checks and defaults; do not throw on valid props.
- `animatable` lists extra dot paths such as `props.radius` (core paths such as
  `props.position` and `props.opacity` always work).

## 4. Expression functions

```ts
export const sampleTwiceFunction = {
  name: 'twice',
  args: 1,
  returns: 'number',
  summary: 'twice(x): returns 2 * x.',
  tags: ['sample', 'number'],
  evaluate: ([x]) => (typeof x === 'number' && Number.isFinite(x) ? 2 * x : Number.NaN)
};
```

The registry exposes the function as `sample.twice` and as the short alias
`twice`. Alias names must be unique across modules; a duplicate alias fails with
`MODULE_CONFLICT` naming both modules. `evaluate` must be pure and must return
`NaN` (or another neutral value) for invalid input instead of throwing. `args`
is a number or `{ min, max? }`.

## 5. Simulations

A simulation type has `id`, `title`, `summary`, `tags`, `paramsSchema`,
`defaultDt`, `create`, `step`, `read` and `outputs` (`{ path, type, summary }`,
type `number` | `vec3` | `boolean` | `string`). `step` must be pure and must not
mutate state. Outputs are read with `$sim` bindings and `input.sim`. A document
can write `{ "$expr": "parameter.<id>" }` in simulation `params`; core resolves
those values with the current parameter overrides before schema checks and
param hashing, so parameters can drive a simulation and invalidate checkpoints.
The `paramsSchema` must accept the default-parameter result. See
`math.ode` for a full example.

## 6. Examples and docs

- Every example has `id`, `title`, optional `summary` and a `document`. The
  registry key is `<module>.<id>` unless `id` already has a dot. The example key
  must not collide with a capability id: an example `id: 'marker'` in module
  `sample` makes the key `sample.marker`, which collides with the node
  `sample.marker`. Use a distinct id such as `marker-demo`.
- Documents list `{ "id": "<module>", "range": "^x.y.z" }` in `modules` next to
  `core`.
- Examples should have English and Persian text where they show text.
- `docs` maps each capability id (node, simulation, animation or qualified
  expression name) to a non-empty markdown string that starts with `# <id>`.
  Do not add docs keys for unknown ids.

## 7. Registry behavior

- `register` is atomic: any conflict returns diagnostics and nothing is added.
- `resolve` returns dependencies first and reports `MODULE_MISSING`,
  `MODULE_VERSION` and `MODULE_CYCLE`.
- `describe` returns `title`, `titleFa`, `summary`, `tags`, JSON schema (for
  nodes and simulations), docs, `animatablePaths` and `constraints`.
- `capabilityDescriptor()` lists modules, namespaces, examples and capability
  entries. The AI prompt capability index reads it.

## 8. CI gates and checks

Run these after a module change:

```bash
bun run check
bun run test
bun run build
```

Relevant tests:

- `tests/contracts/module-gates.test.ts` (SDK-002, SDK-003, 6 tests): every
  capability has describe output, docs, tags and schema; no stale docs keys;
  unknown describe ids return undefined; app module requirements resolve in
  dependency order; every module example validates, compiles and evaluates in
  English and Persian (smoke render gate) and is listed in the descriptor.
- `tests/contracts/boundaries.test.ts` (layer imports) and
  `tests/contracts/static-checks.test.ts` (no `Math.random`/`Date.now`, i18n
  keys, no hard-coded studio text).
- `tests/unit/module/registry.test.ts` (SDK-001) and
  `tests/unit/module/sampleModule.test.ts` (SDK-004).

## 9. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `MODULE_CONFLICT` with `name` equal to your capability id | Duplicate id, alias or example key inside or across modules | Rename the id; remember example ids get the module prefix |
| `MODULE_CONFLICT` `manifest namespace` | `namespace` does not equal `id` | Set both to the module id |
| `MODULE_CONFLICT` `must start with "<ns>."` | Capability id uses another prefix | Prefix node, simulation and animation ids with the module id |
| `MODULE_MISSING` in `resolve` | Dependency not registered or not in the document `modules` | Register the dependency module first; add the requirement |
| `MODULE_VERSION` | Range unsupported or installed version out of range | Use `^x.y.z`, `>=x.y.z` or `x.y.z` |
| `MODULE_CYCLE` | Modules depend on each other | Remove the cycle |
| Example gate fails on validation | Bad prop, missing module range or wrong schema | Check the error issue and the node schema |
| Example gate fails on items | Evaluator returned no items or non-finite world data | Check defaults and guards in `evaluate` |
| Module gate `docs` fails | Missing docs key or docs do not start with `# ` | Add `# <capability id>` docs |
| Boundary test fails | Module imports another module, renderer, AI or Svelte | Import `core` and own files only |
| Static check fails | `Math.random` or `Date.now` in module code | Pass randomness or time as a parameter or simulation seed |

## 10. Checklist for a new module

1. Create `src/lib/modules/<id>/index.ts` with `defineModule`.
2. Add node types with strict schemas, evaluator/expansion logic, `titleFa`,
   `tags`, `animatable` paths and docs.
3. Add expression functions, simulations and examples as needed, with docs and
   English/Persian text.
4. Register the module in `appModules()` in `src/lib/modules/index.ts`.
5. Add unit tests for the module and run `bun run check`, `bun run test` and
   `bun run build`.
6. Add `docs/modules/<id>.md` and update `docs/roadmap/status.md`.
