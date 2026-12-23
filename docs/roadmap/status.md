# Task status

Last update: 2026-12-23 (Phase 1 start)

| Task | Status | Evidence |
|---|---|---|
| FOUND-001 | done | `tests/contracts/boundaries.test.ts` (8 tests): layer rules from section 5.1, synthetic violation checks, `#lib` handling, spike isolation |
| FOUND-002 | partial | Added `zod` (runtime), `vitest` and `@types/node` (dev), `vitest.config.ts`. Playwright dev dep deferred to TEST-002. |
| FOUND-003 | done (as part of blueprint) | `docs/architecture/README.md`, `docs/architecture/schema/`, this file. ADR files added when decisions are made. |
| FOUND-004 | partial | `test` and `schema:gen` scripts added. `test:visual` and `bench` come with TEST-001/PERF-001. |
| IR-001 | done | `core/ir/{ids,version,schema,types}.ts`; golden `docs/architecture/schema/edu-scene-v1.schema.json`; `tests/unit/ir/schema.test.ts` (38 tests); `tests/contracts/schema-golden.test.ts` (3 tests) |
| IR-002 | done | `core/ir/diagnostics.ts` (63 codes), `core/i18n/catalogs/{en,fa}.ts`, `core/i18n/catalog.ts`; `tests/contracts/diagnostic-catalog.test.ts` (11 tests) |
| IR-003 | todo | Validation pipeline uses IR-002 catalog and `SceneDocumentSchema` |
| TEST-001 | partial | Vitest unit/contract project works; Playwright config and CI pipeline later |
| TEST-004 | partial | Diagnostic en/fa parity and placeholder checks are in `diagnostic-catalog.test.ts`. Static checks for `Math.random`/`Date.now` and hard-coded UI strings come with more code. |

Contract notes from this work (added to the blueprint):

- `SceneId` allows hyphens (`/^[a-z][a-zA-Z0-9_-]{0,47}$/`) to match all examples (`vec-a`, `draw-a`).
- `LocalizedText` accepts a plain string shorthand (section 6.9 example uses it for `meta.title`).
- `SceneDocument.timelineGroups` is an optional additive field (database of sequence/parallel groups from section 9.2).
- Schema parse does not inject defaults; defaults are applied at compile. `SceneSettings` fields are optional in the schema.
- `AnimationSpec` has optional `unit`, `padding`, `instant` fields for reveal and camera.focus operations.
- `AssetRef` shape fixed as `{ id, kind: 'texture' | 'model' | 'audio', url }` with local-path URLs only.

Commands:

- `bun run test` - unit and contract tests (60 tests, 4 files)
- `bun run schema:gen` - regenerate the JSON Schema golden after a schema change
- `bun run check` - Svelte + TypeScript diagnostics
