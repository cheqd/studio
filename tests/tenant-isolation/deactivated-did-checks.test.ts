import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { startHarness, veramoCalls, type Harness } from './harness/app.js';

/**
 * Routes that refuse a deactivated DID: DID update, resource create and credential verify (issuer check). The
 * resolver stub behaves like the cheqd resolver: `didDocumentMetadata` (and so `deactivated`) only comes back when the
 * full resolution result is asked for. Before the fix none of these asked, so a deactivated DID was never refused.
 */
let h: Harness;

const FULL = 'application/ld+json;profile=https://w3id.org/did-resolution';

function resolverWith(deactivated: boolean) {
	return (_agent: unknown, did: string, options?: { accept?: string }) => ({
		didDocument: {
			'@context': ['https://www.w3.org/ns/did/v1'],
			id: did,
			controller: [did],
			verificationMethod: [],
		},
		didDocumentMetadata: options?.accept === FULL ? { deactivated } : {},
		didResolutionMetadata: {},
	});
}

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A JWT credential issued by `did`; the signature is never checked on the refusal path. */
function jwtCredentialFrom(did: string) {
	const payload = {
		iss: did,
		sub: 'did:cheqd:testnet:00000000-0000-4000-8000-000000000099',
		nbf: 1_700_000_000,
		vc: {
			'@context': ['https://www.w3.org/2018/credentials/v1'],
			type: ['VerifiableCredential'],
			credentialSubject: { name: 'Test' },
		},
	};
	return `${b64url({ alg: 'EdDSA', typ: 'JWT' })}.${b64url(payload)}.c2ln`;
}

beforeAll(async () => {
	h = await startHarness();
}, 120_000);
afterAll(async () => h && h.close());
beforeEach(() => h.resetRecorders());

describe('POST /did/update on a deactivated DID', () => {
	const update = () =>
		h.request('POST', '/did/update', {
			as: h.tenantA,
			body: {
				did: h.tenantA.did,
				service: [
					{ id: `${h.tenantA.did}#svc-1`, type: 'LinkedDomains', serviceEndpoint: ['https://example.com'] },
				],
			},
		});

	it('is refused with the existing 400, and nothing is written', async () => {
		h.stubVeramo('resolveDid', resolverWith(true));
		const r = await update();
		expect(r.status).toBe(400);
		expect(r.body.error).toBe(`${h.tenantA.did} is either Deactivated or Not found`);
		expect(veramoCalls.map((c) => c.method)).not.toContain('updateDid');
	});

	it('goes on for an active DID', async () => {
		h.stubVeramo('resolveDid', resolverWith(false));
		const r = await update();
		expect(r.body.error).not.toBe(`${h.tenantA.did} is either Deactivated or Not found`);
	});
});

describe('POST /resource/create/:did on a deactivated DID', () => {
	const create = () =>
		h.request('POST', `/resource/create/${encodeURIComponent(h.tenantA.did)}`, {
			as: h.tenantA,
			body: {
				data: Buffer.from(JSON.stringify({ hello: 'world' })).toString('base64'),
				encoding: 'base64',
				name: 'deactivated-check',
				type: 'TestResource',
			},
		});

	it('is refused with the existing 400, and nothing is written', async () => {
		h.stubVeramo('resolveDid', resolverWith(true));
		const r = await create();
		expect(r.status).toBe(400);
		expect(r.body.error).toBe(`${h.tenantA.did} is a either Deactivated or Not found`);
		expect(veramoCalls.map((c) => c.method)).not.toContain('createResource');
	});

	it('goes on for an active DID', async () => {
		h.stubVeramo('resolveDid', resolverWith(false));
		const r = await create();
		expect(r.body.error).not.toBe(`${h.tenantA.did} is a either Deactivated or Not found`);
	});
});

describe('POST /credential/verify for a credential whose issuer DID is deactivated', () => {
	const verify = (query?: Record<string, string>) =>
		h.request('POST', '/credential/verify', {
			as: h.tenantA,
			query,
			body: { credential: jwtCredentialFrom(h.tenantA.did) },
		});

	it('is refused with the existing 400', async () => {
		h.stubVeramo('resolveDid', resolverWith(true));
		const r = await verify();
		expect(r.status).toBe(400);
		expect(r.body.error).toBe('Credential issuer DID is deactivated');
	});

	it('is not refused for that reason when the issuer is active', async () => {
		h.stubVeramo('resolveDid', resolverWith(false));
		const r = await verify();
		expect(r.body.error).not.toBe('Credential issuer DID is deactivated');
	});
});

describe('POST /trust-registry/accreditation/issue (authorize) naming a deactivated DID', () => {
	const SUBJECT = 'did:cheqd:testnet:00000000-0000-4000-8000-000000000077';
	/** Like `resolverWith`, but only the DIDs in `deactivated` are deactivated. */
	const resolverDeactivating =
		(...deactivated: string[]) =>
		(_agent: unknown, did: string, options?: { accept?: string }) =>
			resolverWith(deactivated.includes(did))(_agent, did, options);
	const issue = () =>
		h.request('POST', '/trust-registry/accreditation/issue', {
			as: h.tenantA,
			query: { accreditationType: 'authorize' },
			body: {
				issuerDid: h.tenantA.did,
				subjectDid: SUBJECT,
				accreditationName: 'deactivated-check',
				schemas: [{ url: 'https://schema.org/Person', types: ['Person'] }],
				trustFramework: 'https://example.com/tf',
				trustFrameworkId: 'deactivated-check-tf',
			},
		});

	it('is refused with the existing 400 when the issuer is deactivated', async () => {
		h.stubVeramo('resolveDid', resolverDeactivating(h.tenantA.did));
		const r = await issue();
		expect(r.status).toBe(400);
		expect(r.body.error).toBe(`${h.tenantA.did} is deactivated`);
	});

	it('is refused with the existing 400 when the subject is deactivated', async () => {
		h.stubVeramo('resolveDid', resolverDeactivating(SUBJECT));
		const r = await issue();
		expect(r.status).toBe(400);
		expect(r.body.error).toBe(`${SUBJECT} is deactivated`);
	});

	it('is not refused for that reason when both are active', async () => {
		h.stubVeramo('resolveDid', resolverDeactivating());
		const r = await issue();
		expect(r.body.error ?? '').not.toMatch(/is deactivated$/);
	});
});
