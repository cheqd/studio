import type { VerifiableCredential } from '@veramo/core';
import { jwtDecode } from 'jwt-decode';
import { JWT_PROOF_TYPE } from '../types/constants.js';

interface JwtCredentialPayload {
	vc?: Record<string, unknown>;
	iss?: string;
	sub?: string;
	nbf?: number;
	exp?: number;
	jti?: string;
}

/**
 * The W3C form of a compact VC-JWT, as the Veramo engine returns a JWT credential: the `vc` claim with `issuer`,
 * `issuanceDate`, `expirationDate`, `id` and the subject id taken from the registered claims, and the JWT itself as
 * a `JwtProof2020` proof. Null when the string is not a VC-JWT.
 */
export function credentialFromJwt(jwt: string): VerifiableCredential | null {
	let decoded: JwtCredentialPayload;
	try {
		decoded = jwtDecode<JwtCredentialPayload>(jwt);
	} catch {
		return null;
	}
	if (!decoded?.vc || typeof decoded.vc !== 'object') return null;
	const credential: Record<string, unknown> = { ...decoded.vc };
	if (decoded.iss) credential.issuer = { id: decoded.iss };
	if (typeof decoded.nbf === 'number') credential.issuanceDate = new Date(decoded.nbf * 1000).toISOString();
	if (typeof decoded.exp === 'number') credential.expirationDate = new Date(decoded.exp * 1000).toISOString();
	if (decoded.jti && !credential.id) credential.id = decoded.jti;
	if (decoded.sub) {
		const subject = credential.credentialSubject;
		credential.credentialSubject =
			subject && typeof subject === 'object' && !Array.isArray(subject)
				? { ...(subject as Record<string, unknown>), id: decoded.sub }
				: { id: decoded.sub };
	}
	credential.proof = { type: JWT_PROOF_TYPE, jwt };
	return credential as unknown as VerifiableCredential;
}
