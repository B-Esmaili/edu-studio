# Task status

Last update: 2026-12-24 (Phase 2: expression references and cycle detection, patch engine, serialization and migrations, compile pipeline, timeline compile, determinism test scaffolding)

| Task | Status | Evidence |
|---|---|---|
| FOUND-001 | done | `tests/contracts/boundaries.test.ts` (9 tests): layer rules from section 5.1, own-folder imports, synthetic violation checks, `#lib` handling, spike isolation |
| FOUND-002 | partial | Added `zod` (runtime), `vitest` and `@types/node` (dev), `vitest.config.ts`. Playwright dev dep deferred to TEST-002. |
| FOUND-003 | done (as part of blueprint) | `docs/architecture/README.md`, `docs/architecture/schema/`, this file. ADR files added when decisions are made. |
| FOUND-004 | partial | `test` and `schema:gen` scripts added. `test:visual` and `bench` come with TEST-001/PERF-001. |
| IR-001 | done | `core/ir/{ids,version,schema,types}.ts`; golden `docs/architecture/schema/edu-scene-v1.schema.json`; `tests/unit/ir/schema.test.ts` (37 tests); `tests/contracts/schema-golden.test.ts` (1 test) |
| IR-002 | done | `core/ir/diagnostics.ts` (63 codes), `core/i18n/catalogs/{en,fa}.ts`, `core/i18n/catalog.ts`; `tests/contracts/diagnostic-catalog.test.ts` (11 tests) |
| IR-003 | done (Phase 1 scope) | `core/scene/validate.ts`; `tests/unit/scene/validate.test.ts` (27 tests). Checks: schema, unique/invalid IDs, tree cycles, geometry and asset refs, parameters, modules through the registry interface, node types/props/containers, expressions, animation targets/properties/ranges/groups, timeline group cycles, interactions, `$sim` refs and outputs, node/animation budgets, deterministic sort. Text, math, geometry and conflict passes come with their owning services. |
| IR-004 | done | `core/ir/patch.ts` (`applyPatch`, all `ScenePatchOp` ops, `ScenePatch`, `PatchResult`, `PatchEnv`); `tests/unit/ir/patch.test.ts` (20 tests): node ops, auto IDs and `createdIds`, cascade removal info, animations/simulations/parameters/interactions/definitions, meta/locale/settings/modules, atomic rollback, stale revision, op/node/animation limits, malformed input. |
| IR-005 | done | `core/ir/serialize.ts` (`canonicalizeValue`, `serializeDocument`); `core/ir/migrate.ts` (`migrateDocument`, `MIGRATIONS`, `SceneMigration`); `core/scene/load.ts` (`loadDocument`: migrate then validate). `tests/unit/ir/serialize.test.ts` (6 tests) and `tests/unit/ir/migrate.test.ts` (10 tests): canonical bytes, key-order independence, round trip, migration chains, missing step, failed step, future version rejection, load rollback when validation fails. |
| IR-006 | done | `core/scene/compile.ts` (`compileScene`, `CompileEnv`, `CompiledScene`, `ResolvedTrack`, `CompiledSimulation`, `CompiledExpressionBinding`), `core/scene/normalize.ts` (defaults, `resolveLocalizedText`, `resolveContentLocale`), `core/scene/budgets.ts` (`checkBudgets`, `countGlyphs`, `estimateGeometryTriangles`, `DEFAULT_BUDGET_LIMITS`). `tests/unit/scene/compile.test.ts` (24 tests): fixture compile, defaults, input immutability, determinism, validation/module errors, expansion (derived IDs, duplicates, throwing expand, context helpers), timeline flattening (parallel, sequence, nested, `animation.group`, priority sort, explicit duration, overlap warning), expression bindings, simulations, resources, text fallback warning and budget limits. |
| IR-007 | done | Capability descriptor generator lives in `core/module/registry.ts` (`capabilityDescriptor`, `describe`, `listExamples`); `tests/unit/module/registry.test.ts` (21 tests) covers deterministic descriptor, limits, locales/fonts, docs and describe. |
| EXPR-001 | done | `core/expr/{ast,lexer,parser}.ts`; `tests/unit/expr/parser.test.ts` (16 tests): precedence table, positions, 1-based error columns, 256-node and depth-32 limits, 400-case fuzz |
| EXPR-002 | done | `core/expr/{types,builtins,typecheck,evaluate,index}.ts`; `tests/unit/expr/typecheck-evaluate.test.ts` (17 tests): static types, builtins, vectors, deterministic noise, limits, 10k-eval timing smoke |
| EXPR-003 | done | `core/expr/references.ts` (`staticChain`, `collectReferences`, reference text), type/ref checks in `core/expr/typecheck.ts` and `core/scene/validate.ts`; `tests/unit/expr/references.test.ts` (14 tests): self/node/sim references, path types, sim output checks, cycles (`EXPR_CYCLE`). Also fixed Windows CRLF in the schema golden test and an undefined `key` in the i18n test; `ValidationSimulationType.outputs` accepts SDK output objects. |
| ANIM-001 | done | `core/animation/compile.ts` (`compileTimeline`, `ResolvedTrack`, `canonicalPropertyPath`, `CORE_ANIMATABLE_PATHS`); `scene/compile.ts` uses it for timeline flattening. `tests/unit/animation/compile.test.ts` (8 tests): parallel/sequence/nested groups, delay, explicit duration, finite/infinite loops, `(start, priority, order)` sort, defaults, canonical property paths, unknown property with suggestion, missing and non-node targets, overlap warnings. |
| TEST-001 | partial | Vitest unit/contract project works; Playwright config and CI pipeline later |
| TEST-003 | done | `tests/helpers/determinism.ts` (`stableStringify`, `stableHash`, `compareValues`, `checkRepeatable`, `checkOrderIndependence`, `checkSeekVsStep`, `checkRoundTrip`, `checkFreshInstance`, `checkInputUnchanged`, `defaultJsonCodec`, `determinismReport`, `assertDeterministic`, `formatDiffs`); `tests/determinism/scaffolding.test.ts` (14 tests): canonical text and hash, tolerance compare (typed arrays, buffers, dates), each check on good and bad inputs, fixture compile determinism (repeat, fresh state, input unchanged, serialize/load round trip), expression evaluation order and seek checks. |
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

Contract notes from expression references and cycles (EXPR-003):

- Static chains: `self.<path>`, `node["id"].<path>` (also `node.id.path` for ids without hyphens) and `sim["id"].<sub.path>`. Dynamic indexes (for example `node[parameter.id]`) are accepted as unknown type.
- `collectReferences(ast)` returns `{ selfPaths, nodeRefs, simRefs }` with normalized `text` and dedupe. `staticChain(ast)` returns `{ root, segments }` or null.
- Type checking takes `references: ReferenceContext` (node ids, node path types, self path types, simulation outputs). Unknown node id, unknown path, unknown sim id and unknown sim output use `EXPR_UNKNOWN_REF` with `params.name` like `node["ghost"]`, `self.props.nope`, `sim["sim1"].other.x`. Simulation outputs accept both string paths and `{ path }` objects.
- Validation resolves node paths: core fields (`transform.position` vec3, `opacity` number, `visible` boolean, `material.color` color, ...) and `props.*` from the plain value when present (missing optional props are accepted as unknown). `self` resolves against the owning node.
- Cycle detection runs on the node expression graph. An edge A -> B means a binding on A reads `node["B"]`. Cycles report `EXPR_CYCLE` with `params.cycle` like `a -> b -> a` at the path of the edge that closes the cycle. `self` is not an edge. Deterministic document order.
- `validateDocument(input, { registry })` lives in `core/scene/validate.ts`, not `core/ir`, because `core/ir` may not import `core/expr` or the registry. The registry is a structural interface (`ValidationRegistry`); SDK-001 will implement it.
- Validation checks are deterministic: issues are sorted by `path`, then `code`. `ok` is false only when an error-severity issue exists. Version mismatches return only `IR_VERSION_UNSUPPORTED`.
- Budgets checked here: 2000 nodes (`LIMIT_NODES`), 200 animations (`LIMIT_ANIMATIONS`). Text glyphs and triangle estimates wait for the text and geometry services.
- Boundary test zones now allow each code service to import files inside its own folder (for example `core/expr/*` -> `core/expr/*`).
- Simulation output checks use `ValidationRegistry.getSimulationType(id).outputs` when present; otherwise only the output path syntax is checked.

Contract notes from the patch engine (IR-004):

- `applyPatch(doc, patch, env)` lives in `core/ir/patch.ts`. Full validation is injected through `env.validate(doc)` (pass `doc => validateDocument(doc, { registry })`), because `core/ir` may not import `core/scene`. Without it, only the Zod schema is checked. `env.registry` is passed through for callers.
- Op fields are checked strictly: unknown keys, wrong types and bad indexes return `PATCH_OP_INVALID` with `params: { index, detail }`. Missing targets return `PATCH_TARGET_MISSING` with `params: { index, id }`.
- `addNode` accepts `auto: true` on the node. The engine strips `auto`, generates `n_<slug>` (`n_vector`, `n_vec_b`), adds a numeric suffix on collision (`n_vector_2`), and records the id in `createdIds` under `nodes.<opIndex>`. Generated node IDs use the supplied id text or the type local name as the slug source.
- `replaceNode` rejects an `id` that differs from the op `id`. `setProperty` / `unsetProperty` reject paths that change `id`; missing paths on unset fail with `PATCH_OP_INVALID`. `reparent` rejects moving a node into itself or its own subtree.
- `updateAnimation`, `updateSimulation`, `setParameter` and `updateInteraction` reject an `id` field in the patch object.
- `removeNode` cascades to child nodes, animations targeting the node or a descendant, and interactions that use it as `target` or in a `toggleVisibility` action. Removed animations are pruned from timeline groups, and empty groups are dropped. One `PATCH_CASCADE_REMOVED` info reports `params: { id, items }` with items like `node child, animation a1, interaction i1`.
- Limits: 64 ops (`PATCH_LIMIT_EXCEEDED` at `ops`), 2000 nodes (at `nodes`), 200 animations (at `animations`), all with `params: { count, limit }`.
- Stage order: base schema, patch shape, op limit, stale revision, ops, result limits, full validation. Any error returns the original revision and no document; the input document is never changed.
- `setDefinition` takes exactly one of `geometry` or `texture`; replacing the same definition key is allowed. Removing the last geometry or texture deletes the empty map.

Contract notes from serialization and migrations (IR-005):

- Canonical form (`serializeDocument`): object keys are sorted by UTF-16 code unit (like RFC 8785 JCS), array order is kept, output is two-space indented JSON with LF line endings and one trailing `\n`. `undefined` object values are dropped. Equal documents with a different key order give the same bytes.
- `migrateDocument(input, { migrations?, targetVersion? })` runs migrations keyed by source version (`MIGRATIONS[n]`: version n to n + 1) in sequence on a cloned document and sets `irVersion = n + 1` after each step. The input is never changed. `MIGRATIONS` is empty while `CURRENT_IR_VERSION` is 1.
- Future versions (`irVersion > target`) fail with `IR_VERSION_UNSUPPORTED` (`params: { version, max }`). A missing step fails the same way with a hint. A migration that throws or returns a non-object fails with `IR_SCHEMA` and a deterministic hint. Non-object input fails with `IR_SCHEMA`. Missing or non-integer `irVersion` passes through so schema validation reports it.
- `loadDocument(input, env, migrateOptions)` runs migrate then `validateDocument`. It returns `document` only when validation passes; a migrated-but-invalid document is never returned. `fromVersion` and `migrated` describe what happened.

Contract notes from timeline compile (ANIM-001):

- `compileTimeline(source, env?)` lives in `core/animation/compile.ts` and is pure. Input: animations, timeline groups, node tree, parameters, simulations and settings. Output: `{ tracks, duration, issues }`.
- Property paths are canonicalized (segments trimmed, no spaces/brackets). Unknown paths report `ANIM_PROPERTY_UNKNOWN` with `params.suggestion` when a close allowed path exists. Allowed paths are the core animatable paths plus the node type `animatable` list; without a registry, `props.*` is accepted.
- Targets must be scene nodes. A target equal to a simulation or parameter id reports `ANIM_TARGET_INVALID` with `params.type`; any other missing id reports `ANIM_TARGET_MISSING`. Validation does the same before compile.
- `loop` keeps the base window in `end`; a finite loop count adds `loopEnd = start + duration * count` and the scene duration includes it. Infinite loops do not extend `duration`.
- Group timing: a sequence group places children after each other from the group start; parallel groups place them at the group start. Nested groups add their own `start` to the parent base. Track start is base + animation.start + delay. Tracks sort by `(start, priority, order)` with ascending priority.
- Overlap check is still the basic keys/set window check; full conflict rules come with ANIM-003.

Contract notes from the compile pipeline (IR-006):

- `compileScene(input, env)` is pure and never changes the input. It runs `validateDocument` first; if any error issue exists it returns those issues and no `compiled`. Warnings from validation are kept in `issues`.
- Normalization works on a copy. Settings defaults: 1280x720, 30 fps, `#0f172a`, pixel ratio 2, `contentLocale = defaultLocale`, digits from the locale (`fa` uses `native`). Node defaults: visible true, opacity 1, space `world`, transform position/rotation `[0,0,0]`, scale 1, material color `#93c5fd`, opacity 1, unlit true, side `front`, depthTest true. Animation defaults: delay 0, ease `linear`, fill `hold`, priority 0. Simulation defaults: params `{}`, dt from the type (`1/120`), seed 1, checkpointEvery 120, maxSteps 36000, snapshotAtStart true.
- `resolveLocalizedText(value, contentLocale, fallback)` returns `{ text, lang, dir, missing }`. A `{ localized }` map uses the content locale, else the fallback (`missing: true`), else the first sorted key (`missing: true`).
- Expansion runs only for registry node types with `expand`, on the normalized node tree. Derived nodes are not expanded again. `ctx.derivedId(slot)` is `node.id + "/" + slot`; `ctx.expr(source)` wraps `{ $expr }`; `ctx.formatNumber` uses `toFixed` when a count is given, trims zeros when it is not, and uses Persian digits for `fa` with `native` digits. Duplicate derived IDs report `IR_ID_DUPLICATE`; a thrown expand reports `RENDER_ITEM_FAILED` with severity `error`.
- `compiled.expressions` holds every `$expr` binding in the normalized document, sorted by path: `{ path, source, ast, type }`. `$sim` objects are skipped.
- Timeline flattening: sequence groups place children after each other from the group start; parallel groups place all children at the group start. Nested groups start at their parent base plus their own `start`. An animation belongs to a group from `group.children`, else from `animation.group`. The track start is base + `animation.start` + `delay`, and `end = start + duration`. Tracks sort by `(start, priority, order)` with ascending priority; `order` is the index in `doc.animations`. `compiled.duration` is `settings.timeline.duration`, else the latest track end. Overlapping `keys`/`set` tracks on the same target and property give an `ANIM_PROPERTY_WRITE_CONFLICT` warning (full rules come with ANIM-003).
- Simulations: params are checked with the simulation type `paramsSchema` (`SIM_PARAM_INVALID`), outputs come from the type, and `estimatedSteps = min(maxSteps, ceil(duration / dt))`. `SIM_BUDGET_EXCEEDED` warns when the desired steps pass `maxSteps`.
- Resources: `mathKeys` lists `core.math` node IDs; `textKeys` lists nodes with resolved text; `fonts` lists `props.typography.fontFamily` (default `Vazirmatn` when text has no family); `geometrySpecs` lists definition keys and `node:<id>` entries, with a coarse deterministic triangle estimate (`box` 12, `plane` 2*sx*sy, `sphere` 2*w*(h-1), and so on). Glyphs count Unicode code points of the resolved text plus text segments.
- Budgets use `DEFAULT_BUDGET_LIMITS` (2000 nodes, 8000 glyphs, 200000 triangles, 200 animations), merged with `env.limits`. `LIMIT_NODES` counts authored plus derived nodes. Over-limit items are error diagnostics.

Contract notes from determinism test scaffolding (TEST-003):

- Helpers live in `tests/helpers/determinism.ts` and import no test runner, so browser tests can reuse them. Determinism tests live in `tests/determinism/*.test.ts`.
- Checks return `{ name, ok, diffs }` and never throw. `determinismReport(checks)` combines them. `assertDeterministic(...checksOrReports)` throws one error with `formatDiffs` text only when a check failed.
- `stableStringify(value)` is a canonical text dump: object keys sorted, `undefined` object values dropped, `-0` equals `0`, `NaN` and `Infinity` keep their names, typed arrays and buffers keep a type tag and raw bytes. `stableHash(value)` is a 32-bit FNV-1a hash of that text as 8 hex digits (not cryptographic).
- `compareValues(a, b, { tolerance, maxDiffs })` compares deeply. Finite numbers pass when `|a - b| <= tolerance` (default 0). `NaN` equals `NaN`. Typed arrays compare type, length and elements. Missing object keys equal keys set to `undefined`. Diffs report a path like `nodes[0].position[1]` or `t=1:x`.
- `checkRepeatable(run)` calls `run` twice. `checkOrderIndependence(cases)` uses forward order as baseline, then reverse order, then a rotated order (more than two cases); labels must be unique. `checkSeekVsStep(evaluateAt, times)` steps through sorted times, then seeks in reverse order; all times must be finite.
- `checkRoundTrip(input, run, codec?, options?)` checks stable serialization, idempotent serialization (`serialize(parse(text)) === text`) and equal `run` output for the loaded value. Default codec is JSON. For scene documents pass `serializeDocument` and `loadDocument(JSON.parse(text))`.
- `checkFreshInstance(create, run)` runs twice on one instance, then once on a new instance. `checkInputUnchanged(input, run)` compares `stableStringify` before and after the run.
- Tolerance values are absolute and caller-supplied (for example `1e-6` for frame floats, `1e-12` for expressions).

Commands:

- `bun run test` - unit, contract and determinism tests (265 tests, 17 files)
- `bun run schema:gen` - regenerate the JSON Schema golden after a schema change
- `bun run check` - Svelte + TypeScript diagnostics
