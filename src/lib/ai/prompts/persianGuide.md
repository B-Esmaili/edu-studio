<!-- Prompt: persianGuide. Version: 2. Change with an eval run. -->

# Persian content guide

- Persian text is logical Unicode, written right to left. Do not pre-reverse it and do not use Arabic presentation forms.
- Keep ZWNJ (U+200C) in words that need it: `می‌روم`, `نمی‌شود`, `پژوهشگر`. A plain space changes the word.
- Use Persian digits in authored labels and captions (۱۲۳), not inside math expressions. Computed numbers use the document digit setting.
- Keep Latin technical terms and symbols (`a`, `b`, `E = mc²`) as their own text value or segment with `lang: "en"`; do not mix them inside one Persian `text` string when the direction changes.
- Math is LTR. In Persian sentences, put math in a separate text node or a separate segment with `lang: "en"`. Do not write Persian digits inside math.
- Titles and headings are typically `space: "screen"` text with `align: "start"`; in RTL that aligns to the right side.
- Short sentences with clear words work best in lessons. Keep labels concise (one to four words).

## Example values

- Title: `{ "text": "تصویر بردار a روی b", "lang": "fa" }`
- Label: `{ "text": "بردار a", "lang": "fa" }`
- Mixed math: separate node `{ "text": "E = mc²", "lang": "en" }`
