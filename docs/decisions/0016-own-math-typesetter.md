# ADR-016: Scene math uses the own MathLayout typesetter (MATH-001)

| Field | Value |
|---|---|
| Status | accepted |
| Date | 2026-12-27 |
| Deciders | Phase 6 math implementation |
| Related | blueprint section 13, tasks MATH-001 and MATH-002 |

## Context

The scene pipeline needs one math representation that works in the canvas overlay, inline inside RTL Persian text, 3D meshes and deterministic export. Section 13 gives two scene backends to compare: MathJax SVG (option B) and an own typesetter subset (option C). MathJax is not installed in this repo and SVG parsing, lazy loading and path extraction add a large dependency for a result without part metadata. The own typesetter shares the existing HarfBuzz glyph pipeline, gives named parts for animation and adds no dependency.

The MATH-001 verification item also asks whether `bidi-js` handles isolate initiators and terminators (`U+2066`/`U+2069`) in mixed strings.

## Decision

Use the own typesetter (`backend: 'own'`, `MATH_LAYOUT_VERSION = 'math-own-1'`) for scene math in the MVP.

- `core/math/tex.ts` parses a TeX subset into the section 13.2 `MathLayout`: glyph runs shaped through `core/text`, rules for fraction and radical bars, named parts (`frac:numerator`, `frac:denominator`, `frac:bar`, `sqrt:radicand`, `sqrt:bar`, `sup:base`, `sub:base`, `text`) and a linear fallback.
- Supported subset: letters, numbers, operators and relations with math spacing, `^`, `_`, `{...}` groups, `\frac`, `\sqrt`, `\text{...}`, Greek letters, common symbols (`\pm`, `\times`, `\cdot`, `\le`, `\ge`, `\ne`, `\infty`, arrows, sets, sums and integrals). `\left`/`\right` and spacing commands are accepted.
- Any other command or environment gives `MATH_UNSUPPORTED_CONSTRUCT` (warning) and lays out `fallback` (or a linearized form of the TeX). Syntax errors give `MATH_PARSE` (error) and use the same fallback.
- `core.math` nodes carry `tex`, `display`, `fallback`, `typography` and `box`. Screen nodes draw on the overlay (`canvasMath.ts`); world nodes build an extruded glyph/rule mesh through the neutral extrusion engine (`buildMathMeshGeometry`). Inline text math boxes are drawn from `MathLayout` and fit into the reserved box width.
- The MathJax SVG backend stays a future option behind the same `MathLayout` contract (`backend: 'mathjax-svg'`), for TeX outside the subset.

Bidi isolate check result: `bidi-js` resolves `معادله \u2066\uFFFC\u2069 است` as expected. Surrounding Persian letters stay at odd (RTL) levels and the `U+FFFC` placeholder inside the isolate gets an even (LTR) level, so inline math is an atomic LTR box. The fallback path is not needed. Covered by `tests/unit/math/mathLayout.test.ts`.

## Alternatives

| Option | Why not chosen |
|---|---|
| MathJax SVG (`mathjax-full` / `@mathjax/src`) | Not installed; bundle size and worker/lazy-load path; SVG to paths conversion; no part metadata for animation. Tools, remote fonts and paths do not feed the 3D glyph mesh as directly as `MathLayout` |
| KaTeX | DOM and CSS bound; excluded by section 13.1 for the scene pipeline |
| Linear text only | No fractions, roots or part animation; fails the Phase 6 exit criteria |

## Consequences

- Good: one `MathLayout` drives overlay, inline boxes and 3D math; no new dependency; material and locale pipeline stays shared; parts enable part-level reveal and highlight.
- Cost: TeX coverage is limited to the subset. Complex environments fall back to linear text with a warning. Glyphs depend on the registered font coverage.
- Follow-up: add MathJax SVG as an optional coverage backend when a real scene needs it; add a dedicated math font asset if symbol coverage is not enough; wire part-level reveal selectors in a later animation task.
