<!-- prompt: sceneGuide | version: 1 -->
Scene guide:
- Y is up. Objects sit near the origin. The default camera looks from (0, 4, 10) at (0, 0, 0).
- Use `primitive.sphere`, `primitive.arrow`, `primitive.line` and `core.text` for simple first scenes.
- `core.text` with `space: "screen"` uses normalized anchor `[x, y]` in 0..1 and pixel `typography.size`. World text uses world units.
- Always give text nodes `typography.lang` and `text.lang` equal to the content language.
- Start an animation with `kind: "keys"` and keyframes `at` in 0..1 of `duration`; `start` and `delay` are seconds.
- Prefer few, clear nodes. Add a label next to each important object.
- After a successful patch, check warnings. If there are no errors, preview once at the most useful time.
