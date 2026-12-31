# ADR-017: Physics uses own fixed-step integrators, not Rapier (PHYS-001)

| Field | Value |
|---|---|
| Status | accepted |
| Date | 2026-12-31 |
| Deciders | Phase 11 physics implementation |
| Related | blueprint section 15.3, ADR-005, tasks PHYS-001..PHYS-004, spike `docs/spike-2-physics.md` |

## Context

The blueprint's PHYS-001 spike asks to compare own integrators with Rapier
(`@dimforge/rapier3d-compat`) for size and determinism before PHYS-003/PHYS-004.
The physics module must produce kinematics, forces, waves, optics and field
examples, one simulated system (spring or pendulum) and collisions; it must be
deterministic within a browser and work with `evaluate(t)`, seeking, scrubbing
and export.

Measurements (`docs/spike-2-physics.md`): `@dimforge/rapier3d-compat@0.21.0`
is 15,038,573 bytes unpacked, ~14.4 MB in `dist/`, and `rapier.mjs` is about
1,655,409 bytes gzip. It is a WASM engine with async init, and it guarantees
determinism only per pinned version and platform class, not bitwise across
builds/browsers.

## Decision

Use own fixed-step semi-implicit Euler integrators in `modules/physics` and do
not add Rapier in Phase 11.

- `physics.spring`, `physics.pendulum` and `physics.collisions` are ordinary
  `SimulationTypeDef` entries in `src/lib/modules/physics/simulations.ts`; no
  WASM, no new dependency.
- Kinematics, forces, waves, optics and fields are closed-form evaluators.
- PHYS-004 (Rapier rigid bodies) is deferred / not adopted by this decision.
  M9 collisions are covered by the 1D two-body impulse collision with
  restitution. A future rigid-body feature can still use Rapier as a pinned
  optional module behind the same simulation contract and the same
  parameter-hash/checkpoint rules.

## Alternatives

| Option | Why not chosen |
|---|---|
| Rapier for all physics | Large WASM (~1.6 MB gzip), async init, determinism limited to pinned build/platform; excessive for the M9 scope |
| Rapier only for rigid bodies now | No M9 example needs rigid bodies; the added size and determinism risk do not pay off yet |
| RK4/Verlet integrators | Semi-implicit Euler matches `core.oscillator` (INTERACT-005), is stable at the module's default dt and keeps one integration style; RK4 remains for `math.ode` |

## Consequences

- Good: no runtime dependency or WASM; immediate start; exact repeatability
  within a browser; small code (~67 KB source across six files); all physics
  tests and goldens run in the existing Node and Edge setup.
- Cost: no 3D rigid bodies, joints or continuous collision detection. Collision
  is 1D on x, one pair of bodies, impulse model only.
- Follow-up: if a later milestone needs rigid bodies, run a focused spike with a
  pinned Rapier version and document determinism per platform.
