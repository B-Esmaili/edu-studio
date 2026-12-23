// Minimal semver matcher for module version ranges (docs section 14.6).
// Supported ranges: ^x.y.z, >=x.y.z, exact x.y.z. Anything else is rejected.

export interface SemVer {
	major: number;
	minor: number;
	patch: number;
}

export type RangeKind = 'caret' | 'gte' | 'exact';

export interface VersionRange {
	kind: RangeKind;
	version: SemVer;
	/** Original range text. */
	text: string;
}

const NUMBER = '(0|[1-9]\\d*)';
const SEMVER_RE = new RegExp(`^${NUMBER}\\.${NUMBER}\\.${NUMBER}$`);

export function parseSemVer(input: string): SemVer | null {
	const match = SEMVER_RE.exec(input.trim());
	if (!match) return null;
	return {
		major: Number(match[1]),
		minor: Number(match[2]),
		patch: Number(match[3])
	};
}

export function formatSemVer(version: SemVer): string {
	return `${version.major}.${version.minor}.${version.patch}`;
}

export function compareSemVer(a: SemVer, b: SemVer): number {
	if (a.major !== b.major) return a.major < b.major ? -1 : 1;
	if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
	if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
	return 0;
}

export function parseRange(input: string): VersionRange | null {
	const text = input.trim();
	if (text.length === 0) return null;
	let kind: RangeKind;
	let body: string;
	if (text.startsWith('^')) {
		kind = 'caret';
		body = text.slice(1).trim();
	} else if (text.startsWith('>=')) {
		kind = 'gte';
		body = text.slice(2).trim();
	} else {
		kind = 'exact';
		body = text;
	}
	const version = parseSemVer(body);
	if (!version) return null;
	return { kind, version, text };
}

export function satisfiesRange(version: SemVer, range: VersionRange): boolean {
	const comparison = compareSemVer(version, range.version);
	if (range.kind === 'exact') return comparison === 0;
	if (range.kind === 'gte') return comparison >= 0;

	// Caret: compatible with the left-most non-zero part (npm rules).
	if (comparison < 0) return false;
	const base = range.version;
	let upper: SemVer;
	if (base.major > 0) upper = { major: base.major + 1, minor: 0, patch: 0 };
	else if (base.minor > 0) upper = { major: 0, minor: base.minor + 1, patch: 0 };
	else upper = { major: 0, minor: 0, patch: base.patch + 1 };
	return compareSemVer(version, upper) < 0;
}

/** True when version satisfies range. Invalid version or range returns false. */
export function satisfies(version: string, range: string): boolean {
	const parsedVersion = parseSemVer(version);
	const parsedRange = parseRange(range);
	if (!parsedVersion || !parsedRange) return false;
	return satisfiesRange(parsedVersion, parsedRange);
}
