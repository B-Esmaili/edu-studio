# Physics module (`physics` 0.1.0)

Phase 11 module v0 (tasks PHYS-001..PHYS-004, milestone M9). It depends on
`core` only, adds no third-party engine, and has no physics-specific renderer
path. Every node type is a pure evaluator that returns renderer-neutral derived
items. Simulations use the module's own fixed-step semi-implicit Euler
integrators (see `docs/spike-2-physics.md` and ADR-017).

Add `{ "id": "physics", "range": "^0.1.0" }` to `doc.modules` to use it. The
eight built-in examples also list `math` for their axes.

## Node types (PHYS-002, PHYS-003)

| Type | Main props | Items |
|---|---|---|
| `physics.kinematics` | `x0` (bindable, 0), `v0` (bindable, 2), `a` (bindable, 0.5), `radius` (0.2), `color`, `showVelocity` (true), `showAcceleration` (false), `arrowScale` (bindable, 0.35), `arrowColor`, `accelColor` | body sphere along x, optional velocity and acceleration arrows; closed form `x = x0 + v0 t + a t^2 / 2`, `v = v0 + a t` |
| `physics.forces` | `at` (bindable vec3, `[0, 0, 0]`), `forces` (1..12 entries `{ vector, label?, color? }`), `color`, `scale` (bindable, 0.4), `bodyRadius` (0.18, 0 hides it), `bodyColor`, arrow radii | free-body diagram: one arrow per non-zero force from the body point to `at + scale * vector` |
| `physics.wave` | `amplitude` (bindable, 1), `wavelength` (bindable, 2), `frequency` (bindable Hz, 0.5), `phase` (bindable rad, 0), `domain: [x0, x1]` (`[-5, 5]`), `samples` (160, 2..2048), `color`, `lineWidth` | closed-form traveling wave `y = A sin(2 pi (x / wavelength - f t) + phase)` polyline in the XY plane; `draw` reveals the curve |
| `physics.optics` | `focalLength` (bindable, 2), `objectDistance` (bindable, 4), `objectHeight` (bindable, 1.2), `lensHeight` (bindable, 3), `axisWidth` (6), `showRays` (true), colors | thin-lens diagram: axis, lens line, object arrow, image arrow from `1/f = 1/do + 1/di`, `hi = -ho di / do`, and up to three principal rays (parallel, center, near focal point); virtual images appear when `do < f` |
| `physics.field` | `kind` (`electric` default, `gravity`, `magnetic`), `sources` (0..12 `{ at: [x, y], strength }`), `domain: [x0, x1, y0, y1]` (`[-3, 3, -3, 3]`), `nx`, `ny` (9, 1..24), `scale` (bindable, 0.3), `normalize` (true for magnetic, false otherwise), `color`, arrow radii | one arrow per grid cell at cell centers: `E = sum q (p - s) / r^3`, `g = sum -m (p - s) / r^3`, `B = sum I (-dy, dx) / r^2`; cells within 0.15 of a source are skipped |
| `physics.pendulumView` | `simulation` (default `pendulum`), `pivot` (bindable vec3), `length` (bindable, 2), `bobRadius` (0.18), `rod` (true), `rodColor`, `bobColor` | rod line, bob sphere at `pivot + [L sin(theta), -L cos(theta), 0]` and a pivot marker; falls back to the rest pose when the simulation is missing |
| `physics.springView` | `simulation` (default `spring`), `anchor` (bindable vec3), `coils` (8, 2..40), `amplitude` (0.18), `bobRadius` (0.3), `showBob` (true), `coilColor`, `bobColor` | zigzag coil polyline from the anchor to `anchor + [x, 0, 0]` and the bob sphere |
| `physics.collisionView` | `simulation` (default `collide`), `bodyRadius` (0.28), `color1`, `color2` | two spheres at the `position1` and `position2` outputs of a `physics.collisions` simulation |

Bindable props follow `keys` animations and `$expr` bindings; view nodes read
the simulation outputs through the runtime `sim` lookup. The kinematics,
forces, wave, optics and field items lie in the XY plane.

## Expression functions (PHYS-002)

| Name | Arity | Result | Notes |
|---|---|---|---|
| `physics.weight` | 2 | number | `m g` |
| `physics.kinetic` | 2 | number | `0.5 m v^2`; `v` is a number or a vector (its length is used) |
| `physics.springPotential` | 2 | number | `0.5 k x^2` |
| `physics.gravitationalPotential` | 3 | number | `m g h` |
| `physics.friction` | 2 | number | `mu * |normal|`; negative `mu` gives `NaN` |
| `physics.snell` | 3 | number | refracted angle in radians; `NaN` for total internal reflection or invalid indices |
| `physics.speed` | 2 or 3 | number | `speed(vx, vy)` or `speed(vx, vy, vz)` |
| `physics.springPeriod` | 2 | number | `2 pi sqrt(m / k)` |
| `physics.pendulumPeriod` | 2 | number | `2 pi sqrt(L / g)` |

Short aliases (`weight`, `kinetic`, `snell`, ...) also resolve. Invalid
arguments give `NaN`; expressions never throw.

## Simulations (PHYS-003)

| Type | Params | Outputs |
|---|---|---|
| `physics.spring` | `k` (16), `mass` (1), `damping` (0), `x0` (1), `v0` (0) | `x`, `v`, `t`, `position`, `velocity`, `acceleration`, `force`, `potential`, `kinetic`, `energy`, `period` |
| `physics.pendulum` | `length` (2), `gravity` (9.8), `damping` (0), `theta0` (0.9), `omega0` (0) | `theta`, `omega`, `t`, `position` (bob relative to the pivot), `velocity`, `potential`, `kinetic`, `energy`, `period` (small-angle formula) |
| `physics.collisions` | `m1` (1), `m2` (2), `u1` (2), `u2` (-1), `x1` (-2.5), `x2` (2.5), `radius` (0.5), `restitution` (1) | `x1`, `x2`, `v1`, `v2`, `t`, `position1`, `position2`, `momentum`, `kinetic`, `collisions` |

Default `dt` is 1/120. The state stores its constants, so `read(state, path)`
returns all outputs without params. Stepping is the core fixed-step contract from
`core/scene/simulate.ts`: steps from absolute time, checkpoints keyed by
parameter hash, `maxSteps` cap, freeze on non-finite steps, and
`runtime.resetSimulations`. Parameter changes recompute from step 0.

- `physics.spring` integrates `x'' = (-k x - c v) / m` with semi-implicit Euler.
- `physics.pendulum` integrates `theta'' = -(g / L) sin(theta) - c omega` (full
  nonlinear equation, not a small-angle approximation).
- `physics.collisions` moves two bodies on the x axis. One impulse collision
  runs when the gap closes to `radius` while the bodies approach:
  `v1' = (m1 v1 + m2 v2 - m2 e (v1 - v2)) / (m1 + m2)`,
  `v2' = (m1 v1 + m2 v2 + m1 e (v1 - v2)) / (m1 + m2)`.

By the PHYS-001 decision (ADR-017) the module does not use Rapier and
`PHYS-004` rigid bodies are deferred. The 1D two-body collision covers the
collisions case of the milestone.

## Examples (M9)

Eight examples in `src/lib/modules/physics/example.ts`, each in English and
Persian:

| Example id | Shows |
|---|---|
| `physics.kinematics-demo` | axes, `physics.kinematics` body with velocity and acceleration arrows |
| `physics.forces-demo` | axes and a free-body diagram with four forces and a body |
| `physics.wave-demo` | axes, a traveling wave and a `keys` animation on `props.amplitude` |
| `physics.lens-demo` | axes, thin lens with rays and an animation on `props.objectDistance` |
| `physics.field-demo` | axes and an electric dipole field (11 x 11 grid) |
| `physics.spring-demo` | wall, `physics.springView` driven by a damped `physics.spring` simulation |
| `physics.pendulum-demo` | support, `physics.pendulumView` driven by `physics.pendulum` (damping 0.05, `theta0` 1) |
| `physics.collision-demo` | track, `physics.collisionView` driven by an elastic `physics.collisions` simulation |

All examples pass the shared example gate in `tests/contracts/module-gates.test.ts`
(validate, compile, evaluate at t = 0 and t = 1.4 in EN and FA). The studio
example picker lists them. The visual test "renders the pendulum example in
English and Persian" in `tests/visual/studio.spec.ts` checks the rod, bob and
pivot items, the bob position at t = 0 and t = 1, the EN/FA captions and RTL,
the pixel difference between t = 0 and t = 1, and the goldens
`physics-pendulum-en-t1.png` and `physics-pendulum-fa-t1.png` (both reviewed).

Caption text uses ASCII formulas (`x = x0 + v0 t + a t^2 / 2`,
`sin(angle)`): the loaded fonts have no Greek or subscript glyphs, so captions
with `theta`, `omega` or `x0` subscripts showed gaps in the render.

## AI eval fixtures (M9)

| Fixture | Content |
|---|---|
| `en-physics-pendulum` | English `physics.pendulum` simulation, `physics.pendulumView` and caption |
| `fa-physics-waves` | Persian `physics.wave` with a `keys` amplitude animation and Persian caption |

`ai/evals/fixtureRegistry.ts` adds `fixturePhysicsModule()` (nodes
`physics.wave` and `physics.pendulumView`, fixture `physics.pendulum`
simulation, docs) and `createPhysicsFixtureRegistry()`. `ai/evals/runner.ts`
selects that registry when a fixture lists the `physics` module. The eval test
also runs both fixtures against the real app registry with modules `core` and
`physics`, evaluates the pendulum runtime and checks the Persian caption.

## Tests

- `tests/unit/physics/physicsModule.test.ts` (13 tests): registration,
  descriptor, docs, evaluator outputs (kinematics, forces, wave, optics real and
  virtual image, electric/gravity/magnetic fields), expression functions,
  simulation determinism/seek/damping/energy/momentum/parameters, examples and
  views.
- `tests/contracts/module-gates.test.ts`: physics capabilities, docs, schemas
  and the eight examples.
- `tests/unit/ai/evals.test.ts`: two physics fixtures (11 fixtures total).
- `tests/visual/studio.spec.ts`: pendulum example EN/FA with goldens.

## Known limits (v0)

- No rigid bodies, joints or 3D rotation (PHYS-004 deferred; see ADR-017).
  `physics.collisions` is 1D along x.
- No friction force in simulations; `physics.friction` is an expression helper.
- Kinematics, forces, waves, optics and field diagrams lie in the XY plane.
- `physics.collisions` handles one pair of bodies and an impulse collision
  without continuous collision detection; bodies that overlap at t = 0 resolve on
  the first step.
- `period` outputs use the small-angle formulas; the actual period is longer for
  large amplitudes.
- The pendulum view falls back to the rest pose when the simulation id is
  missing; it does not report a diagnostic.
- Examples use `math.axes`, so they require `core`, `math` and `physics`.
- Determinism is per browser; bitwise equality across browsers or builds is not
  promised (same as ADR-005).
