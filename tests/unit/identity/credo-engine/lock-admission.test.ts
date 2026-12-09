import { describe, expect, it } from '@jest/globals';
import { loadLockShareSettings } from '../../../../src/database/config/pool-config.js';
import { createLockAdmission, type LockHolder } from '../../../../src/services/identity/lock-admission.js';
import {
	LedgerUnavailableError,
	LockPoolBusyError,
	withPayerLock,
	type LockDataSource,
} from '../../../../src/services/identity/ledger-lock.js';

const on = (network: string) => (customerId: string) => ({ customerId, network }) satisfies LockHolder;
const testnet = on('testnet');
const mainnet = on('mainnet');
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('lock share settings', () => {
	it('has defaults, reads the environment and refuses nonsense', () => {
		expect(loadLockShareSettings({})).toEqual({ maxPerCustomer: 2, reserved: 2 });
		expect(
			loadLockShareSettings({
				EXTERNAL_DB_LOCK_POOL_MAX_PER_CUSTOMER: '1',
				EXTERNAL_DB_LOCK_POOL_RESERVED: '0',
			})
		).toEqual({ maxPerCustomer: 1, reserved: 0 });
		expect(() => loadLockShareSettings({ EXTERNAL_DB_LOCK_POOL_MAX_PER_CUSTOMER: '0' })).toThrow('at least 1');
	});
});

describe('lock admission', () => {
	it('keeps billing and store creation to half the pool, so ledger writes always get a place', async () => {
		const admission = createLockAdmission({ max: 10, maxPerCustomer: 2, reserved: 2 });
		const held = await Promise.all(Array.from({ length: 5 }, () => admission.acquire(undefined, 0)));
		expect(held.every(Boolean)).toBe(true);
		expect(await admission.acquire(undefined, 5)).toBeNull();
		expect(await admission.acquire(mainnet('a'), 0)).not.toBeNull();

		const next = admission.acquire(undefined, 1000);
		held[0]?.();
		expect(await next).not.toBeNull();
	});

	it('holds a customer to its cap and lets others past', async () => {
		const admission = createLockAdmission({ max: 10, maxPerCustomer: 1, reserved: 2 });
		const release = await admission.acquire(testnet('a'), 0);
		expect(release).not.toBeNull();
		expect(await admission.acquire(mainnet('a'), 5)).toBeNull();
		expect(await admission.acquire(mainnet('b'), 0)).not.toBeNull();
		release?.();
		release?.(); // releasing twice frees one place only
		expect(await admission.acquire(mainnet('a'), 0)).not.toBeNull();
		expect(await admission.acquire(testnet('a'), 5)).toBeNull();
	});

	it('holds at most two locks around ledger writes, one of them on testnet, within the ledger limits', async () => {
		const admission = createLockAdmission({ max: 10, maxPerCustomer: 1, reserved: 2 });
		const around = (holder: LockHolder) => ({ ...holder, aroundWrites: true });
		expect(await admission.acquire(around(testnet('a')), 0)).not.toBeNull();
		expect(await admission.acquire(around(testnet('b')), 5)).toBeNull();
		expect(await admission.acquire(around(mainnet('b')), 0)).not.toBeNull();
		expect(await admission.acquire(around(mainnet('c')), 5)).toBeNull();
		// The write inside is the customer's one allowed write; with the lock around it testnet has its six
		for (const id of ['a', 'd', 'e', 'f', 'g']) expect(await admission.acquire(testnet(id), 0)).not.toBeNull();
		expect(await admission.acquire(testnet('h'), 5)).toBeNull();
		expect(await admission.acquire(mainnet('m'), 0)).not.toBeNull();
		expect(await admission.acquire(mainnet('n'), 5)).toBeNull();
		// None of it is taken from billing and store creation
		for (let i = 0; i < 5; i++) expect(await admission.acquire(undefined, 0)).not.toBeNull();
	});

	it('lets in the write that a lock is held around, however small the pool', async () => {
		for (const max of [2, 3, 4, 5]) {
			const admission = createLockAdmission({ max, maxPerCustomer: 1, reserved: 2 });
			expect(await admission.acquire({ ...testnet('a'), aroundWrites: true }, 0)).not.toBeNull();
			expect(await admission.acquire(testnet('a'), 0)).not.toBeNull();
		}
	});

	it('keeps places free of testnet writes, and of ledger writes altogether', async () => {
		const admission = createLockAdmission({ max: 10, maxPerCustomer: 2, reserved: 2 });
		for (let i = 0; i < 6; i++) expect(await admission.acquire(testnet(`t${i}`), 0)).not.toBeNull();
		expect(await admission.acquire(testnet('t6'), 5)).toBeNull();
		for (let i = 0; i < 2; i++) expect(await admission.acquire(mainnet(`m${i}`), 0)).not.toBeNull();
		expect(await admission.acquire(mainnet('m2'), 5)).toBeNull();
	});

	it('serves waiters in arrival order, passing over one whose own limit is reached', async () => {
		const admission = createLockAdmission({ max: 2, maxPerCustomer: 1, reserved: 0 });
		const a = await admission.acquire(testnet('a'), 0);
		const b = await admission.acquire(testnet('b'), 0);
		const order: string[] = [];
		const wait = (name: string) =>
			void admission.acquire(testnet(name), 1000).then((release) => {
				order.push(name);
				return release;
			});
		wait('a');
		wait('c');
		wait('d');
		b?.();
		await tick();
		expect(order).toEqual(['c']);
		a?.();
		await tick();
		expect(order).toEqual(['c', 'a']);
	});

	it('still serves every kind of write from a pool of one', async () => {
		const admission = createLockAdmission({ max: 1, maxPerCustomer: 2, reserved: 2 });
		(await admission.acquire(testnet('a'), 0))?.();
		expect(await admission.acquire(mainnet('b'), 0)).not.toBeNull();
	});
});

describe('withPayerLock on a shared pool', () => {
	/** A pool of `max` connections, where `elsewhere` addresses are locked by another instance. */
	function pool(max: number, elsewhere = new Set<string>()): LockDataSource {
		let open = 0;
		return {
			options: { type: 'postgres' },
			admission: createLockAdmission({ max, maxPerCustomer: 2, reserved: 2 }),
			transaction: async (work) => work({ query: async () => [] }),
			createQueryRunner() {
				let connected = false;
				return {
					async connect() {
						if (open >= max) throw new LockPoolBusyError();
						open++;
						connected = true;
					},
					query: async (sql, parameters) =>
						sql.includes('pg_try_advisory_lock')
							? [{ locked: !elsewhere.has(String(parameters?.[0])) }]
							: [],
					async release() {
						if (connected) open--;
						connected = false;
					},
				};
			},
		};
	}
	const quick = { lockTimeoutMs: 50 };

	it('leaves connections for mainnet writes and billing events while many accounts hold testnet writes', async () => {
		const source = pool(10);
		let finish = () => {};
		const gate = new Promise<void>((resolve) => (finish = resolve));
		const held = Array.from({ length: 20 }, (_, i) =>
			withPayerLock(source, `cheqd1many${i}`, () => gate, { holder: testnet(`many${i}`), lockTimeoutMs: 5000 })
		);
		await tick();
		expect(
			await withPayerLock(source, 'cheqd1paying', async () => 'written', { ...quick, holder: mainnet('paying') })
		).toBe('written');
		expect(await withPayerLock(source, 'stripe-customer:cus_1', async () => 'synced', quick)).toBe('synced');
		finish();
		await Promise.all(held);
	});

	it('answers LedgerUnavailable when no place comes free in time, and frees the payer queue', async () => {
		const source = pool(3); // one testnet place
		let finish = () => {};
		const held = withPayerLock(source, 'cheqd1h', () => new Promise<void>((r) => (finish = r)), {
			holder: testnet('h'),
		});
		await tick();
		const late = () => withPayerLock(source, 'cheqd1late', async () => 'ok', { ...quick, holder: testnet('late') });
		await expect(late()).rejects.toBeInstanceOf(LedgerUnavailableError);
		finish();
		await held;
		expect(await late()).toBe('ok');
	});

	it('gives the place back between attempts at a lock another instance holds, and after a failed write', async () => {
		const source = pool(3, new Set(['cheqd1elsewhere']));
		const blocked = withPayerLock(source, 'cheqd1elsewhere', async () => 'never', {
			holder: testnet('x'),
			lockTimeoutMs: 400,
		}).catch((error) => error);
		await tick();
		const failing = withPayerLock(source, 'cheqd1fails', async () => Promise.reject(new Error('boom')), {
			holder: testnet('y'),
			lockTimeoutMs: 300,
		});
		await expect(failing).rejects.toThrow('boom');
		expect(
			await withPayerLock(source, 'cheqd1ok', async () => 'ok', { holder: testnet('z'), lockTimeoutMs: 300 })
		).toBe('ok');
		expect(await blocked).toBeInstanceOf(LedgerUnavailableError);
	});
});
