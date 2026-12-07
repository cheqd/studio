import { describe, expect, it } from '@jest/globals';
import { credentialFromJwt } from '../../../src/helpers/credential-jwt.js';

// GET /credentials/issued/{id}?includeCredential=true returned no `credential` for a JWT credential issued on Credo;
// the JWT was only in providerMetadata.proof.jwt (U-73). The credential is rebuilt from it.
const jwt = (payload: object) =>
	[
		Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url'),
		Buffer.from(JSON.stringify(payload)).toString('base64url'),
		'c2ln',
	].join('.');

describe('credentialFromJwt', () => {
	it('gives the W3C form with the JWT as its proof', () => {
		const token = jwt({
			vc: {
				'@context': ['https://www.w3.org/2018/credentials/v1'],
				type: ['VerifiableCredential', 'Degree'],
				credentialSubject: { name: 'Ada' },
				credentialStatus: { id: 'https://example/list#1', type: 'StatusList2021Entry' },
			},
			iss: 'did:cheqd:testnet:issuer',
			sub: 'did:key:z6Mk-subject',
			nbf: 1764460800,
			exp: 1796083200,
			jti: 'urn:uuid:1',
		});
		expect(credentialFromJwt(token)).toEqual({
			'@context': ['https://www.w3.org/2018/credentials/v1'],
			type: ['VerifiableCredential', 'Degree'],
			id: 'urn:uuid:1',
			issuer: { id: 'did:cheqd:testnet:issuer' },
			issuanceDate: '2025-11-30T00:00:00.000Z',
			expirationDate: '2026-12-01T00:00:00.000Z',
			credentialSubject: { name: 'Ada', id: 'did:key:z6Mk-subject' },
			credentialStatus: { id: 'https://example/list#1', type: 'StatusList2021Entry' },
			proof: { type: 'JwtProof2020', jwt: token },
		});
	});

	it.each([
		['a JWT with no vc claim', jwt({ iss: 'did:x' })],
		['a string that is not a JWT', 'not-a-jwt'],
	])('returns null for %s', (_label, value) => {
		expect(credentialFromJwt(value)).toBeNull();
	});
});
