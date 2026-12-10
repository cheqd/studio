import { Connection } from '../../database/connection/connection.js';
import { isShuttingDown } from '../../helpers/shutdown-state.js';
import { parseNonNegativeIntEnv, parseNumberEnv } from '../../types/constants.js';
import { CheqdDataApiSource } from './cheqd-data-api-source.js';
import type { DailyBucket, LedgerActivitySource, LedgerWriteSummary } from './ledger-activity-source.js';

export interface Queryable {
	query(sql: string, parameters?: unknown[]): Promise<unknown>;
}

/** Read lazily, never at import, so nothing about the indexer runs or is validated until it is asked for. */
export interface LedgerIndexerConfig {
	enabled: boolean;
	sourceUrl: string;
	batchSize: number;
	recheckHours: number;
	runIntervalMinutes: number;
	maxPages: number;
	pageSize: number;
	timeoutSeconds: number;
	maxRetries: number;
	minCoveragePercent: number;
}

export const ledgerIndexerConfig = (env: Record<string, string | undefined> = process.env): LedgerIndexerConfig => ({
	enabled: env.LEDGER_INDEXER_ENABLED === 'true',
	sourceUrl: env.LEDGER_INDEXER_SOURCE_URL?.trim() || 'https://data-api.cheqd.io',
	batchSize: Math.min(200, parseNumberEnv(env.LEDGER_INDEXER_BATCH_SIZE, 25, 'LEDGER_INDEXER_BATCH_SIZE')),
	recheckHours: parseNumberEnv(env.LEDGER_INDEXER_RECHECK_HOURS, 24, 'LEDGER_INDEXER_RECHECK_HOURS'),
	runIntervalMinutes: parseNonNegativeIntEnv(
		env.LEDGER_INDEXER_RUN_INTERVAL_MINUTES,
		10,
		'LEDGER_INDEXER_RUN_INTERVAL_MINUTES'
	),
	maxPages: Math.min(50, parseNumberEnv(env.LEDGER_INDEXER_MAX_PAGES, 10, 'LEDGER_INDEXER_MAX_PAGES')),
	pageSize: Math.min(100, parseNumberEnv(env.LEDGER_INDEXER_PAGE_SIZE, 100, 'LEDGER_INDEXER_PAGE_SIZE')),
	timeoutSeconds: parseNumberEnv(env.LEDGER_INDEXER_TIMEOUT_SECONDS, 15, 'LEDGER_INDEXER_TIMEOUT_SECONDS'),
	maxRetries: parseNonNegativeIntEnv(env.LEDGER_INDEXER_MAX_RETRIES, 3, 'LEDGER_INDEXER_MAX_RETRIES'),
	minCoveragePercent: Math.min(
		100,
		parseNumberEnv(env.LEDGER_INDEXER_MIN_COVERAGE_PERCENT, 90, 'LEDGER_INDEXER_MIN_COVERAGE_PERCENT')
	),
});

const dailyRow = (bucket: DailyBucket) => ({
	day: bucket.day,
	operationType: bucket.operation,
	resourceType: bucket.resourceType,
	count: bucket.count,
	feeNcheq: bucket.feeNcheq,
});

export interface SyncResult {
	checked: number;
	failed: number;
	/** The run stopped early because the source kept failing. */
	aborted: boolean;
}

const BACKOFF_BASE_MS = 500;
/** Stop a run after this many addresses in a row fail even after retries: the source is down, so stop asking. */
const MAX_CONSECUTIVE_FAILURES = 3;
/** An address that failed is left out of the batches for this long, so a few that always fail cannot fill every batch. */
const FAILED_ADDRESS_PAUSE_MS = 60 * 60_000;
const MAX_PAUSED_ADDRESSES = 1000;

const errorCode = (error: unknown): string => String((error as { code?: unknown } | undefined)?.code ?? 'unknown');
/** True when Postgres refused the values themselves (SQLSTATE classes 22 and 23), not when the database is in trouble. */
const isRefusedValue = (error: unknown): boolean => /^2[23]/.test(errorCode(error));

export class LedgerIndexer {
	public static instance = new LedgerIndexer();

	private running = false;
	private lastStartedAt = 0;
	/** Addresses that failed recently, and when each may be tried again. Oldest first. */
	private readonly paused = new Map<string, number>();

	constructor(
		private readonly db: () => Queryable = () => Connection.instance.dbConnection,
		private readonly config: () => LedgerIndexerConfig = () => ledgerIndexerConfig(),
		private readonly makeSource: (config: LedgerIndexerConfig) => LedgerActivitySource = (config) =>
			new CheqdDataApiSource({
				baseUrl: config.sourceUrl,
				network: 'testnet',
				pageSize: config.pageSize,
				maxPages: config.maxPages,
				timeoutMs: config.timeoutSeconds * 1000,
			}),
		private readonly sleep: (ms: number) => Promise<void> = (ms) =>
			new Promise((resolve) => setTimeout(resolve, ms)),
		private readonly now: () => number = () => Date.now()
	) {}

	public isEnabled(): boolean {
		return this.config().enabled;
	}

	/**
	 * One bounded batch: the addresses never checked, then the ones checked longest ago, up to `batchSize`. Every
	 * address is replaced whole (upsert), so repeating a run, or two runs overlapping, writes the same answer. A
	 * failed lookup or a refused row leaves the stored row untouched, so it is never recorded as "no writes"; the
	 * rest of the batch goes on and the address is tried again after a pause.
	 * Resumable because progress is the table itself: there is no cursor to lose.
	 */
	public async runOnce(): Promise<SyncResult> {
		const config = this.config();
		const source = this.makeSource(config);
		const db = this.db();
		for (const [address, until] of this.paused) if (until <= this.now()) this.paused.delete(address);
		const due = (await db.query(
			`SELECT f.address, f.first_funded AS "firstFunded"
			FROM (SELECT "address", MIN("createdAt") AS first_funded FROM "faucetRequest" WHERE "status" = 'completed' GROUP BY "address") f
			LEFT JOIN "ledgerAddressActivity" a ON a."address" = f.address
			WHERE (a."address" IS NULL OR a."dailySyncedAt" IS NULL OR a."checkedAt" < now() - ($2::numeric * interval '1 hour'))
				AND f.address <> ALL($3::text[])
			ORDER BY a."checkedAt" ASC NULLS FIRST, f.first_funded ASC
			LIMIT $1`,
			[config.batchSize, config.recheckHours, [...this.paused.keys()]]
		)) as Array<{ address: string; firstFunded: Date | string }>;

		const result: SyncResult = { checked: 0, failed: 0, aborted: false };
		let consecutive = 0;
		for (const row of due) {
			let summary;
			for (let attempt = 0; ; attempt++) {
				try {
					summary = await source.summarise(row.address, new Date(row.firstFunded));
					break;
				} catch {
					if (attempt >= config.maxRetries) break;
					await this.sleep(BACKOFF_BASE_MS * 2 ** attempt);
				}
			}
			if (!summary) {
				result.failed++;
				this.pause(row.address);
				if (++consecutive >= MAX_CONSECUTIVE_FAILURES) {
					result.aborted = true;
					break;
				}
				continue;
			}
			try {
				await this.store(db, row.address, summary);
				consecutive = 0;
				result.checked++;
			} catch (error) {
				result.failed++;
				this.pause(row.address);
				// The code only: the message can quote the address and the values
				console.error(JSON.stringify({ event: 'ledger-indexer.row-failed', code: errorCode(error) }));
				// A refused value is this address's problem; anything else may be the database, so stop if it persists
				if (isRefusedValue(error)) consecutive = 0;
				else if (++consecutive >= MAX_CONSECUTIVE_FAILURES) {
					result.aborted = true;
					break;
				}
			}
		}
		return result;
	}

	private pause(address: string): void {
		this.paused.delete(address);
		this.paused.set(address, this.now() + FAILED_ADDRESS_PAUSE_MS);
		for (const oldest of this.paused.keys()) {
			if (this.paused.size <= MAX_PAUSED_ADDRESSES) break;
			this.paused.delete(oldest);
		}
	}

	private async store(db: Queryable, address: string, summary: LedgerWriteSummary): Promise<void> {
		// One statement, so the per-day rows and the summary never disagree: the rows are upserted, the ones no
		// longer in the answer are removed, and the summary is replaced. Repeating it writes the same answer.
		await db.query(
			`WITH incoming AS (
				SELECT x."day", x."operationType", x."resourceType", x."count", x."feeNcheq"
				FROM jsonb_to_recordset($9::jsonb) AS x("day" date, "operationType" text, "resourceType" text, "count" integer, "feeNcheq" bigint)
			),
			removed AS (
				DELETE FROM "ledgerAddressDaily" d
				WHERE $9::jsonb IS NOT NULL AND d."address" = $1
					AND NOT EXISTS (SELECT 1 FROM incoming i WHERE i."day" = d."day" AND i."operationType" = d."operationType" AND i."resourceType" = d."resourceType")
			),
			stored AS (
				INSERT INTO "ledgerAddressDaily" ("address", "day", "operationType", "resourceType", "count", "feeNcheq")
				SELECT $1, i."day", i."operationType", i."resourceType", i."count", i."feeNcheq" FROM incoming i
				ON CONFLICT ("address", "day", "operationType", "resourceType") DO UPDATE SET
					"count" = EXCLUDED."count", "feeNcheq" = EXCLUDED."feeNcheq"
			)
			INSERT INTO "ledgerAddressActivity"
				("address", "firstWriteAt", "lastWriteAt", "writeCount", "didWriteCount", "statusListWriteCount", "otherResourceWriteCount", "capped", "checkedAt", "dailySyncedAt", "dailyCompleteFrom")
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), CASE WHEN $9::jsonb IS NULL THEN NULL ELSE now() END, $10::date)
			ON CONFLICT ("address") DO UPDATE SET
				"firstWriteAt" = EXCLUDED."firstWriteAt", "lastWriteAt" = EXCLUDED."lastWriteAt",
				"writeCount" = EXCLUDED."writeCount", "didWriteCount" = EXCLUDED."didWriteCount",
				"statusListWriteCount" = EXCLUDED."statusListWriteCount",
				"otherResourceWriteCount" = EXCLUDED."otherResourceWriteCount",
				"capped" = EXCLUDED."capped", "checkedAt" = now(),
				"dailySyncedAt" = CASE WHEN $9::jsonb IS NULL THEN "ledgerAddressActivity"."dailySyncedAt" ELSE now() END,
				"dailyCompleteFrom" = CASE WHEN $9::jsonb IS NULL THEN "ledgerAddressActivity"."dailyCompleteFrom" ELSE EXCLUDED."dailyCompleteFrom" END`,
			[
				address,
				summary.firstWriteAt,
				summary.lastWriteAt,
				summary.writeCount,
				summary.didWriteCount,
				summary.statusListWriteCount,
				summary.otherResourceWriteCount,
				summary.capped,
				summary.daily ? JSON.stringify(summary.daily.map(dailyRow)) : null,
				summary.dailyCompleteFrom ?? null,
			]
		);
	}

	/**
	 * Starts a batch in the background when the indexer is enabled, none is running in this process and the last one
	 * started at least `runIntervalMinutes` ago. Studio has no scheduler, so this is called from requests that already
	 * happen (a faucet request, a staff look at the analytics). It never delays or fails the caller and never throws.
	 */
	public maybeRun(): void {
		if (isShuttingDown()) return;
		const config = this.config();
		if (!config.enabled || this.running) return;
		const now = this.now();
		if (now - this.lastStartedAt < config.runIntervalMinutes * 60_000) return;
		this.lastStartedAt = now;
		this.running = true;
		this.runOnce()
			.then((result) => {
				if (result.checked > 0 || result.failed > 0) {
					console.info(JSON.stringify({ event: 'ledger-indexer.run', ...result }));
				}
			})
			.catch((error) =>
				console.error(
					JSON.stringify({ event: 'ledger-indexer.failed', error: (error as Error)?.message ?? 'unknown' })
				)
			)
			.finally(() => {
				this.running = false;
			});
	}
}
