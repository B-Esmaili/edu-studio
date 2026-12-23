// Sample content for the phase 0 Persian text spike. Taken from PLAN.md (section 3).

export const samples = {
	greeting: 'سلام دنیا',
	// ZWNJ (U+200C) between می and روم.
	zwnjLine: 'می\u200Cروم، پژوهشگر چابک',
	// Persian-specific letters: پ چ ژ گ ک ی.
	persianLetters: 'پژوهشگر چابک',
	// Diacritics (damma, fatha, shadda, kasra) test mark placement (GPOS).
	diacritics: 'مُعَلِّم',
	// Mixed Persian and English sentence.
	mixedSentence: 'معادله E = mc² است',
	// Persian (Extended Arabic-Indic) digits and Latin digits.
	digits: '۱۲۳۴۵ 12345',
	// Long RTL paragraph. The HTML view wraps it to three lines.
	paragraph:
		'این یک بند سه خطی است که برای آزمون شکستن خط، تراز راست\u200Cبه\u200Cچپ و فاصله\u200Cگذاری در متن فارسی نوشته شده است. واژه\u200Cهای لاتین مانند English و اعداد ۱۲۳ و 456 در آن آمده\u200Cاند تا رفتار جهت متن روشن شود.',
	equationTex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
	equationLinear: 'x = (-b ± √(b² − 4ac)) / 2a',
	inlineTex: 'E = mc^2',
	captionCustom: 'HarfBuzz + glyph outlines (custom 3D)',
	captionTroika: 'troika-three-text (@threlte/extras Text), same font'
} as const;
