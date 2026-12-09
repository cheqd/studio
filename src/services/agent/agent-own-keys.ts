import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { concat, fromString, toString } from 'uint8arrays';
import { base58btc } from 'multiformats/bases/base58';
import { AgentServiceError, badRequest } from './agent-errors.js';
import type { PublicJwk } from './agent-keys.js';

/**
 * Keys an agent holds itself. Studio only ever sees the public key, which the agent registers by signing a challenge
 * Studio issued. Ed25519 for KYA-OS, which binds a delegation to its holder for an Ed25519 did:key only; P-256 for AP2
 * mandates, whose examples use it for `cnf`.
 */
export type OwnKeyType = 'Ed25519' | 'P-256';
export const OWN_KEY_TYPES: readonly OwnKeyType[] = ['Ed25519', 'P-256'];
/** `register` when the agent has no key of this type, `replace` when it has one. */
export type OwnKeyPurpose = 'register' | 'replace';
export const OWN_KEY_PURPOSES: readonly OwnKeyPurpose[] = ['register', 'replace'];

/** The JWS `typ` of a key proof: used for nothing else, so no other signature by the key can be passed off as one. */
export const KEY_PROOF_TYPE = 'studio-agent-key-proof+jwt';
export const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;

const ALG: Record<OwnKeyType, 'EdDSA' | 'ES256'> = { Ed25519: 'EdDSA', 'P-256': 'ES256' };
/** Members of a JWK that only a private key has, across key types. */
const PRIVATE_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'];

/** What the agent signs. Every field must equal the challenge Studio issued. */
export interface KeyProofClaims {
	/** Studio's address, so a proof made for another service cannot be used here. */
	aud: string;
	/** The account. */
	acct: string;
	/** The agent, by Studio's id. */
	sub: string;
	purpose: OwnKeyPurpose;
	/** The challenge's id: single use. */
	nonce: string;
	iat: number;
}

export interface VerifiedKeyProof {
	type: OwnKeyType;
	jwk: PublicJwk;
	thumbprint: string;
	/** The key's did:key. An Ed25519 one is the subject KYA-OS binds to whoever presents a delegation. */
	didKey: string;
	claims: KeyProofClaims;
}

export const keyProofRefused = (message: string) =>
	new AgentServiceError(400, 'key_proof_invalid', `The key proof was refused: ${message}. Nothing was registered`);

const b64urlJson = (part: string): Record<string, unknown> => {
	const value = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
	if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('not an object');
	return value;
};

/** RFC 7638 thumbprint (SHA-256, base64url) of the required public members, which identifies the key. */
export function jwkThumbprint(jwk: PublicJwk): string {
	const members =
		jwk.kty === 'OKP'
			? { crv: jwk.crv, kty: jwk.kty, x: jwk.x }
			: { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y };
	return createHash('sha256').update(JSON.stringify(members)).digest('base64url');
}

/** The did:key of an Ed25519 public key (multicodec 0xed01, base58btc), as KYA-OS reads it. */
export function ed25519DidKey(jwk: PublicJwk): string {
	const raw = fromString(String(jwk.x), 'base64url');
	return `did:key:${base58btc.encode(concat([Uint8Array.of(0xed, 0x01), raw]))}`;
}

/** The did:key of a P-256 public key (multicodec 0x1200, compressed point). */
export function p256DidKey(jwk: PublicJwk): string {
	const x = fromString(String(jwk.x), 'base64url');
	const y = fromString(String(jwk.y), 'base64url');
	const prefix = ((y[31] as number) & 1) === 1 ? 0x03 : 0x02;
	return `did:key:${base58btc.encode(concat([Uint8Array.of(0x80, 0x24, prefix), x]))}`;
}

/** The public key in a proof's header, only if it is a public key of a type Studio binds, and nothing more. */
function publicKeyOf(header: Record<string, unknown>): { type: OwnKeyType; jwk: PublicJwk } {
	const jwk = header.jwk as Record<string, unknown> | undefined;
	if (!jwk || typeof jwk !== 'object' || Array.isArray(jwk)) throw keyProofRefused('the header has no `jwk`');
	if (PRIVATE_MEMBERS.some((member) => member in jwk))
		throw badRequest('Send the public key only. Studio never accepts an agent’s private key');
	let type: OwnKeyType;
	let publicJwk: PublicJwk;
	if (jwk.kty === 'OKP' && jwk.crv === 'Ed25519' && typeof jwk.x === 'string') {
		type = 'Ed25519';
		publicJwk = { kty: 'OKP', crv: 'Ed25519', x: jwk.x };
	} else if (jwk.kty === 'EC' && jwk.crv === 'P-256' && typeof jwk.x === 'string' && typeof jwk.y === 'string') {
		type = 'P-256';
		publicJwk = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
	} else {
		throw badRequest('The key must be Ed25519 (for KYA-OS) or P-256 (for AP2 mandates)');
	}
	try {
		createPublicKey({ key: publicJwk as never, format: 'jwk' });
	} catch {
		throw keyProofRefused('the public key is not a valid point');
	}
	if (type === 'Ed25519' && fromString(String(publicJwk.x), 'base64url').length !== 32)
		throw keyProofRefused('the public key is not a valid point');
	return { type, jwk: publicJwk };
}

/**
 * Checks a key proof's form and signature. Whether its claims match an unused challenge is for the caller, which holds
 * the challenges. Refuses a private key, a key type Studio does not bind and any other `typ` or `alg`.
 */
export function verifyKeyProof(proof: unknown): VerifiedKeyProof {
	if (typeof proof !== 'string') throw badRequest('proof must be a compact JWS (a string)');
	const parts = proof.split('.');
	if (parts.length !== 3 || parts.some((part) => !/^[\w-]+$/.test(part)))
		throw keyProofRefused('it is not a compact JWS');
	let header: Record<string, unknown>;
	let payload: Record<string, unknown>;
	try {
		header = b64urlJson(parts[0] as string);
		payload = b64urlJson(parts[1] as string);
	} catch {
		throw keyProofRefused('it is not a compact JWS');
	}
	if (header.typ !== KEY_PROOF_TYPE) throw keyProofRefused(`its \`typ\` must be ${KEY_PROOF_TYPE}`);
	const { type, jwk } = publicKeyOf(header);
	if (header.alg !== ALG[type]) throw keyProofRefused(`a ${type} key signs with ${ALG[type]}`);
	if (Object.keys(header).some((name) => !['alg', 'typ', 'jwk'].includes(name)))
		throw keyProofRefused('the header may hold `alg`, `typ` and `jwk` only');

	const key = createPublicKey({ key: jwk as never, format: 'jwk' });
	const data = fromString(`${parts[0]}.${parts[1]}`);
	const signature = fromString(parts[2] as string, 'base64url');
	const valid =
		type === 'Ed25519'
			? cryptoVerify(null, data, key, signature)
			: signature.length === 64 && cryptoVerify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, signature);
	if (!valid) throw keyProofRefused('the signature does not verify with the key in its header');

	const { aud, acct, sub, purpose, nonce, iat } = payload;
	if (
		typeof aud !== 'string' ||
		typeof acct !== 'string' ||
		typeof sub !== 'string' ||
		typeof nonce !== 'string' ||
		!OWN_KEY_PURPOSES.includes(purpose as OwnKeyPurpose) ||
		typeof iat !== 'number' ||
		!Number.isInteger(iat)
	)
		throw keyProofRefused(
			'it needs `aud`, `acct`, `sub`, `purpose`, `nonce` and `iat`, as the challenge gives them'
		);
	return {
		type,
		jwk,
		thumbprint: jwkThumbprint(jwk),
		didKey: type === 'Ed25519' ? ed25519DidKey(jwk) : p256DidKey(jwk),
		claims: { aud, acct, sub, purpose: purpose as OwnKeyPurpose, nonce, iat },
	};
}

/** The compact JWS an agent makes for a challenge: for the agent's own tooling, and for tests. */
export async function signKeyProof(
	jwk: PublicJwk,
	claims: KeyProofClaims,
	sign: (data: Uint8Array) => Promise<Uint8Array>
): Promise<string> {
	const type: OwnKeyType = jwk.kty === 'OKP' ? 'Ed25519' : 'P-256';
	const encode = (value: unknown) => toString(fromString(JSON.stringify(value)), 'base64url');
	const input = `${encode({ alg: ALG[type], typ: KEY_PROOF_TYPE, jwk })}.${encode(claims)}`;
	return `${input}.${toString(await sign(fromString(input)), 'base64url')}`;
}
