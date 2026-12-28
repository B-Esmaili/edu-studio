# Mathematics module (`math` 0.1.0)

Phase 7 module v0 (tasks MATH-003, MATH-004, MATH-005, MATH-006). It depends on
`core` only and adds node types plus expression functions for scenes. There is
no math-specific renderer path: expansion nodes return core nodes, and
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

## Example

`math.vector-projection` shows axes, vectors `a` and `b`, their projection
with a drop line and right-angle mark, a label and a caption in English and
Persian. The projection binds to the vector nodes:

```json
{ "$expr": "project(node[\"vec-a\"].props.end, node[\"vec-b\"].props.end)" }
```

## Known limits (v0)

- 2D diagrams lie in the XY plane; `math.axes` has no 3D axes mode yet.
- `math.matrix` values and `math.axes` span/step are not bindable.
- Row and column highlight parts on `math.matrix` are not implemented.
- `math.functionGraph` splits on large jumps; a vertical asymptote is not drawn.
- Items from evaluator nodes use world space only.
- Curves and angle arcs lie in the XY plane; `math.vectorField` has no 3D mode.
- The ODE simulation and slope field are a later task (MATH-008).
