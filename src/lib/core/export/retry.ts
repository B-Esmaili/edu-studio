// Pure retry helper for exporter attempts (EXPORT-004).
// A failed export attempt restarts from frame 0 because the frame stepping is
// deterministic; there is no partial resume state.

export interface AttemptLoopResult<T> {
	value: T;
	attempts: number;
}

/**
 * Run `attempt` up to `1 + retries` times. `retries` is clamped to 0..MAX_RETRIES.
 * `onRetry` receives the failed attempt number and the error after each failure
 * before the next attempt starts. The last error is rethrown.
 */
export const MAX_EXPORT_RETRIES = 2;

export async function runExportAttempts<T>(
	attempt: (attemptNumber: number) => Promise<T>,
	retries = 1,
	onRetry?: (failedAttempt: number, error: unknown) => void,
	shouldRetry?: (error: unknown) => boolean
): Promise<AttemptLoopResult<T>> {
	const limit = Math.max(0, Math.min(MAX_EXPORT_RETRIES, Math.floor(retries)));
	let lastError: unknown;
	for (let number = 1; number <= limit + 1; number++) {
		try {
			return { value: await attempt(number), attempts: number };
		} catch (error) {
			lastError = error;
			if (number > limit) break;
			if (shouldRetry && !shouldRetry(error)) break;
			onRetry?.(number, error);
		}
	}
	throw lastError;
}
