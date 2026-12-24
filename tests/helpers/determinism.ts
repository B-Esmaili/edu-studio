// TEST-003: determinism test suite scaffolding (docs section 21.2).
//
// Reusable checks for ANIM, GEOM, SIM, EXPORT and runtime tests:
// - same input gives the same output (repeatable)
// - results do not depend on call order (order independence, seek vs step)
// - save/load round trip gives the same output
// - a fresh instance (empty caches) gives the same output
// - the input is not changed
//
// Pure TypeScript with no test-runner import, so browser tests can reuse it.
// Every check returns data instead of throwing. Use `assertDeterministic`
// when an error with readable differences is enough.
//
// Example:
//   assertDeterministic(
//     checkRepeatable(() => evaluate(compiled, 1)),
//     checkInputUnchanged(doc, (d) => compileScene(d, env)),
//     checkFreshInstance(() => createRuntime(doc, opts), (rt) => rt.evaluate(1)),
//     checkSeekVsStep((t) => runtime.evaluate(t), [0, 0.5, 1, 2], { tolerance: 1e-6 })
//   );

export interface DeterminismDiff {
	/** Location of the difference, e.g. `nodes[0].position[1]` or `t=1:x`. */
	path: string;
	a: unknown;
	b: unknown;
}

export interface CompareOptions {
	/** Absolute tolerance for finite numbers. Default 0 (exact). */
	tolerance?: number;
	/** Stop counting diffs after this many. Default 50. */
	maxDiffs?: number;
}

export interface CompareResult {
	equal: boolean;
	diffs: DeterminismDiff[];
}

export interface DeterminismCheck {
	name: string;
	ok: boolean;
	diffs: DeterminismDiff[];
}

export interface DeterminismReport {
	ok: boolean;
	checks: DeterminismCheck[];
}

export interface NamedCase<T = unknown> {
	label: string;
	run: () => T;
}

export interface Codec<T> {
	serialize: (value: T) => string;
	parse: (text: string) => T;
}

const DEFAULT_MAX_DIFFS = 50;

// ---------------------------------------------------------------------------
// Canonical value text and hash
// ---------------------------------------------------------------------------

function encodeNumber(value: number): string {
	if (Number.isNaN(value)) return 'NaN';
	if (value === Number.POSITIVE_INFINITY) return 'Infinity';
	if (value === Number.NEGATIVE_INFINITY) return '-Infinity';
	// -0 and 0 are the same value for determinism checks.
	if (value === 0) return '0';
	return String(value);
}

function encodeStable(value: unknown): string {
	if (value === null) return 'null';
	const type = typeof value;
	if (type === 'number') return encodeNumber(value as number);
	if (type === 'string') return JSON.stringify(value);
	if (type === 'boolean') return value ? 'true' : 'false';
	if (type === 'undefined') return 'undefined';
	if (type === 'bigint') return `${(value as bigint).toString()}n`;
	if (Array.isArray(value)) {
		return `[${value.map((item) => encodeStable(item)).join(',')}]`;
	}
	if (ArrayBuffer.isView(value)) {
		const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
		const name = value.constructor?.name ?? 'TypedArray';
		return `{"$type":${JSON.stringify(name)},"bytes":[${Array.from(bytes).join(',')}]}`;
	}
	if (value instanceof ArrayBuffer) {
		return `{"$type":"ArrayBuffer","bytes":[${Array.from(new Uint8Array(value)).join(',')}]}`;
	}
	if (value instanceof Date) {
		return `{"$type":"Date","value":${value.toISOString()}}`;
	}
	if (type === 'object') {
		const source = value as Record<string, unknown>;
		const keys = Object.keys(source)
			.filter((key) => source[key] !== undefined)
			.sort();
		const parts = keys.map((key) => `${JSON.stringify(key)}:${encodeStable(source[key])}`);
		return `{${parts.join(',')}}`;
	}
	return JSON.stringify(String(value));
}

/**
 * Canonical text for any deterministic value (document, frame, buffers).
 * Object keys are sorted, `undefined` object values are dropped, `-0` equals
 * `0`, and typed arrays keep their type tag and raw bytes.
 */
export function stableStringify(value: unknown): string {
	return encodeStable(value);
}

/**
 * Non-cryptographic 32-bit FNV-1a hash of `stableStringify(value)` as 8 hex
 * digits. Equal values give the same hash on every platform.
 */
export function stableHash(value: unknown): string {
	const text = stableStringify(value);
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------------------
// Value comparison
// ---------------------------------------------------------------------------

interface NumericArrayLike {
	readonly length: number;
	readonly [index: number]: number;
	readonly constructor?: { readonly name?: string };
}

function isNumericArray(value: unknown): value is NumericArrayLike {
	return ArrayBuffer.isView(value) && !(value instanceof DataView);
}

function byteView(value: unknown): Uint8Array | null {
	if (value instanceof ArrayBuffer) return new Uint8Array(value);
	if (ArrayBuffer.isView(value)) {
		return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
	}
	return null;
}

function joinPath(path: string, key: string): string {
	return path === '' ? key : `${path}.${key}`;
}

/**
 * Deep compare two deterministic values. Finite numbers may differ by up to
 * `tolerance` (absolute). `NaN` equals `NaN`. Typed arrays compare type,
 * length and elements. Object keys are compared in sorted order.
 */
export function compareValues(
	a: unknown,
	b: unknown,
	options: CompareOptions = {}
): CompareResult {
	const tolerance = options.tolerance ?? 0;
	const maxDiffs = options.maxDiffs ?? DEFAULT_MAX_DIFFS;
	const diffs: DeterminismDiff[] = [];

	const push = (path: string, left: unknown, right: unknown): void => {
		if (diffs.length < maxDiffs) diffs.push({ path, a: left, b: right });
	};

	const visit = (left: unknown, right: unknown, path: string): void => {
		if (diffs.length >= maxDiffs) return;
		if (Object.is(left, right)) return;

		if (typeof left === 'number' && typeof right === 'number') {
			if (Number.isNaN(left) && Number.isNaN(right)) return;
			if (left === right) return;
			const bothFinite = Number.isFinite(left) && Number.isFinite(right);
			if (bothFinite && tolerance > 0 && Math.abs(left - right) <= tolerance) return;
			push(path, left, right);
			return;
		}

		if (left === null || right === null || typeof left !== typeof right) {
			push(path, left, right);
			return;
		}

		if (Array.isArray(left) || Array.isArray(right)) {
			if (!Array.isArray(left) || !Array.isArray(right)) {
				push(path, left, right);
				return;
			}
			if (left.length !== right.length) {
				push(joinPath(path, 'length'), left.length, right.length);
			}
			const count = Math.min(left.length, right.length);
			for (let i = 0; i < count; i++) visit(left[i], right[i], `${path}[${i}]`);
			return;
		}

		if (isNumericArray(left) || isNumericArray(right)) {
			if (!isNumericArray(left) || !isNumericArray(right)) {
				push(path, left, right);
				return;
			}
			const leftName = left.constructor?.name ?? 'TypedArray';
			const rightName = right.constructor?.name ?? 'TypedArray';
			if (leftName !== rightName) push(joinPath(path, '$type'), leftName, rightName);
			if (left.length !== right.length) {
				push(joinPath(path, 'length'), left.length, right.length);
			}
			const count = Math.min(left.length, right.length);
			for (let i = 0; i < count; i++) {
				visit(left[i], right[i], `${path}[${i}]`);
			}
			return;
		}

		const leftBytes = byteView(left);
		const rightBytes = byteView(right);
		if (leftBytes !== null || rightBytes !== null) {
			if (leftBytes === null || rightBytes === null) {
				push(path, left, right);
				return;
			}
			if (leftBytes.length !== rightBytes.length) {
				push(joinPath(path, 'length'), leftBytes.length, rightBytes.length);
			}
			const count = Math.min(leftBytes.length, rightBytes.length);
			for (let i = 0; i < count; i++) {
				if (leftBytes[i] !== rightBytes[i]) {
					push(`${path}[${i}]`, leftBytes[i], rightBytes[i]);
				}
				if (diffs.length >= maxDiffs) return;
			}
			return;
		}

		if (left instanceof Date || right instanceof Date) {
			if (!(left instanceof Date) || !(right instanceof Date)) {
				push(path, left, right);
				return;
			}
			if (left.getTime() !== right.getTime()) push(path, left.getTime(), right.getTime());
			return;
		}

		if (typeof left === 'object') {
			const lo = left as Record<string, unknown>;
			const ro = right as Record<string, unknown>;
			const keys = [...new Set([...Object.keys(lo), ...Object.keys(ro)])].sort();
			for (const key of keys) {
				const lv = lo[key];
				const rv = ro[key];
				// Missing keys and keys set to undefined are the same value.
				if (lv === undefined && rv === undefined) continue;
				visit(lv, rv, joinPath(path, key));
				if (diffs.length >= maxDiffs) return;
			}
			return;
		}

		push(path, left, right);
	};

	visit(a, b, '');
	return { equal: diffs.length === 0, diffs };
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

function makeCheck(name: string, diffs: DeterminismDiff[]): DeterminismCheck {
	return { name, ok: diffs.length === 0, diffs };
}

/** Run twice with the same input. Both outputs must be equal. */
export function checkRepeatable<T>(run: () => T, options?: CompareOptions): DeterminismCheck {
	const first = run();
	const second = run();
	return makeCheck('repeatable', compareValues(first, second, options).diffs);
}

/**
 * Run named cases in forward order (baseline), then reverse order, then a
 * rotated order. Each case must give the same output in every order.
 */
export function checkOrderIndependence<T>(
	cases: readonly NamedCase<T>[],
	options?: CompareOptions
): DeterminismCheck {
	const baseline = new Map<string, T>();
	const diffs: DeterminismDiff[] = [];

	for (const item of cases) {
		if (baseline.has(item.label)) {
			diffs.push({ path: 'labels', a: item.label, b: 'duplicate label' });
			continue;
		}
		baseline.set(item.label, item.run());
	}

	const comparePass = (order: readonly NamedCase<T>[], passName: string): void => {
		for (const item of order) {
			const output = item.run();
			const expected = baseline.get(item.label);
			for (const diff of compareValues(expected, output, options).diffs) {
				diffs.push({
					path: `${passName}:${item.label}:${diff.path}`,
					a: diff.a,
					b: diff.b
				});
			}
		}
	};

	comparePass([...cases].reverse(), 'reverse');
	if (cases.length > 2) {
		const first = cases[0];
		if (first !== undefined) comparePass([...cases.slice(1), first], 'rotated');
	}
	return makeCheck('order-independent', diffs);
}

/**
 * Compare stepping through times (ascending order) with seeking to the same
 * times in a different order (descending). Pass a function that shares one
 * runtime or cache for both passes.
 */
export function checkSeekVsStep<T>(
	evaluateAt: (time: number) => T,
	times: readonly number[],
	options?: CompareOptions
): DeterminismCheck {
	const diffs: DeterminismDiff[] = [];
	const finite = times.filter((time) => Number.isFinite(time));
	if (finite.length !== times.length) {
		diffs.push({ path: 'times', a: times, b: 'all times must be finite' });
	}
	if (finite.length === 0) return makeCheck('seek-vs-step', diffs);

	const ascending = [...finite].sort((a, b) => a - b);
	const stepped = new Map<number, T>();
	for (const time of ascending) stepped.set(time, evaluateAt(time));

	const descending = [...ascending].reverse();
	for (const time of descending) {
		const sought = evaluateAt(time);
		for (const diff of compareValues(stepped.get(time), sought, options).diffs) {
			diffs.push({ path: `t=${time}:${diff.path}`, a: diff.a, b: diff.b });
		}
	}
	return makeCheck('seek-vs-step', diffs);
}

/** Default codec: JSON text via `JSON.stringify` and `JSON.parse`. */
export function defaultJsonCodec<T>(): Codec<T> {
	return {
		serialize: (value) => JSON.stringify(value),
		parse: (text) => JSON.parse(text) as T
	};
}

/**
 * Save/load round trip: serialization must be stable and idempotent, and the
 * output for the loaded value must equal the output for the original value.
 */
export function checkRoundTrip<T, R>(
	input: T,
	run: (value: T) => R,
	codec: Codec<T> = defaultJsonCodec<T>(),
	options?: CompareOptions
): DeterminismCheck {
	const diffs: DeterminismDiff[] = [];
	const original = run(input);
	const text = codec.serialize(input);
	const again = codec.serialize(input);
	if (text !== again) diffs.push({ path: 'serialize:unstable', a: text, b: again });

	let parsed: T;
	try {
		parsed = codec.parse(text);
	} catch (error) {
		diffs.push({
			path: 'parse',
			a: text,
			b: error instanceof Error ? error.message : String(error)
		});
		return makeCheck('round-trip', diffs);
	}

	const reserialized = codec.serialize(parsed);
	if (reserialized !== text) diffs.push({ path: 'serialize:idempotent', a: text, b: reserialized });

	const reloaded = run(parsed);
	for (const diff of compareValues(original, reloaded, options).diffs) {
		diffs.push({ path: `output:${diff.path}`, a: diff.a, b: diff.b });
	}
	return makeCheck('round-trip', diffs);
}

/**
 * Replay after cache clear: run twice on one instance (warm cache), then run
 * on a freshly created instance. All outputs must be equal.
 */
export function checkFreshInstance<TInstance, TOutput>(
	create: () => TInstance,
	run: (instance: TInstance) => TOutput,
	options?: CompareOptions
): DeterminismCheck {
	const warm = create();
	const firstWarm = run(warm);
	const secondWarm = run(warm);
	const fresh = create();
	const freshOutput = run(fresh);

	const diffs: DeterminismDiff[] = [];
	for (const diff of compareValues(firstWarm, secondWarm, options).diffs) {
		diffs.push({ path: `warm:${diff.path}`, a: diff.a, b: diff.b });
	}
	for (const diff of compareValues(secondWarm, freshOutput, options).diffs) {
		diffs.push({ path: `fresh:${diff.path}`, a: diff.a, b: diff.b });
	}
	return makeCheck('fresh-instance', diffs);
}

/** The run must not change the input value. */
export function checkInputUnchanged<T>(
	input: T,
	run: (value: T) => unknown
): DeterminismCheck {
	const before = stableStringify(input);
	run(input);
	const after = stableStringify(input);
	const diffs: DeterminismDiff[] = before === after ? [] : [{ path: 'input', a: before, b: after }];
	return makeCheck('input-unchanged', diffs);
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export function determinismReport(checks: readonly DeterminismCheck[]): DeterminismReport {
	return { ok: checks.every((check) => check.ok), checks: [...checks] };
}

function preview(value: unknown): string {
	let text: string;
	try {
		text = stableStringify(value);
	} catch {
		text = String(value);
	}
	return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

export function formatDiffs(diffs: readonly DeterminismDiff[], maxItems = 10): string {
	if (diffs.length === 0) return '';
	const lines = diffs
		.slice(0, maxItems)
		.map((diff) => `  - ${diff.path}: ${preview(diff.a)} != ${preview(diff.b)}`);
	if (diffs.length > maxItems) lines.push(`  ... ${diffs.length - maxItems} more`);
	return lines.join('\n');
}

/**
 * Throw one readable error when any check failed. Does nothing when all
 * checks are ok.
 */
export function assertDeterministic(
	...results: Array<DeterminismCheck | DeterminismReport>
): void {
	const checks: DeterminismCheck[] = [];
	for (const result of results) {
		if ('checks' in result) checks.push(...result.checks);
		else checks.push(result);
	}
	const failed = checks.filter((check) => !check.ok);
	if (failed.length === 0) return;
	const body = failed
		.map((check) => `  [${check.name}]\n${formatDiffs(check.diffs)}`)
		.join('\n');
	throw new Error(`Determinism check failed:\n${body}`);
}
