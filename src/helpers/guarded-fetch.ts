import { DefaultResolverUrl } from '@cheqd/did-provider-cheqd';
import { DEFAULT_MAX_BYTES, isUnderBaseUrl, safeFetch as defaultSafeFetch, type SafeFetch } from './safe-fetch.js';

/**
 * `safeFetch` behind the standard fetch interface, for the earlier identity engine and its packages, which read a
 * `Response`. Reads only: any other method is refused.
 *
 * The DID resolver in `RESOLVER_URL` is the operator's choice and may be plain http on a private host (local
 * development), so URLs under it are allowed. Every other URL must be https on a public address, on every hop.
 */

/** Resolver answers can be slow, and some are read just after a ledger write that cannot be repeated. */
export const RESOLVER_TIMEOUT_MS = 30_000;
/**
 * Largest resolver answer, in bytes. The metadata of a DID lists every version of its resources (about 750 bytes each),
 * and each change to a status list adds one, so the 4 MiB allowed for other hosts ends at about 5,600 changes.
 */
export const RESOLVER_MAX_BYTES = 32 * 1024 * 1024;
/** Time allowed for any other host, in milliseconds. */
export const REMOTE_TIMEOUT_MS = 5000;

export type GuardedFetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

/** Statuses for which `Response` does not accept a body */
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

export function createGuardedFetch(fetcher: SafeFetch = defaultSafeFetch): GuardedFetch {
	return async (url, init = {}) => {
		if (init.method && init.method.toUpperCase() !== 'GET') throw new Error('Only GET requests are supported');

		const target = String(url);
		const operatorBaseUrl = process.env.RESOLVER_URL || undefined;
		const fromResolver = (answering: URL) =>
			[operatorBaseUrl, DefaultResolverUrl].some((base) => isUnderBaseUrl(answering, base));
		const isResolver = URL.canParse(target) && fromResolver(new URL(target));

		const result = await fetcher(target, {
			operatorBaseUrl,
			anyStatus: true,
			timeoutMs: isResolver ? RESOLVER_TIMEOUT_MS : REMOTE_TIMEOUT_MS,
			maxBytes: (answering) => (fromResolver(answering) ? RESOLVER_MAX_BYTES : DEFAULT_MAX_BYTES),
			headers: Object.fromEntries(new Headers(init.headers)),
		});
		const response = new Response(NULL_BODY_STATUSES.has(result.status) ? null : (result.body as BodyInit), {
			status: result.status,
			headers: result.headers,
		});
		// `Response.url` is empty on a constructed response; report the URL that answered, as fetch does
		Object.defineProperty(response, 'url', { value: result.url });
		return response;
	};
}

export const guardedFetch: GuardedFetch = createGuardedFetch();
