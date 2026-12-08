import {
	type AgentContext,
	DidDocument,
	DidsApi,
	getPublicJwkFromVerificationMethod,
	JwsService,
	type VerificationMethod,
	type W3cJwtVerifiableCredential,
} from '@credo-ts/core';

/**
 * Finds the key of a JWT credential that Credo could not attribute to one. There are two such cases, both from Veramo:
 * - Veramo names no key (`kid`) in the JWTs it signs, and Credo then accepts only an issuer with a single key that fits;
 * - Studio once wrote did:cheqd documents with no `assertionMethod`, and Credo accepts only assertion keys.
 *
 * This only tells Credo which key or keys to look at. Credo then verifies the credential in full: the signature over the
 * original bytes, that the issuer controls the key, the issuer, and the dates.
 */

/** Most keys tried for one credential: a DID document can list any number, and anyone can write one. */
export const MAX_ISSUER_KEYS_TRIED = 20;

interface JwtValidation {
	isValid: boolean;
	validations?: { dataModel?: { isValid: boolean }; signature?: unknown };
}

/** Whether Credo read the credential but stopped before its signature, because it settled on no issuer key. */
export const hasNoIssuerKey = ({ isValid, validations }: JwtValidation): boolean =>
	!isValid && validations?.dataModel?.isValid === true && validations.signature === undefined;

export interface IssuerKey {
	/** The issuer's document with its authentication keys as assertion keys, when those have to stand in for them. */
	standIn?: DidDocument;
}

/**
 * Looks for the issuer key of a credential in the issuer's current DID document. Undefined when there is nothing that
 * Credo has not considered.
 *
 * When the JWT names no key, the issuer's own assertion keys of the type its `alg` needs are tried, and no others. The
 * one that signed is named in the parsed header of `credential`.
 */
export async function findIssuerKey(
	context: AgentContext,
	credential: W3cJwtVerifiableCredential
): Promise<IssuerKey | undefined> {
	const { header, payload, serializedJwt } = credential.jwt;
	const issuer = payload.iss;
	if (!issuer) return undefined;

	// Read afresh: a cached document may still list a key that has been replaced
	const { didDocument, didDocumentMetadata } = await context
		.resolve(DidsApi)
		.resolve(issuer, { useCache: false, useLocalCreatedDidRecord: false });
	if (didDocument?.id !== issuer) return undefined;
	if (!didDocument.assertionMethod?.length) {
		if (didDocumentMetadata.deactivated || !authenticationMayStandIn(didDocument)) return undefined;
		return { standIn: new DidDocument({ ...didDocument, assertionMethod: didDocument.authentication }) };
	}
	if (header.kid !== undefined) return undefined;

	const keys = didDocument
		.findVerificationMethodsByPurpose(['assertionMethod'])
		.filter(({ controller }) => controller === issuer)
		.map((method) => ({ method, jwk: publicJwkOf(method) }))
		.filter(({ jwk }) => jwk?.supportedSignatureAlgorithms.some((alg) => alg === header.alg));
	if (keys.length === 0 || keys.length > MAX_ISSUER_KEYS_TRIED) return undefined;

	// When none of them signed it, the first is named, so that Credo reports an invalid signature
	let signer = keys[0].method;
	for (const { method, jwk } of keys) {
		if (!jwk) continue;
		const { isValid } = await context.resolve(JwsService).verifyJws(context, {
			jws: serializedJwt,
			jwsSigner: { method: 'did', didUrl: method.id, jwk },
		});
		if (isValid) {
			signer = method;
			break;
		}
	}
	Object.assign(credential.jwt, { header: { ...header, kid: signer.id } });
	return {};
}

/**
 * Whether a document with no assertion key may be read as if its authentication keys were assertion keys. The standard
 * says no, because the two can be held by different parties. On cheqd they cannot be told apart when the DID is its own
 * only controller: any one of its authentication keys can sign a DID update, and so add itself under `assertionMethod`.
 * Reading it this way gives the holder of such a key nothing new. A deactivated DID takes no updates, so the caller
 * leaves it out, and a document that lists any assertion key is taken at its word.
 */
function authenticationMayStandIn({ id, controller, authentication }: DidDocument): boolean {
	return (
		id.startsWith('did:cheqd:') &&
		[controller ?? []].flat().every((controlledBy) => controlledBy === id) &&
		Boolean(authentication?.length)
	);
}

/** The agent context, with these documents in place of the ones their DIDs resolve to. Nothing is cached or stored. */
export function withStandIns(context: AgentContext, documents: DidDocument[]): AgentContext {
	if (documents.length === 0) return context;
	const dids = context.resolve(DidsApi);
	const readingStandIns = Object.create(dids, {
		resolveDidDocument: {
			value: async (didUrl: string) =>
				documents.find(({ id }) => id === didUrl.split('#')[0]) ?? dids.resolveDidDocument(didUrl),
		},
	});
	const { dependencyManager } = context;
	const resolve = (token: unknown) =>
		token === DidsApi ? readingStandIns : dependencyManager.resolve(token as typeof DidsApi);
	return Object.create(context, {
		dependencyManager: { value: Object.create(dependencyManager, { resolve: { value: resolve } }) },
	});
}

/** The method's public key, or undefined for a key type Credo does not know. */
function publicJwkOf(method: VerificationMethod) {
	try {
		return getPublicJwkFromVerificationMethod(method);
	} catch {
		return undefined;
	}
}
