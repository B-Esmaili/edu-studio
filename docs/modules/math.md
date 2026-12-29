# Mathematics module (`math` 0.1.0)

Phase 7 module v0 (tasks MATH-003..MATH-008). It depends on `core` only and
adds node types, expression functions and one simulation type for scenes. There
is no math-specific renderer path: expansion nodes return core nodes, and
evaluator nodes return renderer-neutral geometry items.

Add `{ "id": "math", "range": "^0.1.0" }` to `doc.modules` to use it.

## Node types

### Expansion nodes (MATH-003)

| Type | Main props | Derived items |
|---|---|---|
| `math.axes` | `span: [xMin, xMax, yMin, yMax]` (default `[-5, 5, -4, 4]`), `step` (1), `labels` (true), `grid` (false), `origin: [x, y]`, `labelSize`, `tickSize` | x and y axis lines, tick marks, localized numeric labels and optional grid lines in the XY plane |
| `math.numberLine` | `span: [min, max]` (default `[-5, 5]`), `step`, `labels`, `labelSize`, `tickSize` | horizontal axis line, ticks, labels |
| `math.vector` | `start` (default `[0, 0, 0]`), `end` (required), `label`, `labelOffset`, `labelSize`, arrow radii, `flat` | arrow plus optional world label at the midpoint |
| `math.vectorSum` | `a`, `b`, `start`, `labelA`, `labelB`, `labelSum`, `labelOffset`, `labelSize`, `bColor`, `sumColor` | arrow `a` from `start`, arrow `b` from the tip of `a`, resultant arrow from `start` to `start + a + b` |
| `math.projection` | `vector`, `onto`, `color`, `showDrop` (true), `markSize` | projected arrow `project(vector, onto)`, dashed drop line from the vector tip to the projection foot, right-angle mark at the foot |
| `math.rightAngle` | `at`, `dirA`, `dirB`, `size` (0.3) | two line segments that form a square corner mark |
| `math.matrix` | `values` (rows of numbers, 1 to 8 rows), `decimals`, `cellWidth`, `cellHeight`, `fontSize`, `bracketWidth` | centered text cells and bracket line segments; digits use the document locale and digit setting |

Derived nodes read the authored props through `$expr` bindings, so `keys`
animations on `props.end`, `props.a`, `props.b`, `props.vector`, `props.onto`,
`props.at`, `props.size` and `props.vectorSum.*` follow automatically.
`math.matrix` cells are static numbers in v0.

### Evaluator nodes (MATH-004, MATH-005)

| Type | Main props | Items |
|---|---|---|
| `math.functionGraph` | `of` (expression in `x`), `domain: [x0, x1]` (default `[-4, 4]`), `samples` (128), `color`, `lineWidth`, `jumpThreshold` | polyline segments in the XY plane; a jump larger than `jumpThreshold` times the typical y range (or 1) splits the curve; `draw` reveals the curve by increasing x |
| `math.tangent` | `of`, `at` (bindable x), `derivative` (optional expression in `x`), `length` (1.5), `h` (1e-4), `pointRadius`, `lineColor`, `pointColor` | tangent line item and point item; slope uses the derivative expression or a central difference |
| `math.integralRegion` | `of`, `a` (0), `b` (1), `samples` (64), `baseline` (0), `color` | one filled polygon between the curve and the baseline |
| `math.riemannSum` | `of`, `a`, `b`, `count` (8, clamped 1..256), `mode` (`left` default, `right`, `midpoint`), `depth` (0.06), `color` | one box item per rectangle |
| `math.linearTransform` | `matrix` (row-major 2x2, default identity), `range` (2), `step` (1), `showGrid`, `showBasis`, `points: [[x, y], ...]`, `gridColor`, `xColor`, `yColor`, `pointRadius`, `pointColor` | transformed grid lines, basis arrows (images of `(1, 0)` and `(0, 1)`) and transformed tracked points |

### Curves, trigonometry and vector fields (MATH-006)

| Type | Main props | Items |
|---|---|---|
| `math.parametricCurve` | `x`, `y` (expressions in `t`), `range: [t0, t1]` (default `[0, 2π]`), `samples` (128), `closed` (false), `jumpThreshold` (2), `color`, `lineWidth` | polyline segments in the XY plane; non-finite samples and large jumps split the curve; `draw` reveals the curve |
| `math.polarCurve` | `r` (expression in `theta`), `range` (default `[0, 2π]`), `samples` (256), `closed` (false), `jumpThreshold` (2), `color`, `lineWidth` | polyline segments of `(r cos θ, r sin θ)`; non-finite samples and large jumps split the curve |
| `math.unitCircle` | `radius` (bindable, 1), `angle` (bindable radians, 0), `showRadius` (true), `showProjections` (true), `showPoint` (true), `samples` (64), `color`, `pointColor` | circle polyline, radius line, dashed sine and cosine projection lines, point item |
| `math.angleArc` | `at` (vec3), `radius` (bindable, 0.8), `from` (bindable, 0), `to` (bindable, π/2), `samples` (32), `showRays` (false), `color`, `lineWidth` | arc polyline in the XY plane and optional ray lines from the vertex to each arc end |
| `math.vectorField` | `fx`, `fy` (expressions in `x` and `y`), `domain: [x0, x1, y0, y1]` (default `[-3, 3, -3, 3]`), `nx`, `ny` (9, clamped 1..24), `scale` (bindable, 0.35), `normalize` (false), `color`, `shaftRadius`, `headRadius`, `headLength` | one arrow item per grid cell at cell centers; zero and invalid vectors are skipped |

Expression strings in `of`, `derivative`, `x`, `y`, `r`, `fx` and `fy` use the
built-in functions and the math module functions below. Each expression is
compiled once per evaluation. `math.parametricCurve` and `math.polarCurve`
split a curve when a step is larger than `jumpThreshold` times the larger
5th-95th percentile span of x and y (at least 1).

## Expression functions

| Name | Arity | Result | Notes |
|---|---|---|---|
| `math.deg` | 1 | number | radians to degrees |
| `math.rad` | 1 | number | degrees to radians |
| `math.reject` | 2 | vector | `a - project(a, b)`, same size as the inputs |
| `math.angleBetween` | 2 | number | radians in `[0, pi]`, `NaN` for a zero vector |
| `math.midpoint` | 2 | vector | `(a + b) / 2` |
| `math.rotate` | 2 | vector | rotate a vec2 or vec3 around the z axis by an angle in radians |
| `math.det2` | 2..4 | number | two vec2 rows, or four numbers `[a, b, c, d]` |
| `math.det3` | 3..9 | number | three vec3 rows, or nine numbers in row order |
| `math.matVec` | 3..4 | vector | two vec2 rows then a vec2, or three vec3 rows then a vec3 |
| `math.matMul` | 4 or 6 | rows | two vec2 rows of A then two vec2 rows of B, or three vec3 rows of A then three vec3 rows of B |
| `math.transpose` | 2..9 | rows | two vec2 rows, three vec3 rows, or 4 / 9 numbers in row order |
| `math.identity` | 1 | rows | identity matrix of size 2 or 3 |
| `math.eigen2` | 2..4 | rows | 2x2 eigenvalues and unit eigenvectors; `[[lambda1, lambda2], vector1, vector2]` with `lambda1 >= lambda2` |

Short aliases (`deg`, `det2`, `matVec`, `matMul`, ...) also resolve. `NaN`
signals an invalid argument; expressions never throw.

Matrix results (`matMul`, `transpose`, `identity`, `eigen2`) are nested arrays
of numbers. The expression value type has no matrix form, so index them in the
expression, for example `matMul([1, 2], [3, 4], [5, 6], [7, 8])[1][0]` or
`eigen2([2, 1], [1, 2])[0]` for the eigenvalues. `eigen2` returns `NaN` when
the eigenvalues are complex.

### Simulation and slope field (MATH-008)

`math.ode` is a simulation type. Add it to `doc.simulations`:

```json
{
  "id": "ode",
  "type": "math.ode",
  "params": { "fx": "-y", "fy": "x", "x0": 1, "y0": 0, "method": "rk4" },
  "dt": 0.016666666666666666
}
```

| Name | Props / params | Notes |
|---|---|---|
| `math.ode` (simulation) | `fx`, `fy` (expressions in `x`, `y`, `t`), `x0` (0), `y0` (0), `method` (`rk4` default, `euler`) | outputs `x`, `y`, `t`, `position` (`[x, y, 0]`); default `dt` 1/60 |
| `math.slopeField` (node) | `fx`, `fy` (expressions in `x` and `y`), `domain: [x0, x1, y0, y1]` (default `[-3, 3, -3, 3]`), `nx`, `ny` (11, clamped 1..24), `scale` (bindable, 0.35), `normalize` (true), `point` (vec3), `pointRadius` (0.08), `color`, `pointColor`, `shaftRadius`, `headRadius`, `headLength` | one arrow per grid cell at cell centers plus an optional point item when `point` is valid |

Simulations step with fixed steps from absolute time: `step = clamp(floor(t /
dt), 0, maxSteps)`. The runtime caches checkpoints per simulation and
parameter hash, so seeking and repeated evaluations are repeatable. A
non-finite integrator step freezes the state at the last finite values.

Bind a node prop to a simulation output with `$sim`:

```json
{ "$sim": { "sim": "ode", "path": "position" } }
```

Expressions can also read outputs, for example `sim["ode"].x`. Use
`math.slopeField` with the same `fx` and `fy` and bind `point` to `position`
to show a trajectory point on the direction field. `runtime.inspectSimulations(time, params)`
returns the snapshots with step, time, parameter hash and outputs.

The `math.slope-field` example has a visual test in
`tests/visual/studio.spec.ts`. It loads the example in English and Persian,
checks the 120 arrows and the moving state point at t = 0 and t = 1, checks the
English and Persian captions and RTL direction, and compares the goldens
`slope-field-en-t1.png` and `slope-field-fa-t1.png`.

## Examples (MATH-007, MATH-008)

| Example id | Shows |
|---|---|
| `math.vector-projection` | axes, vectors `a` and `b`, their projection with a drop line and right-angle mark, a label and a caption |
| `math.unit-circle` | axes, `math.unitCircle` with an animated `props.angle`, a following `math.angleArc` with rays, and a caption |
| `math.polar-curves` | axes, a polar rose (`math.polarCurve`) and a parametric spiral (`math.parametricCurve`) with `draw` animations |
| `math.vector-field` | axes, a rotation `math.vectorField`, a circular `math.polarCurve` path and a caption |
| `math.slope-field` | axes, the `math.slopeField` of `x' = -y, y' = x`, a dot bound to the `math.ode` RK4 solution with `$sim`, and a caption |

Every example has an English and a Persian variant, validates, compiles and
evaluates. `math.slope-field` shows the `$sim` binding to the `ode` simulation:

```json
{ "$sim": { "sim": "ode", "path": "position" } }
``` The projection in `math.vector-projection` binds to the vector
nodes:

```json
{ "$expr": "project(node[\"vec-a\"].props.end, node[\"vec-b\"].props.end)" }
```

AI eval fixtures cover the math module through the scripted tool loop:

| Fixture | Content |
|---|---|
| `en-math-unit-circle` | English unit circle with animated angle and following angle arc |
| `fa-math-curves` | Persian polar curve and vector field |
| `en-vector-projection` | English vector projection document: axes, vectors `a` and `b`, a projection bound to the vector nodes, draw animation and caption |
| `fa-vector-projection` | Persian vector projection document with localized label and caption |
| `en-math-graph-matrix` | axes, function graph, tangent with a `keys` animation, matrix and linear transform |

All math fixtures pass against both the fixture registry and the real app
registry (`tests/unit/ai/evals.test.ts`).

## Known limits (v0)

- 2D diagrams lie in the XY plane; `math.axes` has no 3D axes mode yet.
- `math.matrix` values and `math.axes` span/step are not bindable.
- Row and column highlight parts on `math.matrix` are not implemented.
- `math.functionGraph` splits on large jumps; a vertical asymptote is not drawn.
- Items from evaluator nodes use world space only.
- Curves and angle arcs lie in the XY plane; `math.vectorField` and `math.slopeField` have no 3D mode.
- `math.ode` integrates 2D systems (x and y) only; there is no 3D state and no `path` output.
- The `math.slope-field` example shows the moving state point only; it does not draw the full trajectory.
