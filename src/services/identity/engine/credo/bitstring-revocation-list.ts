import { createHash, verify as cryptoVerify } from 'node:crypto';
import { canonicalize } from 'json-canonicalize';
import { concat } from 'uint8arrays';
import { base58btc } from 'multiformats/bases/base58';
import { ed25519AssertionKeyIds } from '../assertion-key.js';
import type { EngineDidDocument } from '../types.js';
import { encodeLegacyBitstring } from './status-list-codec.js';
import { findSigningMethod, publicKeyOf } from './token-status-list.js';

/**
 * A W3C Bitstring Status List v1.0 credential for revocation: one bit per entry, signed as a whole with a
 * `DataIntegrityProof` / `eddsa-jcs-2022`, and published as the DID-Linked Resource itself.
 *
 * It differs from Studio's other Bitstring lists on purpose. Those wrap the credential in an envelope with Studio's
 * own metadata and carry a JWT proof made before `encodedList` was attached, so a verifier outside Studio can neither
 * read the list at its URL nor check who set a bit. KYA-OS needs both, and the `id` must be the list's URL.
 */
export const BITSTRING_LIST_TYPE = 'BitstringStatusListCredential';
/**
 * How `statusRegistry` names these lists. Their ledger resource type is that of Studio's enveloped lists, so the name
 * tells the two apart.
 */
export const SIGNED_BITSTRING_REGISTRY_TYPE = 'SignedBitstringStatusList';
/** The specification's minimum, for herd privacy. */
export const BITSTRING_LIST_MIN_ENTRIES = 131072;

export interface UnsignedRevocationList {
	'@context': string[];
	id: string;
	type: string[];
	issuer: string;
	validFrom: string;
	credentialSubject: { id: string; type: 'BitstringStatusList'; statusPurpose: 'revocation'; encodedList: string };
}

export interface SignedRevocationList extends UnsignedRevocationList {
	proof: Record<string, string>;
}

export function revocationListUri(resolverUrl: string, did: string, name: string): string {
	return `${resolverUrl}${did}?resourceName=${encodeURIComponent(name)}&resourceType=${BITSTRING_LIST_TYPE}`;
}

export function buildRevocationList(uri: string, issuer: string, bits: Uint8Array, now: Date): UnsignedRevocationList {
	return {
		'@context': ['https://www.w3.org/ns/credentials/v2'],
		id: uri,
		type: ['VerifiableCredential', BITSTRING_LIST_TYPE],
		issuer,
		validFrom: now.toISOString(),
		credentialSubject: {
			id: `${uri}#list`,
			type: 'BitstringStatusList',
			statusPurpose: 'revocation',
			// `u` is the multibase prefix for base64url, which the specification requires
			encodedList: `u${encodeLegacyBitstring(bits)}`,
		},
	};
}

/** A list written by this module, as opposed to Studio's enveloped lists or anything else in the resource. */
export function isSignedRevocationList(value: unknown): value is SignedRevocationList {
	const list = value as Partial<SignedRevocationList> | null;
	return (
		typeof list === 'object' &&
		list !== null &&
		Array.isArray(list.type) &&
		list.type.includes(BITSTRING_LIST_TYPE) &&
		list.credentialSubject?.type === 'BitstringStatusList' &&
		list.credentialSubject.statusPurpose === 'revocation' &&
		typeof list.credentialSubject.encodedList === 'string' &&
		list.proof?.cryptosuite === 'eddsa-jcs-2022'
	);
}

const sha256 = (text: string) => new Uint8Array(createHash('sha256').update(text, 'utf8').digest());

const signedBytes = (list: UnsignedRevocationList, proof: Record<string, string>) =>
	concat([sha256(canonicalize({ ...proof, '@context': list['@context'] })), sha256(canonicalize(list))]);

/** Whether the list's proof holds under an Ed25519 key its issuer's DID document lists for assertions today. */
export function isSignedByCurrentKey(list: SignedRevocationList, document: EngineDidDocument): boolean {
	try {
		const { proof, ...unsigned } = list;
		const { proofValue, ...options } = proof;
		const kid = options.verificationMethod;
		if (list.issuer !== document.id || !ed25519AssertionKeyIds(document).includes(kid)) return false;
		const method = findSigningMethod(document as never, document.id, kid);
		const key = method ? publicKeyOf(method) : null;
		return !!key && cryptoVerify(null, signedBytes(unsigned, options), key, base58btc.decode(proofValue));
	} catch {
		return false;
	}
}

/** W3C Data Integrity `eddsa-jcs-2022`: Ed25519 over SHA-256(JCS(proof options)) then SHA-256(JCS(document)). */
export async function signRevocationList(
	list: UnsignedRevocationList,
	verificationMethod: string,
	now: Date,
	sign: (data: Uint8Array) => Promise<Uint8Array>
): Promise<SignedRevocationList> {
	const proof = {
		type: 'DataIntegrityProof',
		cryptosuite: 'eddsa-jcs-2022',
		created: now.toISOString(),
		verificationMethod,
		proofPurpose: 'assertionMethod',
	};
	const signature = await sign(signedBytes(list, proof));
	return { ...list, proof: { ...proof, proofValue: base58btc.encode(signature) } };
}
