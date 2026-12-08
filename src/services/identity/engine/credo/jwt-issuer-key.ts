import {
	type AgentContext,
	DidsApi,
	getPublicJwkFromVerificationMethod,
	JwsService,
	type VerificationMethod,
	W3cJwtVerifiableCredential,
} from '@credo-ts/core';

/**
 * Finds the key of a JWT credential that Credo could not attribute to one. Veramo names no key (`kid`) in the JWTs it
 * signs, and Credo then accepts only an issuer with a single key that fits.
 *
 * This only tells Credo which key to look at. Credo then verifies the credential in full: the signature over the
 * original bytes, that the key is an assertion key the issuer controls, the issuer, and the dates.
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

/**
 * Names the signing key in the parsed header of a credential whose JWT names none. The keys tried are the issuer's own:
 * listed under `assertionMethod` in its current DID document, controlled by it, and of the type the JWT's `alg` needs.
 * Returns false, with the credential unchanged, when there is no such key or the JWT does name one.
 */
export async function nameIssuerKey(context: AgentContext, credential: W3cJwtVerifiableCredential): Promise<boolean> {
	const { header, payload, serializedJwt } = credential.jwt;
	const issuer = payload.iss;
	if (header.kid !== undefined || !issuer) return false;

	// Read afresh: a cached document may still list a key that has been replaced
	const { didDocument } = await context
		.resolve(DidsApi)
		.resolve(issuer, { useCache: false, useLocalCreatedDidRecord: false });
	if (didDocument?.id !== issuer) return false;

	const keys = didDocument
		.findVerificationMethodsByPurpose(['assertionMethod'])
		.filter(({ controller }) => controller === issuer)
		.map((method) => ({ method, jwk: publicJwkOf(method) }))
		.filter(({ jwk }) => jwk?.supportedSignatureAlgorithms.some((alg) => alg === header.alg));
	if (keys.length === 0 || keys.length > MAX_ISSUER_KEYS_TRIED) return false;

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
	return true;
}

/** The method's public key, or undefined for a key type Credo does not know. */
function publicJwkOf(method: VerificationMethod) {
	try {
		return getPublicJwkFromVerificationMethod(method);
	} catch {
		return undefined;
	}
}
