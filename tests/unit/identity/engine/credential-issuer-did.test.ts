import { describe, expect, it } from '@jest/globals';
import { credentialIssuerDid } from '../../../../src/services/identity/engine/artifact-refs.js';

const jwt = (payload: object) => ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'sig'].join('.');

describe('credentialIssuerDid (credential verify names its issuer for routing, U-87)', () => {
	it.each<[string, unknown, string | undefined]>([
		['an issuer object', { issuer: { id: 'did:cheqd:testnet:a' } }, 'did:cheqd:testnet:a'],
		['an issuer string', { issuer: 'did:cheqd:testnet:b' }, 'did:cheqd:testnet:b'],
		['a compact JWT (iss)', jwt({ iss: 'did:cheqd:testnet:c', vc: {} }), 'did:cheqd:testnet:c'],
		['a compact JWT (vc.issuer)', jwt({ vc: { issuer: { id: 'did:cheqd:testnet:d' } } }), 'did:cheqd:testnet:d'],
		['an issuer that is not a DID', { issuer: 'https://example.com' }, undefined],
		['no issuer', { credentialSubject: {} }, undefined],
		['a string that is not a JWT', 'not-a-jwt', undefined],
		['nothing', undefined, undefined],
	])('%s', (_name, credential, expected) => {
		expect(credentialIssuerDid(credential as never)).toBe(expected);
	});
});
