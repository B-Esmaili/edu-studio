// Required text acceptance fixtures (docs section 12.5, PERSIAN-001).

import type { TextSegment } from './types.ts';

export interface TextFixture {
	id: string;
	lang: string;
	dir: 'ltr' | 'rtl';
	text: string;
	segments?: TextSegment[];
	maxWidth?: number;
}

export const TEXT_FIXTURES: readonly TextFixture[] = [
	{ id: 'greeting', lang: 'fa', dir: 'rtl', text: 'سلام دنیا' },
	{ id: 'zwnj-persian-letters', lang: 'fa', dir: 'rtl', text: 'می\u200Cرود، پژوهشگر چابک' },
	{ id: 'mixed-sentence', lang: 'fa', dir: 'rtl', text: 'معادله E = mc² است' },
	{ id: 'digits', lang: 'fa', dir: 'rtl', text: '۱۲۳۴۵ 12345' },
	{ id: 'diacritics', lang: 'fa', dir: 'rtl', text: 'مُعَلِّم' },
	{
		id: 'paragraph',
		lang: 'fa',
		dir: 'rtl',
		text: 'این یک بند سه خطی است که برای آزمون شکستن خط، تراز راست\u200Cبه\u200Cچپ و فاصله\u200Cگذاری در متن فارسی نوشته شده است. واژه\u200Cهای لاتین مانند English و اعداد ۱۲۳ و 456 در آن آمده\u200Cاند تا رفتار جهت متن روشن شود.',
		maxWidth: 12
	},
	{
		id: 'math-ltr',
		lang: 'en',
		dir: 'ltr',
		text: 'x = (-b ± √(b² − 4ac)) / 2a'
	},
	{
		id: 'math-inline-rtl',
		lang: 'fa',
		dir: 'rtl',
		text: 'معادله \\(E = mc^2\\) است'
	},
	{
		id: 'persian-arabic-letters',
		lang: 'fa',
		dir: 'rtl',
		text: 'كتاب مكتب'
	}
];

export function getFixture(id: string): TextFixture {
	const fixture = TEXT_FIXTURES.find((item) => item.id === id);
	if (!fixture) throw new Error(`Unknown text fixture: ${id}`);
	return fixture;
}
