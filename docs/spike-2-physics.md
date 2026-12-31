# Spike 2: own integrators vs Rapier (PHYS-001)

Date: 2026-12-31
Scope: Phase 11 (M9), physics module
Decision record: `docs/decisions/0017-physics-integrators.md`
Module notes: `docs/modules/physics.md`

## Question

Should the physics module build on `@dimforge/rapier3d-compat` for rigid bodies
and collisions, or use own fixed-step integrators? What are the bundle size and
determinism costs of Rapier, and does the milestone need it?

## Measurements

Rapier (`@dimforge/rapier3d-compat@0.21.0`, npm metadata and package contents):

| Item | Value |
|---|---|
| Unpacked package size (`dist.unpackedSize`) | 15,038,573 bytes (~14.3 MiB) |
| `dist/` directory | ~14.4 MB (WASM module + JS wrapper + `.d.ts`) |
| `rapier.mjs` gzip size (measured locally with gzip) | ~1,655,409 bytes (~1.6 MiB) |
| WASM startup | async init before the first step; adds a WASM instance per browser page |

Own integrators (`src/lib/modules/physics/`, measured with `wc -c`):

| File | Bytes |
|---|---|
| `evaluators.ts` | 22,668 |
| `simulations.ts` | 15,933 |
| `example.ts` | 13,024 |
| `index.ts` | 7,413 |
| `expressions.ts` | 5,332 |
| `shared.ts` | 2,867 |
| Total source | 67,237 bytes |

The module adds no runtime dependency (`package.json` unchanged). The code goes
through the same Vite bundle and is far smaller than Rapier's WASM.

Determinism:

- Own integrators use only `+`, `-`, `*`, `/`, `Math.sin`, `Math.cos` and
  `Math.sqrt` on IEEE-754 doubles. The step is a pure function of state, params
  and `dt`; checkpoints, seek and parameter hash follow the core simulation
  contract (`core/scene/simulate.ts`). Tests in
  `tests/unit/physics/physicsModule.test.ts` check repeated evaluation, seek and
  a fresh runtime give the same state. Bitwise equality across browsers is not
  promised (same as ADR-005), and the integrator avoids math library functions
  whose last bit can differ.
- Rapier is compiled to WASM and uses its own math and solver internals. Its
  trajectories are deterministic for a pinned version and platform class, but
  the library does not guarantee bitwise equality across builds, browsers or
  architectures. That conflicts with the section 18 determinism goal and with
  scrubbing/export reproducibility unless extra constraints are added.

## Decision

Use own fixed-step semi-implicit Euler integrators. Do **not** add Rapier in
Phase 11.

- `physics.spring`, `physics.pendulum` and `physics.collisions` live in
  `src/lib/modules/physics/simulations.ts` behind the standard
  `SimulationTypeDef` contract. No WASM, no async init, no new dependency.
- `PHYS-004` (rigid bodies) is not adopted by this decision. The milestone's
  collision requirement is met by the 1D two-body impulse collision with
  restitution (elastic and inelastic cases tested).
- Kinematics, forces, waves, optics and fields are pure evaluators with closed
  forms; no engine is needed for them.

## Alternatives

| Option | Why not chosen |
|---|---|
| Rapier everywhere | ~14 MB unpacked / ~1.6 MB gzip WASM; async init; determinism only per pinned build/platform; overkill for kinematics, waves, optics, fields and one spring/pendulum |
| Rapier only for rigid bodies (PHYS-004) | Not needed for M9. A rigid-body system would add a large dependency and weaken determinism for a feature no milestone example requires. Revisit as a pinned optional module behind the same `SimulationTypeDef` contract |
| Verlet or RK4 integrators | Semi-implicit Euler is stable for the spring, pendulum and collision cases at the default dt, matches `core.oscillator` (INTERACT-005), and keeps one integration style in the project. RK4 stays available for `math.ode` |

## Evidence

- `tests/unit/physics/physicsModule.test.ts`: spring energy stays within 2% at
  dt = 1/120 (measured 3.2% at dt = 1/60), damping drains energy; pendulum
  energy stays within 1% at dt = 1/240, damping lowers it, period matches the
  small-angle formula; collisions conserve momentum and kinetic energy (e = 1)
  and lose kinetic energy at equal final velocity (e = 0); repeat and seek give
  identical states.
- `bun run test`: 659 tests pass (60 files), including 13 physics tests.
- `bun run test:visual`: 22 tests pass, including the pendulum example EN/FA
  with goldens `physics-pendulum-en-t1.png` and `physics-pendulum-fa-t1.png`.
- `bun run check`: 0 errors; `bun run build`: ok.
