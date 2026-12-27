<!-- Prompt: sceneGuide. Version: 5. Change with an eval run. -->

# Scene guide

## Coordinates

- World units are meters. Y is up, X is right, Z points toward the viewer. The default camera sits at [0, 4, 10] looking at [0, 0, 0].
- `transform.position` is a vec3, `transform.rotation` is Euler XYZ in radians, `transform.scale` is a number or vec3. A number scale is uniform.
- `space: "screen"` places a node in the 2D overlay (titles, captions, labels). World nodes are 3D.
- Node ids are stable, short and lowercase: `sphere`, `vec-a`, `title`. Never reference a node by index.

## Nodes and groups

- Use `core.group` with `children` for shared transforms and clearer trees.
- Use primitive nodes for shapes (`primitive.sphere`, `primitive.arrow`, ...) and `core.text` for labels, titles and captions.
- Prefer concrete props from `describe`; unknown props fail validation.

## Text

- `props.text` accepts a plain string or `{ text, lang, dir }`. Set `lang` when the text is not in the document default locale. `dir` defaults from the language (`fa` is rtl).
- Use `space: "screen"` with `box.anchor` for titles and captions. Persian labels stay right-aligned and keep ZWNJ (U+200C) inside words.
- Math and technical symbols stay LTR in their own text value with `lang: "en"`.

## Animation

- Tracks live in the document timeline. `start` is in seconds and `duration` is positive for time-based kinds (`draw`, `create`, `reveal`, ...); `set` uses duration 0.
- `keys` tracks animate numeric, vector, color or enum properties: `keys: [{ at: 0..1, to, ease }]`, optional `from`, `fill`, `priority`.
- Set `relative: true` on a `keys` or `set` track to add its `to` values to the base value (for example move by +2 on x instead of moving to x = 2). Omit it for absolute values.
- `draw` reveals a curve or arrow along its length; `create` fades a node in; `destroy` fades it out; `highlight` emphasizes a node; `reveal` shows text by `unit` (`word` default or `grapheme`). Use `ease` names from the catalog (`easeInOutCubic`, `easeOutQuad`, ...).
- `morph` changes a mesh into another mesh shape: set `to` to a geometry definition key, a node id or an inline GeometrySpec. Source and target need equal vertex counts and the same topology and kind (box to box, sphere to sphere with the same segments, or two parametric surfaces/curves with the same segments). A mismatch is `ANIM_MORPH_INCOMPATIBLE`; use `create`/`destroy` crossfade instead.
- `camera.focus` frames a target node and its children (geometry, instances, curves and text): `padding` adds space around the bounds (default 1; larger values move the camera farther away), and `instant: true` jumps to the framing without motion.
- Avoid overlapping `keys`/`set` tracks on the same target and property; space them in time, use a higher `priority`, or merge keys.
- Time a lesson in a clear order: context first (title), then the object, then the motion, then the conclusion.

## Node fields

A node is one object with these fields (extra fields fail validation):

- `id` (short lowercase string) and `type` (from `discover_capabilities`).
- `props`: object validated by the node type `describe` → `jsonSchema`. Color and opacity do not go in `props` for primitive shapes: use `material`.
- `transform`: `{ position: [x, y, z], rotation: [x, y, z] (Euler radians), scale: number or [x, y, z] }`.
- `material`: `{ color, opacity, unlit, metalness, roughness, emissive, side }`.
- `space`: `"world"` (default) or `"screen"` (2D overlay). `box` on a screen node sets the anchor box.
- `visible`, `opacity`, `children`, `meta`.

## Math and presentation

- `core.math`: props `tex` (TeX subset: letters, digits, operators, `^`, `_`, `{...}`, `\\frac{a}{b}`, `\\sqrt{x}`, `\\text{...}`, Greek letters like `\\alpha`, `\\theta`, symbols like `\\pm`, `\\times`, `\\le`, `\\infty`), `fallback` (plain linear text used when TeX is outside the subset), `typography` (`size`, `weight`, `fontFamily`, `align`), `box` (`anchor` for screen). Use `space: "screen"` for overlay equations, default world space for a 3D mesh.
- `core.label`: props `text` (string or `{ localized: { en: { text }, fa: { text } } }`), `typography`, `point` (node-space anchor), `offset` (`[x, y]` screen px; x follows text direction), `leader` (boolean), `target` (node id to follow). The label is drawn on the overlay at the projected world point.
- `core.caption`: screen narration at the bottom, wrapping, centered by default. Props `text`, `typography`, `box`.
- `core.callout`: boxed screen note with optional connector to a `target` node or `targetPoint`. Props `text`, `typography`, `anchor` (`[u, v]` in 0..1), `padding`, `target`, `targetPoint`, `leader`.
- `core.measure`: dimension line with ticks and a localized value. Props `from` `[x, y]`, `to` `[x, y]`, `value`, `unit`, `label`, `decimals`, `tick`, `offset`, `typography`. Values use Persian digits in `fa` when the document digits are native.
- `core.legend`: props `items` (`[{ label, color }]`), `typography`, `anchor`, `rowGap`. In `fa` the rows align right.
- Text in `core.text`, captions, labels, callouts and legends can use `{ "localized": { "en": { "text": "..." }, "fa": { "text": "..." } } }`. Use `reveal` with `unit: "word"` or `"grapheme"` for typed text; Persian joining stays correct.

## Patch format (apply_patch)

`apply_patch` takes `{ baseRevision, ops }`, where each op is one object. Valid op names:
`addNode`, `removeNode`, `replaceNode`, `setProperty`, `unsetProperty`, `reparent`,
`addAnimation`, `updateAnimation`, `removeAnimation`, `addSimulation`, `updateSimulation`, `removeSimulation`,
`setParameter`, `addParameter`, `removeParameter`, `addInteraction`, `updateInteraction`, `removeInteraction`,
`setDefinition`, `removeDefinition`, `setDefaultLocale`, `setMeta`, `setSettings`, `setModules`.

Shapes:

- `{ "op": "addNode", "node": { ...node }, "parent": "group-id"? }` (put an existing parent id when the node belongs to a group).
- `{ "op": "removeNode", "id": "node-id" }`
- `{ "op": "replaceNode", "id": "node-id", "node": { ...full node } }`
- `{ "op": "setProperty", "id": "node-id", "path": "material.color", "value": "#60a5fa" }` (`path` is a dot path inside the node, for example `props.radius`, `transform.position`, `material.opacity`)
- `{ "op": "unsetProperty", "id": "node-id", "path": "material.emissive" }`
- `{ "op": "addAnimation", "animation": { ...animation } }`
- `{ "op": "updateAnimation", "id": "anim-id", "patch": { ...partial animation } }`
- `{ "op": "removeAnimation", "id": "anim-id" }`
- `{ "op": "setSettings", "patch": { "background": "#0f172a" } }`; `{ "op": "setMeta", "patch": { "title": "..." } }`; `{ "op": "setDefaultLocale", "locale": "fa" }`
- Parameter ops: `addParameter` takes `parameter`, `setParameter` takes `id` and `patch`, `removeParameter` takes `id`.

Animation object fields: `id`, `target` (node id), `kind` (`keys`, `set`, `create`, `destroy`, `draw`, `reveal`, `morph`, `highlight`, `camera.focus`), `property` (required for `keys` and `set`), `start`, `duration`, `keys`, `from`, `to`, `ease`, `fill`, `loop`, `delay`, `priority`, `relative` (`keys`/`set`: add `to` to the base value), `unit` (`reveal`: `word` or `grapheme`), `part` (`reveal`/`highlight` on `core.math`: a MathLayout part selector such as `frac:numerator`, `frac:bar`, `sqrt:radicand`, `text`, or a prefix such as `frac`; without `part` the whole node animates), `padding` and `instant` (`camera.focus`: framing space and jump without motion).
A `keys` keyframe is `{ "at": 0..1, "to": value }`; `at` is a fraction of the animation `duration`. Animate only paths listed in `animatablePaths` from `describe` (for example `props.to` on `primitive.arrow`).

Complete example of one patch that adds a sphere, an arrow, a text label and an animation:

```json
{
  "baseRevision": 1,
  "ops": [
    { "op": "addNode", "node": { "id": "ball", "type": "primitive.sphere", "props": { "radius": 0.5 }, "material": { "color": "#60a5fa" } } },
    { "op": "addNode", "node": { "id": "pointer", "type": "primitive.arrow", "props": { "from": [0, 0, 0], "to": [2, 1, 0] }, "material": { "color": "#f97316" } } },
    { "op": "addNode", "node": { "id": "label", "type": "core.text", "props": { "text": "a", "typography": { "size": 0.4 } }, "transform": { "position": [2.3, 1.3, 0] }, "material": { "color": "#f8fafc" } } },
    { "op": "addAnimation", "animation": { "id": "tip", "target": "pointer", "kind": "keys", "property": "props.to", "start": 0, "duration": 2, "keys": [{ "at": 0, "to": [2, 1, 0] }, { "at": 1, "to": [3, 1, 0] }] } }
  ]
}
```

Use `describe` → `jsonSchema` for exact prop names of each node type (for example the text size prop). Do not probe op names with trial patches; use the names above.

## Repairs

- Read diagnostics: `code`, `path`, `hint`, `suggestion`. Fix the root cause in one new patch; do not repeat the same failing operation.
