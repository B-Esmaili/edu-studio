# Mathematics module (`math` 0.1.0)

Phase 7 module v0 (tasks MATH-003, MATH-004, MATH-005). It depends on `core`
only and adds node types plus expression functions for scenes. There is no
math-specific renderer path: expansion nodes return core nodes, and evaluator
nodes return renderer-neutral geometry items.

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

Expression strings in `of` and `derivative` use the built-in functions and the
math module functions below. Each expression is compiled once per evaluation.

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

Short aliases (`deg`, `det2`, `matVec`, ...) also resolve. `NaN` signals an
invalid argument; expressions never throw.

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
- `math.parametricCurve`, `math.polarCurve`, `math.unitCircle`, `math.angleArc`,
  `math.vectorField` and the ODE simulation are later tasks (MATH-006, MATH-008).
