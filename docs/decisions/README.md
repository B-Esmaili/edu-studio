# Architecture decision records

The main decision table (ADR-001 to ADR-014) is in `docs/architecture/README.md` section 27. New decisions and amendments go here, one file per decision, using `0000-template.md`.

| ADR | Title | Status | File |
|---|---|---|---|
| Main table | Platform decisions (pipeline, purity, geometry, animation, text, math, i18n, AI, export, serialization, fonts, performance) | accepted | `docs/architecture/README.md` section 27 |
| 015 | AI tool server file is `ai/tools/toolServer.ts` | accepted | `0015-ai-tool-server-file-name.md` |
| 016 | Scene math uses the own MathLayout typesetter (MATH-001) | accepted | `0016-own-math-typesetter.md` |
| 017 | Physics uses own fixed-step integrators, not Rapier (PHYS-001) | accepted | `0017-physics-integrators.md` |

Rules:

- Record a decision when it changes a contract, adds a runtime dependency or resolves a spike question.
- Keep each record short: context, decision, alternatives, consequences.
- Update the blueprint text when an ADR changes a rule there.
