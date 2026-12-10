import { ILike, In, IsNull, Not } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { Connection } from '../../database/connection/connection.js';
import { AgentEntity } from '../../database/entities/agent.entity.js';
import { AgentCardEntity } from '../../database/entities/agent-card.entity.js';
import { AdminAuditLogEntity } from '../../database/entities/admin-audit-log.entity.js';
import { AgentEventEntity } from '../../database/entities/agent-event.entity.js';
import { AuthorityGrantEntity } from '../../database/entities/authority-grant.entity.js';
import { AuthorityCredentialEntity } from '../../database/entities/authority-credential.entity.js';
import { PaymentAddressBindingEntity } from '../../database/entities/payment-address-binding.entity.js';
import { IssuedCredentialEntity } from '../../database/entities/issued-credential.entity.js';
import { StatusRegistryEntity } from '../../database/entities/status-registry.entity.js';
import { IdentifierEntity } from '../../database/entities/identifier.entity.js';
import { CustomerEntity } from '../../database/entities/customer.entity.js';
import { recordActivation } from '../analytics/activation.js';
import { createSecretBoxCipher } from '../idempotency/response-cipher.js';
import type { ResponseCipher } from '../idempotency/response-cipher.js';
import { VCT, defaultCapabilities } from '../../types/agent.js';
import { StatusRegistryState } from '../../types/credential-status.js';
import { CredentialCategory } from '../../types/credential.js';
import type {
	AgentActor,
	AgentCapabilities,
	AgentCardRecord,
	AgentEventRecord,
	AgentEventType,
	AgentRecord,
	AgentStatusListFormat,
	AgentStatusListRecord,
	AuthorityGrantRecord,
	AuthorityGrantWithStatus,
	IssuedCredentialValue,
	MandatePolicySummary,
	PaymentAddressBindingRecord,
	PaymentAddressBindingWithStatus,
	StoredAuthorityCredential,
	StoredCredentialOwners,
} from '../../types/agent.js';
import { actsForExists, agentKeyReplaced, conflict, notFound } from './agent-errors.js';
import { bitstringStatusEntry } from './kya-os-delegation.js';
import { TypeormAgentOwnKeyStore } from './agent-own-key-store.js';
import type { AgentOwnKeyStore } from './agent-own-key-store.js';

export interface NewAgent {
	customerId: string;
	did: string;
	name: string;
	description?: string;
	actsForDid?: string;
	capabilities?: AgentCapabilities;
	useCase?: string;
}

export interface AgentPatch {
	name?: string;
	description?: string | null;
	actsForDid?: string | null;
	capabilities?: AgentCapabilities;
	status?: string;
}

export interface NewAgentEvent {
	agentId: string;
	customerId: string;
	type: AgentEventType;
	actor: AgentActor;
	detail?: Record<string, unknown>;
}

export interface NewAuditEntry {
	customerId: string;
	/** `owner` or `api-key`, with the internal user id when known. Never an email. */
	actor: string;
	action: string;
	reason: string;
	metadata: Record<string, unknown>;
}

/** The status list entry of a grant's credential. It changes when the expiry does, so it names the credential. */
export type GrantStatusEntry = Pick<AuthorityGrantRecord, 'statusListId' | 'statusIndex'>;

/** What replaces a grant's credential when its expiry changes. The grant keeps its id. */
export interface GrantReplacement {
	/** The entry of the credential being replaced, already revoked on the ledger. */
	replaces: GrantStatusEntry;
	/**
	 * The agent's own key the credential names (a delegation's subject, a mandate's `cnf`). It must still be the agent's
	 * key of its type when the row is written; the check is made under the agent's row lock, which a key change also takes.
	 */
	holderKey?: { type: string; didKey: string };
	issuerDid: string;
	subjectDid: string;
	format: 'sd-jwt-vc' | 'jwt';
	vct: string;
	statusListId: string;
	statusIndex: number;
	statusUri: string;
	/** The kind of list `statusListId` is. Defaults to a Token Status List. */
	statusFormat?: AgentStatusListFormat;
	expiresAt: Date;
	/** Replaces the claims kept for the next reissue. Left as they are when absent. */
	claims?: Record<string, unknown>;
	/** The replacement credential, stored sealed; the grant's previous stored credential is marked superseded. */
	credential?: IssuedCredentialValue;
}

export interface NewAgentCard {
	agentId: string;
	customerId: string;
	version: number;
	card: Record<string, unknown>;
	jws?: string;
	resourceId?: string;
	publishedAt?: Date;
}

export interface NewGrant {
	/**
	 * The agent's own key the credential names (a delegation's subject, a mandate's `cnf`). It must still be the agent's
	 * key of its type when the row is written; the check is made under the agent's row lock, which a key change also takes.
	 */
	holderKey?: { type: string; didKey: string };
	agentId: string;
	customerId: string;
	grantType: string;
	issuerDid: string;
	subjectDid: string;
	format: 'sd-jwt-vc' | 'jwt';
	vct: string;
	statusListId?: string;
	statusIndex?: number;
	statusUri?: string;
	/** The kind of list `statusListId` is. Defaults to a Token Status List. */
	statusFormat?: AgentStatusListFormat;
	expiresAt?: Date;
	/** Payment mandates only: the non-secret policy summary for the settlement view. */
	policySummary?: MandatePolicySummary;
	/** Tool names, scopes or mandate constraints (never `cnf`), so an expiry change can reissue the credential. */
	claims?: Record<string, unknown>;
	/** The signed credential, stored sealed so the owner can download it again. */
	credential?: IssuedCredentialValue;
}

export interface NewPaymentAddressBinding {
	agentId: string;
	customerId: string;
	/** CAIP-10, already normalised. */
	account: string;
	/** The agent DID, which signs the binding and owns its status list. */
	issuerDid: string;
	subjectDid: string;
	statusListId: string;
	statusIndex: number;
	statusUri: string;
	/** The signed binding credential, stored sealed so the owner can download it again. */
	credential?: IssuedCredentialValue;
}

/** Whose stored credential: a grant or a payment address binding. */
export type StoredCredentialOwner = { grantId: string } | { bindingId: string };

export interface NewStatusList {
	customerId: string;
	issuerDid: string;
	uri: string;
	name: string;
	size: number;
	format: AgentStatusListFormat;
}

/**
 * Everything the agent service reads and writes. Every method that touches tenant data takes `customerId` and
 * filters on it; ownership is decided by COUNTS (`countAgents`), never by inspecting what a `find()` returned,
 * because `IdentifierService.find()` returns `[]` on error and `[rows, count]` otherwise and that has been
 * misread before (#885).
 */
export interface AgentStore {
	/** How many of the customer's identifiers have this DID (0 or 1). */
	countOwnedDids(customerId: string, did: string): Promise<number>;
	/** True when the DID was made for an agent, current or deleted. */
	isAgentDid(customerId: string, did: string): Promise<boolean>;

	countAgents(customerId: string, agentId: string): Promise<number>;
	createAgent(agent: NewAgent): Promise<AgentRecord>;
	getAgent(customerId: string, agentId: string): Promise<AgentRecord | null>;
	/** `q` matches name, description or DID, case-insensitively, in the query itself (so `total` is the filtered count). */
	listAgents(
		customerId: string,
		page: { limit: number; offset: number; q?: string }
	): Promise<{ items: AgentRecord[]; total: number }>;
	updateAgent(customerId: string, agentId: string, patch: AgentPatch): Promise<AgentRecord | null>;
	/**
	 * `updateAgent` for a patch that changes the status, once the payment address bindings in `followed` have it on the
	 * ledger. Changes nothing and answers `binding-added` when the agent has an unrevoked binding that is not among them.
	 */
	updateAgentStatus(
		customerId: string,
		agentId: string,
		patch: AgentPatch,
		followed: ReadonlySet<string>
	): Promise<AgentRecord | null | 'binding-added'>;
	/**
	 * Deletes the agent only if it has no unrevoked grant or payment address (`in-use` otherwise). Once it is deleted,
	 * `createGrant` and `createBinding` refuse it, so nothing live can be attached to a deleted agent.
	 */
	softDeleteAgent(customerId: string, agentId: string): Promise<'deleted' | 'in-use' | 'not-found'>;

	latestCardVersion(customerId: string, agentId: string): Promise<number>;
	createCard(card: NewAgentCard): Promise<AgentCardRecord>;
	getCard(customerId: string, agentId: string, version?: number): Promise<AgentCardRecord | null>;
	/** The newest card of the agent that has been published (a DID-Linked Resource written), or null. */
	latestPublishedCard(customerId: string, agentId: string): Promise<AgentCardRecord | null>;

	countGrants(customerId: string, agentId: string, grantId: string): Promise<number>;
	getGrant(customerId: string, agentId: string, grantId: string): Promise<AuthorityGrantWithStatus | null>;
	listLiveGrants(customerId: string, agentId: string): Promise<AuthorityGrantWithStatus[]>;
	/** Every grant of the agent (live and revoked), newest first, with its issuer DID. No credential is loaded. */
	listGrants(customerId: string, agentId: string): Promise<AuthorityGrantWithStatus[]>;
	/** Every grant of several agents of one customer (one query), with issuer DIDs. No credential is loaded. */
	listGrantsForAgents(customerId: string, agentIds: string[]): Promise<AuthorityGrantWithStatus[]>;
	createGrant(grant: NewGrant): Promise<AuthorityGrantRecord>;
	/**
	 * Marks the grant revoked if `revoked`, the entry the caller revoked on the ledger, is still the grant's. Returns the
	 * grant as it now is: without `revokedAt` when its credential was replaced meanwhile, so the caller must revoke the
	 * new entry. Null when the grant is not found.
	 */
	markGrantRevoked(
		customerId: string,
		agentId: string,
		grantId: string,
		revoked: GrantStatusEntry
	): Promise<AuthorityGrantWithStatus | null>;
	/**
	 * In one transaction: records a new credential for the grant, points the grant at it (new status list entry and
	 * expiry), and marks the old credential revoked. The grant id does not change. Null, with nothing written, when the
	 * grant is not found, is revoked, or no longer has the entry in `replaces`.
	 */
	replaceGrantCredential(
		customerId: string,
		agentId: string,
		grantId: string,
		replacement: GrantReplacement
	): Promise<AuthorityGrantWithStatus | null>;

	addEvent(event: NewAgentEvent): Promise<AgentEventRecord>;
	/** Newest first. */
	listEvents(
		customerId: string,
		agentId: string,
		page: { limit: number; offset: number; types?: AgentEventType[] }
	): Promise<{ items: AgentEventRecord[]; total: number }>;
	/**
	 * Records a customer-initiated change that touches keys or the ledger in the append-only audit log. Failure is
	 * the caller's to log: the ledger write it describes has already happened.
	 */
	recordAudit(entry: NewAuditEntry): Promise<void>;

	countBindings(customerId: string, agentId: string, bindingId: string): Promise<number>;
	getBinding(customerId: string, agentId: string, bindingId: string): Promise<PaymentAddressBindingWithStatus | null>;
	/** Every binding of the agent (live and revoked), newest first. Rows only: no credential is loaded. */
	listBindings(customerId: string, agentId: string): Promise<PaymentAddressBindingRecord[]>;
	listLiveBindings(customerId: string, agentId: string): Promise<PaymentAddressBindingWithStatus[]>;
	/** Throws a 409 `conflict` when the account is already bound to the agent and not revoked, or the agent is not active. */
	createBinding(binding: NewPaymentAddressBinding): Promise<PaymentAddressBindingRecord>;
	markBindingRevoked(
		customerId: string,
		agentId: string,
		bindingId: string
	): Promise<PaymentAddressBindingWithStatus | null>;

	/**
	 * The current (not superseded) stored credential of one of the agent's grants or bindings, decrypted. Null when
	 * none is stored (made before credentials were kept) or it cannot be decrypted (the database key changed).
	 */
	getStoredCredential(
		customerId: string,
		agentId: string,
		owner: StoredCredentialOwner
	): Promise<StoredAuthorityCredential | null>;
	/** The grants and bindings of the agent that have a current stored credential. Ids only: nothing is decrypted. */
	listStoredCredentialOwners(customerId: string, agentId: string): Promise<StoredCredentialOwners>;

	/** An active status list of this issuer and format with room left, or null. */
	findOpenStatusList(
		customerId: string,
		issuerDid: string,
		format: AgentStatusListFormat
	): Promise<AgentStatusListRecord | null>;
	createStatusList(list: NewStatusList): Promise<AgentStatusListRecord>;
	/** Hands out the next index of a list atomically, or null when the list is full. */
	reserveStatusIndex(customerId: string, registryId: string): Promise<number | null>;

	/** Keys agents hold themselves, and the challenges that prove them. */
	readonly ownKeys: AgentOwnKeyStore;
}

const TOKEN_STATUS_LIST: AgentStatusListFormat = 'TokenStatusList';

/** The credential's own status claim, as issued: `status.status_list`, or a W3C `credentialStatus` entry. */
const statusClaim = (uri: string, index: number | undefined, format: AgentStatusListFormat) =>
	format === TOKEN_STATUS_LIST || index === undefined
		? { status_list: { idx: index, uri } }
		: bitstringStatusEntry({ uri, index });

/**
 * TypeORM drops a `where` key whose value is `undefined`, which turns "this customer's agent" into "any agent".
 * Every tenant-scoped method checks its identifiers first so that cannot happen.
 */
function need(...values: Array<string | undefined>): void {
	if (values.some((value) => typeof value !== 'string' || value.length === 0)) {
		throw new Error('Refusing a tenant-scoped query with a missing identifier');
	}
}

const toAgent = (
	row: AgentEntity & { customer?: CustomerEntity; identifier?: { did: string } },
	customerId: string
): AgentRecord => ({
	agentId: row.agentId,
	customerId,
	did: row.identifier?.did as string,
	name: row.name,
	description: row.description ?? null,
	actsForDid: row.actsForDid ?? null,
	capabilities: { ...defaultCapabilities(), ...(row.capabilities as Partial<AgentCapabilities> | undefined) },
	useCase: row.useCase ?? null,
	status: row.status,
	createdAt: row.createdAt,
	updatedAt: row.updatedAt,
	deletedAt: row.deletedAt ?? null,
});

const toCard = (row: AgentCardEntity, agentId: string, customerId: string): AgentCardRecord => ({
	id: row.id,
	agentId,
	customerId,
	version: row.version,
	card: row.card,
	jws: row.jws ?? null,
	resourceId: row.resourceId ?? null,
	publishedAt: row.publishedAt ?? null,
	createdAt: row.createdAt,
});

const toGrant = (row: AuthorityGrantEntity, agentId: string, customerId: string): AuthorityGrantWithStatus => ({
	id: row.id,
	agentId,
	customerId,
	grantType: row.grantType,
	issuedCredentialId: row.issuedCredential?.issuedCredentialId ?? null,
	statusListId: row.statusList?.registryId ?? null,
	statusIndex: row.statusIndex ?? null,
	expiresAt: row.expiresAt ?? null,
	revokedAt: row.revokedAt ?? null,
	policySummary: (row.policySummary as MandatePolicySummary | undefined) ?? null,
	claims: row.claims ?? null,
	createdAt: row.createdAt,
	issuerDid: row.statusList?.identifier?.did ?? null,
	statusListUri: row.statusList?.uri ?? null,
});

const toEvent = (row: AgentEventEntity, agentId: string, customerId: string): AgentEventRecord => ({
	id: row.id,
	agentId,
	customerId,
	type: row.type as AgentEventType,
	actor: row.actor as AgentActor,
	detail: row.detail ?? {},
	createdAt: row.createdAt,
});

/** A `LIKE` pattern that matches the text anywhere, with `%`, `_` and `\` in the text taken literally. */
const containsPattern = (text: string) => `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;

const toBinding = (
	row: PaymentAddressBindingEntity,
	agentId: string,
	customerId: string
): PaymentAddressBindingWithStatus => ({
	id: row.id,
	agentId,
	customerId,
	account: row.account,
	issuedCredentialId: row.issuedCredential?.issuedCredentialId ?? null,
	statusListId: row.statusList?.registryId ?? null,
	statusIndex: row.statusIndex ?? null,
	revokedAt: row.revokedAt ?? null,
	createdAt: row.createdAt,
	issuerDid: row.statusList?.identifier?.did ?? null,
	statusListUri: row.statusList?.uri ?? null,
});

/** Refuses (409) when `holderKey` is not the agent's key of its type in use. The caller holds the agent's row lock. */
async function assertHolderKey(
	manager: EntityManager,
	customerId: string,
	agentId: string,
	holderKey: { type: string; didKey: string } | undefined
): Promise<void> {
	if (!holderKey) return;
	const rows: unknown[] = await manager.query(
		`SELECT 1 FROM "agentOwnKey" WHERE "customerId" = $1 AND "agentId" = $2 AND "keyType" = $3 AND "didKey" = $4
		 AND "replacedAt" IS NULL`,
		[customerId, agentId, holderKey.type, holderKey.didKey]
	);
	if (rows.length === 0) throw agentKeyReplaced();
}

/** The TypeORM implementation. Repositories are looked up per call so importing this file needs no database. */
export class TypeormAgentStore implements AgentStore {
	private cipherInstance?: ResponseCipher;
	readonly ownKeys: AgentOwnKeyStore = new TypeormAgentOwnKeyStore();

	/** `cipher` is injected by tests; production builds it from `EXTERNAL_DB_ENCRYPTION_KEY` on first use. */
	constructor(private readonly cipher?: ResponseCipher) {}

	private get db() {
		return Connection.instance.dbConnection;
	}

	/** The `SecretBox` cipher that already seals stored idempotent responses, on `EXTERNAL_DB_ENCRYPTION_KEY`. */
	private get credentialCipher(): ResponseCipher {
		return this.cipher ?? (this.cipherInstance ??= createSecretBoxCipher());
	}

	private async seal(credential: IssuedCredentialValue | undefined): Promise<Record<string, unknown> | undefined> {
		if (!credential) return undefined;
		return this.credentialCipher.seal({ format: credential.format, value: credential.value });
	}

	async countOwnedDids(customerId: string, did: string): Promise<number> {
		need(customerId, did);
		return this.db.getRepository(IdentifierEntity).count({ where: { did, customer: { customerId } } });
	}

	async isAgentDid(customerId: string, did: string): Promise<boolean> {
		need(customerId, did);
		// The agent table is the record of truth and soft-deleted rows stay in it, so a deleted agent's DID is found
		// too. `identifier.kind` is the same fact kept on the DID.
		const agents = await this.db
			.getRepository(AgentEntity)
			.count({ where: { identifier: { did }, customer: { customerId } }, withDeleted: true });
		if (agents > 0) return true;
		return (
			(await this.db
				.getRepository(IdentifierEntity)
				.count({ where: { did, kind: 'agent', customer: { customerId } } })) > 0
		);
	}

	async countAgents(customerId: string, agentId: string): Promise<number> {
		need(customerId, agentId);
		return this.db.getRepository(AgentEntity).count({ where: { agentId, customer: { customerId } } });
	}

	async createAgent(agent: NewAgent): Promise<AgentRecord> {
		need(agent.customerId, agent.did);
		const repository = this.db.getRepository(AgentEntity);
		const saved = await repository.save(
			repository.create({
				customer: { customerId: agent.customerId } as CustomerEntity,
				identifier: { did: agent.did } as never,
				name: agent.name,
				description: agent.description,
				actsForDid: agent.actsForDid,
				capabilities: agent.capabilities ?? defaultCapabilities(),
				useCase: agent.useCase,
				status: 'active',
			})
		);
		// Mark the DID as an agent's, so it is never offered as a principal to act for
		await this.db
			.getRepository(IdentifierEntity)
			.update({ did: agent.did, customer: { customerId: agent.customerId } }, { kind: 'agent' });
		// Registering an agent creates its DID too. Idempotent and never throws (#869).
		await recordActivation(agent.customerId, 'first_did_created');
		await recordActivation(agent.customerId, 'first_agent_registered');
		return toAgent({ ...saved, identifier: { did: agent.did } } as never, agent.customerId);
	}

	async getAgent(customerId: string, agentId: string): Promise<AgentRecord | null> {
		need(customerId, agentId);
		const row = await this.db.getRepository(AgentEntity).findOne({
			where: { agentId, customer: { customerId } },
			relations: { identifier: true },
		});
		return row ? toAgent(row, customerId) : null;
	}

	async listAgents(customerId: string, page: { limit: number; offset: number; q?: string }) {
		need(customerId);
		const text = page.q?.trim();
		// The filter is part of the query, so `total` and the page both reflect it. Three alternatives, each
		// still carrying the customer: an OR must never widen the tenant scope.
		const where = text
			? (() => {
					const pattern = containsPattern(text);
					return [
						{ customer: { customerId }, name: ILike(pattern) },
						{ customer: { customerId }, description: ILike(pattern) },
						{ customer: { customerId }, identifier: { did: ILike(pattern) } },
					];
				})()
			: { customer: { customerId } };
		const [rows, total] = await this.db.getRepository(AgentEntity).findAndCount({
			where,
			relations: { identifier: true },
			order: { createdAt: 'DESC' },
			take: page.limit,
			skip: page.offset,
		});
		return { items: rows.map((row) => toAgent(row, customerId)), total };
	}

	async updateAgent(customerId: string, agentId: string, patch: AgentPatch): Promise<AgentRecord | null> {
		need(customerId, agentId);
		const repository = this.db.getRepository(AgentEntity);
		const result = await repository.update({ agentId, customer: { customerId } }, patch as never);
		if (!result.affected) return null;
		return this.getAgent(customerId, agentId);
	}

	async updateAgentStatus(
		customerId: string,
		agentId: string,
		patch: AgentPatch,
		followed: ReadonlySet<string>
	): Promise<AgentRecord | null | 'binding-added'> {
		need(customerId, agentId);
		const outcome = await this.db.transaction(async (manager: EntityManager) => {
			if (!(await this.lockAgent(manager, customerId, agentId))) return null;
			const live = await manager.getRepository(PaymentAddressBindingEntity).find({
				where: { agent: { agentId }, customer: { customerId }, revokedAt: IsNull() },
				select: { id: true },
			});
			if (live.some(({ id }) => !followed.has(id))) return 'binding-added' as const;
			await manager.getRepository(AgentEntity).update({ agentId, customer: { customerId } }, patch as never);
			return 'updated' as const;
		});
		return outcome === 'updated' ? this.getAgent(customerId, agentId) : outcome;
	}

	async softDeleteAgent(customerId: string, agentId: string): Promise<'deleted' | 'in-use' | 'not-found'> {
		need(customerId, agentId);
		return this.db.transaction(async (manager: EntityManager) => {
			if (!(await this.lockAgent(manager, customerId, agentId))) return 'not-found';
			const live = { where: { agent: { agentId }, customer: { customerId }, revokedAt: IsNull() } };
			if ((await manager.getRepository(AuthorityGrantEntity).count(live)) > 0) return 'in-use';
			if ((await manager.getRepository(PaymentAddressBindingEntity).count(live)) > 0) return 'in-use';
			const repository = manager.getRepository(AgentEntity);
			await repository.update({ agentId, customer: { customerId } }, { status: 'deleted' });
			const row = await repository.findOne({
				where: { agentId, customer: { customerId } },
				relations: { identifier: true },
			});
			await repository.softDelete({ agentId, customer: { customerId } });
			if (row?.identifier?.did) {
				// Only a record on the DID: nothing is deactivated on the ledger
				await manager
					.getRepository(IdentifierEntity)
					.update(
						{ did: row.identifier.did, customer: { customerId } },
						{ kind: 'agent', agentDeletedAt: new Date() }
					);
			}
			return 'deleted';
		});
	}

	/**
	 * Locks the agent's row for the rest of the transaction, so a new grant or payment address, a change of the
	 * agent's status and its deletion take turns. Undefined when there is no such agent, or it has been deleted.
	 */
	private async lockAgent(
		manager: EntityManager,
		customerId: string,
		agentId: string
	): Promise<{ status: string } | undefined> {
		const rows: { status: string }[] = await manager.query(
			`SELECT "status" FROM "agent" WHERE "agentId" = $1 AND "customerId" = $2 AND "deletedAt" IS NULL FOR UPDATE`,
			[agentId, customerId]
		);
		return rows[0];
	}

	/**
	 * Locks the grant's row for the rest of the transaction if it is unrevoked and still has this status list entry.
	 * Postgres checks the conditions again after waiting for the row, so of two changes at once only one finds it.
	 */
	private async lockGrantAt(
		manager: EntityManager,
		customerId: string,
		agentId: string,
		grantId: string,
		entry: GrantStatusEntry
	): Promise<{ issuedCredentialId: string | null } | undefined> {
		const rows: { issuedCredentialId: string | null }[] = await manager.query(
			`SELECT "issuedCredentialId" FROM "authorityGrant"
			 WHERE "id" = $1 AND "agentId" = $2 AND "customerId" = $3 AND "revokedAt" IS NULL
			 AND "statusListId" IS NOT DISTINCT FROM $4 AND "statusIndex" IS NOT DISTINCT FROM $5 FOR UPDATE`,
			[grantId, agentId, customerId, entry.statusListId ?? null, entry.statusIndex ?? null]
		);
		return rows[0];
	}

	async latestCardVersion(customerId: string, agentId: string): Promise<number> {
		need(customerId, agentId);
		const latest = await this.db.getRepository(AgentCardEntity).findOne({
			where: { agent: { agentId }, customer: { customerId } },
			order: { version: 'DESC' },
		});
		return latest?.version ?? 0;
	}

	async createCard(card: NewAgentCard): Promise<AgentCardRecord> {
		need(card.customerId, card.agentId);
		const repository = this.db.getRepository(AgentCardEntity);
		const saved = await repository.save(
			repository.create({
				agent: { agentId: card.agentId } as AgentEntity,
				customer: { customerId: card.customerId } as CustomerEntity,
				version: card.version,
				card: card.card,
				jws: card.jws,
				resourceId: card.resourceId,
				publishedAt: card.publishedAt,
			})
		);
		return toCard(saved, card.agentId, card.customerId);
	}

	async getCard(customerId: string, agentId: string, version?: number): Promise<AgentCardRecord | null> {
		need(customerId, agentId);
		const row = await this.db.getRepository(AgentCardEntity).findOne({
			where: { agent: { agentId }, customer: { customerId }, ...(version !== undefined ? { version } : {}) },
			order: { version: 'DESC' },
		});
		return row ? toCard(row, agentId, customerId) : null;
	}

	async latestPublishedCard(customerId: string, agentId: string): Promise<AgentCardRecord | null> {
		need(customerId, agentId);
		const row = await this.db.getRepository(AgentCardEntity).findOne({
			where: { agent: { agentId }, customer: { customerId }, resourceId: Not(IsNull()) },
			order: { version: 'DESC' },
		});
		return row ? toCard(row, agentId, customerId) : null;
	}

	async countGrants(customerId: string, agentId: string, grantId: string): Promise<number> {
		need(customerId, agentId, grantId);
		return this.db
			.getRepository(AuthorityGrantEntity)
			.count({ where: { id: grantId, agent: { agentId }, customer: { customerId } } });
	}

	async getGrant(customerId: string, agentId: string, grantId: string): Promise<AuthorityGrantWithStatus | null> {
		need(customerId, agentId, grantId);
		const row = await this.db.getRepository(AuthorityGrantEntity).findOne({
			where: { id: grantId, agent: { agentId }, customer: { customerId } },
			relations: { issuedCredential: true, statusList: { identifier: true } },
		});
		return row ? toGrant(row, agentId, customerId) : null;
	}

	async listLiveGrants(customerId: string, agentId: string): Promise<AuthorityGrantWithStatus[]> {
		need(customerId, agentId);
		const rows = await this.db.getRepository(AuthorityGrantEntity).find({
			where: { agent: { agentId }, customer: { customerId } },
			relations: { issuedCredential: true, statusList: { identifier: true } },
		});
		return rows.filter((row) => !row.revokedAt).map((row) => toGrant(row, agentId, customerId));
	}

	async listGrants(customerId: string, agentId: string): Promise<AuthorityGrantWithStatus[]> {
		need(customerId, agentId);
		const rows = await this.db.getRepository(AuthorityGrantEntity).find({
			where: { agent: { agentId }, customer: { customerId } },
			relations: { statusList: { identifier: true } },
			order: { createdAt: 'DESC', id: 'ASC' },
		});
		return rows.map((row) => toGrant(row, agentId, customerId));
	}

	async listGrantsForAgents(customerId: string, agentIds: string[]): Promise<AuthorityGrantWithStatus[]> {
		need(customerId, ...agentIds);
		if (agentIds.length === 0) return [];
		const rows = await this.db.getRepository(AuthorityGrantEntity).find({
			where: { agent: { agentId: In(agentIds) }, customer: { customerId } },
			relations: { agent: true, statusList: { identifier: true } },
			order: { createdAt: 'DESC', id: 'ASC' },
		});
		return rows.map((row) => toGrant(row, row.agent.agentId, customerId));
	}

	/**
	 * One active-or-suspended acts-for grant per agent, safe against concurrent requests: the caller has locked the agent
	 * row (`lockAgent`) for the rest of the transaction, so two requests for the same agent take turns and the second
	 * sees the first's grant. "Live" is not revoked and not expired, which cannot be a unique index (expiry depends
	 * on the current time), hence the lock. Rows that already break the rule are left alone and only block a new one.
	 */
	private async assertNoLiveActsFor(manager: EntityManager, grant: NewGrant, now: Date): Promise<void> {
		const existing = await manager.getRepository(AuthorityGrantEntity).find({
			where: {
				agent: { agentId: grant.agentId },
				customer: { customerId: grant.customerId },
				grantType: 'acts-for',
				revokedAt: IsNull(),
			},
		});
		if (existing.some((row) => !row.expiresAt || row.expiresAt > now)) throw actsForExists();
	}

	async createGrant(grant: NewGrant): Promise<AuthorityGrantRecord> {
		need(grant.customerId, grant.agentId);
		const sealed = await this.seal(grant.credential);
		return this.db.transaction(async (manager: EntityManager) => {
			const now = new Date();
			const statusFormat = grant.statusFormat ?? TOKEN_STATUS_LIST;
			if (!(await this.lockAgent(manager, grant.customerId, grant.agentId))) throw notFound();
			await assertHolderKey(manager, grant.customerId, grant.agentId, grant.holderKey);
			if (grant.grantType === 'acts-for') await this.assertNoLiveActsFor(manager, grant, now);
			const credential = new IssuedCredentialEntity(
				'studio',
				grant.format,
				CredentialCategory.CREDENTIAL,
				[grant.vct],
				now,
				{ customerId: grant.customerId } as CustomerEntity,
				{
					issuerId: grant.issuerDid,
					subjectId: grant.subjectDid,
					statusIndex: grant.statusIndex,
					expiresAt: grant.expiresAt,
					credentialStatus: grant.statusUri
						? statusClaim(grant.statusUri, grant.statusIndex, statusFormat)
						: undefined,
					statusRegistry: grant.statusListId
						? ({ registryId: grant.statusListId } as StatusRegistryEntity)
						: undefined,
					metadata: { agentId: grant.agentId, grantType: grant.grantType },
				}
			);
			credential.engine = 'credo';
			credential.statusFormat = grant.statusListId ? statusFormat : undefined;
			const savedCredential = await manager.getRepository(IssuedCredentialEntity).save(credential);

			const repository = manager.getRepository(AuthorityGrantEntity);
			const saved = await repository.save(
				repository.create({
					agent: { agentId: grant.agentId } as AgentEntity,
					customer: { customerId: grant.customerId } as CustomerEntity,
					grantType: grant.grantType,
					issuedCredential: {
						issuedCredentialId: savedCredential.issuedCredentialId,
					} as IssuedCredentialEntity,
					statusList: grant.statusListId
						? ({ registryId: grant.statusListId } as StatusRegistryEntity)
						: undefined,
					statusIndex: grant.statusIndex,
					expiresAt: grant.expiresAt,
					policySummary: grant.policySummary as unknown as Record<string, unknown> | undefined,
					claims: grant.claims,
				})
			);
			if (sealed && grant.credential) {
				await this.saveStoredCredential(manager, {
					customerId: grant.customerId,
					agentId: grant.agentId,
					owner: { grantId: saved.id },
					issuedCredentialId: savedCredential.issuedCredentialId,
					format: grant.credential.format,
					sealed,
				});
			}
			return {
				id: saved.id,
				agentId: grant.agentId,
				customerId: grant.customerId,
				grantType: saved.grantType,
				issuedCredentialId: savedCredential.issuedCredentialId,
				statusListId: grant.statusListId ?? null,
				statusIndex: saved.statusIndex ?? null,
				expiresAt: saved.expiresAt ?? null,
				revokedAt: null,
				policySummary: grant.policySummary ?? null,
				claims: grant.claims ?? null,
				createdAt: saved.createdAt,
			};
		});
	}

	async countBindings(customerId: string, agentId: string, bindingId: string): Promise<number> {
		need(customerId, agentId, bindingId);
		return this.db
			.getRepository(PaymentAddressBindingEntity)
			.count({ where: { id: bindingId, agent: { agentId }, customer: { customerId } } });
	}

	async getBinding(
		customerId: string,
		agentId: string,
		bindingId: string
	): Promise<PaymentAddressBindingWithStatus | null> {
		need(customerId, agentId, bindingId);
		const row = await this.db.getRepository(PaymentAddressBindingEntity).findOne({
			where: { id: bindingId, agent: { agentId }, customer: { customerId } },
			relations: { issuedCredential: true, statusList: { identifier: true } },
		});
		return row ? toBinding(row, agentId, customerId) : null;
	}

	async listBindings(customerId: string, agentId: string): Promise<PaymentAddressBindingRecord[]> {
		need(customerId, agentId);
		const rows = await this.db.getRepository(PaymentAddressBindingEntity).find({
			where: { agent: { agentId }, customer: { customerId } },
			order: { createdAt: 'DESC', id: 'ASC' },
		});
		return rows.map((row) => ({
			id: row.id,
			agentId,
			customerId,
			account: row.account,
			revokedAt: row.revokedAt ?? null,
			createdAt: row.createdAt,
		}));
	}

	async listLiveBindings(customerId: string, agentId: string): Promise<PaymentAddressBindingWithStatus[]> {
		need(customerId, agentId);
		const rows = await this.db.getRepository(PaymentAddressBindingEntity).find({
			where: { agent: { agentId }, customer: { customerId } },
			relations: { issuedCredential: true, statusList: { identifier: true } },
			order: { createdAt: 'DESC', id: 'ASC' },
		});
		return rows.filter((row) => !row.revokedAt).map((row) => toBinding(row, agentId, customerId));
	}

	async createBinding(binding: NewPaymentAddressBinding): Promise<PaymentAddressBindingRecord> {
		need(binding.customerId, binding.agentId, binding.account);
		const sealed = await this.seal(binding.credential);
		try {
			return await this.db.transaction(async (manager: EntityManager) => {
				const agent = await this.lockAgent(manager, binding.customerId, binding.agentId);
				if (!agent) throw notFound();
				// Suspended since the request was checked: the binding would stay valid on the ledger
				if (agent.status !== 'active') throw conflict(`The agent is ${agent.status}`);
				const credential = new IssuedCredentialEntity(
					'studio',
					'sd-jwt-vc',
					CredentialCategory.CREDENTIAL,
					[VCT.paymentAddressBinding],
					new Date(),
					{ customerId: binding.customerId } as CustomerEntity,
					{
						issuerId: binding.issuerDid,
						subjectId: binding.subjectDid,
						statusIndex: binding.statusIndex,
						credentialStatus: { status_list: { idx: binding.statusIndex, uri: binding.statusUri } },
						statusRegistry: { registryId: binding.statusListId } as StatusRegistryEntity,
						// Metadata only: the signed credential is kept sealed in `authorityCredential`, for the owner.
						metadata: { agentId: binding.agentId, kind: 'payment-address-binding' },
					}
				);
				credential.engine = 'credo';
				credential.statusFormat = TOKEN_STATUS_LIST;
				const savedCredential = await manager.getRepository(IssuedCredentialEntity).save(credential);

				const repository = manager.getRepository(PaymentAddressBindingEntity);
				const saved = await repository.save(
					repository.create({
						agent: { agentId: binding.agentId } as AgentEntity,
						customer: { customerId: binding.customerId } as CustomerEntity,
						account: binding.account,
						issuedCredential: {
							issuedCredentialId: savedCredential.issuedCredentialId,
						} as IssuedCredentialEntity,
						statusList: { registryId: binding.statusListId } as StatusRegistryEntity,
						statusIndex: binding.statusIndex,
					})
				);
				if (sealed && binding.credential) {
					await this.saveStoredCredential(manager, {
						customerId: binding.customerId,
						agentId: binding.agentId,
						owner: { bindingId: saved.id },
						issuedCredentialId: savedCredential.issuedCredentialId,
						format: binding.credential.format,
						sealed,
					});
				}
				return {
					id: saved.id,
					agentId: binding.agentId,
					customerId: binding.customerId,
					account: saved.account,
					issuedCredentialId: savedCredential.issuedCredentialId,
					statusListId: binding.statusListId,
					statusIndex: saved.statusIndex ?? null,
					revokedAt: null,
					createdAt: saved.createdAt,
				};
			});
		} catch (error) {
			if ((error as { code?: string } | null)?.code === '23505') {
				throw conflict('This payment address is already bound to the agent');
			}
			throw error;
		}
	}

	async markBindingRevoked(
		customerId: string,
		agentId: string,
		bindingId: string
	): Promise<PaymentAddressBindingWithStatus | null> {
		need(customerId, agentId, bindingId);
		const binding = await this.getBinding(customerId, agentId, bindingId);
		if (!binding) return null;
		if (binding.revokedAt) return binding;
		const revokedAt = new Date();
		await this.db.transaction(async (manager: EntityManager) => {
			await manager
				.getRepository(PaymentAddressBindingEntity)
				.update({ id: bindingId, agent: { agentId }, customer: { customerId } }, { revokedAt });
			if (binding.issuedCredentialId) {
				await manager
					.getRepository(IssuedCredentialEntity)
					.update(
						{ issuedCredentialId: binding.issuedCredentialId, customer: { customerId } },
						{ status: 'revoked', statusUpdatedAt: revokedAt }
					);
			}
		});
		return { ...binding, revokedAt };
	}

	async markGrantRevoked(
		customerId: string,
		agentId: string,
		grantId: string,
		revoked: GrantStatusEntry
	): Promise<AuthorityGrantWithStatus | null> {
		need(customerId, agentId, grantId);
		await this.db.transaction(async (manager: EntityManager) => {
			const current = await this.lockGrantAt(manager, customerId, agentId, grantId, revoked);
			if (!current) return;
			const revokedAt = new Date();
			await manager
				.getRepository(AuthorityGrantEntity)
				.update({ id: grantId, agent: { agentId }, customer: { customerId } }, { revokedAt });
			if (current.issuedCredentialId) {
				await manager
					.getRepository(IssuedCredentialEntity)
					.update(
						{ issuedCredentialId: current.issuedCredentialId, customer: { customerId } },
						{ status: 'revoked', statusUpdatedAt: revokedAt }
					);
			}
		});
		return this.getGrant(customerId, agentId, grantId);
	}

	async replaceGrantCredential(
		customerId: string,
		agentId: string,
		grantId: string,
		replacement: GrantReplacement
	): Promise<AuthorityGrantWithStatus | null> {
		need(customerId, agentId, grantId);
		const grant = await this.getGrant(customerId, agentId, grantId);
		if (!grant) return null;
		const sealed = await this.seal(replacement.credential);
		const replaced = await this.db.transaction(async (manager: EntityManager) => {
			// The agent first, in the order a key change takes it
			if (replacement.holderKey) {
				if (!(await this.lockAgent(manager, customerId, agentId))) return false;
				await assertHolderKey(manager, customerId, agentId, replacement.holderKey);
			}
			const current = await this.lockGrantAt(manager, customerId, agentId, grantId, replacement.replaces);
			if (!current) return false;
			const now = new Date();
			const statusFormat = replacement.statusFormat ?? TOKEN_STATUS_LIST;
			const credential = new IssuedCredentialEntity(
				'studio',
				replacement.format,
				CredentialCategory.CREDENTIAL,
				[replacement.vct],
				now,
				{ customerId } as CustomerEntity,
				{
					issuerId: replacement.issuerDid,
					subjectId: replacement.subjectDid,
					statusIndex: replacement.statusIndex,
					expiresAt: replacement.expiresAt,
					credentialStatus: statusClaim(replacement.statusUri, replacement.statusIndex, statusFormat),
					statusRegistry: { registryId: replacement.statusListId } as StatusRegistryEntity,
					metadata: {
						agentId,
						grantType: grant.grantType,
						replaces: current.issuedCredentialId ?? undefined,
					},
				}
			);
			credential.engine = 'credo';
			credential.statusFormat = statusFormat;
			const saved = await manager.getRepository(IssuedCredentialEntity).save(credential);
			await manager.getRepository(AuthorityGrantEntity).update(
				{ id: grantId, agent: { agentId }, customer: { customerId } },
				{
					issuedCredential: { issuedCredentialId: saved.issuedCredentialId } as IssuedCredentialEntity,
					statusList: { registryId: replacement.statusListId } as StatusRegistryEntity,
					statusIndex: replacement.statusIndex,
					expiresAt: replacement.expiresAt,
					...(replacement.claims ? { claims: replacement.claims as never } : {}),
				}
			);
			if (current.issuedCredentialId) {
				await manager
					.getRepository(IssuedCredentialEntity)
					.update(
						{ issuedCredentialId: current.issuedCredentialId, customer: { customerId } },
						{ status: 'revoked', statusUpdatedAt: now }
					);
			}
			await this.supersedeStoredCredential(manager, {
				customerId,
				agentId,
				grantId,
				now,
				replacement:
					sealed && replacement.credential
						? {
								issuedCredentialId: saved.issuedCredentialId,
								format: replacement.credential.format,
								sealed,
							}
						: undefined,
			});
			return true;
		});
		return replaced ? this.getGrant(customerId, agentId, grantId) : null;
	}

	async getStoredCredential(
		customerId: string,
		agentId: string,
		owner: StoredCredentialOwner
	): Promise<StoredAuthorityCredential | null> {
		const ownerWhere = 'grantId' in owner ? { grant: { id: owner.grantId } } : { binding: { id: owner.bindingId } };
		need(customerId, agentId, 'grantId' in owner ? owner.grantId : owner.bindingId);
		const row = await this.db.getRepository(AuthorityCredentialEntity).findOne({
			where: { ...ownerWhere, agent: { agentId }, customer: { customerId }, supersededAt: IsNull() },
		});
		if (!row) return null;
		// Only a sealed envelope is accepted: the column is never written in plaintext, so anything else is damage
		const sealed = row.sealed as { v?: unknown; enc?: unknown } | null;
		if (!sealed || typeof sealed.enc !== 'string') return null;
		const opened = await this.credentialCipher.open(row.sealed);
		if (!opened || (opened.format !== 'sd-jwt-vc' && opened.format !== 'jwt')) {
			console.error('A stored authority credential could not be decrypted', { id: row.id });
			return null;
		}
		const previous = await this.db.getRepository(AuthorityCredentialEntity).findOne({
			where: { supersededBy: { id: row.id }, customer: { customerId } },
			select: { id: true },
		});
		return {
			id: row.id,
			credential: { format: opened.format, value: opened.value },
			issuedAt: row.createdAt,
			supersedes: previous?.id ?? null,
		};
	}

	async listStoredCredentialOwners(customerId: string, agentId: string): Promise<StoredCredentialOwners> {
		need(customerId, agentId);
		const rows = await this.db.getRepository(AuthorityCredentialEntity).find({
			where: { agent: { agentId }, customer: { customerId }, supersededAt: IsNull() },
			relations: { grant: true, binding: true },
			select: { id: true, grant: { id: true }, binding: { id: true } },
		});
		return {
			grantIds: rows.flatMap((row) => (row.grant?.id ? [row.grant.id] : [])),
			bindingIds: rows.flatMap((row) => (row.binding?.id ? [row.binding.id] : [])),
		};
	}

	private async saveStoredCredential(
		manager: EntityManager,
		row: {
			customerId: string;
			agentId: string;
			owner: StoredCredentialOwner;
			issuedCredentialId: string;
			format: string;
			sealed: Record<string, unknown>;
		}
	): Promise<AuthorityCredentialEntity> {
		const repository = manager.getRepository(AuthorityCredentialEntity);
		return repository.save(
			repository.create({
				customer: { customerId: row.customerId } as CustomerEntity,
				agent: { agentId: row.agentId } as AgentEntity,
				...('grantId' in row.owner
					? { grant: { id: row.owner.grantId } as AuthorityGrantEntity }
					: { binding: { id: row.owner.bindingId } as PaymentAddressBindingEntity }),
				issuedCredential: { issuedCredentialId: row.issuedCredentialId } as IssuedCredentialEntity,
				format: row.format,
				sealed: row.sealed,
			})
		);
	}

	/**
	 * Marks the grant's current stored credential superseded, then stores the replacement and links the old row to
	 * it. Superseded first, because at most one row per grant may be current (a partial unique index).
	 */
	private async supersedeStoredCredential(
		manager: EntityManager,
		input: {
			customerId: string;
			agentId: string;
			grantId: string;
			now: Date;
			replacement?: { issuedCredentialId: string; format: string; sealed: Record<string, unknown> };
		}
	): Promise<void> {
		const { customerId, agentId, grantId, now } = input;
		const repository = manager.getRepository(AuthorityCredentialEntity);
		const current = await repository.findOne({
			where: { grant: { id: grantId }, agent: { agentId }, customer: { customerId }, supersededAt: IsNull() },
			select: { id: true },
		});
		if (current) {
			await repository.update({ id: current.id, customer: { customerId } }, { supersededAt: now });
		}
		if (!input.replacement) return;
		const saved = await this.saveStoredCredential(manager, {
			customerId,
			agentId,
			owner: { grantId },
			...input.replacement,
		});
		if (current && saved?.id) {
			await repository.update({ id: current.id, customer: { customerId } }, { supersededBy: { id: saved.id } });
		}
	}

	async addEvent(event: NewAgentEvent): Promise<AgentEventRecord> {
		need(event.customerId, event.agentId);
		const repository = this.db.getRepository(AgentEventEntity);
		const saved = await repository.save(
			repository.create({
				agent: { agentId: event.agentId } as AgentEntity,
				customer: { customerId: event.customerId } as CustomerEntity,
				type: event.type,
				actor: event.actor,
				detail: event.detail ?? {},
			})
		);
		return toEvent(saved, event.agentId, event.customerId);
	}

	async recordAudit(entry: NewAuditEntry): Promise<void> {
		need(entry.customerId, entry.actor, entry.action);
		await this.db.getRepository(AdminAuditLogEntity).insert({
			actorUserId: entry.actor,
			action: entry.action,
			targetCustomerId: entry.customerId,
			reason: entry.reason,
			metadata: entry.metadata as never,
		});
	}

	async listEvents(
		customerId: string,
		agentId: string,
		page: { limit: number; offset: number; types?: AgentEventType[] }
	) {
		need(customerId, agentId);
		const [rows, total] = await this.db.getRepository(AgentEventEntity).findAndCount({
			where: {
				agent: { agentId },
				customer: { customerId },
				...(page.types ? { type: In(page.types) } : {}),
			},
			order: { createdAt: 'DESC', id: 'ASC' },
			take: page.limit,
			skip: page.offset,
		});
		return { items: rows.map((row) => toEvent(row, agentId, customerId)), total };
	}

	async findOpenStatusList(
		customerId: string,
		issuerDid: string,
		format: AgentStatusListFormat
	): Promise<AgentStatusListRecord | null> {
		need(customerId, issuerDid, format);
		const rows = await this.db.getRepository(StatusRegistryEntity).find({
			where: {
				customer: { customerId },
				identifier: { did: issuerDid },
				registryType: format,
				state: StatusRegistryState.Active,
				deprecated: false,
			},
			relations: { identifier: true },
			order: { createdAt: 'DESC' },
		});
		const open = rows.find((row) => row.writeCursor < row.registrySize);
		return open
			? {
					registryId: open.registryId,
					uri: open.uri,
					issuerDid,
					name: open.registryName,
					size: open.registrySize,
					writeCursor: open.writeCursor,
				}
			: null;
	}

	async createStatusList(list: NewStatusList): Promise<AgentStatusListRecord> {
		need(list.customerId, list.issuerDid);
		const repository = this.db.getRepository(StatusRegistryEntity);
		const entity = new StatusRegistryEntity({
			uri: list.uri,
			registryType: list.format,
			registryName: list.name,
			credentialCategory: CredentialCategory.CREDENTIAL,
			version: 0,
			registrySize: list.size,
			writeCursor: 0,
			state: StatusRegistryState.Active,
			storageType: 'cheqd',
			identifier: { did: list.issuerDid } as never,
			customer: { customerId: list.customerId } as CustomerEntity,
		});
		entity.engine = 'credo';
		entity.listFormat = list.format;
		const saved = await repository.save(entity);
		await recordActivation(list.customerId, 'first_status_list_created');
		return {
			registryId: saved.registryId,
			uri: list.uri,
			issuerDid: list.issuerDid,
			name: list.name,
			size: list.size,
			writeCursor: 0,
		};
	}

	/**
	 * Compare-and-swap on `version`: the update only matches while nobody else has taken an index since the read.
	 * `writeCursor` here is the number of indexes handed out, so the index returned is the cursor before the bump.
	 */
	async reserveStatusIndex(customerId: string, registryId: string): Promise<number | null> {
		need(customerId, registryId);
		const repository = this.db.getRepository(StatusRegistryEntity);
		for (let attempt = 0; attempt < 8; attempt++) {
			const row = await repository.findOne({ where: { registryId, customer: { customerId } } });
			if (!row || row.writeCursor >= row.registrySize) return null;
			const result = await repository.update(
				{ registryId, customer: { customerId }, version: row.version },
				{
					writeCursor: row.writeCursor + 1,
					version: row.version + 1,
					...(row.writeCursor + 1 >= row.registrySize ? { state: StatusRegistryState.Full } : {}),
				}
			);
			if (result.affected === 1) return row.writeCursor;
		}
		throw new Error('Could not reserve a status list index: too much contention');
	}
}
