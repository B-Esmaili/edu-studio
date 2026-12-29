# Sample module (Phase 8, SDK-004)

The `sample` module is a small internal module that proves the module SDK. It
depends on `core` only and lives in `src/lib/modules/sample/index.ts`. No file
under `src/lib/core/` knows about it. It is registered in the app registry next
to `core` and `math`.

## Manifest

| Field | Value |
|---|---|
| id | `sample` |
| version | `0.1.0` |
| namespace | `sample` |
| dependencies | `core: ^1.0.0` |
| example | `sample.marker-demo` |

## Capabilities

### `sample.marker` (node)

Evaluator node. Props:

| Prop | Type | Default | Notes |
|---|---|---|---|
| `at` | bindable vec3 | `[0, 0, 0]` | Center of the marker; validation rejects values that are not a 3-number vector |
| `radius` | bindable number | `0.5` | Scale of the unit shape; non-positive or non-finite values fall back to `0.5` |
| `shape` | `sphere` or `box` | `sphere` | Sphere (24 x 16 segments) or box of size 2 |
| `color` | color | `#f472b6` | Material color |

It returns one item `marker` (`<node id>/marker`): the geometry with
`transform.position = at` and uniform scale `radius`. Animatable paths:
`props.at`, `props.radius`, `props.color`.

### `sample.twice` (expression function)

`twice(x)` returns `2 * x`. Call it as `sample.twice(x)` or `twice(x)`. A
non-finite input returns `NaN`. It works in `$expr` bindings and in math
expressions, for example `{ "$expr": "twice(0.25)" }` gives `radius = 0.5`.

## Example document

`createSampleDocument()` builds the `marker-demo` example in English and
Persian: a `sample.marker` sphere at `(0, 0, 0)` with a `keys` animation on
`props.radius` from `0.4` to `1` over one second, and a bilingual `core.caption`.
The module declares `core` and `sample` in `modules`.

## Tests

- `tests/unit/module/sampleModule.test.ts` (9 tests): registration with core,
  dependency order and `MODULE_MISSING`, duplicate alias conflict with both
  module names, `describe` output, the expression function, safe defaults for
  missing or invalid marker props, example validate / compile / evaluate in
  English and Persian, a scene using `twice` in a binding, and core/math
  registries without sample capabilities.
- `tests/contracts/module-gates.test.ts` covers the sample node, function,
  docs and example in the shared capability and example gates.

See `docs/modules/sdk.md` for the module author guide.
