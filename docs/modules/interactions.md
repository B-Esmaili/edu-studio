# Interactions and simulation (Phase 9)

Phase 9 implements INTERACT-001..005: parameter overrides, DOM controls, pointer
picking and drag, simulation reset, and the built-in `core.oscillator` simulation.
Viewer state is session state and never changes the compiled document.

## Source files

| File | Role |
|---|---|
| `src/lib/core/scene/parameters.ts` | Parameter defaults, sanitizing, clamping, step snapping, drag mapping |
| `src/lib/core/scene/interactions.ts` | Control model (`buildControls`), pointer target lookup, session state and action effects |
| `src/lib/core/scene/picking.ts` | Pure ray/plane intersection and drag delta helpers |
| `src/lib/modules/core/simulations.ts` | `core.oscillator` simulation type |
| `src/lib/ui/ControlsPanel.svelte` | Accessible DOM controls panel built from `buildControls()` |
| `src/lib/render/threlte/binder.ts` | `SceneBinder.pick(raycaster, nodeIds)` returns the nearest semantic node id |
| `src/routes/+page.svelte` | Studio session state, controls panel, pointer drag/click/hover wiring |

## INTERACT-001: parameters and overrides

- `sanitizeParameterValue(def, value)` returns a safe value: numbers clamp to
  `min`/`max` (wrong type or non-finite uses the default), booleans require a
  boolean, `vec3` requires three finite numbers, `color` must match the IR color
  pattern, `enum` must be one of `options`.
- `sanitizeParameterOverrides(parameters, overrides)` drops unknown keys and
  sanitizes known values. `resolveParametersFromDefinitions(parameters, overrides)`
  returns the full default map with sanitized overrides applied.
- `snapParameterNumber(def, value)` snaps to the `step` grid anchored at `min`
  (else 0) and clamps; `dragParameterValue(def, base, delta)` adds a drag delta to
  a number (clamped and snapped) or `vec3` value.
- `resolveParameters()` in `evaluate.ts` uses these helpers, so
  `runtime.evaluate(t, params)` and expression bindings always see valid values.
  Unknown override keys are still passed through for callers that use extra values.
- Simulation `params` values can be `{ "$expr": "..." }` (top-level or nested),
  for example `k: { "$expr": "parameter.stiffness" }`. `resolveSimulationParams()`
  in `simulate.ts` evaluates them with the current document parameters and
  registry functions; compile validates the schema with the default parameter
  values. The parameter hash includes the resolved simulation params, so a
  parameter override drops old checkpoints and recomputes from step 0.

## INTERACT-002: DOM controls

`buildControls(document)` returns an ordered `ControlModel[]`:

- One control per parameter: explicit `slider`/`toggle`/`select` interactions for
  that parameter supply the control and label, otherwise the natural control is
  `toggle` (boolean), `select` (enum), `vec3` (vec3), `color` (color), `slider`
  (number with both `min` and `max`) or `number` (other numbers).
- One `button` control per button interaction (label falls back to the
  interaction id when the label is empty).
- `drag`, `click` and `hover` interactions stay on the scene canvas.

`ControlsPanel.svelte` renders labels with `<label for>`, range/number inputs,
checkbox, select with localized option labels, three numeric inputs for `vec3`,
color input and action buttons. All UI text goes through `i18n.t` (keys
`studio.controls`, `studio.noControls`, `studio.axisX`, `studio.axisY`,
`studio.axisZ`); document labels use `resolveLocalizedText` and numbers use
`formatNumber` with the UI locale (Persian digits in `fa`).

## INTERACT-003: picking, drag, click, hover, actions

- `pointerTargetIds(document)` lists node ids of `drag`, `click` and `hover`
  interactions. `findPointerInteraction(document, nodeId, controls)` finds the
  first matching interaction.
- `SceneBinder.pick(raycaster, nodeIds)` intersects only visible binder entries
  whose semantic `nodeId` is in the set (derived items use their owning node id)
  and returns the nearest id. `SceneContent`/`SceneView` expose `pickNode` and
  `ray` at client coordinates.
- `rayPlaneIntersection(origin, direction, plane, point)` intersects a ray with an
  axis-aligned `xy`, `xz` or `yz` plane; parallel rays and hits behind the origin
  return `null`. `dragPlaneDelta` and `scalarDragDelta` map world deltas to
  parameter deltas. Number drag uses the plane axis (`xy`/`xz` -> x, `yz` -> y).
- Studio pointer flow: pointerdown picks a target and starts a drag when a `drag`
  interaction with a `number`/`vec3` parameter exists (default plane `xz`, through
  the picked target's world position). Moves apply the total delta from the drag
  start value so step snapping accumulates. A click without movement (under 4 px)
  runs `click` actions. Entering a hover target runs its `hover` actions once.
- Pointer feedback: `pointerInteractions(document)` lists node-targeted `drag`,
  `click` and `hover` interactions, and `pointerControlFor(document, nodeId)`
  picks the cursor control by priority (`drag`, then `click`, then `hover`).
  Every hovered target (including drag targets without a `hover` interaction) is
  highlighted: `evaluateFrame` accepts `highlight` node ids, sets
  `item.highlight = 1` for the node and its derived items, and
  `runtime.evaluate(t, params, { highlight })` passes it through. The studio shows
  a grab cursor on drag targets, a grabbing cursor while dragging, and a pointer
  cursor on click/hover targets. A `#pointer-hint` line below the canvas describes
  the available pointer actions and names the hovered target's action and label
  (for example "Drag to change Start position" or "Click: Hide box"); it is linked
  to the canvas with `aria-describedby`.
- Session state (`createInteractionSession`) holds `overrides` and `hiddenNodes`.
  `setSessionParameter`, `toggleSessionVisibility`, `sessionParameters`,
  `dragSessionParameter` are pure helpers. `applyInteractionAction(s)` returns
  the next state plus effects: `play`, `pause`, `seek` (numbers or `$expr`
  evaluated with current parameters, clamped to duration), and `resetSimulation`.
- `evaluateFrame` accepts `hidden` node ids and sets `visible = false` for the
  node and its derived `nodeId/slot` items. `runtime.evaluate(t, params, { hidden })`
  and `sceneView`/`SceneContent` pass it through.
- Studio handles effects: play/pause change playback, seek sets time, and
  `resetSimulation` calls `runtime.resetSimulations(sim)`. Loading a document or
  an AI document resets the session.

## Demo example: `core.oscillator-demo`

`createOscillatorDemoDocument()` in `src/lib/modules/core/example.ts` is the
registered interactive demo (example key `core.oscillator-demo`, EN/FA). It has
a spring anchor, a spring arrow and a ball bound to `core.oscillator` outputs,
and a timeline of 8 s. Controls:

- sliders `start` (initial position) and `stiffness` (spring constant),
- toggle `damped` (adds damping through `damping: { "$expr": "parameter.damped ? 0.6 : 0" }`),
- drag on the ball for `start` on the `xy` plane,
- buttons `Play`, `Pause`, `Reset simulation` and `Hide spring` (visibility toggle).

Simulation params use `$expr` bindings to the parameters, so changing a control
recomputes the oscillator. The example passes the shared module example gate.
The browser test "renders the interactive oscillator example in English and
Persian" in `tests/visual/studio.spec.ts` loads the example, checks the
localized controls panel, sliders, spring visibility button, a real pointer drag
on the ball and the moving ball at t = 0 and t = 1. It compares the reviewed
goldens `oscillator-demo-en-t1.png` and `oscillator-demo-fa-t1.png` (Persian
caption in RTL).

## INTERACT-004: simulation reset and determinism

- `SimulationRunner.reset(simId?)` drops cached checkpoints for one simulation or
  all; `runtime.resetSimulations(simId?)` exposes it. `runtime.evaluate` remains a
  pure function of `(time, params)`; live playback and seek use the same fixed-step
  formula, so replaying a time after reset gives the same snapshot.
- Parameter changes change `paramsHash`, so old checkpoints are ignored and the
  simulation recomputes from step 0.

## INTERACT-005: `core.oscillator`

Registered in the core module (`src/lib/modules/core/index.ts`) with docs and
capability descriptor entry.

- Params: `k` (spring constant, default 4, positive), `mass` (default 1,
  positive), `damping` (default 0, non-negative), `x0` (default 1), `v0`
  (default 0).
- Fixed step `defaultDt = 1/120`, semi-implicit Euler:
  `a = (-k*x - damping*v) / mass; v += a*dt; x += v*dt; t += dt`.
  Non-finite states freeze at the previous state.
- Outputs: `x`, `v`, `t`, `position` (`[x, 0, 0]`) and `energy`
  (`0.5*k*x^2 + 0.5*m*v^2`). Bind them with `$sim` or `sim["id"].output`.

## Validation and diagnostics

Interaction validation in `core/scene/validate.ts` now checks:

- `slider` needs a number parameter, `toggle` a boolean, `select` an enum and
  `drag` a number or vec3 parameter; a missing or wrong-type parameter reports
  `INT_PARAM_TYPE` (new error code, diagnostic catalog now has 65 codes, with
  English and Persian messages).
- `drag`, `click` and `hover` need a target node (`INT_TARGET_MISSING`).
- Unknown parameter references report `INT_PARAM_UNKNOWN`; unknown targets report
  `INT_TARGET_MISSING`.

## Tests

- `tests/unit/scene/interactionPhase9.test.ts` (25 tests): sanitizing/clamping,
  step snapping, runtime overrides, drag mapping, `buildControls`,
  control validation, session actions/effects, seek expressions, hidden node
  evaluation, hover highlight, ray/plane helpers, `pointerInteractions` and
  `pointerControlFor` priority, `core.oscillator`
  registration/docs/outputs, deterministic stepping and seek, parameter-hash
  invalidation, reset, damping stability, parameter-driven simulation params
  and checkpoint invalidation, the oscillator demo example, and live playback
  frames matching a fresh runtime evaluated at the same time.
- `tests/visual/studio.spec.ts` test "controls panel, visibility button and
  pointer drag drive session parameters": loads a scene with a slider, a
  toggle-visibility button, a drag interaction and a hover interaction; checks
  the controls panel and localized labels, slider changes the scene parameter,
  the button hides and shows a node, hovering the ball highlights it, and a real
  pointer drag in the canvas updates the same session parameter.
- `tests/visual/studio.spec.ts` test "renders the interactive oscillator example
  in English and Persian": loads `core.oscillator-demo` in both languages and
  checks the controls, simulation motion, drag, visibility button and goldens.
- `tests/visual/studio.spec.ts` test "highlights drag and click targets on hover
  and explains them with a pointer hint": loads a scene with a click target and a
  scene with a drag target; checks the default and hover hint text, the hover
  highlight for both target kinds, the pointer/grab/grabbing cursors, and that a
  canvas click runs its click action.
- `src/lib/ai/evals/fixtures/en-oscillator-interactive.json` and
  `tests/unit/ai/evals.test.ts`: the scripted AI fixture builds an interactive
  oscillator from a blank scene with one `apply_patch` (two parameters, a
  `core.oscillator` simulation with `$expr` bindings, slider, toggle, drag target
  and reset button). It asserts the final document with `hasParameter`,
  `hasInteraction` and `hasSimulation`, runs against the fixture registry and the
  real app registry, and checks the controls, drag target, simulation motion,
  parameter override and damping in the runtime.
- `tests/visual/studio.spec.ts` test "AI builds an interactive oscillator scene
  with parameters and interactions end to end": replays the fixture script through
  the studio AI panel and mocked `/api/ai/chat` proxy on a blank scene; checks the
  apply_patch tool log, scene nodes, diagnostics, controls panel, simulation
  motion, slider override, hover hint and pointer drag in the canvas.

## Known limits

- `click` targets get the same hover highlight and hint as other pointer targets,
  but there is no separate click flash animation after the click runs its actions.
- Controls panel shows parameters and buttons; click/hover/drag interactions have
  no separate DOM control.
- The step budget is the compile-time `maxSteps` check (`SIM_BUDGET_EXCEEDED`)
  and runtime freeze at `maxSteps`; there is no separate per-evaluate work budget
  and no simulation bounds. `core.oscillator` is one-dimensional.
- (`math.ode` remains in the math module; `core` has no 2D ODE simulation type.)
