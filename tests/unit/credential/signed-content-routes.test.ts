import { beforeEach, describe, expect, it, jest } from '@jest/globals';

/**
 * Every route that takes a credential or presentation as JSON with a JWT compares the two first: when they differ it
 * answers 400 and neither resolves the issuer nor calls an engine.
 */

const ISSUER = 'did:cheqd:testnet:5f3b3b2e-0000-4000-8000-000000000001';
const HOLDER = 'did:cheqd:testnet:0f0e0d0c-0000-4000-8000-000000000002';
const OTHER = 'did:cheqd:testnet:0f0e0d0c-0000-4000-8000-000000000003';

const calls: string[] = [];
let resolved: any;
const engine = new Proxy(
	{},
	{
		get: (_target, method: string) =>
			method === 'then'
				? undefined
				: async () => {
						calls.push(method);
						return method === 'resolve'
							? { json: async () => resolved }
							: { verified: true, updated: true };
					},
	}
);
jest.unstable_mockModule('../../../src/services/identity/index.js', () => ({
	IdentityServiceStrategySetup: class {
		agent = engine;
		routed = async () => engine;
	},
}));
jest.unstable_mockModule('../../../src/services/track/tracker.js', () => ({ eventTracker: { emit: () => true } }));

jest.unstable_mockModule('../../../src/database/connection/connection.js', () => ({
	// `query` finds which engine holds a status list, which is asked only where ENABLE_EXTERNAL_DB is true
	Connection: {
		instance: { dbConnection: { getRepository: () => ({ find: async () => [] }), query: async () => [] } },
	},
}));

const { CredentialController } = await import('../../../src/controllers/api/credential.js');
const { PresentationController } = await import('../../../src/controllers/api/presentation.js');
const { AccreditationService } = await import('../../../src/services/api/accreditation.js');

const sign = (claims: object) =>
	[{ alg: 'EdDSA', typ: 'JWT' }, claims, 'signature']
		.map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
		.join('.');
const body = {
	'@context': ['https://www.w3.org/2018/credentials/v1'],
	type: ['VerifiableCredential'],
	issuer: { id: ISSUER },
	issuanceDate: '2026-01-02T03:04:05.000Z',
	credentialSubject: { id: HOLDER, name: 'Ada' },
	credentialStatus: {
		id: `https://resolver.cheqd.net/1.0/identifiers/${ISSUER}?resourceName=list&resourceType=BitstringStatusListCredential#7`,
		type: 'BitstringStatusListEntry',
		statusPurpose: 'message',
		statusListIndex: '7',
	},
};
const credential = { ...body, proof: { type: 'JwtProof2020', jwt: sign({ iss: ISSUER, nbf: 1767323045, vc: body }) } };
const vp = { '@context': body['@context'], type: ['VerifiablePresentation'] };
const presentation = {
	...vp,
	holder: HOLDER,
	verifiableCredential: [credential],
	proof: {
		type: 'JwtProof2020',
		jwt: sign({ iss: HOLDER, nbf: 1767323045, vp: { ...vp, verifiableCredential: [credential.proof.jwt] } }),
	},
};

const ALTERED = [
	{ ...credential, issuer: { id: OTHER } },
	{ ...credential, credentialSubject: { id: OTHER, name: 'Ada' } },
	{ ...credential, credentialStatus: { ...body.credentialStatus, statusListIndex: '8' } },
	{ ...credential, credentialStatus: undefined },
];

async function send(handler: (request: any, response: any) => Promise<unknown>, requestBody: object, query = {}) {
	const response: any = { locals: { customer: { customerId: 'c-1' }, user: {} } };
	response.status = (code: number) => Object.assign(response, { statusCode: code });
	response.json = (answer: unknown) => Object.assign(response, { body: answer });
	await handler({ body: requestBody, query }, response);
	return response as { statusCode: number; body: any };
}

const credentials = new CredentialController();
const presentations = new PresentationController();

beforeEach(() => {
	calls.length = 0;
});

describe('POST /credential/verify', () => {
	it.each(ALTERED)('refuses other JSON as a failed verification (%#)', async (altered) => {
		const response = await send(credentials.verify, { credential: altered }, { verifyStatus: true });
		expect(response.statusCode).toBe(400);
		expect(response.body).toEqual({
			verified: false,
			error: expect.stringMatching(/^verify: .*invalid_credential/),
		});
		expect(calls).toEqual([]);
	});

	it('verifies a credential as it was issued', async () => {
		expect(await send(credentials.verify, { credential })).toMatchObject({
			statusCode: 200,
			body: { verified: true },
		});
		expect(calls).toEqual(['resolveDid', 'verifyCredential']);
	});
});

describe.each(['revoke', 'suspend', 'reinstate'] as const)('POST /credential/%s', (action) => {
	it.each(ALTERED)('refuses other JSON before it reads the status list (%#)', async (altered) => {
		const response = await send(credentials[action], { credential: altered });
		expect(response).toMatchObject({ statusCode: 400, body: { error: expect.stringContaining('does not match') } });
		expect(calls).toEqual([]);
	});

	it('changes the status of a credential as it was issued', async () => {
		expect((await send(credentials[action], { credential })).statusCode).toBe(200);
		expect(calls).toContain(`${action}Credentials`);
	});
});

describe('POST /presentation/verify', () => {
	it.each([
		{ ...presentation, holder: OTHER },
		{ ...presentation, verifiableCredential: [] },
		...ALTERED.map((altered) => ({ ...presentation, verifiableCredential: [altered] })),
	])('refuses other JSON as a failed verification (%#)', async (altered) => {
		const response = await send(
			presentations.verifyPresentation,
			{ presentation: altered },
			{ verifyStatus: true }
		);
		expect(response.statusCode).toBe(400);
		expect(response.body).toEqual({ verified: false, error: expect.stringMatching(/^verify: .*does not match/) });
		expect(calls).toEqual([]);
	});

	it('verifies a presentation as it was made', async () => {
		expect((await send(presentations.verifyPresentation, { presentation })).statusCode).toBe(200);
		expect(calls).toEqual(['resolveDid', 'verifyPresentation']);
	});
});

it('POST /presentation/verify resolves each issuer once to see whether it is deactivated', async () => {
	const verifiableCredential = [credential, credential, credential];
	const claims = { ...vp, verifiableCredential: verifiableCredential.map(({ proof }) => proof.jwt) };
	const copies = {
		...presentation,
		verifiableCredential,
		proof: { type: 'JwtProof2020', jwt: sign({ iss: HOLDER, nbf: 1767323045, vp: claims }) },
	};
	expect((await send(presentations.verifyPresentation, { presentation: copies })).statusCode).toBe(200);
	expect(calls).toEqual(['resolveDid', 'verifyPresentation']);
});

describe('POST /presentation/create', () => {
	it.each(ALTERED)('refuses a credential with other JSON (%#)', async (altered) => {
		const request = { credentials: [credential, altered], holderDid: HOLDER };
		expect((await send(presentations.createPresentation, request)).statusCode).toBe(400);
		expect(calls).toEqual([]);
	});

	it('presents a credential as it was issued', async () => {
		const request = { credentials: [credential, credential.proof.jwt], holderDid: HOLDER };
		expect((await send(presentations.createPresentation, request)).statusCode).toBe(200);
	});
});

describe.each(['revoke', 'suspend', 'reinstate'] as const)('%s of a published accreditation', (action) => {
	const update = (published: object) => {
		resolved = published;
		const service = AccreditationService.instance;
		return service[`${action}_accreditation`](`${ISSUER}/resources/1`, true, '', { customerId: 'c-1' } as never);
	};

	it.each(ALTERED)('refuses other JSON (%#)', async (altered) => {
		expect(await update(altered)).toMatchObject({ success: false, status: 400 });
		expect(calls).toEqual(['resolve']);
	});

	it('changes the status of one as it was issued', async () => {
		expect(await update(credential)).toMatchObject({ success: true, status: 200 });
		expect(calls).toContain(`${action}Credentials`);
	});
});
