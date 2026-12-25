<!-- prompt: persianGuide | version: 1 -->
Persian content guide:
- For Persian requests set `defaultLocale` to `"fa"` and write titles, labels and captions in Persian with `lang: "fa"`.
- Use the Persian ZWNJ character (U+200C) where words need it (for example می‌شود). Do not use spaces for ZWNJ.
- Do not put Persian digits inside math or formulas. Numbers in computed labels follow the document digit setting.
- A technical term may stay Latin (for example a vector name `a`); put it in its own text node or segment with `lang: "en"` and keep it in left-to-right direction.
- Do not mix Persian and Latin inside one text string when a separate label works. Alignment follows text direction (`start` is right for Persian).
- The final answer to the user is short Persian text that says what was built or changed.
