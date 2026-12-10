import { describe, expect, it, jest } from '@jest/globals';
import { createSafeFetch, SafeFetchError, type SafeFetch } from '../../../src/helpers/safe-fetch.js';
import {
	CheqdDataApiSource,
	DataApiRequestError,
	dailyBuckets,
} from '../../../src/services/ledger/cheqd-data-api-source.js';

type Reply = { status?: number; body: unknown };

/** A fake data-api: answers by endpoint and page, and records every URL asked for. */
function fakeApi(replies: (endpoint: string, page: number) => Reply) {
	const urls: URL[] = [];
	const fetcher: SafeFetch = async (input) => {
		const url = new URL(input);
		urls.push(url);
		const endpoint = url.pathname.split('/').pop() as string;
		const reply = replies(endpoint, Number(url.searchParams.get('page')));
		if ((reply.status ?? 200) >= 400) throw new SafeFetchError('bad-status');
		return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(reply.body)), url: input };
	};
	return { fetcher, urls };
}

const options = (fetcher: SafeFetch, overrides = {}) => ({
	baseUrl: 'https://data.example.test/',
	network: 'testnet' as const,
	pageSize: 2,
	maxPages: 2,
	timeoutMs: 1000,
	fetcher,
	...overrides,
});
const since = new Date('2026-03-04T10:00:00Z');

describe('CheqdDataApiSource', () => {
	it('returns an empty summary for an address with no writes', async () => {
		const { fetcher } = fakeApi(() => ({ body: { totalCount: 0, items: [] } }));
		const summary = await new CheqdDataApiSource(options(fetcher)).summarise('cheqd1test', since);
		expect(summary).toMatchObject({ writeCount: 0, firstWriteAt: null, lastWriteAt: null, capped: false });
	});

	it('sends the address as fee payer and a start date, and never an end date', async () => {
		const { fetcher, urls } = fakeApi(() => ({ body: { totalCount: 0, items: [] } }));
		await new CheqdDataApiSource(options(fetcher)).summarise('cheqd1test', since);
		expect(urls.map((u) => u.pathname)).toEqual(['/analytics/testnet/did', '/analytics/testnet/resource']);
		for (const url of urls) {
			expect(url.searchParams.get('feePayer')).toBe('cheqd1test');
			expect(url.searchParams.get('startDate')).toBe('2026-03-04');
			expect(url.searchParams.has('endDate')).toBe(false);
		}
	});

	it('counts kinds and takes first and last write times from the items', async () => {
		const { fetcher } = fakeApi((endpoint) =>
			endpoint === 'did'
				? {
						body: {
							totalCount: 1,
							items: [{ operationType: 'createDid', createdAt: '2026-03-05T09:00:00.000Z' }],
						},
					}
				: {
						body: {
							totalCount: 2,
							items: [
								{ resourceType: 'StatusList2021Revocation', createdAt: '2026-03-07T09:00:00.000Z' },
								{ resourceType: 'anonCredsSchema', createdAt: '2026-03-06T09:00:00.000Z' },
							],
						},
					}
		);
		const summary = await new CheqdDataApiSource(options(fetcher)).summarise('cheqd1test', since);
		expect(summary).toMatchObject({
			writeCount: 3,
			didWriteCount: 1,
			statusListWriteCount: 1,
			otherResourceWriteCount: 1,
			firstWriteAt: new Date('2026-03-05T09:00:00.000Z'),
			lastWriteAt: new Date('2026-03-07T09:00:00.000Z'),
			capped: false,
		});
	});

	it('reads at most maxPages, then the last page, and marks the address capped with exact totals', async () => {
		const asked: number[] = [];
		const { fetcher } = fakeApi((endpoint, page) => {
			if (endpoint === 'resource') return { body: { totalCount: 0, items: [] } };
			asked.push(page);
			return {
				body: {
					totalCount: 10,
					items: [
						{
							operationType: 'updateDid',
							createdAt: `2026-03-${String(10 - page).padStart(2, '0')}T00:00:00Z`,
						},
						{
							operationType: 'updateDid',
							createdAt: `2026-03-${String(10 - page).padStart(2, '0')}T01:00:00Z`,
						},
					],
				},
			};
		});
		const summary = await new CheqdDataApiSource(options(fetcher)).summarise('cheqd1test', since);
		expect(asked).toEqual([1, 2, 5]);
		expect(summary.capped).toBe(true);
		expect(summary.writeCount).toBe(10);
		expect(summary.firstWriteAt).toEqual(new Date('2026-03-05T00:00:00Z'));
		expect(summary.lastWriteAt).toEqual(new Date('2026-03-09T01:00:00Z'));
	});

	it('throws on a failed status or a changed shape, so a failure is never recorded as no writes', async () => {
		const failing = fakeApi(() => ({ status: 503, body: {} }));
		await expect(
			new CheqdDataApiSource(options(failing.fetcher)).summarise('cheqd1test', since)
		).rejects.toBeInstanceOf(DataApiRequestError);
		const odd = fakeApi(() => ({ body: { rows: [] } }));
		await expect(new CheqdDataApiSource(options(odd.fetcher)).summarise('cheqd1test', since)).rejects.toThrow(
			'unexpected shape'
		);
	});

	it('makes no request when constructed', () => {
		const fetcher = jest.fn() as unknown as SafeFetch;
		new CheqdDataApiSource(options(fetcher));
		expect(fetcher).not.toHaveBeenCalled();
	});
});

describe('CheqdDataApiSource writes and extent', () => {
	const didItem = (operationType: string, createdAt: string, amount = 2.5) => ({
		operationType,
		createdAt,
		didId: 'did:cheqd:testnet:x',
		amount,
		denom: 'CHEQ',
		transactionHash: 'ABC',
	});

	it('lists writes with the fee in ncheq, queries the network it is asked for, and drops unknown operations', async () => {
		const { fetcher, urls } = fakeApi((endpoint) =>
			endpoint === 'did'
				? {
						body: {
							totalCount: 2,
							items: [
								didItem('updateDid', '2026-03-05T09:00:00.000Z', 2342.314809118),
								didItem('mystery', '2026-03-05T08:00:00.000Z'),
							],
						},
					}
				: {
						body: {
							totalCount: 1,
							items: [
								{
									resourceType: 'anonCredsStatusList',
									createdAt: '2026-03-05T10:00:00.000Z',
									didId: 'did:cheqd:testnet:x',
									amount: 1,
								},
							],
						},
					}
		);
		const list = await new CheqdDataApiSource(options(fetcher)).writes('cheqd1test', since, 'mainnet');
		expect(urls.every((u) => u.pathname.startsWith('/analytics/mainnet/'))).toBe(true);
		expect(list.total).toBe(3);
		expect(list.capped).toBe(false);
		expect(list.writes.map((w) => [w.operation, w.resourceType, w.feeNcheq])).toEqual([
			['updateDid', null, 2342314809118],
			['createResource', 'anonCredsStatusList', 1_000_000_000],
		]);
		expect(JSON.stringify(list)).not.toContain('ABC');
	});

	it('reads at most maxPages pages per endpoint and says so', async () => {
		const { fetcher, urls } = fakeApi((endpoint, page) => ({
			body: {
				totalCount: endpoint === 'did' ? 10 : 0,
				items: [didItem('createDid', `2026-03-0${page}T09:00:00.000Z`)],
			},
		}));
		const list = await new CheqdDataApiSource(options(fetcher)).writes('cheqd1test', since, 'testnet');
		expect(list.capped).toBe(true);
		expect(list.total).toBe(10);
		expect(urls.filter((u) => u.pathname.endsWith('/did'))).toHaveLength(2);
	});

	it('finds the first and last write with two requests per endpoint, and throws when the source fails', async () => {
		const { fetcher, urls } = fakeApi((endpoint, page) =>
			endpoint === 'did'
				? {
						body: {
							totalCount: 5,
							items: [
								didItem(
									'createDid',
									page === 1 ? '2026-11-01T00:00:00.000Z' : '2026-02-01T00:00:00.000Z'
								),
							],
						},
					}
				: { body: { totalCount: 0, items: [] } }
		);
		const extent = await new CheqdDataApiSource(options(fetcher)).extent('cheqd1test', 'testnet');
		expect(extent.firstWriteAt?.toISOString()).toBe('2026-02-01T00:00:00.000Z');
		expect(extent.lastWriteAt?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
		expect(urls.filter((u) => u.searchParams.get('limit') === '1')).toHaveLength(3);
		const failing = fakeApi(() => ({ status: 503, body: {} }));
		await expect(new CheqdDataApiSource(options(failing.fetcher)).extent('cheqd1test', 'testnet')).rejects.toThrow(
			DataApiRequestError
		);
	});
});

describe('per-day buckets', () => {
	const did = (operationType: string, createdAt: string, amount: number) => ({ operationType, createdAt, amount });

	it('sums writes and fees per UTC day, operation and resource type', async () => {
		const { fetcher } = fakeApi((endpoint) =>
			endpoint === 'did'
				? {
						body: {
							totalCount: 3,
							items: [
								did('createDid', '2026-03-05T23:59:00.000Z', 2),
								did('createDid', '2026-03-05T00:00:00.000Z', 1.5),
								did('updateDid', '2026-03-06T00:00:00.000Z', 0.25),
							],
						},
					}
				: {
						body: {
							totalCount: 1,
							items: [
								{
									resourceType: 'anonCredsStatusList',
									createdAt: '2026-03-06T10:00:00.000Z',
									amount: 0.5,
								},
							],
						},
					}
		);
		const summary = await new CheqdDataApiSource(options(fetcher, { pageSize: 10 })).summarise('cheqd1test', since);
		expect(summary.dailyCompleteFrom).toBeNull();
		expect(summary.daily).toEqual([
			{ day: '2026-03-05', operation: 'createDid', resourceType: '', count: 2, feeNcheq: 3_500_000_000 },
			{ day: '2026-03-06', operation: 'updateDid', resourceType: '', count: 1, feeNcheq: 250_000_000 },
			{
				day: '2026-03-06',
				operation: 'createResource',
				resourceType: 'anonCredsStatusList',
				count: 1,
				feeNcheq: 500_000_000,
			},
		]);
	});

	it('leaves out the partly read oldest day of a capped endpoint and names the first complete day', () => {
		const result = dailyBuckets([
			{
				endpoint: 'did',
				capped: true,
				head: [
					{ operationType: 'createDid', createdAt: '2026-03-09T10:00:00.000Z', amount: 1 },
					{ operationType: 'createDid', createdAt: '2026-03-08T10:00:00.000Z', amount: 1 },
					{ operationType: 'createDid', createdAt: '2026-03-07T22:00:00.000Z', amount: 1 },
				],
			},
			{
				endpoint: 'resource',
				capped: false,
				head: [{ resourceType: 't', createdAt: '2026-03-01T10:00:00.000Z', amount: 1 }],
			},
		]);
		expect(result.completeFrom).toBe('2026-03-08');
		expect(result.daily.map((b) => [b.day, b.operation])).toEqual([
			['2026-03-08', 'createDid'],
			['2026-03-09', 'createDid'],
		]);
	});
});

describe('CheqdDataApiSource with unusable answers', () => {
	const did = (overrides: Record<string, unknown> = {}) => ({
		operationType: 'createDid',
		createdAt: '2026-03-05T09:00:00.000Z',
		amount: 1,
		...overrides,
	});
	const page = (endpoint: string, wanted: string, items: unknown[]) =>
		endpoint === wanted ? { totalCount: items.length, items } : { totalCount: 0, items: [] };

	it.each([1.5, -1, 1e12, '3', null])('refuses a totalCount of %p', async (totalCount) => {
		const { fetcher } = fakeApi(() => ({ body: { totalCount, items: [] } }));
		await expect(new CheqdDataApiSource(options(fetcher)).summarise('cheqd1test', since)).rejects.toThrow(
			'unexpected shape'
		);
	});

	it('ignores items that are not objects, and dates the ledger could not have produced', async () => {
		const { fetcher } = fakeApi((endpoint) => ({
			body: page(endpoint, 'did', [
				null,
				'text',
				did(),
				did({ createdAt: '+200000-01-01T00:00:00.000Z' }),
				did({ createdAt: '0001-01-01T00:00:00.000Z' }),
			]),
		}));
		const summary = await new CheqdDataApiSource(options(fetcher, { pageSize: 10 })).summarise('cheqd1test', since);
		expect(summary.lastWriteAt).toEqual(new Date('2026-03-05T09:00:00.000Z'));
		expect(summary.firstWriteAt).toEqual(new Date('2026-03-05T09:00:00.000Z'));
		expect(summary.daily).toEqual([
			{ day: '2026-03-05', operation: 'createDid', resourceType: '', count: 1, feeNcheq: 1_000_000_000 },
		]);
	});

	it('counts a write whose fee is out of range, without the fee', async () => {
		const { fetcher } = fakeApi((endpoint) => ({
			body: page(endpoint, 'did', [did(), did({ amount: 1e300 }), did({ amount: 9e6 }), did({ amount: 9e6 })]),
		}));
		const summary = await new CheqdDataApiSource(options(fetcher, { pageSize: 10 })).summarise('cheqd1test', since);
		expect(summary.daily).toHaveLength(1);
		expect(summary.daily?.[0].count).toBe(4);
		expect(Number.isSafeInteger(summary.daily?.[0].feeNcheq)).toBe(true);
	});

	it('makes a resource type storable', async () => {
		const { fetcher } = fakeApi((endpoint) => ({
			body: page(endpoint, 'resource', [
				{ resourceType: 'a\u0000b\ud800c', createdAt: '2026-03-05T09:00:00.000Z' },
				{ resourceType: 'x'.repeat(5000), createdAt: '2026-03-06T09:00:00.000Z' },
			]),
		}));
		const summary = await new CheqdDataApiSource(options(fetcher, { pageSize: 10 })).summarise('cheqd1test', since);
		expect(summary.daily?.map((d) => d.resourceType)).toEqual(['a\uFFFDb\uFFFDc', 'x'.repeat(64)]);
	});

	describe('over the guarded transport', () => {
		const source = (response: { status?: number; headers?: Record<string, string>; chunks?: Uint8Array[] }) => {
			const transport = jest.fn(async () => ({
				status: response.status ?? 200,
				headers: response.headers ?? {},
				body: (async function* () {
					yield* response.chunks ?? [];
				})(),
				destroy: () => undefined,
			}));
			const fetcher = createSafeFetch({ resolve: async () => [{ address: '1.1.1.1', family: 4 }], transport });
			return { transport, fetcher };
		};
		const reason = (fetcher: SafeFetch, overrides = {}) =>
			new CheqdDataApiSource(options(fetcher, overrides))
				.extent('cheqd1test', 'testnet')
				.catch((e: DataApiRequestError) => e.reason);

		it('follows no redirect', async () => {
			const { fetcher, transport } = source({
				status: 302,
				headers: { location: 'https://other.example.test/' },
			});
			expect(await reason(fetcher)).toBe('too-many-redirects');
			expect(transport).toHaveBeenCalledTimes(1);
		});

		it('makes no request to a source that is not https', async () => {
			const { fetcher, transport } = source({});
			expect(await reason(fetcher, { baseUrl: 'http://data.example.test' })).toBe('not-https');
			expect(transport).not.toHaveBeenCalled();
		});

		it('stops reading a body over the limit', async () => {
			const { fetcher } = source({ chunks: Array.from({ length: 3 }, () => new Uint8Array(1024 * 1024)) });
			expect(await reason(fetcher)).toBe('too-large');
		});

		it('is what the source uses by default', async () => {
			const original = globalThis.fetch;
			const plain = jest.fn();
			globalThis.fetch = plain as never;
			try {
				expect(await reason(undefined as never, { baseUrl: 'http://127.0.0.1:1' })).toBe('not-https');
				expect(plain).not.toHaveBeenCalled();
			} finally {
				globalThis.fetch = original;
			}
		});
	});
});
