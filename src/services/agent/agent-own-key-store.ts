import { IsNull, type EntityManager } from 'typeorm';
import { Connection } from '../../database/connection/connection.js';
import { AgentKeyChallengeEntity } from '../../database/entities/agent-key-challenge.entity.js';
import { AgentOwnKeyEntity } from '../../database/entities/agent-own-key.entity.js';
import { keyInUse, noOwnKey, ownKeyExists } from './agent-errors.js';
import type { PublicJwk } from './agent-keys.js';
import type { OwnKeyPurpose, OwnKeyType } from './agent-own-keys.js';

export interface OwnKeyRecord {
	id: string;
	agentId: string;
	type: OwnKeyType;
	jwk: PublicJwk;
	thumbprint: string;
	didKey?: string;
	provedAt: Date;
	replacedAt?: Date;
}

export interface NewOwnKey {
	customerId: string;
	agentId: string;
	type: OwnKeyType;
	jwk: PublicJwk;
	thumbprint: string;
	didKey?: string;
	provedAt: Date;
}

/** A key the agent no longer uses, and the grants still in force that name it. */
export interface ReplacedOwnKey {
	didKey: string;
	liveGrants: { grantId: string; grantType: 'delegation' | 'mandate' }[];
}

export interface KeyChallengeRecord {
	id: string;
	keyType: OwnKeyType;
	purpose: OwnKeyPurpose;
	expiresAt: Date;
}

/** The keys agents hold themselves, and the challenges that prove them. Every call is scoped by customer and agent. */
export interface AgentOwnKeyStore {
	createChallenge(
		customerId: string,
		agentId: string,
		challenge: { keyType: OwnKeyType; purpose: OwnKeyPurpose; expiresAt: Date; now: Date }
	): Promise<KeyChallengeRecord>;
	/** Marks the challenge used and returns it, or null when it is not this agent's, is used or has expired. */
	useChallenge(customerId: string, agentId: string, id: string, now: Date): Promise<KeyChallengeRecord | null>;
	/** The agent's keys in use, at most one of each type. */
	currentKeys(customerId: string, agentId: string): Promise<OwnKeyRecord[]>;
	/** Every key the agent has registered, replaced ones included (with `replacedAt`), oldest first. */
	allKeys(customerId: string, agentId: string): Promise<OwnKeyRecord[]>;
	/**
	 * Registers a key, retiring the agent's key of the same type when `purpose` is `replace`. Refuses (409) a `register`
	 * when the agent has such a key, a `replace` when it has none, and a key registered before, by any agent. With a
	 * replacement comes the live grants that name the retired key, read under the same lock that issuing one takes.
	 */
	addKey(key: NewOwnKey, purpose: OwnKeyPurpose): Promise<{ key: OwnKeyRecord; replaced?: ReplacedOwnKey }>;
}

const UNIQUE_VIOLATION = '23505';
const toRecord = (row: AgentOwnKeyEntity, agentId: string): OwnKeyRecord => ({
	id: row.id,
	agentId,
	type: row.keyType as OwnKeyType,
	jwk: row.publicKeyJwk as PublicJwk,
	thumbprint: row.thumbprint,
	...(row.didKey ? { didKey: row.didKey } : {}),
	provedAt: row.provedAt,
	...(row.replacedAt ? { replacedAt: row.replacedAt } : {}),
});

export class TypeormAgentOwnKeyStore implements AgentOwnKeyStore {
	private get db() {
		return Connection.instance.dbConnection;
	}

	async createChallenge(
		customerId: string,
		agentId: string,
		challenge: { keyType: OwnKeyType; purpose: OwnKeyPurpose; expiresAt: Date; now: Date }
	): Promise<KeyChallengeRecord> {
		const repository = this.db.getRepository(AgentKeyChallengeEntity);
		// Expired ones are of no use to anybody
		await repository
			.createQueryBuilder()
			.delete()
			.where('"agentId" = :agentId AND "customerId" = :customerId AND "expiresAt" < :now', {
				agentId,
				customerId,
				now: challenge.now,
			})
			.execute();
		const saved = await repository.save(
			repository.create({
				customer: { customerId },
				agent: { agentId },
				keyType: challenge.keyType,
				purpose: challenge.purpose,
				expiresAt: challenge.expiresAt,
			})
		);
		return { id: saved.id, keyType: challenge.keyType, purpose: challenge.purpose, expiresAt: saved.expiresAt };
	}

	async useChallenge(customerId: string, agentId: string, id: string, now: Date): Promise<KeyChallengeRecord | null> {
		if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
		// One statement, so two requests with the same challenge cannot both use it
		const rows: { id: string; keyType: OwnKeyType; purpose: OwnKeyPurpose; expiresAt: Date }[] =
			await this.db.query(
				`UPDATE "agentKeyChallenge" SET "usedAt" = $4
			 WHERE "id" = $1 AND "customerId" = $2 AND "agentId" = $3 AND "usedAt" IS NULL AND "expiresAt" > $4
			 RETURNING "id", "keyType", "purpose", "expiresAt"`,
				[id, customerId, agentId, now]
			);
		const [row] = Array.isArray(rows[0]) ? (rows[0] as typeof rows) : rows;
		return row ?? null;
	}

	async currentKeys(customerId: string, agentId: string): Promise<OwnKeyRecord[]> {
		const rows = await this.db.getRepository(AgentOwnKeyEntity).find({
			where: { customer: { customerId }, agent: { agentId }, replacedAt: IsNull() },
			order: { createdAt: 'ASC' },
		});
		return rows.map((row) => toRecord(row, agentId));
	}

	async allKeys(customerId: string, agentId: string): Promise<OwnKeyRecord[]> {
		const rows = await this.db.getRepository(AgentOwnKeyEntity).find({
			where: { customer: { customerId }, agent: { agentId } },
			order: { provedAt: 'ASC', createdAt: 'ASC' },
		});
		return rows.map((row) => toRecord(row, agentId));
	}

	async addKey(key: NewOwnKey, purpose: OwnKeyPurpose): Promise<{ key: OwnKeyRecord; replaced?: ReplacedOwnKey }> {
		try {
			return await this.db.transaction(async (manager: EntityManager) => {
				// Serialises key changes for the agent with each other
				await manager.query(`SELECT 1 FROM "agent" WHERE "agentId" = $1 AND "customerId" = $2 FOR UPDATE`, [
					key.agentId,
					key.customerId,
				]);
				const repository = manager.getRepository(AgentOwnKeyEntity);
				const current = await repository.findOne({
					where: {
						customer: { customerId: key.customerId },
						agent: { agentId: key.agentId },
						keyType: key.type,
						replacedAt: IsNull(),
					},
				});
				if (purpose === 'register' && current) throw ownKeyExists(key.type);
				if (purpose === 'replace' && !current) throw noOwnKey(key.type);
				let replaced: ReplacedOwnKey | undefined;
				if (current) {
					await repository.update({ id: current.id }, { replacedAt: key.provedAt });
					const old = current.didKey as string;
					const rows: { grantId: string; grantType: 'delegation' | 'mandate' }[] = await manager.query(
						`SELECT "id" AS "grantId", "grantType" FROM "authorityGrant"
						 WHERE "agentId" = $1 AND "customerId" = $2 AND "revokedAt" IS NULL
						 AND ("expiresAt" IS NULL OR "expiresAt" > $3)
						 AND ("claims"->>'subjectDid' = $4 OR "claims"->>'holderKey' = $4)
						 ORDER BY "createdAt"`,
						[key.agentId, key.customerId, key.provedAt, old]
					);
					replaced = { didKey: old, liveGrants: rows };
				}
				const saved = await repository.save(
					repository.create({
						customer: { customerId: key.customerId },
						agent: { agentId: key.agentId },
						keyType: key.type,
						publicKeyJwk: key.jwk,
						thumbprint: key.thumbprint,
						didKey: key.didKey,
						provedAt: key.provedAt,
					})
				);
				return { key: toRecord(saved, key.agentId), ...(replaced ? { replaced } : {}) };
			});
		} catch (error) {
			if ((error as { code?: string; driverError?: { code?: string } })?.driverError?.code === UNIQUE_VIOLATION)
				throw keyInUse();
			if ((error as { code?: string })?.code === UNIQUE_VIOLATION) throw keyInUse();
			throw error;
		}
	}
}
