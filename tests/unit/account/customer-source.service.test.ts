import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { DataSource } from 'typeorm';
import { CustomerEntity } from '../../../src/database/entities/customer.entity.js';
import { recordCustomerSource } from '../../../src/services/api/customer-source.js';

/**
 * Integration test for recording an account's source (#868) once. It needs a real Postgres and is skipped unless
 * FAUCET_TEST_DATABASE_URL is set; the database is disposable (see faucet-request.service.test.ts for the command).
 */
const databaseUrl = process.env.FAUCET_TEST_DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase('recordCustomerSource (Postgres)', () => {
	let dataSource: DataSource;
	let counter = 0;

	const newCustomer = async (createdAt = new Date()): Promise<CustomerEntity> => {
		const repository = dataSource.getRepository(CustomerEntity);
		const customer = await repository.save(
			new CustomerEntity(undefined as unknown as string, 'Test', `source-${Date.now()}-${counter++}@example.com`)
		);
		await repository.update({ customerId: customer.customerId }, { createdAt });
		return customer;
	};
	const sourceOf = async (customerId: string) =>
		(await dataSource.getRepository(CustomerEntity).findOneByOrFail({ customerId })).source ?? null;

	beforeAll(async () => {
		dataSource = new DataSource({
			type: 'postgres',
			url: databaseUrl,
			entities: [CustomerEntity],
			synchronize: true,
		});
		await dataSource.initialize();
	}, 60_000);

	afterAll(async () => {
		await dataSource?.destroy();
	});

	it('stores the source on a new account that has none', async () => {
		const customer = await newCustomer();
		const since = new Date(Date.now() - 60_000);
		await expect(
			recordCustomerSource(dataSource.getRepository(CustomerEntity), customer.customerId, 'docs-credo', since)
		).resolves.toBe(true);
		expect(await sourceOf(customer.customerId)).toBe('docs-credo');
	});

	it('never replaces a stored source', async () => {
		const customer = await newCustomer();
		const repository = dataSource.getRepository(CustomerEntity);
		const since = new Date(Date.now() - 60_000);
		await recordCustomerSource(repository, customer.customerId, 'docs-credo', since);
		await expect(recordCustomerSource(repository, customer.customerId, 'docs-veramo', since)).resolves.toBe(false);
		expect(await sourceOf(customer.customerId)).toBe('docs-credo');
	});

	it('leaves an account created before the window alone', async () => {
		const customer = await newCustomer(new Date('2026-01-01T00:00:00Z'));
		const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
		await expect(
			recordCustomerSource(dataSource.getRepository(CustomerEntity), customer.customerId, 'docs-credo', since)
		).resolves.toBe(false);
		expect(await sourceOf(customer.customerId)).toBeNull();
	});

	it('lets only one of two concurrent calls write', async () => {
		const customer = await newCustomer();
		const repository = dataSource.getRepository(CustomerEntity);
		const since = new Date(Date.now() - 60_000);
		const results = await Promise.all([
			recordCustomerSource(repository, customer.customerId, 'docs-credo', since),
			recordCustomerSource(repository, customer.customerId, 'docs-veramo', since),
		]);
		expect(results.filter(Boolean)).toHaveLength(1);
		expect(['docs-credo', 'docs-veramo']).toContain(await sourceOf(customer.customerId));
	});

	it('touches no other account', async () => {
		const target = await newCustomer();
		const other = await newCustomer();
		await recordCustomerSource(
			dataSource.getRepository(CustomerEntity),
			target.customerId,
			'docs-credo',
			new Date(Date.now() - 60_000)
		);
		expect(await sourceOf(other.customerId)).toBeNull();
	});
});
