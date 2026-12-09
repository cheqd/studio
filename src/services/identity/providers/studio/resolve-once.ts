import { AsyncLocalStorage } from 'node:async_hooks';
import type { DIDCache, DIDResolutionResult } from 'did-resolver';
import type { GuardedFetch } from '../../../../helpers/guarded-fetch.js';

/**
 * Within `oncePerRequest`, the agent resolves each DID once and the cheqd plugin reads each status list once, however
 * many signatures and status entries are checked. Nothing is kept for the next request, so a change is seen at once.
 */
interface Answers {
	resolutions: Map<string, Promise<DIDResolutionResult>>;
	responses: Map<string, Promise<Response>>;
}
const answers = new AsyncLocalStorage<Answers>();

export const oncePerRequest = <T>(work: () => Promise<T>): Promise<T> =>
	answers.run({ resolutions: new Map(), responses: new Map() }, work);

function once<T>(known: Map<string, Promise<T>>, key: string, ask: () => Promise<T>): Promise<T> {
	const answer = known.get(key) ?? ask();
	known.set(key, answer);
	return answer;
}

export const resolveOnce: DIDCache = async (parsed, resolve) => {
	const known = answers.getStore()?.resolutions;
	if (!known) return resolve();
	// A fragment names a part of the same document
	return structuredClone(await once(known, parsed.didUrl.split('#')[0], resolve));
};

/** `fetcher`, which makes GET requests only, with each answer kept for the rest of the request. */
export const fetchOnce =
	(fetcher: GuardedFetch): GuardedFetch =>
	async (url, init) => {
		const known = answers.getStore()?.responses;
		if (!known) return fetcher(url, init);
		// The answer may depend on the headers (`accept`)
		const key = JSON.stringify([String(url), [...new Headers(init?.headers)]]);
		return (await once(known, key, () => fetcher(url, init))).clone();
	};
