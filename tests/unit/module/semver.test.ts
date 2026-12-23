// SDK-001 semver matcher tests: parse, compare, ^, >= and exact ranges.

import { describe, expect, it } from 'vitest';
import {
	compareSemVer,
	formatSemVer,
	parseRange,
	parseSemVer,
	satisfies,
	satisfiesRange
} from '../../../src/lib/core/module/semver.ts';

describe('parseSemVer and compareSemVer', () => {
	it('parses x.y.z versions', () => {
		expect(parseSemVer('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
		expect(parseSemVer('0.0.0')).toEqual({ major: 0, minor: 0, patch: 0 });
		expect(parseSemVer(' 10.20.30 ')).toEqual({ major: 10, minor: 20, patch: 30 });
		expect(formatSemVer({ major: 2, minor: 0, patch: 5 })).toBe('2.0.5');
	});

	it('rejects versions outside the x.y.z subset', () => {
		for (const input of ['1.2', '1', '01.2.3', '1.02.3', 'v1.2.3', '1.2.3-beta', '1.2.x', '']) {
			expect(parseSemVer(input), input).toBeNull();
		}
	});

	it('orders versions by major, minor, then patch', () => {
		expect(compareSemVer({ major: 1, minor: 0, patch: 0 }, { major: 2, minor: 0, patch: 0 })).toBe(-1);
		expect(compareSemVer({ major: 1, minor: 1, patch: 0 }, { major: 1, minor: 0, patch: 9 })).toBe(1);
		expect(compareSemVer({ major: 1, minor: 2, patch: 3 }, { major: 1, minor: 2, patch: 3 })).toBe(0);
	});
});

describe('parseRange', () => {
	it('parses ^, >= and exact ranges', () => {
		expect(parseRange('^1.2.3')).toMatchObject({ kind: 'caret', version: { major: 1, minor: 2, patch: 3 } });
			 		expect(parseRange('>=1.2.3')).toMatchObject({ kind: 'gte', version: { major: 1, minor: 2, patch: 3 } });
			expect(parseRange(' 1.2.3 ')).toMatchObject({ kind: 'exact', version: { major: 1, minor: 2, patch: 3 } });
			expect(parseRange(' >= 1.2.3 ')).toMatchObject({ kind: 'gte', version: { major: 1, minor: 2, patch: 3 } });
			expect(parseRange('1.2')).toBeNull();
			expect(parseRange('1.2.x')).toBeNull();
		expect(parseRange(' 1.2.3 ')).toMatchObject({ kind: 'exact', version: { major: 1, minor: 2, patch: 3 } });
	});

	it('rejects ranges outside the documented subset', () => {
		for (const input of ['', '*', '~1.2.3', '>1.0.0', '<2.0.0', '1.x', '^1.2', '>=1.2.3 <2.0.0', '1.2.3 || 2.0.0']) {
			expect(parseRange(input), input).toBeNull();
		}
	});
});

describe('satisfiesRange', () => {
	const cases: Array<[string, string, boolean]> = [
		// Caret with a non-zero major
		['^1.2.3', '1.2.3', true],
		['^1.2.3', '1.2.4', true],
		['^1.2.3', '1.9.9', true],
		['^1.2.3', '2.0.0', false],
		['^1.2.3', '1.2.2', false],
		// Caret with a zero major
		['^0.2.3', '0.2.3', true],
		['^0.2.3', '0.2.9', true],
		['^0.2.3', '0.3.0', false],
		['^0.2.3', '0.2.2', false],
		['^0.0.3', '0.0.3', true],
		['^0.0.3', '0.0.4', false],
		// >=
		['>=1.2.3', '1.2.3', true],
		['>=1.2.3', '2.0.0', true],
		['>=1.2.3', '1.2.2', false],
		// Exact
		['1.2.3', '1.2.3', true],
		['1.2.3', '1.2.4', false]
	];

	for (const [range, version, expected] of cases) {
		it(`${version} ${expected ? 'satisfies' : 'does not satisfy'} ${range}`, () => {
			expect(satisfies(version, range)).toBe(expected);
		});
	}

	it('returns false for invalid input and supports pre-parsed values', () => {
		expect(satisfies('1.2', '^1.0.0')).toBe(false);
		expect(satisfies('1.2.3', '~1.2.0')).toBe(false);
		const range = parseRange('^1.0.0')!;
		expect(satisfiesRange(parseSemVer('1.5.0')!, range)).toBe(true);
	});
});
