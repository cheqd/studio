import {
	type AgentContext,
	DidDocument,
	DidsApi,
	getPublicJwkFromVerificationMethod,
	JsonTransformer,
	JwsService,
	type Jwt,
	type Kms,
	type VerificationMethod,
	type W3cJwtVerifiableCredential,
} from '@credo-ts/core';
import type { JsonObject } from '../types.js';

/**
 * Finds the key of a JWT credential that Credo could not attribute to one. There are two such cases, both from Veramo:
 * - Veramo names no key (`kid`) in the JWTs it signs, and Credo then accepts only an issuer with a single key that fits;
 * - Studio once wrote did:cheqd documents with no `assertionMethod`, and Credo accepts only assertion keys.
 *
 * This only tells Credo which key or keys to look at. Credo then verifies the credential in full: the signature over the
 * original bytes, that the issuer controls the key, the issuer, and the dates.
 */

/** Most keys of one DID tried: a DID document can list any number, and anyone can write one. */
export const MAX_ISSUER_KEYS_TRIED = 20;
/** Most signatures checked to find keys in one request, whatever the number of credentials. */
export const MAX_KEY_TRIALS = 100;
/** Most credentials of one presentation whose key is looked for. */
export const MAX_CREDENTIALS_LOOKED_AT = 50;

interface JwtValidation {
	isValid: boolean;
	validations?: { dataModel?: { isValid: boolean }; signature?: unknown };
}

/** Whether Credo read the credential but stopped before its signature, because it settled on no issuer key. */
export const hasNoIssuerKey = ({ isValid, validations }: JwtValidation): boolean =>
	!isValid && validations?.dataModel?.isValid === true && validations.signature === undefined;

/**
 * Looks for the issuer keys of the credentials in one request. Each issuer's document is read once, and the number of
 * signatures checked is limited, so that repeating a credential does not multiply the work.
 */
export class IssuerKeyFinder {
	/** Documents with their authentication keys as assertion keys, for issuers where those have to stand in. */
	readonly standIns: DidDocument[] = [];
	private readonly issuers = new Map<string, Promise<Issuer | undefined>>();
	private trialsLeft = MAX_KEY_TRIALS;

	constructor(private readonly context: AgentContext) {}

	/**
	 * Whether the issuer's current DID document offers a key that Credo has not considered.
	 *
	 * When the JWT names no key, the issuer's own assertion keys of the type its `alg` needs are tried, and no others.
	 * The one that signed is named in the parsed header of `credential`.
	 */
	async find(credential: W3cJwtVerifiableCredential): Promise<boolean> {
		const { header, payload, serializedJwt } = credential.jwt;
		if (!payload.iss) return false;
		let reading = this.issuers.get(payload.iss);
		if (!reading) {
			reading = this.read(payload.iss);
			this.issuers.set(payload.iss, reading);
		}
		const issuer = await reading;
		if (!issuer) return false;
		if (issuer.standsIn) return true;
		if (header.kid !== undefined) return false;

		const keys = issuer.keys.filter(({ jwk }) =>
			jwk.supportedSignatureAlgorithms.some((alg) => alg === header.alg)
		);
		if (keys.length === 0 || keys.length > MAX_ISSUER_KEYS_TRIED) return false;

		// When none of them signed it, the first is named, so that Credo reports an invalid signature
		let signer = keys[0];
		for (const key of keys) {
			if (this.trialsLeft-- <= 0) return false;
			const { isValid } = await this.context.resolve(JwsService).verifyJws(this.context, {
				jws: serializedJwt,
				jwsSigner: { method: 'did', didUrl: key.id, jwk: key.jwk },
			});
			if (!isValid) continue;
			signer = key;
			// An issuer usually signs with one key, so it is the first to try on the next credential
			issuer.keys = [key, ...issuer.keys.filter((other) => other !== key)];
			break;
		}
		Object.assign(credential.jwt, { header: { ...header, kid: signer.id } });
		return true;
	}

	private async read(did: string): Promise<Issuer | undefined> {
		// Read afresh: a cached document may still list a key that has been replaced
		const { didDocument, didDocumentMetadata } = await this.context
			.resolve(DidsApi)
			.resolve(did, { useCache: false, useLocalCreatedDidRecord: false });
		if (didDocument?.id !== did) return undefined;
		if (!didDocument.assertionMethod?.length) {
			if (didDocumentMetadata.deactivated || !authenticationMayStandIn(didDocument)) return undefined;
			this.standIns.push(new DidDocument({ ...didDocument, assertionMethod: didDocument.authentication }));
			return { standsIn: true, keys: [] };
		}
		const keys = didDocument
			.findVerificationMethodsByPurpose(['assertionMethod'])
			.filter(({ controller }) => controller === did)
			.flatMap((method) => {
				const jwk = publicJwkOf(method);
				return jwk ? [{ id: method.id, jwk }] : [];
			});
		return { standsIn: false, keys };
	}
}

interface Issuer {
	/** Its authentication keys stand in for assertion keys (see `standIns`). */
	standsIn: boolean;
	/** Its assertion keys. */
	keys: { id: string; jwk: Kms.PublicJwk }[];
}

/**
 * The verification method that signed a JWT Credo has found valid, as the DID document of its issuer has it (Veramo's
 * `signer`). The JWT only says where to look: the method is returned when its key verifies the signature. Undefined when
 * none does, and when the document cannot be read, since the JWT is valid whether or not its signer can be shown.
 */
export async function findSigner(
	context: AgentContext,
	{ header, payload, serializedJwt }: Jwt,
	purpose: 'assertionMethod' | 'authentication'
): Promise<JsonObject | undefined> {
	const { iss } = payload;
	if (!iss) return undefined;
	try {
		const document = await context.resolve(DidsApi).resolveDidDocument(iss);
		// A `kid` that is not a DID URL names no key, and Credo does not read it either
		const named = typeof header.kid === 'string' && /^(#|did:)/.test(header.kid) ? header.kid : undefined;
		const methods = named ? [document.dereferenceKey(named, [purpose])] : keysFor(document, purpose, header.alg);
		for (const method of methods.slice(0, MAX_ISSUER_KEYS_TRIED)) {
			if (await hasSigned(context, method, serializedJwt)) return JsonTransformer.toJSON(method) as JsonObject;
		}
	} catch {
		// Left out of the answer
	}
	return undefined;
}

/** The DID's own keys for a purpose that can make signatures of this algorithm, in document order. */
const keysFor = (document: DidDocument, purpose: 'assertionMethod' | 'authentication', alg: string) =>
	document
		.findVerificationMethodsByPurpose([purpose])
		.filter(({ controller }) => controller === document.id)
		.filter((method) => publicJwkOf(method)?.supportedSignatureAlgorithms.some((supported) => supported === alg));

/** Whether the method's key verifies the signature of the JWT. */
async function hasSigned(context: AgentContext, method: VerificationMethod, jws: string): Promise<boolean> {
	const jwk = publicJwkOf(method);
	if (!jwk) return false;
	const { isValid } = await context
		.resolve(JwsService)
		.verifyJws(context, { jws, jwsSigner: { method: 'did', didUrl: method.id, jwk } });
	return isValid;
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
