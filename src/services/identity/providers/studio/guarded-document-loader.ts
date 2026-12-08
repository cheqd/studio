import type { CredentialIssuerLD } from '@veramo/credential-ld';
import { guardedFetch, type GuardedFetch } from '../../../../helpers/guarded-fetch.js';

/**
 * JSON-LD document loading for the earlier engine. With `fetchRemoteContexts`, `@veramo/credential-ld` fetches any
 * context URL in a caller's credential with its own fetch. Its loader is used here for DIDs and bundled contexts only,
 * and the remaining URLs are fetched through `guardedFetch`.
 */

interface RemoteDocument {
	contextUrl: string | null;
	documentUrl: string;
	document: unknown;
}
type DocumentLoader = (url: string) => Promise<RemoteDocument | undefined>;
interface LoaderOptions {
	fetchRemoteContexts?: boolean;
	[option: string]: unknown;
}
interface CredentialModule {
	getDocumentLoader(context: unknown, options?: LoaderOptions): DocumentLoader;
}

export function withGuardedDocumentLoader(
	plugin: CredentialIssuerLD,
	fetcher: GuardedFetch = guardedFetch
): CredentialIssuerLD {
	const module = (plugin as unknown as { ldCredentialModule?: CredentialModule }).ldCredentialModule;
	// Stop at start-up, rather than run without the guard, if a new version of the package is built differently
	if (typeof module?.getDocumentLoader !== 'function') {
		throw new Error('@veramo/credential-ld no longer has the document loader that Studio guards');
	}

	const packageLoader = module.getDocumentLoader.bind(module);
	module.getDocumentLoader = (context, options) => {
		const local = packageLoader(context, { ...options, fetchRemoteContexts: false });
		if (!options?.fetchRemoteContexts) return local;

		return async (url) => {
			if (url.toLowerCase().startsWith('did:')) return local(url);
			try {
				return await local(url);
			} catch (notBundled) {
				try {
					const response = await fetcher(url, {
						headers: { accept: 'application/ld+json, application/json' },
					});
					if (response.status === 200) {
						return { contextUrl: null, documentUrl: url, document: await response.json() };
					}
				} catch {
					// Reported as any other context that cannot be loaded, without saying why
				}
				throw notBundled;
			}
		};
	};
	return plugin;
}
