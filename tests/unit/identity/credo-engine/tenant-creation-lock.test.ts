import { describe, expect, it, jest } from '@jest/globals';
import { DataSource } from 'typeorm';

jest.unstable_mockModule('../../../../src/database/connection/connection.js', () => ({
	Connection: { instance: { dbConnection: { options: { type: 'postgres' }, getRepository: () => ({}) } } },
}));
const { TypeOrmCredoEngineStore } = await import('../../../../src/services/identity/engine/credo/typeorm-store.js');
const { createPayerLockSource } = await import('../../../../src/services/identity/payer-lock-pool.js');

describe('tenant creation lock', () => {
	it('takes no main-pool connection, and one lock connection at a time, however many calls wait', async () => {
		let open = 0;
		let peak = 0;
		const lockSource = {
			options: { type: 'postgres' },
			transaction: jest.fn(),
			createQueryRunner: () => ({
				connect: async () => void (peak = Math.max(peak, ++open)),
				query: async () => [{ locked: true, pg_advisory_unlock: true }],
				release: async () => void open--,
			}),
		};
		const main = { options: { type: 'postgres' }, transaction: jest.fn() };
		const store = new TypeOrmCredoEngineStore(main as never, {} as never, () => lockSource as never);
		let running = 0;
		await Promise.all(
			Array.from({ length: 25 }, () =>
				store.withTenantCreationLock('c-1', async () => {
					expect(++running).toBe(1);
					await new Promise((resolve) => setTimeout(resolve, 1));
					running--;
				})
			)
		);
		expect(peak).toBe(1);
		expect(main.transaction).not.toHaveBeenCalled();
		expect(lockSource.transaction).not.toHaveBeenCalled();
	});

	// Set LEDGER_LOCK_TEST_DATABASE_URL to run against a real Postgres (see ledger-lock-postgres.test.ts)
	const url = process.env.LEDGER_LOCK_TEST_DATABASE_URL;
	(url ? it : it.skip)('lets 30 first calls finish on a main pool of 10', async () => {
		const main = new DataSource({ type: 'postgres', url, extra: { max: 10, connectionTimeoutMillis: 3000 } });
		await main.initialize();
		const source = createPayerLockSource(main, {
			max: 10,
			idleTimeoutMillis: 1000,
			connectionTimeoutMillis: 500,
		} as never);
		try {
			const store = new TypeOrmCredoEngineStore(main, {} as never, () => source);
			const started = Date.now();
			const work = () => store.withTenantCreationLock('c-1', () => main.query('SELECT 1'));
			await Promise.all(Array.from({ length: 30 }, work));
			expect(Date.now() - started).toBeLessThan(2500);
		} finally {
			await source.destroy();
			await main.destroy();
		}
	});
});
