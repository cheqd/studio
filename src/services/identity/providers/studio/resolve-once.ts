import { AsyncLocalStorage } from 'node:async_hooks';
import type { DIDCache, DIDResolutionResult } from 'did-resolver';

/**
 * Within `oncePerRequest`, the agent's resolver resolves each DID once, however many signatures of that DID are
 * checked. Nothing is kept for the next request, so a changed or deactivated DID is seen at once.
 */
const resolutions = new AsyncLocalStorage<Map<string, Promise<DIDResolutionResult>>>();

export const oncePerRequest = <T>(work: () => Promise<T>): Promise<T> => resolutions.run(new Map(), work);

export const resolveOnce: DIDCache = async (parsed, resolve) => {
	const resolved = resolutions.getStore();
	if (!resolved) return resolve();
	// A fragment names a part of the same document
	const key = parsed.didUrl.split('#')[0];
	const result = resolved.get(key) ?? resolve();
	resolved.set(key, result);
	return structuredClone(await result);
};
