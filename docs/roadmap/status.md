# Task status

Last update: 2026-12-23 (Phase 1: expression engine and validation pipeline)

| Task | Status | Evidence |
|---|---|---|
| FOUND-001 | done | `tests/contracts/boundaries.test.ts` (9 tests): layer rules from section 5.1, own-folder imports, synthetic violation checks, `#lib` handling, spike isolation |
| FOUND-002 | partial | Added `zod` (runtime), `vitest` and `@types/node` (dev), `vitest.config.ts`. Playwright dev dep deferred to TEST-002. |
| FOUND-003 | done (as part of blueprint) | `docs/architecture/README.md`, `docs/architecture/schema/`, this file. ADR files added when decisions are made. |
| FOUND-004 | partial | `test` and `schema:gen` scripts added. `test:visual` and `bench` come with TEST-001/PERF-001. |
| IR-001 | done | `core/ir/{ids,version,schema,types}.ts`; golden `docs/architecture/schema/edu-scene-v1.schema.json`; `tests/unit/ir/schema.test.ts` (37 tests); `tests/contracts/schema-golden.test.ts` (1 test) |
| IR-002 | done | `core/ir/diagnostics.ts` (63 codes), `core/i18n/catalogs/{en,fa}.ts`, `core/i18n/catalog.ts`; `tests/contracts/diagnostic-catalog.test.ts` (11 tests) |
| IR-003 | done (Phase 1 scope) | `core/scene/validate.ts`; `tests/unit/scene/validate.test.ts` (26 tests). Checks: schema, unique/invalid IDs, tree cycles, geometry and asset refs, parameters, modules through the registry interface, node types/props/containers, expressions, animation targets/properties/ranges/groups, timeline group cycles, interactions, `$sim` refs and outputs, node/animation budgets, deterministic sort. Text, math, geometry and conflict passes come with their owning services. |
| EXPR-001 | done | `core/expr/{ast,lexer,parser}.ts`; `tests/unit/expr/parser.test.ts` (16 tests): precedence table, positions, 1-based error columns, 256-node and depth-32 limits, 400-case fuzz |
| EXPR-002 | done | `core/expr/{types,builtins,typecheck,evaluate,index}.ts`; `tests/unit/expr/typecheck-evaluate.test.ts` (17 tests): static types, builtins, vectors, deterministic noise, limits, 10k-eval timing smoke |
| EXPR-003 | todo | `self`, `node[id]` and `$sim` references inside expressions, and cycle detection (`EXPR_CYCLE`) |
| TEST-001 | partial | Vitest unit/contract project works; Playwright config and CI pipeline later |
| TEST-004 | partial | Diagnostic en/fa parity and placeholder checks are in `diagnostic-catalog.test.ts`. Static checks for `Math.random`/`Date.now` and hard-coded UI strings come with more code. |

Contract notes from this work (added to the blueprint):

- `SceneId` allows hyphens (`/^[a-z][a-zA-Z0-9_-]{0,47}$/`) to match all examples (`vec-a`, `draw-a`).
- `LocalizedText` accepts a plain string shorthand (section 6.9 example uses it for `meta.title`).
- `SceneDocument.timelineGroups` is an optional additive field (database of sequence/parallel groups from section 9.2).
- Schema parse does not inject defaults; defaults are applied at compile. `SceneSettings` fields are optional in the schema.
- `AnimationSpec` has optional `unit`, `padding`, `instant` fields for reveal and camera.focus operations.
- `AssetRef` shape fixed as `{ id, kind: 'texture' | 'model' | 'audio', url }` with local-path URLs only.

Contract notes from expressions and validation:

- Expression precedence (high to low): `^` (right-associative, tighter than unary minus: `-2^2 = -(2^2)`), unary `- !`, `* / %`, `+ -`, comparisons, `== !=`, `&&`, `||`, `?:` (right-associative).
- Expression errors never throw. Syntax errors carry a 1-based column in `params.position`; limits are 256 AST nodes and depth 32 (`EXPR_LIMIT`). Unknown functions use `EXPR_UNKNOWN_FUNCTION`; unknown names use `EXPR_UNKNOWN_REF`; mismatches and arity errors use `EXPR_TYPE`.
- String literals that match the color pattern type as `color`. `log` and `ln` are both the natural logarithm. `noise(seed, x)` is smooth 1D value noise in `[0, 1)` and is deterministic across platforms.
- Unknown expression results (from `node[...]`, `self[...]`, `sim[...]`) are compatible with any expected type until EXPR-003 adds path checks and cycles.
- `validateDocument(input, { registry })` lives in `core/scene/validate.ts`, not `core/ir`, because `core/ir` may not import `core/expr` or the registry. The registry is a structural interface (`ValidationRegistry`); SDK-001 will implement it.
- Validation checks are deterministic: issues are sorted by `path`, then `code`. `ok` is false only when an error-severity issue exists. Version mismatches return only `IR_VERSION_UNSUPPORTED`.
- Budgets checked here: 2000 nodes (`LIMIT_NODES`), 200 animations (`LIMIT_ANIMATIONS`). Text glyphs and triangle estimates wait for the text and geometry services.
- Boundary test zones now allow each code service to import files inside its own folder (for example `core/expr/*` -> `core/expr/*`).
- Simulation output checks use `ValidationRegistry.getSimulationType(id).outputs` when present; otherwise only the output path syntax is checked.

Commands:

- `bun run test` - unit and contract tests (117 tests, 7 files)
- `bun run schema:gen` - regenerate the JSON Schema golden after a schema change
- `bun run check` - Svelte + TypeScript diagnostics
