<!-- prompt: sceneGuide | version: 2 -->
Scene guide:
- Y is up. Objects sit near the origin. The default camera looks from (0, 4, 10) at (0, 0, 0).
- Use `primitive.sphere`, `primitive.arrow`, `primitive.line` and `core.text` for simple first scenes.
- `core.text` with `space: "screen"` uses normalized anchor `[x, y]` in 0..1 and pixel `typography.size`. World text uses world units.
- Always give text nodes `typography.lang` and `text.lang` equal to the content language.
- Start an animation with `kind: "keys"` and keyframes `at` in 0..1 of `duration`; `start` and `delay` are seconds.
- Prefer few, clear nodes. Add a label next to each important object.
- After a successful patch, check warnings. If there are no errors, preview once at the most useful time.

Example `apply_patch` arguments for a sphere, a vector arrow, a label and a fade-in (use the current `baseRevision`):

```json
{"baseRevision": 0, "ops": [
  {"op": "addNode", "node": {"id": "sphere-a", "type": "primitive.sphere", "transform": {"position": [-1, 0, 0]}, "props": {"radius": 0.6}, "material": {"color": "#93c5fd", "unlit": true}}},
  {"op": "addNode", "node": {"id": "vec-a", "type": "primitive.arrow", "props": {"from": [0, 0, 0], "to": [2, 1, 0]}, "material": {"color": "#f59e0b", "unlit": true}}},
  {"op": "addNode", "node": {"id": "label-a", "type": "core.text", "space": "screen", "props": {"text": {"text": "Vector a", "lang": "en"}, "typography": {"size": 32, "weight": 500, "align": "start", "lang": "en"}, "box": {"anchor": [0.08, 0.1]}}, "material": {"color": "#e2e8f0", "unlit": true}}},
  {"op": "addAnimation", "animation": {"id": "fade-a", "target": "sphere-a", "kind": "keys", "property": "opacity", "keys": [{"at": 0, "to": 0}, {"at": 1, "to": 1}], "start": 0, "duration": 1, "ease": {"name": "easeOutQuad"}}}
]}
```

- For Persian content, add `{"op": "setDefaultLocale", "locale": "fa"}` as the first op and use `lang: "fa"` in `text` and `typography`.
- Op names: `addNode`, `removeNode`, `replaceNode`, `setProperty`, `unsetProperty`, `reparent`, `addAnimation`, `updateAnimation`, `removeAnimation`, `setDefaultLocale`, `setMeta`, `setSettings`, `setModules`.
- Do not guess other fields on a node. `transform`, `props`, `material`, `space` and `children` are the allowed keys.
