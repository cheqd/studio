import { SafeFetchError, safeFetch, type SafeFetch } from '../../helpers/safe-fetch.js';
import {
	EMPTY_SUMMARY,
	type DailyBucket,
	type LedgerActivitySource,
	type LedgerExtent,
	type LedgerNetwork,
	type LedgerOperation,
	type LedgerWrite,
	type LedgerWriteList,
	type LedgerWriteReader,
	type LedgerWriteSummary,
} from './ledger-activity-source.js';

/**
 * The cheqd data-api (github.com/cheqd/data-api), which indexes DID and resource transactions for both networks.
 * `GET {base}/analytics/{network}/did|resource?feePayer=&startDate=&page=&limit=`.
 *
 * Facts learned from the live service that this relies on:
 * - `startDate` must always be sent: the default window is the last 30 days.
 * - `endDate` is deliberately not sent: an explicit end date is exclusive, so it would drop today's writes.
 * - Failed transactions are excluded by default (`success=true`), which is what is wanted here.
 * - Items come newest first, but the code takes the minimum and maximum `createdAt` anyway.
 *
 * The answers are outside data that ends up in the database, so every value is checked or made storable here. The
 * request goes through `safeFetch`: https and public addresses only, no redirects, and a bounded body and time.
 */
export interface DataApiOptions {
	baseUrl: string;
	network: 'testnet' | 'mainnet';
	pageSize: number;
	/** Most pages read per address and endpoint; beyond that the address is marked `capped`. */
	maxPages: number;
	timeoutMs: number;
	fetcher?: SafeFetch;
}

interface Item {
	operationType?: unknown;
	resourceType?: unknown;
	createdAt?: unknown;
	didId?: unknown;
	/** The transaction fee in CHEQ (checked against the node: it equals the `fee` on the transaction). */
	amount?: unknown;
	denom?: unknown;
}
interface Page {
	totalCount: number;
	items: Item[];
}

const STATUS_LIST_TYPE = /status.?list|revoc/i;

/** A page of 100 items is about 50 KB. */
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
/** The counts are stored in Postgres `integer` columns, and the two endpoints' totals are added together. */
const MAX_TOTAL_COUNT = Math.floor(2_147_483_647 / 2);
/** The ledger's own limit on a resource type. */
const MAX_RESOURCE_TYPE_LENGTH = 64;
const CLOCK_SKEW_MS = 86_400_000;

/** The source could not be reached or refused the request. `reason` is a fixed code, never text from the source. */
export class DataApiRequestError extends Error {
	constructor(readonly reason: string) {
		super(`ledger data source request failed: ${reason}`);
	}
}

const DID_OPERATIONS: ReadonlySet<string> = new Set(['createDid', 'updateDid', 'deactivateDid']);
/** The data API reports the fee in CHEQ with up to nine decimals: 1 CHEQ is 10^9 ncheq. */
const NCHEQ_PER_CHEQ = 1e9;
/** Far enough back to include every write: the API's default window is the last 30 days. */
const EPOCH_START = new Date('2020-01-01T00:00:00Z');

/** When the item was written, or null for a value that is not a date the ledger could have produced. */
function writtenAt(item: Item): Date | null {
	const at = typeof item.createdAt === 'string' ? new Date(item.createdAt) : null;
	if (!at || Number.isNaN(at.getTime())) return null;
	return at >= EPOCH_START && at.getTime() <= Date.now() + CLOCK_SKEW_MS ? at : null;
}

/** Postgres stores neither NUL nor an unpaired surrogate, and one such character would refuse the whole row. */
const storableText = (value: string): string =>
	Buffer.from(value.slice(0, MAX_RESOURCE_TYPE_LENGTH), 'utf8').toString('utf8').replaceAll('\0', '\uFFFD');

/** The fee in ncheq, or null when it is missing or not an amount that can be held exactly. */
function feeOf(item: Item): number | null {
	if (typeof item.amount !== 'number' || item.amount < 0) return null;
	const fee = Math.round(item.amount * NCHEQ_PER_CHEQ);
	return Number.isSafeInteger(fee) ? fee : null;
}

/** Turns one API item into a write, or null when it is not one of the four operations this reports. */
export function toWrite(endpoint: 'did' | 'resource', item: Item): LedgerWrite | null {
	const at = writtenAt(item);
	if (!at) return null;
	let operation: LedgerOperation;
	if (endpoint === 'did') {
		if (typeof item.operationType !== 'string' || !DID_OPERATIONS.has(item.operationType)) return null;
		operation = item.operationType as LedgerOperation;
	} else {
		operation = 'createResource';
	}
	return {
		operation,
		did: typeof item.didId === 'string' ? item.didId : null,
		resourceType:
			endpoint === 'resource' && typeof item.resourceType === 'string' ? storableText(item.resourceType) : null,
		at,
		feeNcheq: feeOf(item),
	};
}

const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const nextDay = (day: string) => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000));

/**
 * Per-day buckets (UTC) of the writes read from the newest pages. When an endpoint was capped its oldest day is only
 * partly read, so that day and everything older is left out and `completeFrom` names the first complete day.
 */
export function dailyBuckets(reads: Array<{ endpoint: 'did' | 'resource'; head: Item[]; capped: boolean }>): {
	daily: DailyBucket[];
	completeFrom: string | null;
} {
	let completeFrom: string | null = null;
	const all: LedgerWrite[] = [];
	for (const read of reads) {
		const writes = read.head
			.map((item) => toWrite(read.endpoint, item))
			.filter((w): w is LedgerWrite => w !== null);
		let kept = writes;
		if (read.capped && writes.length > 0) {
			const oldest = dayOf(new Date(Math.min(...writes.map((w) => w.at.getTime()))));
			const from = nextDay(oldest);
			kept = writes.filter((w) => dayOf(w.at) >= from);
			if (completeFrom === null || from > completeFrom) completeFrom = from;
		}
		all.push(...kept);
	}
	const buckets = new Map<string, DailyBucket>();
	for (const write of all) {
		const day = dayOf(write.at);
		if (completeFrom !== null && day < completeFrom) continue;
		const resourceType = write.resourceType ?? '';
		const key = `${day}|${write.operation}|${resourceType}`;
		const bucket = buckets.get(key) ?? { day, operation: write.operation, resourceType, count: 0, feeNcheq: 0 };
		bucket.count++;
		const fees = bucket.feeNcheq + (write.feeNcheq ?? 0);
		if (Number.isSafeInteger(fees)) bucket.feeNcheq = fees;
		buckets.set(key, bucket);
	}
	return { daily: [...buckets.values()].sort((a, b) => a.day.localeCompare(b.day)), completeFrom };
}

function parseJson(body: Uint8Array): unknown {
	try {
		return JSON.parse(new TextDecoder().decode(body));
	} catch {
		return null;
	}
}

export class CheqdDataApiSource implements LedgerActivitySource, LedgerWriteReader {
	private readonly fetcher: SafeFetch;

	constructor(private readonly options: DataApiOptions) {
		this.fetcher = options.fetcher ?? safeFetch;
	}

	private async page(
		endpoint: 'did' | 'resource',
		address: string,
		since: Date,
		page: number,
		network: LedgerNetwork = this.options.network,
		limit: number = this.options.pageSize
	): Promise<Page> {
		const url = new URL(`${this.options.baseUrl.replace(/\/+$/, '')}/analytics/${network}/${endpoint}`);
		url.searchParams.set('feePayer', address);
		url.searchParams.set('startDate', since.toISOString().slice(0, 10));
		url.searchParams.set('page', String(page));
		url.searchParams.set('limit', String(limit));
		const response = await this.fetcher(url.toString(), {
			headers: { accept: 'application/json' },
			timeoutMs: this.options.timeoutMs,
			maxBytes: MAX_PAGE_BYTES,
			maxRedirects: 0,
		}).catch((error: unknown) => {
			throw new DataApiRequestError(error instanceof SafeFetchError ? error.code : 'network');
		});
		const body = parseJson(response.body) as { totalCount?: unknown; items?: unknown } | null;
		const totalCount = body?.totalCount;
		if (
			typeof totalCount !== 'number' ||
			!Number.isInteger(totalCount) ||
			totalCount < 0 ||
			totalCount > MAX_TOTAL_COUNT ||
			!Array.isArray(body?.items)
		) {
			throw new Error('ledger data source answered an unexpected shape');
		}
		const items = body.items.slice(0, limit).filter((item) => typeof item === 'object' && item !== null);
		return { totalCount, items };
	}

	/** Every item the cap allows, plus the oldest page when the cap cut the list short. */
	private async read(
		endpoint: 'did' | 'resource',
		address: string,
		since: Date,
		network: LedgerNetwork = this.options.network
	): Promise<{ total: number; items: Item[]; head: Item[]; capped: boolean }> {
		const first = await this.page(endpoint, address, since, 1, network);
		const items = [...first.items];
		const pages = Math.ceil(first.totalCount / this.options.pageSize);
		const readable = Math.min(pages, this.options.maxPages);
		for (let n = 2; n <= readable; n++)
			items.push(...(await this.page(endpoint, address, since, n, network)).items);
		const capped = pages > readable;
		const head = [...items];
		// The newest pages were read; fetch the very last page too so the first write time stays exact
		if (capped) items.push(...(await this.page(endpoint, address, since, pages, network)).items);
		return { total: first.totalCount, items, head, capped };
	}

	async summarise(address: string, since: Date): Promise<LedgerWriteSummary> {
		const [dids, resources] = await Promise.all([
			this.read('did', address, since),
			this.read('resource', address, since),
		]);
		const writeCount = dids.total + resources.total;
		if (writeCount === 0) return { ...EMPTY_SUMMARY };
		const times = [...dids.items, ...resources.items]
			.map((item) => writtenAt(item)?.getTime())
			.filter((t) => t !== undefined);
		const statusLists = resources.items.filter((i) => STATUS_LIST_TYPE.test(String(i.resourceType ?? ''))).length;
		const capped = dids.capped || resources.capped;
		const { daily, completeFrom } = dailyBuckets([
			{ endpoint: 'did', head: dids.head, capped: dids.capped },
			{ endpoint: 'resource', head: resources.head, capped: resources.capped },
		]);
		return {
			writeCount,
			didWriteCount: dids.items.length,
			statusListWriteCount: statusLists,
			otherResourceWriteCount: resources.items.length - statusLists,
			firstWriteAt: times.length ? new Date(Math.min(...times)) : null,
			lastWriteAt: times.length ? new Date(Math.max(...times)) : null,
			capped,
			daily,
			dailyCompleteFrom: completeFrom,
		};
	}

	/**
	 * The fee payer's successful writes since `since`, newest first, at most `maxPages` pages per endpoint. `total` is
	 * exact; `capped` says the newest `maxPages` pages were read and older writes in the window were not.
	 */
	async writes(address: string, since: Date, network: LedgerNetwork): Promise<LedgerWriteList> {
		const read = async (endpoint: 'did' | 'resource') => {
			const first = await this.page(endpoint, address, since, 1, network);
			const items = [...first.items];
			const pages = Math.ceil(first.totalCount / this.options.pageSize);
			const readable = Math.min(pages, this.options.maxPages);
			for (let n = 2; n <= readable; n++) {
				items.push(...(await this.page(endpoint, address, since, n, network)).items);
			}
			const writes = items
				.map((item) => toWrite(endpoint, item))
				.filter((write): write is LedgerWrite => write !== null);
			return { total: first.totalCount, writes, capped: pages > readable };
		};
		const dids = await read('did');
		const resources = await read('resource');
		return {
			writes: [...dids.writes, ...resources.writes],
			total: dids.total + resources.total,
			capped: dids.capped || resources.capped,
		};
	}

	/** First and last write of the fee payer over its whole history: at most two requests per endpoint. */
	async extent(address: string, network: LedgerNetwork): Promise<LedgerExtent> {
		const times: Date[] = [];
		for (const endpoint of ['did', 'resource'] as const) {
			const newest = await this.page(endpoint, address, EPOCH_START, 1, network, 1);
			if (newest.totalCount === 0) continue;
			const oldest =
				newest.totalCount > 1
					? await this.page(endpoint, address, EPOCH_START, newest.totalCount, network, 1)
					: newest;
			for (const item of [newest.items[0], oldest.items[0]]) {
				const write = item ? toWrite(endpoint, item) : null;
				if (write) times.push(write.at);
			}
		}
		if (times.length === 0) return { firstWriteAt: null, lastWriteAt: null };
		const ms = times.map((t) => t.getTime());
		return { firstWriteAt: new Date(Math.min(...ms)), lastWriteAt: new Date(Math.max(...ms)) };
	}
}
