/**
 * Limits for the accreditation list (U-102).
 *
 * The list resolves every accreditation it returns through the DID resolver. Unpaged, an account with many
 * accreditations made one resolver call per accreditation in a single request, and a slow resolver held the request
 * open past the edge timeout (504). On 29 and 30 November the staging API also stopped answering every route for
 * about two minutes right after such a call; that cause is not confirmed from the server logs. The list is now paged
 * by default, and each resolver call has its own time limit, so one slow answer costs a missing row (reported as
 * `unresolved`), never the whole request.
 */
export const ACCREDITATION_LIST_DEFAULT_LIMIT = 50;
export const ACCREDITATION_LIST_MAX_LIMIT = 100;
/** How long one resolver call may take before its row is left out. Kept in an object so tests can shorten it. */
export const accreditationResolveLimits = { timeoutMs: 5_000 };

/** The page and page size to read: page from 1, size from 1 to the maximum, the default when absent or invalid. */
export function accreditationPage(page?: unknown, limit?: unknown): { page: number; limit: number } {
	const p = Number(page);
	const l = Number(limit);
	return {
		page: Number.isInteger(p) && p >= 1 ? p : 1,
		limit:
			Number.isInteger(l) && l >= 1
				? Math.min(l, ACCREDITATION_LIST_MAX_LIMIT)
				: ACCREDITATION_LIST_DEFAULT_LIMIT,
	};
}

export class AccreditationResolveTimeoutError extends Error {
	constructor(url: string, ms: number) {
		super(`Resolving ${url} took longer than ${ms} ms`);
		this.name = 'AccreditationResolveTimeoutError';
	}
}

/** The promise's answer, or a rejection once `ms` have passed. The timer never keeps the process alive. */
export function withResolveTimeout<T>(
	promise: Promise<T>,
	url: string,
	ms = accreditationResolveLimits.timeoutMs
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new AccreditationResolveTimeoutError(url, ms)), ms);
		timer.unref?.();
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
