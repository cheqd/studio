/**
 * Every request the earlier engine sends for a URL or DID from a caller goes through `safeFetch`. These tests run the
 * real engine, packages and guard, with only DNS and the connection replaced, and read which connections were made.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import type { TransportRequest, TransportResponse } from '../../../../src/helpers/safe-fetch.js';

const DID = 'did:cheqd:testnet:11111111-1111-4111-8111-111111111111';
const PRIVATE_HOP = 'https://internal.example/secret';
const PRIVATE_RESOLVER = 'http://resolver.local:8080/1.0/identifiers/';

const dns: Record<string, string> = {
	'resolver.cheqd.net': '93.184.216.34',
	'lists.example': '93.184.216.35',
	'internal.example': '10.0.0.5',
	'resolver.local': '192.168.1.10',
};
let answers: Record<string, { status?: number; location?: string; json?: unknown }> = {};
let connections: string[] = [];

const actual = await import('../../../../src/helpers/safe-fetch.js');
jest.unstable_mockModule('../../../../src/helpers/safe-fetch.js', () => ({
	...actual,
	safeFetch: actual.createSafeFetch({
		resolve: async (hostname) => {
			if (!dns[hostname]) throw new Error('ENOTFOUND');
			return [{ address: dns[hostname], family: 4 }];
		},
		transport: async ({ url }: TransportRequest): Promise<TransportResponse> => {
			connections.push(url.toString());
			const answer = answers[url.toString()] ?? answers['*'];
			if (!answer) throw new Error('no route');
			return {
				status: answer.status ?? (answer.location ? 302 : 200),
				headers: {
					'content-type': 'application/json',
					...(answer.location ? { location: answer.location } : {}),
				},
				body: (async function* () {
					yield new TextEncoder().encode(JSON.stringify(answer.json ?? {}));
				})(),
				destroy: () => undefined,
			};
		},
	}),
}));

const { Veramo, getVeridaDocument } = await import('../../../../src/services/identity/providers/studio/agent.js');
const { Cheqd } = await import('@cheqd/did-provider-cheqd');

type AnyAgent = any;
let agent: AnyAgent;
const savedResolver = process.env.RESOLVER_URL;
let globalFetch: ReturnType<typeof jest.spyOn>;

const newAgent = (): AnyAgent =>
	Veramo.instance.createVeramoAgent({
		cheqdProviders: [{ network: 'testnet' }] as never,
		dbConnection: Promise.resolve({}) as never,
		enableResolver: true,
		enableCredential: true,
	});

beforeAll(() => {
	process.env.RESOLVER_URL = 'https://resolver.cheqd.net/1.0/identifiers/';
	agent = newAgent();
});
beforeEach(() => {
	process.env.RESOLVER_URL = 'https://resolver.cheqd.net/1.0/identifiers/';
	answers = {};
	connections = [];
	globalFetch = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unguarded request') as never);
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
	expect(globalFetch).not.toHaveBeenCalled();
	jest.restoreAllMocks();
	if (savedResolver === undefined) Reflect.deleteProperty(process.env, 'RESOLVER_URL');
	else process.env.RESOLVER_URL = savedResolver;
});

const entry = (listUrl: string, type: string, statusPurpose: string) =>
	({ credentialStatus: { id: `${listUrl}#1`, type, statusPurpose, statusListIndex: '1' } }) as never;

/** A credential whose proof is never reached unless its context loads. */
const credentialWithContext = (url: string) => ({
	'@context': [
		'https://www.w3.org/2018/credentials/v1',
		'https://w3id.org/security/suites/ed25519-2020/v1', // without it no proof suite matches and nothing is loaded
		url,
	],
	type: ['VerifiableCredential'],
	issuer: DID,
	issuanceDate: '2026-01-01T00:00:00Z',
	credentialSubject: { id: 'did:example:subject' },
	proof: {
		type: 'Ed25519Signature2020',
		created: '2026-01-01T00:00:00Z',
		proofPurpose: 'assertionMethod',
		verificationMethod: `${DID}#key-1`,
		proofValue: 'z3sample',
	},
});

// Each route with a URL that the caller chooses
const callerUrlRoutes: [string, (url: string) => Promise<unknown>][] = [
	['StatusList2021 read', (url) => Cheqd.fetchStatusList2021(entry(url, 'StatusList2021Entry', 'revocation'))],
	[
		'StatusList2021 metadata',
		(url) => Cheqd.fetchStatusListMetadata(entry(url, 'StatusList2021Entry', 'revocation')),
	],
	['Bitstring read', (url) => Cheqd.fetchBitstringStatusList(entry(url, 'BitstringStatusListEntry', 'message'))],
	[
		'Bitstring status check',
		(url) =>
			Veramo.instance.checkBitstringStatusList(agent, DID, {
				id: `${url}#1`,
				type: 'BitstringStatusListEntry',
				statusPurpose: 'message',
				statusListIndex: '1',
				statusListCredential: url,
			} as never),
	],
	[
		'remote JSON-LD context',
		async (url) => {
			const result = await agent.verifyCredential({
				credential: credentialWithContext(url),
				fetchRemoteContexts: true,
			});
			if (!result.verified) throw new Error('not verified');
		},
	],
	[
		'remote JSON-LD context of a presentation',
		async (url) => {
			const { issuer, issuanceDate, credentialSubject, proof, ...rest } = credentialWithContext(url);
			const result = await agent.verifyPresentation({
				presentation: {
					...rest,
					type: ['VerifiablePresentation'],
					holder: issuer,
					proof: { ...proof, proofPurpose: 'authentication', challenge: 'c' },
				},
				challenge: 'c',
				fetchRemoteContexts: true,
			});
			if (!result.verified) throw new Error('not verified');
		},
	],
	['did:vda document endpoint', (url) => getVeridaDocument(url)],
];

describe.each(callerUrlRoutes)('%s', (_name, call) => {
	it('reaches a public https host', async () => {
		answers['*'] = { json: {} };
		await call('https://lists.example/item').catch(() => undefined);
		expect(connections[0]).toMatch(/^https:\/\/lists\.example\/item/);
	});

	it('does not follow a redirect to a private address', async () => {
		answers['*'] = { location: PRIVATE_HOP };
		await expect(call('https://lists.example/item')).rejects.toThrow();
		// A context is asked for once per proof suite
		expect(connections.length).toBeGreaterThan(0);
		for (const url of connections) expect(url).toMatch(/^https:\/\/lists\.example\/item/);
	});

	it.each([
		['plain http', 'http://lists.example/item'],
		['a private name', PRIVATE_HOP],
		['a loopback address', 'https://127.0.0.1/item'],
		['a metadata address', 'https://169.254.169.254/item'],
	])('does not connect to %s', async (_kind, url) => {
		answers['*'] = { json: {} };
		await expect(call(url)).rejects.toThrow();
		expect(connections).toEqual([]);
	});
});

// Each route where the caller chooses the DID or DID URL, and the host is the configured resolver
const resolverRoutes: [string, () => Promise<unknown>][] = [
	['DID resolution', () => Veramo.instance.resolveDid(newAgent(), DID)],
	['DID URL dereferencing', () => Veramo.instance.resolve(`${DID}/resources/1`)],
	['status list search', () => Veramo.instance.searchStatusList(DID, 'list', 'BitstringStatusList')],
];

describe.each(resolverRoutes)('%s', (_name, call) => {
	it('works with the public resolver', async () => {
		answers['*'] = { json: { id: DID } };
		await call();
		expect(connections[0]).toMatch(/^https:\/\/resolver\.cheqd\.net\/1\.0\/identifiers\//);
	});

	it('works with a resolver configured as plain http on a private host', async () => {
		process.env.RESOLVER_URL = PRIVATE_RESOLVER;
		answers['*'] = { json: { id: DID } };
		await call();
		expect(connections[0]).toMatch(/^http:\/\/resolver\.local:8080\/1\.0\/identifiers\//);
	});

	it.each([['https://resolver.cheqd.net/1.0/identifiers/'], [PRIVATE_RESOLVER]])(
		'does not follow a redirect from %s to another private host',
		async (resolver) => {
			process.env.RESOLVER_URL = resolver;
			answers['*'] = { location: PRIVATE_HOP };
			const result = await call().catch((error) => ({ error }));
			expect(result).toHaveProperty('error');
			expect(connections).toHaveLength(1);
		}
	);
});

it('keeps a DID URL inside the path of a private resolver', async () => {
	process.env.RESOLVER_URL = PRIVATE_RESOLVER;
	answers['*'] = { json: {} };
	for (const didUrl of ['../../admin', `${DID}/../../../../admin`, '%2e%2e/%2e%2e/admin', '..%2f..%2fadmin']) {
		await expect(Veramo.instance.resolve(didUrl)).rejects.toThrow('The remote resource could not be fetched');
	}
	expect(connections).toEqual([]);
});

it('passes on the status and body of a resolver error', async () => {
	answers['*'] = { status: 404, json: { didResolutionMetadata: { error: 'notFound' } } };
	const response = await Veramo.instance.resolve(DID);
	expect(response.status).toBe(404);
	expect(response.ok).toBe(false);
	expect(await response.json()).toEqual({ didResolutionMetadata: { error: 'notFound' } });

	expect(await Veramo.instance.searchStatusList(DID, 'list', 'BitstringStatusList')).toEqual({
		found: false,
		error: 'notFound',
	});
});

it('serves https://schema.org from the bundled contexts, with no request for a context', async () => {
	await agent.verifyCredential({
		credential: credentialWithContext('https://schema.org'),
		fetchRemoteContexts: true,
	});
	expect(connections.filter((url) => !url.startsWith('https://resolver.cheqd.net/'))).toEqual([]);
});

it('fetches no context unless fetchRemoteContexts is set', async () => {
	const result = await agent.verifyCredential({ credential: credentialWithContext('https://lists.example/context') });
	expect(result.verified).toBe(false);
	expect(connections).toEqual([]);
});

it('hands did:vda endpoints to the request function that Studio supplies', async () => {
	const { VdaDidResolver } = await import('@verida/vda-did-resolver');
	const get = jest.fn(async () => {
		throw new Error('refused');
	});
	const resolver = new VdaDidResolver({ get } as never) as unknown as {
		fetchDocuments(endpoints: string[]): Promise<unknown[]>;
	};
	expect(await resolver.fetchDocuments([PRIVATE_HOP])).toEqual([]);
	expect(get).toHaveBeenCalledWith(PRIVATE_HOP, expect.anything());
});

it.each([
	['src/services/identity/providers/studio/agent.ts'],
	['src/services/connectors/resource.ts'],
	['src/controllers/api/resource.ts'],
])('%s has no direct fetch', (file) => {
	expect(readFileSync(file, 'utf8')).not.toMatch(/(?<![\w.])fetch\(/);
});
