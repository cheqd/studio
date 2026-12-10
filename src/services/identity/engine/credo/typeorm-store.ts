import type { DataSource, FindOptionsRelations, FindOptionsWhere } from 'typeorm';
import { LessThanOrEqual } from 'typeorm';
import type { AbstractPrivateKeyStore } from '@veramo/key-manager';
import { CustomerEntity } from '../../../../database/entities/customer.entity.js';
import { IdentifierEntity } from '../../../../database/entities/identifier.entity.js';
import { KeyEntity } from '../../../../database/entities/key.entity.js';
import { PaymentAccountEntity } from '../../../../database/entities/payment.account.entity.js';
import { ResourceEntity } from '../../../../database/entities/resource.entity.js';
import type { ListDIDRequestOptions, ListDidsResponseBody } from '../../../../types/did.js';
import type { ListResourceOptions, ListResourceResponse } from '../../../../types/resource.js';
import { withPayerLock, type LockDataSource } from '../../ledger-lock.js';
import { sharedPayerLockSource } from '../../payer-lock-pool.js';
import type { EngineIdentifier, EngineKeyInfo } from '../types.js';
import { CredoOwnershipError } from './errors.js';
import type { CredentialResourcePage, CredentialResourceQuery, CredentialResourceRow } from './credential-ports.js';
import { ED25519_META } from '../key-response.js';
import type { CredoEngineStore, IdentifierRecord, PayerAccount, StoredKey } from './ports.js';

const toStoredKey = (key: KeyEntity): StoredKey => ({
	kid: key.kid,
	type: key.type,
	publicKeyHex: key.publicKeyHex,
	kms: key.kms,
	meta: (key.meta as StoredKey['meta']) ?? null,
	publicKeyAlias: key.publicKeyAlias,
	createdAt: key.createdAt,
});

/**
 * The Credo engine's persistence on Studio's own tables (`customer`, `key`, `identifier`, `resource`,
 * `paymentAccount`) and Veramo's private key table. Every customer-scoped read filters on the customer in the
 * query and decides from `count` or one filtered row, never from the shape of a result.
 */
export class TypeOrmCredoEngineStore implements CredoEngineStore {
	constructor(
		private readonly dataSource: DataSource,
		private readonly privateKeyStore: Pick<AbstractPrivateKeyStore, 'getKey'>,
		private readonly lockSource: () => LockDataSource = sharedPayerLockSource
	) {}

	// --- Tenants

	async readTenantId(customerId: string): Promise<string | null> {
		const rows: { credoTenantId: string | null }[] = await this.dataSource.query(
			`SELECT "credoTenantId" FROM "customer" WHERE "customerId" = $1`,
			[customerId]
		);
		if (rows.length === 0) throw new Error('Customer not found');
		return rows[0].credoTenantId ?? null;
	}

	async writeTenantId(customerId: string, tenantId: string): Promise<void> {
		const result = await this.dataSource
			.getRepository(CustomerEntity)
			.createQueryBuilder()
			.update()
			.set({ credoTenantId: tenantId })
			.where(`"customerId" = :customerId AND "credoTenantId" IS NULL`, { customerId })
			.execute();
		if (result.affected !== 1) throw new Error('The customer already has a Credo tenant, or does not exist');
	}

	/**
	 * The lock ledger writes use: callers wait in memory, and the one that runs holds a connection of the lock pool. A
	 * lock in a transaction kept a main-pool connection for every waiting call, so a new customer's first ten calls at
	 * once took the whole pool, and the one creating the tenant could not finish.
	 */
	withTenantCreationLock<T>(customerId: string, work: () => Promise<T>): Promise<T> {
		return withPayerLock(this.lockSource(), `credo-tenant:${customerId}`, work);
	}

	async findCustomerIdByTenantId(tenantId: string): Promise<string | null> {
		const rows: { customerId: string }[] = await this.dataSource.query(
			`SELECT "customerId" FROM "customer" WHERE "credoTenantId" = $1`,
			[tenantId]
		);
		return rows.length === 1 ? rows[0].customerId : null;
	}

	// --- Keys

	async findOwnedKey(customerId: string, by: { kid: string } | { publicKeyHex: string }): Promise<StoredKey | null> {
		const key = await this.dataSource
			.getRepository(KeyEntity)
			.findOne({ where: { ...by, customer: { customerId } } as FindOptionsWhere<KeyEntity> });
		return key ? toStoredKey(key) : null;
	}

	async insertOwnedKey(customerId: string, key: StoredKey): Promise<void> {
		const repository = this.dataSource.getRepository(KeyEntity);
		const existing = await repository.findOne({ where: { kid: key.kid }, relations: { customer: true } });
		if (existing) {
			// Never move a key between customers: that would hand one customer another's signing key
			if (existing.customer?.customerId !== customerId) throw new CredoOwnershipError(`Key ${key.kid}`);
			return;
		}
		const entity = new KeyEntity(key.kid, key.type as KeyEntity['type'], key.publicKeyHex);
		entity.kms = key.kms ?? 'postgres';
		// The row Veramo would have written: the key and DID routes return it as it is, whichever engine made the key
		entity.meta = (key.meta as KeyEntity['meta']) ?? (key.type === 'Ed25519' ? { ...ED25519_META } : null);
		entity.publicKeyAlias = null as unknown as string;
		entity.customer = { customerId } as CustomerEntity;
		await repository.insert(entity);
	}

	async finaliseOwnedKey(customerId: string, kid: string, alias?: string): Promise<StoredKey | null> {
		const repository = this.dataSource.getRepository(KeyEntity);
		const key = await repository.findOne({ where: { kid, customer: { customerId } } });
		if (!key) return null;
		if (alias) key.publicKeyAlias = alias;
		key.createdAt = new Date();
		return toStoredKey(await repository.save(key));
	}

	async readOwnedPrivateKey(
		customerId: string,
		kid: string
	): Promise<{ alias: string; privateKeyHex: string } | null> {
		// Ownership first, from the customer-scoped `key` row: the private key table has no customer column
		if (!(await this.findOwnedKey(customerId, { kid }))) return null;
		try {
			const stored = await this.privateKeyStore.getKey({ alias: kid });
			return stored?.privateKeyHex ? { alias: stored.alias, privateKeyHex: stored.privateKeyHex } : null;
		} catch {
			// Veramo throws when the alias is unknown
			return null;
		}
	}

	async deleteUnlinkedOwnedKey(customerId: string, kid: string): Promise<boolean> {
		const result = await this.dataSource
			.getRepository(KeyEntity)
			.createQueryBuilder()
			.delete()
			.where(`"kid" = :kid AND "customerId" = :customerId AND "identifierDid" IS NULL`, { kid, customerId })
			.execute();
		return result.affected === 1;
	}

	// --- DIDs

	async isDidOwned(customerId: string, did: string): Promise<boolean> {
		const count = await this.dataSource
			.getRepository(IdentifierEntity)
			.count({ where: { did, customer: { customerId } } });
		return count > 0;
	}

	async getIdentifier(customerId: string, did: string): Promise<EngineIdentifier | null> {
		const identifier = await this.dataSource.getRepository(IdentifierEntity).findOne({
			where: { did, customer: { customerId } },
			relations: { keys: true, services: true },
		});
		return identifier ? this.toEngineIdentifier(identifier) : null;
	}

	async saveIdentifier(customerId: string, record: IdentifierRecord): Promise<EngineIdentifier> {
		await this.dataSource.transaction(async (manager) => {
			const repository = manager.getRepository(IdentifierEntity);
			const existing = await repository.findOne({ where: { did: record.did }, relations: { customer: true } });
			if (existing && existing.customer?.customerId !== customerId) throw new CredoOwnershipError(record.did);

			const entity = existing ?? new IdentifierEntity();
			entity.did = record.did;
			entity.provider = record.provider;
			entity.controllerKeyId = record.controllerKeyId ?? existing?.controllerKeyId;
			entity.customer = { customerId } as CustomerEntity;
			entity.engine = existing?.engine ?? 'credo';
			await repository.save(entity);

			// Link the signing keys to the identifier, only keys this customer owns
			for (const kid of record.keyIds) {
				await manager.query(`UPDATE "key" SET "identifierDid" = $1 WHERE "kid" = $2 AND "customerId" = $3`, [
					record.did,
					kid,
					customerId,
				]);
			}

			// Replace the service rows with the ones in the current document
			await manager.query(`DELETE FROM "service" WHERE "identifierDid" = $1`, [record.did]);
			for (const service of record.services) {
				const endpoint = service.serviceEndpoint;
				await manager.query(
					`INSERT INTO "service" ("id", "type", "serviceEndpoint", "description", "identifierDid") VALUES ($1, $2, $3, $4, $5)`,
					[
						String(service.id).startsWith('#') ? `${record.did}${service.id}` : String(service.id),
						String(service.type),
						typeof endpoint === 'string' ? endpoint : JSON.stringify(endpoint),
						(service.description as string | undefined) ?? null,
						record.did,
					]
				);
			}
		});
		const saved = await this.getIdentifier(customerId, record.did);
		if (!saved) throw new CredoOwnershipError(record.did);
		return saved;
	}

	async listIdentifiers(customerId: string, options: ListDIDRequestOptions): Promise<ListDidsResponseBody> {
		const where: FindOptionsWhere<IdentifierEntity> = { customer: { customerId } };
		if (options.network) where.provider = `did:cheqd:${options.network}`;
		if (options.createdAt) where.saveDate = LessThanOrEqual(new Date(options.createdAt));

		const withServices = options.metadata === 'true';
		const [entities, total] = await this.dataSource.getRepository(IdentifierEntity).findAndCount({
			where,
			relations: withServices ? { services: true } : undefined,
			skip: options.page && options.limit ? (options.page - 1) * options.limit : 0,
			take: options.limit,
		});

		if (withServices) {
			entities.forEach(
				(entity) =>
					(entity.services = entity.services.map((service) => {
						service.serviceEndpoint =
							typeof service.serviceEndpoint === 'string' && /^[{[]/.test(service.serviceEndpoint.trim())
								? JSON.parse(service.serviceEndpoint)
								: service.serviceEndpoint;
						return service;
					}))
			);
			return { total, dids: entities } as unknown as ListDidsResponseBody;
		}
		return { total, dids: entities.map((entity) => entity.did) };
	}

	private toEngineIdentifier(identifier: IdentifierEntity): EngineIdentifier {
		return {
			did: identifier.did,
			provider: identifier.provider,
			alias: identifier.alias,
			controllerKeyId: identifier.controllerKeyId,
			keys: (identifier.keys ?? []).map((key) => ({
				kid: key.kid,
				kms: key.kms,
				type: key.type,
				publicKeyHex: key.publicKeyHex,
				meta: (key.meta as EngineKeyInfo['meta']) ?? null,
			})),
			services: (identifier.services ?? []).map((service) => ({
				id: service.id,
				type: service.type,
				serviceEndpoint: /^[{[]/.test(service.serviceEndpoint.trim())
					? JSON.parse(service.serviceEndpoint)
					: service.serviceEndpoint,
				...(service.description ? { description: service.description } : {}),
			})) as EngineIdentifier['services'],
		};
	}

	// --- Resources

	async listResources(customerId: string, options: ListResourceOptions): Promise<ListResourceResponse> {
		const filter: Record<string, unknown> = {
			resourceName: options.resourceName,
			resourceType: options.resourceType,
			createdAt: options.createdAt ? LessThanOrEqual(options.createdAt) : undefined,
			customer: { customerId },
			encrypted: options.encrypted,
		};
		if (options.did || options.network) {
			filter.identifier = {
				...(options.did && { did: options.did }),
				...(options.network && { provider: `did:cheqd:${options.network}` }),
			};
		}
		const relations: FindOptionsRelations<ResourceEntity> = { identifier: true };
		const [resources, total] = await this.dataSource.getRepository(ResourceEntity).findAndCount({
			where: filter as FindOptionsWhere<ResourceEntity>,
			relations,
			skip: options.page && options.limit ? (options.page - 1) * options.limit : 0,
			take: options.limit,
		});
		return {
			total,
			resources: resources.map((r) => ({
				resourceId: r.resourceId,
				resourceName: r.resourceName,
				resourceType: r.resourceType,
				mediaType: r.mediaType,
				previousVersionId: r.previousVersionId,
				nextVersionId: r.nextVersionId,
				did: r.identifier.did,
				encrypted: r.encrypted,
			})),
		};
	}

	// --- Credential resources

	async listCredentialResources(
		customerId: string,
		options: CredentialResourceQuery
	): Promise<CredentialResourcePage> {
		const where = options.resourceTypes.map(
			(resourceType): FindOptionsWhere<ResourceEntity> => ({
				customer: { customerId },
				resourceType,
				...(options.issuerId ? { identifier: { did: options.issuerId } } : {}),
			})
		);
		const [resources, total] = await this.dataSource.getRepository(ResourceEntity).findAndCount({
			where,
			relations: { identifier: true },
			skip: options.page && options.limit ? (options.page - 1) * options.limit : 0,
			take: options.limit,
		});
		return { total, resources: resources.map((r) => ({ did: r.identifier.did, resourceId: r.resourceId })) };
	}

	async findOwnedResource(customerId: string, resourceId: string): Promise<CredentialResourceRow | null> {
		// A resource id that is not a UUID cannot exist (the column is a uuid) and would make Postgres raise
		if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resourceId)) return null;
		const resource = await this.dataSource.getRepository(ResourceEntity).findOne({
			where: { resourceId, customer: { customerId } },
			relations: { identifier: true },
		});
		return resource ? { did: resource.identifier.did, resourceId: resource.resourceId } : null;
	}

	async findLatestResourcesVersionsByType(
		customerId: string,
		resourceType: string,
		network?: string,
		did?: string,
		page?: number,
		limit?: number
	): Promise<ListResourceResponse> {
		// Studio's own latest-version query, the one the Veramo engine reads: the table is not engine-specific
		// Imported here so that loading the store does not need Studio's database connection
		const { ResourceService } = await import('../../../api/resource.js');
		const { resources, total } = await ResourceService.instance.findLatestVersionsByType(
			resourceType,
			{ customerId } as CustomerEntity,
			network,
			did,
			page,
			limit,
			{ identifier: true }
		);
		return {
			total,
			resources: resources.map((r) => ({
				resourceId: r.resourceId,
				resourceName: r.resourceName,
				resourceType: r.resourceType,
				mediaType: r.mediaType,
				previousVersionId: r.previousVersionId,
				nextVersionId: r.nextVersionId,
				did: r.identifier.did,
				encrypted: r.encrypted,
			})),
		};
	}

	// --- Payment accounts

	async findPayerAccount(customerId: string, network: string): Promise<PayerAccount | null> {
		const account = await this.dataSource.getRepository(PaymentAccountEntity).findOne({
			where: { customer: { customerId }, namespace: network },
			relations: { key: true },
		});
		return account ? { address: account.address, kid: account.key.kid } : null;
	}

	async readPayerPrivateKeyHex(kid: string): Promise<string | null> {
		try {
			return (await this.privateKeyStore.getKey({ alias: kid }))?.privateKeyHex ?? null;
		} catch {
			// Veramo throws when the alias is unknown
			return null;
		}
	}
}
