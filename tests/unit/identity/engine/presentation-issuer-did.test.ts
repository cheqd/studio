import { describe, expect, it } from '@jest/globals';
import { presentationIssuerDid } from '../../../../src/services/identity/engine/artifact-refs.js';

const jwt = (payload: object) => ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'sig'].join('.');
const plain = jwt({ iss: 'did:cheqd:testnet:plain', vc: { credentialSubject: {} } });
const withStatus = jwt({
	iss: 'did:cheqd:testnet:status',
	vc: { credentialStatus: { type: 'BitstringStatusListEntry', statusListIndex: '1' } },
});

describe('presentationIssuerDid (presentation verify is routed by the issuer of its credentials)', () => {
	it.each<[string, unknown, string | undefined]>([
		['a presentation object with JWT credentials', { verifiableCredential: [plain] }, 'did:cheqd:testnet:plain'],
		[
			'a compact JWT presentation',
			jwt({ iss: 'did:cheqd:testnet:holder', vp: { verifiableCredential: [plain] } }),
			'did:cheqd:testnet:plain',
		],
		[
			'the first credential with a status entry',
			{ verifiableCredential: [plain, withStatus] },
			'did:cheqd:testnet:status',
		],
		[
			'a credential object',
			{ verifiableCredential: [{ issuer: { id: 'did:cheqd:testnet:obj' } }] },
			'did:cheqd:testnet:obj',
		],
		['a single credential, not a list', { verifiableCredential: plain }, 'did:cheqd:testnet:plain'],
		['no credentials', { holder: 'did:cheqd:testnet:holder' }, undefined],
		['a string that is not a JWT', 'not-a-jwt', undefined],
		['nothing', undefined, undefined],
	])('%s', (_name, presentation, expected) => {
		expect(presentationIssuerDid(presentation as never)).toBe(expected);
	});
});
