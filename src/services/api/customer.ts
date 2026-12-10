import type { EntityManager, Repository } from 'typeorm';

import { Connection } from '../../database/connection/connection.js';
import { CustomerEntity } from '../../database/entities/customer.entity.js';
import { IdentityServiceStrategySetup } from '../identity/index.js';

import * as dotenv from 'dotenv';
import { PaymentAccountService } from './payment-account.js';
import { recordCustomerSource } from './customer-source.js';
import { CheqdNetwork } from '@cheqd/sdk';
import { v4 as uuidv4 } from 'uuid';
import type { UpdateCustomerEntity } from '../../types/customer.js';
import { SupportedKeyTypes } from '@veramo/utils';
dotenv.config();

export class CustomerService {
	public customerRepository: Repository<CustomerEntity>;

	// Get rid of such code and move it to the builder
	public static instance = new CustomerService();

	constructor() {
		this.customerRepository = Connection.instance.dbConnection.getRepository(CustomerEntity);
	}

	public async create(
		name: string,
		email: string,
		description?: string,
		paymentProviderId?: string,
		source?: string
	) {
		// The sequence for creating a customer is supposed to be:
		// 1. Create a new customer entity in the database;
		// 2. Create new cosmos keypair
		// 3. Get the cosmos address from the keypair
		// 4. Create a new payment account entity in the database

		if (await this.isExist({ email: email })) {
			throw new Error(`Cannot create a new customer since the customer with same name ${name} already exists`);
		}
		const customerEntity = new CustomerEntity(uuidv4(), name, email, description, paymentProviderId);
		// Where the account came from (#868). The caller has already validated it.
		if (source) customerEntity.source = source;
		await this.customerRepository.insert(customerEntity);

		// Create a new Cosmos account for the customer and make a link with customer entity;
		const key = await new IdentityServiceStrategySetup(name).agent.createKey(
			SupportedKeyTypes.Secp256k1,
			customerEntity
		);
		await PaymentAccountService.instance.create(CheqdNetwork.Testnet, true, customerEntity, key);
		return customerEntity;
	}

	public async update(customer: UpdateCustomerEntity) {
		const { customerId, name, email, description, paymentProviderId } = customer;

		const existingCustomer = await this.customerRepository.findOneBy({ customerId });
		if (!existingCustomer) {
			throw new Error(`CustomerId not found`);
		}
		if (name) {
			existingCustomer.name = name;
		}

		if (email) {
			existingCustomer.email = email;
		}

		if (description) {
			existingCustomer.description = description;
		}

		if (paymentProviderId) {
			existingCustomer.paymentProviderId = paymentProviderId;
		}
		return await this.customerRepository.save(existingCustomer);
	}

	/** Stores the account's source once, within the record window (see recordCustomerSource). */
	public async recordSource(customerId: string, source: string, createdSince: Date): Promise<boolean> {
		return recordCustomerSource(this.customerRepository, customerId, source, createdSince);
	}

	public async get(customerId?: string) {
		return this.customerRepository.findOneBy({ customerId });
	}

	public async findOne(name?: string) {
		return await this.customerRepository.findOne({
			where: { name },
		});
	}

	public async find(where: Record<string, unknown>) {
		try {
			return await this.customerRepository.find({
				where: where,
			});
		} catch {
			return [];
		}
	}

	public async findbyPaymentProviderId(paymentProviderId: string) {
		return await this.customerRepository.findOne({
			where: { paymentProviderId: paymentProviderId },
		});
	}

	public async isExist(where: Record<string, unknown>) {
		try {
			return (await this.customerRepository.findOne({ where })) ? true : false;
		} catch {
			return false;
		}
	}

	/**
	 * Permanently deletes a customer and, via FK cascade, every row owned by it (user, paymentAccount, key,
	 * subscription, identifier, issuedCredential, resource, statusRegistry, payment, operation, apiKey, claim,
	 * faucetRequest, providerConfiguration). Does not touch Stripe or Logto — callers are responsible for
	 * cancelling any subscription and deleting the Logto user before calling this, since neither can be
	 * undone by re-inserting the row.
	 *
	 * Two kinds of row are outside the cascade, so they are handled first, in the same transaction:
	 * - Veramo's `credential`, `claim` and `message` rows name a subject or recipient identifier without belonging
	 *   to any customer, and those foreign keys do not cascade. A credential another account issued to one of this
	 *   customer's DIDs is that account's record: it stays, without the link to the identifier being deleted.
	 *   Before this, such a row made the whole deletion fail.
	 * - Veramo's `private-key` store has no foreign key, so this customer's private keys are deleted by key id. The
	 *   Credo engine keeps its signing keys there too, under the same key ids.
	 *
	 * `beforeCommit` runs last, inside the transaction, with the customer's Credo tenant id (or null): the caller
	 * deletes the tenant there, so if that fails the database delete is rolled back and the account stays whole.
	 */
	public async delete(
		customer: CustomerEntity,
		options: { beforeCommit?: (credoTenantId: string | null) => Promise<void> } = {}
	): Promise<boolean> {
		return this.customerRepository.manager.transaction((manager) =>
			CustomerService.deleteWithin(manager, customer, options)
		);
	}

	/**
	 * Deletes the customer inside a transaction the caller already holds, so the self-service and staff deletes run the
	 * same steps: clear the links Veramo's tables hold to the customer's DIDs (their foreign keys don't cascade), delete
	 * its private keys, delete the row (cascading the rest), then `beforeCommit` with its Credo tenant id. Returns false
	 * if there is no such customer.
	 */
	public static async deleteWithin(
		manager: EntityManager,
		customer: CustomerEntity,
		options: { beforeCommit?: (credoTenantId: string | null) => Promise<void> } = {}
	): Promise<boolean> {
		const { customerId } = customer;
		// Locked, so no tenant can be created for this customer while it is being deleted
		const [row] = await manager.query('SELECT "credoTenantId" FROM "customer" WHERE "customerId" = $1 FOR UPDATE', [
			customerId,
		]);
		if (!row) return false;
		const ownDids = 'SELECT "did" FROM "identifier" WHERE "customerId" = $1';
		for (const [table, column] of [
			['credential', 'subjectDid'],
			['claim', 'subjectDid'],
			['message', 'toDid'],
			['message', 'fromDid'],
		]) {
			await manager.query(`UPDATE "${table}" SET "${column}" = NULL WHERE "${column}" IN (${ownDids})`, [
				customerId,
			]);
		}
		await manager.query(
			'DELETE FROM "private-key" WHERE "alias" IN (SELECT "kid" FROM "key" WHERE "customerId" = $1)',
			[customerId]
		);
		const result = await manager.getRepository(CustomerEntity).delete({ customerId });
		if ((result.affected ?? 0) === 0) return false;
		await options.beforeCommit?.(row.credoTenantId ?? null);
		return true;
	}
}
