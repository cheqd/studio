import type { CredentialIssuerLD } from '@veramo/credential-ld';
import {
	type DocumentLoader,
	type LibraryAnswer,
	PUBLISHED_NOT_READ,
	SCHEMA_ORG_CONTEXT,
	verifyWithCopies,
} from '../../../../helpers/schema-org/copies.js';
import { everyClaimIsCovered } from '../../../../helpers/schema-org/coverage.js';
import { guardedFetch, type GuardedFetch } from '../../../../helpers/guarded-fetch.js';

/**
 * JSON-LD document loading for the earlier engine. With `fetchRemoteContexts`, `@veramo/credential-ld` fetches any
 * context URL in a caller's credential with its own fetch. Its loader is used here for DIDs and bundled contexts only,
 * and the remaining URLs are fetched through `guardedFetch`.
 *
 * Verifying tries each copy of schema.org that could make a document valid (see `schema-org/copies.ts`). That is done
 * here, below the status check, so the status of a credential is still read once.
 */

interface LoaderOptions {
	fetchRemoteContexts?: boolean;
	[option: string]: unknown;
}
interface CredentialModule {
	getDocumentLoader(context: object, options?: LoaderOptions): DocumentLoader;
	verifyCredential(credential: object, options: LoaderOptions, context: object): Promise<VeramoAnswer>;
	verifyPresentation(
		presentation: object,
		challenge: string | undefined,
		domain: string | undefined,
		options: LoaderOptions,
		context: object
	): Promise<VeramoAnswer>;
}
type VeramoAnswer = LibraryAnswer & { verified: boolean };

export function withGuardedDocumentLoader(
	plugin: CredentialIssuerLD,
	fetcher: GuardedFetch = guardedFetch
): CredentialIssuerLD {
	const module = (plugin as unknown as { ldCredentialModule?: CredentialModule }).ldCredentialModule;
	// Stop at start-up, rather than run without the guard, if a new version of the package is built differently
	if (
		typeof module?.getDocumentLoader !== 'function' ||
		typeof module.verifyCredential !== 'function' ||
		typeof module.verifyPresentation !== 'function'
	) {
		throw new Error('@veramo/credential-ld no longer has the document loader that Studio guards');
	}

	const packageLoader = module.getDocumentLoader.bind(module);
	/** The loader of one attempt to verify, by the context made for it. */
	const loaderOf = new WeakMap<object, DocumentLoader>();
	module.getDocumentLoader = (context, options) => {
		const given = loaderOf.get(context);
		if (given) return given;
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

	const withCopies = (
		document: object,
		options: LoaderOptions,
		context: object,
		verify: (context: object) => Promise<VeramoAnswer>
	) =>
		verifyWithCopies<VeramoAnswer>({
			document,
			load: module.getDocumentLoader(context, options),
			loadPublished: async () => {
				const response = await fetcher(SCHEMA_ORG_CONTEXT, { headers: { accept: 'application/ld+json' } });
				if (response.status !== 200) throw new Error(`schema.org answered ${response.status}`);
				return response.json();
			},
			ownCopy: 'veramo',
			verify: (loader) => {
				const attempt = { ...context };
				loaderOf.set(attempt, loader);
				return verify(attempt);
			},
			isValid: ({ verified }) => verified,
			refuse: (message) => ({ verified: false, error: { message, errorCode: 'invalid_credential' } }),
			answerOf: (answer) => answer,
			withoutPublished: (refused) => {
				const { error } = refused;
				if (error instanceof Error) error.message = `${error.message} ${PUBLISHED_NOT_READ}`;
				return refused;
			},
			isCovered: (loader) => everyClaimIsCovered(document, loader),
		});

	const verifyCredential = module.verifyCredential.bind(module);
	module.verifyCredential = (credential, options, context) =>
		withCopies(credential, options, context, (attempt) => verifyCredential(credential, options, attempt));
	const verifyPresentation = module.verifyPresentation.bind(module);
	module.verifyPresentation = (presentation, challenge, domain, options, context) =>
		withCopies(presentation, options, context, (attempt) =>
			verifyPresentation(presentation, challenge, domain, options, attempt)
		);
	return plugin;
}
