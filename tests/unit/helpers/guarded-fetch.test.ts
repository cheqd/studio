import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
	createGuardedFetch,
	guardedFetch,
	REMOTE_TIMEOUT_MS,
	RESOLVER_TIMEOUT_MS,
} from '../../../src/helpers/guarded-fetch.js';
import { createSafeFetch, isUnderBaseUrl, type SafeFetch } from '../../../src/helpers/safe-fetch.js';

const savedResolver = process.env.RESOLVER_URL;
afterEach(() => {
	if (savedResolver === undefined) Reflect.deleteProperty(process.env, 'RESOLVER_URL');
	else process.env.RESOLVER_URL = savedResolver;
});

describe('guardedFetch with a local resolver (real connections)', () => {
	let server: Server;
	let origin: string;
	const requests: string[] = [];

	beforeAll(async () => {
		server = createServer((request, response) => {
			requests.push(request.url ?? '');
			if (request.url?.endsWith('/moved')) {
				response.writeHead(302, { location: '/1.0/identifiers/did:cheqd:testnet:1' }).end();
			} else if (request.url?.endsWith('/out')) {
				response.writeHead(302, { location: '/admin' }).end();
			} else {
				response.writeHead(200, { 'content-type': 'application/did+json' });
				response.end(JSON.stringify({ accept: request.headers.accept }));
			}
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});
	afterAll(() => new Promise((resolve) => server.close(resolve)));

	it('reads from it when it is the configured resolver, and follows a redirect inside it', async () => {
		process.env.RESOLVER_URL = `${origin}/1.0/identifiers/`;
		const response = await guardedFetch(`${origin}/1.0/identifiers/moved`, { headers: { Accept: 'x/y' } });
		expect(response.status).toBe(200);
		expect(response.url).toBe(`${origin}/1.0/identifiers/did:cheqd:testnet:1`);
		expect(response.headers.get('Content-Type')).toBe('application/did+json');
		expect(await response.json()).toEqual({ accept: 'x/y' });
	});

	it('refuses the rest of that host, directly and by redirect', async () => {
		process.env.RESOLVER_URL = `${origin}/1.0/identifiers/`;
		await expect(guardedFetch(`${origin}/admin`)).rejects.toThrow('could not be fetched');
		await expect(guardedFetch(`${origin}/1.0/identifiers/out`)).rejects.toThrow('could not be fetched');
		expect(requests).not.toContain('/admin');
	});

	it('refuses it when it is not the configured resolver', async () => {
		process.env.RESOLVER_URL = 'https://resolver.cheqd.net/1.0/identifiers/';
		requests.length = 0;
		await expect(guardedFetch(`${origin}/1.0/identifiers/x`)).rejects.toThrow('could not be fetched');
		expect(requests).toEqual([]);
	});
});

describe('guardedFetch', () => {
	const answer = (status: number) =>
		jest.fn<SafeFetch>(async (url) => ({ status, headers: {}, body: new Uint8Array(), url }));

	it('gives a resolver longer than any other host', async () => {
		Reflect.deleteProperty(process.env, 'RESOLVER_URL');
		const fetcher = answer(200);
		const guarded = createGuardedFetch(fetcher);
		await guarded('https://resolver.cheqd.net/1.0/identifiers/did:cheqd:testnet:1');
		expect(fetcher.mock.calls[0][1]?.timeoutMs).toBe(RESOLVER_TIMEOUT_MS);
		await guarded(new URL('https://lists.example/1'));
		expect(fetcher.mock.calls[1][1]?.timeoutMs).toBe(REMOTE_TIMEOUT_MS);
	});

	it('handles an answer without a body, and refuses anything but GET', async () => {
		const guarded = createGuardedFetch(answer(204));
		expect((await guarded('https://lists.example/1')).status).toBe(204);
		await expect(guarded('https://lists.example/1', { method: 'POST' })).rejects.toThrow('Only GET');
	});
});

describe('isUnderBaseUrl', () => {
	const base = 'http://resolver.local:8080/1.0/identifiers';
	it.each([
		['http://resolver.local:8080/1.0/identifiers/did:cheqd:testnet:1?resourceName=a%2Fb', true],
		['http://resolver.local:8080/1.0/identifiers//did:cheqd:testnet:1', true],
		['http://resolver.local:8080/1.0/identifiers-other/x', false],
		['http://resolver.local:8080/1.0/identifiers/../admin', false],
		['http://resolver.local:8080/1.0/identifiers/..%2fadmin', false],
		['http://resolver.local:8080/1.0/identifiers/..%252fadmin', false],
		['http://resolver.local/1.0/identifiers/x', false],
		['https://resolver.local:8080/1.0/identifiers/x', false],
		['http://resolver.local:8080@other.example/1.0/identifiers/x', false],
	])('%s: %s', (url, expected) => {
		expect(isUnderBaseUrl(new URL(url), base)).toBe(expected);
	});
	it('is false without a usable base', () => {
		expect(isUnderBaseUrl(new URL('http://a/'), undefined)).toBe(false);
		expect(isUnderBaseUrl(new URL('http://a/'), 'not a url')).toBe(false);
	});
});

describe('size limits', () => {
	const size = 5 * 1024 * 1024;
	const answer = (status: number, headers: Record<string, string> = {}) => ({
		status,
		headers,
		body: (async function* () {
			if (status === 200) yield new Uint8Array(size);
		})(),
		destroy: () => undefined,
	});
	const fetchThrough = (transport: (url: URL) => ReturnType<typeof answer>) =>
		createGuardedFetch(
			createSafeFetch({
				resolve: async () => [{ address: '93.184.216.34', family: 4 }],
				transport: async ({ url }) => transport(url),
			} as Parameters<typeof createSafeFetch>[0])
		);
	const did = 'https://resolver.cheqd.net/1.0/identifiers/did:cheqd:testnet:1';

	it('reads the metadata of a DID with thousands of resource versions', async () => {
		const response = await fetchThrough(() => answer(200))(did);
		expect((await response.arrayBuffer()).byteLength).toBe(size);
	});
	it('keeps the ordinary limit for another host, also after a redirect from the resolver', async () => {
		await expect(fetchThrough(() => answer(200))('https://example.com/list')).rejects.toThrow();
		const redirected = fetchThrough((url) =>
			url.hostname === 'resolver.cheqd.net' ? answer(302, { location: 'https://example.com/big' }) : answer(200)
		);
		await expect(redirected(did)).rejects.toThrow();
	});
});
