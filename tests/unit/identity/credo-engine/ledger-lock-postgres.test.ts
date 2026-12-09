import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { DataSource } from 'typeorm';
import type { CustomerEntity } from '../../../../src/database/entities/customer.entity.js';
import { loadLockPoolSettings, loadLockShareSettings } from '../../../../src/database/config/pool-config.js';
import { AgentService } from '../../../../src/services/agent/agent-service.js';
import { FakeEngine, newWorld } from '../../agent/fakes.js';
import { withPayerLock } from '../../../../src/services/identity/ledger-lock.js';
import { createPayerLockSource } from '../../../../src/services/identity/payer-lock-pool.js';

/**
 * Concurrency tests against a REAL Postgres. They run only when LEDGER_LOCK_TEST_DATABASE_URL is set, for example:
 *
 *   docker run --rm -d --name lock-test -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:16
 *   LEDGER_LOCK_TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/postgres npx jest ledger-lock-postgres
 *
 * Without it the suite is skipped, so normal CI is unaffected.
 */
const url = process.env.LEDGER_LOCK_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const MAIN_POOL = 5;
const LOCK_POOL = 4;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

suite('withPayerLock on a real Postgres with small pools', () => {
	jest.setTimeout(60_000);
	let main: DataSource;
	let lockSource: ReturnType<typeof createPayerLockSource>;

	beforeAll(async () => {
		main = new DataSource({
			type: 'postgres',
			url,
			entities: [],
			extra: { max: MAIN_POOL, connectionTimeoutMillis: 10_000 },
		});
		await main.initialize();
		lockSource = createPayerLockSource(main, {
			max: LOCK_POOL,
			idleTimeoutMillis: 5000,
			connectionTimeoutMillis: 200,
		});
	});

	afterAll(async () => {
		await lockSource?.destroy();
		await main?.destroy();
	});

	// What a ledger write does while it holds the lock: several queries on the MAIN pool, as `resolvePayer` does
	const writeUsingMainPool = async (hold: number) => {
		await main.query('SELECT 1');
		await main.query('SELECT 2');
		await main.query('SELECT 3');
		await sleep(hold);
	};

	it('does not exhaust the pools when many payers write at once', async () => {
		const payers = Array.from({ length: 12 }, (_, i) => `cheqd1payer${i}`);
		let holding = 0;
		let peak = 0;
		const started = Date.now();

		// A probe on the main pool, while the writes are in flight, must stay responsive
		const probes: number[] = [];
		const probing = (async () => {
			while (probes.length < 8) {
				const t = Date.now();
				await main.query('SELECT 1');
				probes.push(Date.now() - t);
				await sleep(100);
			}
		})();

		await Promise.all(
			payers.map((payer) =>
				withPayerLock(
					lockSource,
					payer,
					async () => {
						holding++;
						peak = Math.max(peak, holding);
						await writeUsingMainPool(150);
						holding--;
					},
					{ lockTimeoutMs: 30_000, retryInitialMs: 10, retryMaxMs: 50 }
				)
			)
		);
		await probing;

		// Lock connections are capped by the lock pool, not by the main pool, and every write finished
		expect(peak).toBeLessThanOrEqual(LOCK_POOL);
		expect(peak).toBeGreaterThan(1);
		expect(holding).toBe(0);
		expect(Math.max(...probes)).toBeLessThan(2000);
		expect(Date.now() - started).toBeLessThan(30_000);
	});

	it('contrast: locks taken from the main pool stall the same workload (the failure this design removes)', async () => {
		const small = new DataSource({
			type: 'postgres',
			url,
			entities: [],
			extra: { max: MAIN_POOL, connectionTimeoutMillis: 1000 },
		});
		await small.initialize();
		try {
			const outcomes = await Promise.allSettled(
				Array.from({ length: MAIN_POOL * 2 }, (_, i) =>
					withPayerLock(
						small,
						`cheqd1contrast${i}`,
						async () => {
							await small.query('SELECT 1');
							await sleep(100);
						},
						{ lockTimeoutMs: 20_000 }
					)
				)
			);
			expect(outcomes.some((outcome) => outcome.status === 'rejected')).toBe(true);
		} finally {
			await small.destroy();
		}
	});

	it('keeps writes for the same payer serialised, in arrival order', async () => {
		const order: number[] = [];
		let inside = 0;
		let overlap = 0;
		await Promise.all(
			Array.from({ length: 8 }, (_, i) =>
				withPayerLock(
					lockSource,
					'cheqd1samepayer',
					async () => {
						inside++;
						overlap = Math.max(overlap, inside);
						order.push(i);
						await writeUsingMainPool(30);
						inside--;
					},
					{ lockTimeoutMs: 30_000 }
				)
			)
		);
		expect(overlap).toBe(1);
		expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
	});

	it('serialises the same payer across two separate lock pools (two instances)', async () => {
		const other = createPayerLockSource(main, { max: 2, idleTimeoutMillis: 5000, connectionTimeoutMillis: 200 });
		const a = lockSource.createQueryRunner!();
		const b = other.createQueryRunner!();
		await a.connect();
		await b.connect();
		try {
			const first = (await a.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [
				'cheqd1crossinstance',
			])) as {
				locked: boolean;
			}[];
			const second = (await b.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [
				'cheqd1crossinstance',
			])) as {
				locked: boolean;
			}[];
			expect(first[0].locked).toBe(true);
			expect(second[0].locked).toBe(false);
			await a.query('SELECT pg_advisory_unlock(hashtext($1))', ['cheqd1crossinstance']);
			const third = (await b.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [
				'cheqd1crossinstance',
			])) as {
				locked: boolean;
			}[];
			expect(third[0].locked).toBe(true);
			await b.query('SELECT pg_advisory_unlock(hashtext($1))', ['cheqd1crossinstance']);
		} finally {
			await a.release();
			await b.release();
			await other.destroy();
		}
	});

	it('fails a write with LedgerUnavailable, not a stall, when every lock connection stays busy', async () => {
		const hold = Array.from({ length: LOCK_POOL }, (_, i) =>
			withPayerLock(lockSource, `cheqd1hog${i}`, () => sleep(1500), { lockTimeoutMs: 30_000 })
		);
		await sleep(200);
		await expect(
			withPayerLock(lockSource, 'cheqd1starved', async () => undefined, {
				lockTimeoutMs: 400,
				retryInitialMs: 10,
				retryMaxMs: 50,
			})
		).rejects.toMatchObject({ code: 'LedgerUnavailable' });
		await Promise.all(hold);
	});

	it('leaves lock connections for mainnet writes and billing while testnet writes from many accounts run', async () => {
		const shared = createPayerLockSource(
			main,
			{ max: 4, idleTimeoutMillis: 5000, connectionTimeoutMillis: 200 },
			{ maxPerCustomer: 2, reserved: 1 }
		);
		try {
			let running = 0;
			let peak = 0;
			const many = Array.from({ length: 8 }, (_, i) =>
				withPayerLock(
					shared,
					`cheqd1many${i}`,
					async () => {
						peak = Math.max(peak, ++running);
						await sleep(500);
						running--;
					},
					{ holder: { customerId: `many${i}`, network: 'testnet' } }
				)
			);
			await sleep(250);
			const quick = { lockTimeoutMs: 150 };
			const mainnet = { ...quick, holder: { customerId: 'paying', network: 'mainnet' } };
			expect(await withPayerLock(shared, 'cheqd1paying', async () => 'written', mainnet)).toBe('written');
			expect(await withPayerLock(shared, 'stripe-customer:cus_1', async () => 'synced', quick)).toBe('synced');
			await Promise.all(many);
			expect(peak).toBe(2);
		} finally {
			await shared.destroy();
		}
	});

	it('leaves lock connections for everyone else while many testnet status changes are stalled', async () => {
		const shared = createPayerLockSource(main, loadLockPoolSettings({}), loadLockShareSettings({}));
		let resume!: () => void;
		const stalled = new Promise<void>((resolve) => (resume = resolve));
		try {
			const { world, store } = newWorld();
			const customers = Array.from({ length: 8 }, (_, i) => ({ customerId: `status-${i}` }) as CustomerEntity);
			class LockingEngine extends FakeEngine {
				async setTokenStatus(...args: Parameters<FakeEngine['setTokenStatus']>) {
					const { customerId } = args[3];
					const network = args[0].split(':')[2];
					const write = () => super.setTokenStatus(...args);
					return withPayerLock(shared, `cheqd1${customerId}`, write, { holder: { customerId, network } });
				}
			}
			const agents = new AgentService({
				store,
				engineFor: async (customer) => new LockingEngine(world, customer.customerId) as never,
				withLock: (key, work, holder) => withPayerLock(shared, key, work, { holder, lockTimeoutMs: 30_000 }),
			});
			const ids: string[] = [];
			for (const [i, customer] of customers.entries()) {
				const { agentId } = await agents.register(customer, { name: 'a', network: 'testnet' });
				const account = `eip155:8453:0x${String(i).repeat(40)}`;
				await agents.bindPaymentAddress(customer, agentId, { account });
				ids.push(agentId);
			}
			world.beforeTokenStatus = () => stalled;
			const changes = customers.map((customer, i) => agents.update(customer, ids[i], { status: 'suspended' }));
			await sleep(1000);

			const quick = { lockTimeoutMs: 1500 };
			const mainnet = { customerId: 'paying', network: 'mainnet' };
			const prompt = await Promise.allSettled([
				withPayerLock(shared, 'stripe-customer:cus_2', async () => 'stripe', quick),
				withPayerLock(shared, 'credo-tenant:new', async () => 'tenant', quick),
				withPayerLock(shared, 'cheqd1paying2', async () => 'mainnet', { ...quick, holder: mainnet }),
				withPayerLock(shared, 'agent-status:paying:mainnet', async () => 'mainnet status', {
					...quick,
					holder: { ...mainnet, aroundWrites: true },
				}),
				withPayerLock(shared, 'cheqd1othertestnet', async () => 'testnet', {
					...quick,
					holder: { customerId: 'other', network: 'testnet' },
				}),
			]);
			expect(prompt.map((outcome) => (outcome.status === 'fulfilled' ? outcome.value : 'stuck'))).toEqual([
				'stripe',
				'tenant',
				'mainnet',
				'mainnet status',
				'testnet',
			]);
			resume();
			expect((await Promise.all(changes)).map((agent) => agent.status)).toEqual(Array(8).fill('suspended'));
		} finally {
			resume();
			await shared.destroy();
		}
	});
});
