<!-- Prompt: sceneGuide. Version: 1. Change with an eval run. -->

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
- `draw` reveals a curve or arrow along its length; `create` fades a node in; `destroy` fades it out. Use `ease` names from the catalog (`easeInOutCubic`, `easeOutQuad`, ...).
- Avoid overlapping `keys`/`set` tracks on the same target and property; space them in time or merge keys.
- Time a lesson in a clear order: context first (title), then the object, then the motion, then the conclusion.

## Repairs

- Read diagnostics: `code`, `path`, `hint`, `suggestion`. Fix the root cause in one new patch; do not repeat the same failing operation.
