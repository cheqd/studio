import type { FindOptionsOrder, FindOptionsRelations, FindOptionsWhere, Repository } from 'typeorm';
import { MoreThan } from 'typeorm';
import type { CustomerEntity } from '../../database/entities/customer.entity.js';
import type { UserEntity } from '../../database/entities/user.entity.js';
import type { APIServiceOptions } from '../../types/admin.js';
import { decodeJWT } from 'did-jwt';
import bcrypt from 'bcrypt';
import { randomBytes, createHmac } from 'crypto';
import { SecretBox } from '@veramo/kms-local';
import { Connection } from '../../database/connection/connection.js';
import { APIKeyEntity } from '../../database/entities/api.key.entity.js';
import { API_SECRET_KEY_LENGTH, API_KEY_PREFIX } from '../../types/constants.js';
import { sha256 } from '../../utils/index.js';
import { InvalidAPIKeyError } from './api-key-errors.js';
import { defaultAPIKeyExpiry, isAPIKeyExpired } from './api-key-expiry.js';
import * as dotenv from 'dotenv';
dotenv.config();

export class APIKeyService {
	public apiKeyRepository: Repository<APIKeyEntity>;
	private secretBox: SecretBox;

	public static instance = new APIKeyService();

	constructor() {
		this.apiKeyRepository = Connection.instance.dbConnection.getRepository(APIKeyEntity);
		this.secretBox = new SecretBox(process.env.EXTERNAL_DB_ENCRYPTION_KEY);
	}

	// ToDo: Maybe we also need to store not the API key but the hash of it?
	// But in that case the API key will be shown once and then it will be lost.

	public async create(
		apiKey: string,
		name: string,
		user: UserEntity,
		customer: CustomerEntity,
		expiresAt?: Date,
		revoked = false,
		options?: APIServiceOptions
	): Promise<APIKeyEntity> {
		const { decryptionNeeded } = options || {};
		if (!apiKey) {
			throw new Error('API key is not specified');
		}

		// fingerprint
		const fingerprint = sha256(apiKey);

		// slow - hash
		const apiKeyHash = await APIKeyService.hashAPIKey(apiKey);

		if (!name) {
			throw new Error('API key name is not specified');
		}
		if (!user) {
			throw new Error('API key user is not specified');
		}
		if (!expiresAt) {
			expiresAt = defaultAPIKeyExpiry();
		}

		// encrypt the key
		const encryptedAPIKey = await this.encryptAPIKey(apiKey);

		// Create entity
		const apiKeyEntity = new APIKeyEntity(
			apiKeyHash,
			encryptedAPIKey,
			name,
			expiresAt,
			customer,
			user,
			revoked,
			fingerprint
		);
		const apiKeyRecord = (await this.apiKeyRepository.insert(apiKeyEntity)).identifiers[0];
		if (!apiKeyRecord) throw new Error(`Cannot create a new API key`);

		if (decryptionNeeded) {
			apiKeyEntity.apiKey = apiKey;
		}
		return apiKeyEntity;
	}

	/** How many keys of this customer are usable now: not revoked and not yet expired. */
	public async countActive(customer: CustomerEntity, now: Date = new Date()): Promise<number> {
		return await this.apiKeyRepository.count({
			where: { customer: { customerId: customer.customerId }, revoked: false, expiresAt: MoreThan(now) },
		});
	}

	public async update(
		item: {
			apiKey: string;
			name?: string;
			expiresAt?: Date;
			revoked?: boolean;
			customer?: CustomerEntity;
			user?: UserEntity;
		},
		options?: APIServiceOptions
	) {
		const { apiKey, ...changes } = item;
		const existingAPIKey = await this.get(apiKey);

		if (!existingAPIKey) {
			throw new Error(`API key not found`);
		}
		return this.updateEntity(existingAPIKey, changes, options);
	}

	/** Applies changes to a key already looked up (and checked) by the caller. */
	public async updateEntity(
		existingAPIKey: APIKeyEntity,
		changes: {
			name?: string;
			expiresAt?: Date;
			revoked?: boolean;
			customer?: CustomerEntity;
			user?: UserEntity;
		},
		options?: APIServiceOptions
	) {
		const { name, expiresAt, customer, revoked, user } = changes;
		const { decryptionNeeded } = options || {};
		if (name) {
			existingAPIKey.name = name;
		}
		if (expiresAt) {
			existingAPIKey.expiresAt = expiresAt;
		}
		if (customer) {
			existingAPIKey.customer = customer;
		}
		if (user) {
			existingAPIKey.user = user;
		}
		if (revoked) {
			existingAPIKey.revoked = revoked;
		}

		const entity = await this.apiKeyRepository.save(existingAPIKey);
		if (entity && decryptionNeeded) {
			entity.apiKey = await this.decryptAPIKey(existingAPIKey.apiKey);
		}
		return entity;
	}

	public async revoke(apiKey: string, options?: APIServiceOptions) {
		return this.update(
			{
				apiKey: apiKey,
				revoked: true,
			},
			options
		);
	}

	/**
	 * A key with all but a few characters hidden, for lists and other responses after creation: the prefix, then the
	 * first and last four characters of the secret part. A value too short to hide safely shows only the prefix.
	 */
	public static maskAPIKey(apiKey: string): string {
		const prefix = `${API_KEY_PREFIX}_`;
		const head = apiKey.startsWith(prefix) ? prefix : '';
		const secret = apiKey.slice(head.length);
		if (secret.length < 32) return `${head}...`;
		return `${head}${secret.slice(0, 4)}...${secret.slice(-4)}`;
	}

	/** The masked form of a stored (encrypted) key. A row that cannot be decrypted shows only the prefix. */
	public async maskStoredAPIKey(encryptedAPIKey: string): Promise<string> {
		try {
			return APIKeyService.maskAPIKey(await this.decryptAPIKey(encryptedAPIKey));
		} catch {
			return `${API_KEY_PREFIX}_...`;
		}
	}

	public async decryptAPIKey(apiKey: string) {
		return await this.secretBox.decrypt(apiKey);
	}

	public async encryptAPIKey(apiKey: string) {
		return await this.secretBox.encrypt(apiKey);
	}

	/**
	 * Authenticates a request that presents an API key. Unknown, mismatched, revoked and expired keys are all rejected
	 * with an InvalidAPIKeyError. An expired key gets the same message as an unknown one, so a caller cannot tell
	 * that the key exists. Every request reads the row afresh: nothing is cached, so a revocation or an expiry takes
	 * effect on the next request.
	 */
	public async authenticate(apiKey: string, now: Date = new Date()) {
		let apiKeyEntity: APIKeyEntity;
		try {
			apiKeyEntity = await this.get(apiKey);
		} catch (error) {
			if (error instanceof InvalidAPIKeyError && error.message === 'API key is revoked') {
				console.warn(`API key rejected: revoked (key ${APIKeyService.keyReference(apiKey)})`);
			}
			throw error;
		}
		if (apiKeyEntity.revoked) {
			console.warn(`API key rejected: revoked (key ${APIKeyService.keyReference(apiKey)})`);
			throw new InvalidAPIKeyError('API key is revoked');
		}
		if (isAPIKeyExpired(apiKeyEntity.expiresAt, now)) {
			console.warn(`API key rejected: expired (key ${APIKeyService.keyReference(apiKey)})`);
			throw new InvalidAPIKeyError();
		}
		return apiKeyEntity;
	}

	/** A short, non-secret reference for logs: the first characters of the key's SHA-256 fingerprint. */
	public static keyReference(apiKey: string): string {
		return sha256(apiKey).slice(0, 8);
	}

	/**
	 * Like get(), but only for a key that belongs to `customer`. A key that is unknown or owned by someone else
	 * returns null, so the two cannot be told apart. Possession of a key is not authority over it.
	 */
	public async getOwned(apiKey: string, customer: CustomerEntity, options?: APIServiceOptions) {
		if (!customer?.customerId) {
			return null;
		}
		const candidate = await this.apiKeyRepository.findOne({
			where: { fingerprint: sha256(apiKey) },
			relations: { customer: true },
		});
		if (!candidate || candidate.customer?.customerId !== customer.customerId) {
			return null;
		}
		return await this.get(apiKey, options);
	}

	/**
	 * Looks a key up by its identifier (`apiKeyId`, the SHA-256 fingerprint of the key), for a key that belongs to
	 * `customer` and is not revoked. A key that is unknown, revoked or owned by someone else returns null, so they
	 * cannot be told apart. The identifier is not a credential: it never authenticates a request.
	 */
	public async getOwnedById(apiKeyId: string, customer: CustomerEntity) {
		if (!customer?.customerId || !apiKeyId) {
			return null;
		}
		const apiKeyEntity = await this.apiKeyRepository.findOne({
			where: { fingerprint: apiKeyId },
			relations: { customer: true, user: true },
		});
		if (!apiKeyEntity || apiKeyEntity.revoked || apiKeyEntity.customer?.customerId !== customer.customerId) {
			return null;
		}
		return apiKeyEntity;
	}

	/** Looks a key up and checks it is not revoked. It does not check expiry: use `authenticate` for requests. */
	public async get(apiKey: string, options?: APIServiceOptions) {
		// fingerprint
		const fingerprint = sha256(apiKey);

		// fetch the api key entity
		const apiKeyEntity = await APIKeyService.instance.findOne(
			{
				fingerprint,
			},
			{ customer: true, user: true },
			options
		);
		if (!apiKeyEntity) {
			throw new InvalidAPIKeyError();
		}

		if (apiKeyEntity.revoked) {
			throw new InvalidAPIKeyError('API key is revoked');
		}

		// bcrypt comparison
		const isValid = await APIKeyService.compareAPIKey(apiKey, apiKeyEntity.apiKeyHash);
		if (!isValid) throw new InvalidAPIKeyError();

		return apiKeyEntity;
	}

	public async find(
		where: FindOptionsWhere<APIKeyEntity>,
		relations?: FindOptionsRelations<APIKeyEntity>,
		options?: APIServiceOptions,
		order?: FindOptionsOrder<APIKeyEntity>
	) {
		try {
			const { decryptionNeeded } = options || {};
			const apiKeyList = await this.apiKeyRepository.find({
				where,
				relations,
				order,
			});
			if (decryptionNeeded) {
				for (const apiKey of apiKeyList) {
					apiKey.apiKey = await this.decryptAPIKey(apiKey.apiKey);
				}
			}
			return apiKeyList;
		} catch {
			return [];
		}
	}

	public async findOne(
		where: FindOptionsWhere<APIKeyEntity>,
		relations?: FindOptionsRelations<APIKeyEntity>,
		options?: APIServiceOptions,
		order?: FindOptionsOrder<APIKeyEntity>
	) {
		const apiKeyEntity = await this.apiKeyRepository.findOne({
			where,
			relations,
			order,
		});

		if (apiKeyEntity && options?.decryptionNeeded) {
			apiKeyEntity.apiKey = await this.decryptAPIKey(apiKeyEntity.apiKey);
		}

		return apiKeyEntity;
	}

	// Utils
	public static generateAPIKey(userId: string): string {
		const apiKey = createHmac('sha512', randomBytes(API_SECRET_KEY_LENGTH).toString('hex'))
			.update(userId)
			.digest('hex');
		return `${API_KEY_PREFIX}_${apiKey}`;
	}

	public static getExpiryDateJWT(apiKey: string): Date {
		const decrypted = decodeJWT(apiKey);
		return new Date(decrypted.payload.exp ? decrypted.payload.exp * 1000 : 0);
	}

	public static async hashAPIKey(apiKey: string): Promise<string> {
		return bcrypt.hash(apiKey, 12);
	}

	public static async compareAPIKey(apiKey: string, hash: string): Promise<boolean> {
		return bcrypt.compare(apiKey, hash);
	}
}
