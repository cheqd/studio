import { payerNotOnChain, unfundedPayerFailure } from '../../helpers/ledger-errors.js';
import { LedgerUnavailableError, withPayerLock } from '../identity/ledger-lock.js';
import type { LockDataSource } from '../identity/ledger-lock.js';
import type { LockHolder } from '../identity/lock-admission.js';
import { StatusListsNotSignedError } from '../identity/engine/errors.js';
import { sanitiseEventDetail } from './agent-event-detail.js';
import { v4 as uuidv4 } from 'uuid';
import { fromString } from 'uint8arrays';
import type { CustomerEntity } from '../../database/entities/customer.entity.js';
import type {
	AgentActor,
	AgentCapabilities,
	AgentCardRecord,
	AgentEventRecord,
	AgentEventType,
	AgentNetwork,
	AgentRecord,
	AgentStatusListFormat,
	AgentStatusListRecord,
	AuthoritySummary,
	AuthorityGrantWithStatus,
	GrantType,
	PaymentAddressBindingRecord,
	PaymentAddressBindingWithStatus,
	StoredAuthorityCredential,
} from '../../types/agent.js';
import { AGENT_SETTABLE_STATUSES, CAPABILITY_NAMES, VCT, defaultCapabilities } from '../../types/agent.js';
import type { IdentityEngine } from '../identity/engine/identity-engine.js';
import type { EngineDidDocument, EngineDidUpdateRemainder } from '../identity/engine/types.js';
import {
	buildAgentDidDocument,
	documentWithNewKey,
	keysFromDidDocument,
	nextKeyFragment,
	relationshipIds,
} from './agent-keys.js';
import { viewKeys } from './agent-key-view.js';
import type { AgentKeyView, KeyHistory } from './agent-key-view.js';
import type { AgentKeyType } from './agent-keys.js';
import { boundKeyOf, summariseGrant } from './grant-summary.js';
import { AGENT_CARD_RESOURCE_TYPE, buildAgentCard, signAgentCard } from './agent-card.js';
import type { AgentCardActsFor, AgentCardInput } from './agent-card.js';
import { assertionKeys, didSigner, engineMethod, requireCapabilities, resolveDidKeys } from './agent-engine.js';
import type { AgentCapability, AgentEngineProvider } from './agent-engine.js';
import {
	actsForExists,
	actsForMissing,
	actsForIsAgent,
	AgentServiceError,
	badRequest,
	bindingAlreadyRevoked,
	conflict,
	grantAlreadyRevoked,
	agentKeyReplaced,
	agentKeyRequired,
	issuerKeyUnsupported,
	issuerNotOnAgentEngine,
	credentialNotStored,
	featureDisabled,
	notFound,
	statusNotChanged,
	statusUnknown,
	unauthorised,
	upstreamFailure,
} from './agent-errors.js';
import type { AgentPatch, AgentStore } from './agent-store.js';
import { validateOpenMandateRequest } from './ap2-mandate.js';
import { parseCaip10 } from './caip10.js';
import { issueDelegationJwt } from './kya-os-delegation.js';
import {
	CHALLENGE_LIFETIME_MS,
	KEY_PROOF_TYPE,
	OWN_KEY_PURPOSES,
	OWN_KEY_TYPES,
	keyProofRefused,
	verifyKeyProof,
} from './agent-own-keys.js';
import type { KeyProofClaims, OwnKeyPurpose, OwnKeyType } from './agent-own-keys.js';
import type { OwnKeyRecord, ReplacedOwnKey } from './agent-own-key-store.js';
import { buildSettlementView, summariseMandate } from './settlement.js';
import type { SettlementView } from './settlement.js';
import { issueSdJwtVc } from './sd-jwt.js';

/** Who is calling, for the activity feed and the audit log. */
export interface CallContext {
	actor?: AgentActor;
	/** The internal user id, for the audit log only. Never returned. */
	userId?: string;
}

/** The label set an owner may send: any of the four flags, nothing else. */
export type CapabilitiesInput = Partial<AgentCapabilities>;

export interface RegisterAgentInput {
	name: string;
	description?: string;
	capabilities?: CapabilitiesInput;
	/** Free text for analytics. Stored, never trusted. */
	useCase?: string;
	network: AgentNetwork;
	/** The organisation DID the agent acts for. Must be one of the customer's DIDs. */
	actsForDid?: string;
}

export interface GrantInput {
	grantType: GrantType;
	/** The DID that issues the grant. Defaults to the agent's `actsForDid`. Must be one of the customer's DIDs. */
	issuerDid?: string;
	/** ISO 8601. Becomes `exp` and `expiresAt`. */
	expiresAt?: string;
	/** `tool-scope`: the tools the agent may call. */
	tools?: string[];
	/** `mandate`: an AP2 open mandate request (single hop). */
	mandate?: unknown;
	/** `delegation`: scopes of a KYA-OS delegation. */
	scopes?: string[];
}

export interface IssuedAuthority {
	grant: AuthorityGrantWithStatus;
	credential: { format: 'sd-jwt-vc' | 'jwt'; value: unknown };
	/** `untested` for KYA-OS delegations, absent otherwise. */
	label?: 'untested';
}

export interface IssuedPaymentAddressBinding {
	binding: PaymentAddressBindingRecord;
	/** Also kept, sealed, so the owner can download it again. */
	credential: { format: 'sd-jwt-vc'; value: string };
}

export interface AgentServiceOptions {
	store: AgentStore;
	engineFor: AgentEngineProvider;
	/**
	 * The engine an identifier was created on, as recorded in Studio (`'credo'`, `'veramo'`, `null` for a row from
	 * before engines were recorded, `undefined` when unknown). Used to refuse an issuer the agent engine cannot sign
	 * with (U-82). Without it no check is made.
	 */
	issuerEngine?: (did: string) => Promise<unknown>;
	/** KYA-OS delegations are off unless this is true (env `ENABLE_KYA_OS_DELEGATIONS`). */
	kyaOsDelegationsEnabled?: () => boolean;
	/** Studio's address, which a key proof names as its audience. Defaults to `APPLICATION_BASE_URL`. */
	studioAddress?: () => string;
	/**
	 * Runs `work` while no other instance runs work under the same key. Ledger writes run inside it, so it must not hold a
	 * connection of the main pool. Defaults to a queue in this process.
	 */
	withLock?: <T>(key: string, work: () => Promise<T>, holder: LockHolder) => Promise<T>;
	now?: () => Date;
	newId?: () => string;
	/** Number of entries in a status list this service creates. */
	statusListSize?: number;
	/** The resolver base URL (ends with `/`), for the card URL. Defaults to `RESOLVER_URL`. */
	resolverUrl?: () => string;
	/** Longest a grant's expiry may be set to, from now. Defaults to `AGENT_GRANT_MAX_LIFETIME_DAYS` or 365 days. */
	maxGrantLifetimeDays?: () => number;
	/**
	 * How long a delete waits for its revocations before answering `pending` and finishing in the background.
	 * Defaults to `AGENT_DELETE_WAIT_MS` or 8 seconds, under the gateway's timeout.
	 */
	removalWaitMs?: () => number;
}

interface RemovalProgress {
	grants: { id: string; grantType: string; revoked: boolean }[];
	paymentAddresses: { id: string; account: string; revoked: boolean }[];
	deleted: boolean;
	/** Set when the removal failed: the agent was not deleted. */
	error?: string;
}

/** What a delete answers: done (`deleted`), still revoking in the background (`pending`), or `failed`. */
export type AgentRemoval = {
	state: 'deleted' | 'pending' | 'failed';
	deleted: boolean;
	revokedGrants: number;
	revokedPaymentAddresses: number;
	revoked: { grants: { id: string; grantType: string }[]; paymentAddresses: { id: string; account: string }[] };
	pending: { grants: { id: string; grantType: string }[]; paymentAddresses: { id: string; account: string }[] };
	error?: string;
};

function removalView(progress: RemovalProgress): AgentRemoval {
	const grant = ({ id, grantType }: RemovalProgress['grants'][number]) => ({ id, grantType });
	const binding = ({ id, account }: RemovalProgress['paymentAddresses'][number]) => ({ id, account });
	const revokedGrants = progress.grants.filter((item) => item.revoked);
	const revokedBindings = progress.paymentAddresses.filter((item) => item.revoked);
	return {
		state: progress.deleted ? 'deleted' : progress.error ? 'failed' : 'pending',
		deleted: progress.deleted,
		revokedGrants: revokedGrants.length,
		revokedPaymentAddresses: revokedBindings.length,
		revoked: { grants: revokedGrants.map(grant), paymentAddresses: revokedBindings.map(binding) },
		pending: {
			grants: progress.grants.filter((item) => !item.revoked).map(grant),
			paymentAddresses: progress.paymentAddresses.filter((item) => !item.revoked).map(binding),
		},
		...(progress.error ? { error: progress.error } : {}),
	};
}

const DEFAULT_REMOVAL_WAIT_MS = 8000;
/** For a lock without a database: only the queue in memory is used. */
const IN_PROCESS: LockDataSource = {
	options: { type: 'none' },
	transaction: () => Promise.reject(new Error('There is no database behind this lock')),
};

/** How often a revocation or a deletion starts again because the grant changed underneath it, before it gives up. */
const MAX_REVOCATION_ROUNDS = 5;
const DEFAULT_STATUS_LIST_SIZE = 131072;
const MAX_NAME = 200;
const MAX_DESCRIPTION = 2000;
const MAX_USE_CASE = 64;
const DEFAULT_MAX_GRANT_LIFETIME_DAYS = 365;
const DEFAULT_RESOLVER_URL = 'https://resolver.cheqd.net/1.0/identifiers/';
const DAY_MS = 24 * 60 * 60 * 1000;
/** Live payment address bindings per agent. */
export const MAX_PAYMENT_ADDRESSES = 10;
/** Token Status List values (draft-ietf-oauth-status-list): 0 valid, 1 invalid (revoked), 2 suspended. */
const STATUS_VALID = 0;
const STATUS_REVOKED = 1;
const STATUS_SUSPENDED = 2;

/** The engine method that revokes an entry on each kind of list. */
const REVOKE_METHOD = {
	TokenStatusList: 'setTokenStatus',
	SignedBitstringStatusList: 'revokeOnBitstringList',
} as const satisfies Record<AgentStatusListFormat, AgentCapability>;
/** Only KYA-OS delegations are on Bitstring lists; every SD-JWT VC is on a Token Status List. */
const statusFormatOf = (item: object): AgentStatusListFormat =>
	'grantType' in item && item.grantType === 'delegation' ? 'SignedBitstringStatusList' : 'TokenStatusList';

/** Merges the labels an owner sent over a base. Unknown names and non-booleans are a 400, never ignored. */
function mergeCapabilities(base: AgentCapabilities, input: unknown): AgentCapabilities {
	if (input === undefined) return base;
	if (typeof input !== 'object' || input === null || Array.isArray(input)) {
		throw badRequest('capabilities must be an object');
	}
	const merged = { ...base };
	for (const [name, value] of Object.entries(input)) {
		if (!(CAPABILITY_NAMES as readonly string[]).includes(name)) {
			throw badRequest(`capabilities has no "${name}" (use ${CAPABILITY_NAMES.join(', ')})`);
		}
		if (typeof value !== 'boolean') throw badRequest(`capabilities.${name} must be true or false`);
		merged[name as keyof AgentCapabilities] = value;
	}
	return merged;
}

interface StatusListRef {
	issuerDid: string;
	uri: string;
	format: AgentStatusListFormat;
}

/** Where a grant or binding is on the ledger, if it has a status list entry at all. */
const statusEntryOf = (item: {
	issuerDid?: string | null;
	statusListUri?: string | null;
	statusIndex?: number | null;
}): { onLedger?: StatusListRef & { index: number } } =>
	item.statusListUri && item.issuerDid && item.statusIndex !== null && item.statusIndex !== undefined
		? {
				onLedger: {
					issuerDid: item.issuerDid,
					uri: item.statusListUri,
					index: item.statusIndex,
					format: statusFormatOf(item),
				},
			}
		: {};

/** The keys a DID document lists for authentication or assertion. */
const inForce = (document: EngineDidDocument) => {
	const listed = [...relationshipIds(document, 'authentication'), ...relationshipIds(document, 'assertionMethod')];
	return keysFromDidDocument(document).filter((key) => listed.includes(key.kid));
};
const keysChanged = () =>
	conflict(
		"The agent's keys were changed by another request, so nothing was changed by this one. Check them and try again"
	);

const keyNotHeld = (keyId: string, type: AgentKeyType) =>
	conflict(
		`The agent's DID has a ${type} key in force that Studio does not hold (${keyId}), so it was not put there by a key change in Studio. No key was changed. Take it out of the DID document, or put one of your own keys in force, and try again`
	);

const requireCustomer = (customer: CustomerEntity | undefined): CustomerEntity => {
	if (!customer?.customerId) throw unauthorised();
	return customer;
};

/**
 * Agent registration, cards and authority grants.
 *
 * Tenancy: every public method starts with `owned()`, which counts the customer's rows for the agent and answers
 * 404 for anything else, including another customer's agent; every store call after that filters by the
 * customer again. Nothing here trusts a caller-supplied customer id.
 *
 * Engine: everything that signs or touches the ledger goes through the `IdentityEngine` interface, and uses only
 * the optional agent methods documented there (`signWithDidKey`, `createTokenStatusList`, `setTokenStatus`).
 */
export class AgentService {
	private readonly store: AgentStore;
	private readonly engineFor: AgentEngineProvider;
	private readonly issuerEngine?: (did: string) => Promise<unknown>;
	private readonly kyaOsEnabled: () => boolean;
	private readonly studioAddress: () => string;
	private readonly withLock: NonNullable<AgentServiceOptions['withLock']>;
	private readonly now: () => Date;
	private readonly newId: () => string;
	private readonly statusListSize: number;
	private readonly resolverUrl: () => string;
	private readonly maxGrantLifetimeDays: () => number;
	/** Key changes and expiry changes in progress in this process (`agent:<id>` or `grant:<id>`). */
	private readonly inFlight = new Set<string>();
	/** Deletes in progress in this process, by agent id, so a retried DELETE reports on the running one. */
	private readonly removals = new Map<string, { progress: RemovalProgress; done: Promise<void> }>();
	private readonly removalWaitMs: () => number;

	constructor(options: AgentServiceOptions) {
		this.store = options.store;
		this.engineFor = options.engineFor;
		this.issuerEngine = options.issuerEngine;
		this.kyaOsEnabled = options.kyaOsDelegationsEnabled ?? (() => process.env.ENABLE_KYA_OS_DELEGATIONS === 'true');
		this.studioAddress =
			options.studioAddress ?? (() => process.env.APPLICATION_BASE_URL || 'http://localhost:3000');
		this.withLock = options.withLock ?? ((key, work) => withPayerLock(IN_PROCESS, key, work));
		this.now = options.now ?? (() => new Date());
		this.newId = options.newId ?? uuidv4;
		this.statusListSize = options.statusListSize ?? DEFAULT_STATUS_LIST_SIZE;
		this.resolverUrl =
			options.resolverUrl ?? (() => (process.env.RESOLVER_URL || DEFAULT_RESOLVER_URL).replace(/\/?$/, '/'));
		this.maxGrantLifetimeDays =
			options.maxGrantLifetimeDays ??
			(() => {
				const configured = Number(process.env.AGENT_GRANT_MAX_LIFETIME_DAYS);
				return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_MAX_GRANT_LIFETIME_DAYS;
			});
		this.removalWaitMs =
			options.removalWaitMs ??
			(() => {
				const configured = Number(process.env.AGENT_DELETE_WAIT_MS || Number.NaN);
				return Number.isFinite(configured) && configured >= 0 ? configured : DEFAULT_REMOVAL_WAIT_MS;
			});
	}

	// --- Agents -------------------------------------------------------------------------------------------

	async register(
		customerIn: CustomerEntity | undefined,
		input: RegisterAgentInput,
		ctx: CallContext = {}
	): Promise<AgentRecord> {
		const customer = requireCustomer(customerIn);
		const name = input.name?.trim();
		if (!name || name.length > MAX_NAME) throw badRequest(`name is required (1 to ${MAX_NAME} characters)`);
		if (input.description !== undefined && input.description.length > MAX_DESCRIPTION) {
			throw badRequest(`description is at most ${MAX_DESCRIPTION} characters`);
		}
		if (input.useCase !== undefined && (typeof input.useCase !== 'string' || input.useCase.length > MAX_USE_CASE)) {
			throw badRequest(`useCase is at most ${MAX_USE_CASE} characters`);
		}
		const capabilities = mergeCapabilities(defaultCapabilities(), input.capabilities);
		if (input.actsForDid) await this.requireActsForDid(customer, input.actsForDid);

		const engine = await this.engineFor(customer);
		// Both keys are created by the engine; the private halves never come back.
		const p256 = await engine.createKey('Secp256r1', customer, `agent-${name}-p256`);
		let ed25519;
		try {
			ed25519 = await engine.createKey('Ed25519', customer, `agent-${name}-ed25519`);
		} catch (error) {
			// Nothing was sent to the ledger: the first key is certainly unused.
			await this.discardKeys(engine, customer, [p256.kid]);
			throw error;
		}
		const document = buildAgentDidDocument({
			network: input.network,
			id: this.newId(),
			p256PublicKeyHex: p256.publicKeyHex,
			ed25519PublicKeyHex: ed25519.publicKeyHex,
		});
		let identifier;
		try {
			identifier = await engine.createDid(input.network, document, customer);
		} catch (error) {
			if (this.nothingWritten(error)) await this.discardKeys(engine, customer, [p256.kid, ed25519.kid]);
			throw error;
		}

		let created: AgentRecord;
		try {
			created = await this.store.createAgent({
				customerId: customer.customerId,
				did: identifier.did,
				name,
				description: input.description,
				actsForDid: input.actsForDid,
				capabilities,
				useCase: input.useCase?.trim() || undefined,
			});
		} catch (error) {
			throw upstreamFailure(
				`The DID ${identifier.did} was created but the agent could not be saved: ${error instanceof Error ? error.message : 'unknown error'}`
			);
		}
		await this.record(customer, created.agentId, 'registered', ctx, {});
		return created;
	}

	/** One page of the customer's agents, filtered by `q` in the query, each with its authority summary. */
	async list(customerIn: CustomerEntity | undefined, page: { limit: number; offset: number; q?: string }) {
		const customer = requireCustomer(customerIn);
		const { items, total } = await this.store.listAgents(customer.customerId, page);
		const grants = await this.store.listGrantsForAgents(
			customer.customerId,
			items.map((agent) => agent.agentId)
		);
		const now = this.now();
		return {
			total,
			items: items.map((agent) => ({
				agent,
				authoritySummary: this.authoritySummary(
					agent,
					grants.filter((grant) => grant.agentId === agent.agentId),
					now
				),
			})),
		};
	}

	async get(customerIn: CustomerEntity | undefined, agentId: string): Promise<AgentRecord> {
		const customer = requireCustomer(customerIn);
		return this.owned(customer, agentId);
	}

	/** The agent with its authority summary and the URL of its published card (null when none is published). */
	async detail(customerIn: CustomerEntity | undefined, agentId: string) {
		const customer = requireCustomer(customerIn);
		const agent = await this.owned(customer, agentId);
		const grants = await this.store.listGrants(customer.customerId, agentId);
		const published = await this.store.latestPublishedCard(customer.customerId, agentId);
		return {
			agent,
			authoritySummary: this.authoritySummary(agent, grants, this.now()),
			cardUrl: published?.resourceId
				? `${this.resolverUrl()}${agent.did}/resources/${published.resourceId}`
				: null,
		};
	}

	async update(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		patch: {
			name?: string;
			description?: string | null;
			actsForDid?: string | null;
			status?: string;
			capabilities?: CapabilitiesInput;
		}
	): Promise<AgentRecord> {
		const customer = requireCustomer(customerIn);
		const current = await this.owned(customer, agentId);
		const change: AgentPatch = {};
		if (patch.name !== undefined) {
			const name = patch.name.trim();
			if (!name || name.length > MAX_NAME) throw badRequest(`name must be 1 to ${MAX_NAME} characters`);
			change.name = name;
		}
		if (patch.description !== undefined) {
			if (patch.description !== null && patch.description.length > MAX_DESCRIPTION) {
				throw badRequest(`description is at most ${MAX_DESCRIPTION} characters`);
			}
			change.description = patch.description;
		}
		if (patch.actsForDid !== undefined) {
			if (patch.actsForDid !== null) await this.requireActsForDid(customer, patch.actsForDid);
			change.actsForDid = patch.actsForDid;
		}
		if (patch.capabilities !== undefined) {
			change.capabilities = mergeCapabilities(current.capabilities, patch.capabilities);
		}
		if (patch.status !== undefined) {
			if (!(AGENT_SETTABLE_STATUSES as readonly string[]).includes(patch.status)) {
				throw badRequest(`status must be one of: ${AGENT_SETTABLE_STATUSES.join(', ')}`);
			}
			change.status = patch.status;
		}
		if (Object.keys(change).length === 0) throw badRequest('Nothing to update');
		if (change.status === undefined) {
			const updated = await this.store.updateAgent(customer.customerId, agentId, change);
			if (!updated) throw notFound();
			return updated;
		}
		return this.oneStatusChangeAtATime(customer, current.did, () => this.changeStatus(customer, agentId, change));
	}

	/**
	 * Payment address bindings follow the agent's status on their status lists (suspended while the agent is suspended,
	 * valid again on reactivation), so a relying party stops accepting them. If the write cannot be made the status does
	 * not change. The bindings are brought in line even when the agent already has the status: an earlier change that
	 * stopped halfway can have left some with the other one. The engine writes nothing for those that are as they should be.
	 */
	private async changeStatus(customer: CustomerEntity, agentId: string, change: AgentPatch): Promise<AgentRecord> {
		// A binding made while this runs is found in the next round, because the store does not change the status before
		// every live binding has it. Once the agent is suspended the store takes no new binding.
		const status = change.status === 'suspended' ? STATUS_SUSPENDED : STATUS_VALID;
		const followed = new Set<string>();
		const ledger = { touched: false };
		try {
			for (let round = 0; round < MAX_REVOCATION_ROUNDS; round++) {
				await this.setLiveBindingsStatus(customer, agentId, status, followed, ledger);
				const updated = await this.store.updateAgentStatus(customer.customerId, agentId, change, followed);
				if (!updated) throw notFound();
				if (updated !== 'binding-added') return updated;
			}
			throw conflict('Payment addresses kept being added while the status was being changed. Try again');
		} catch (error) {
			if (!ledger.touched || error instanceof AgentServiceError) throw error;
			console.error(`Changing the status of agent ${agentId} stopped after a ledger write was sent:`, error);
			throw await this.statusChangeStopped(customer, agentId);
		}
	}

	/**
	 * A status change failed once a ledger write may have landed, for example because the wait for it timed out. If the agent
	 * is still suspended here, its bindings are suspended again, so that a failed reactivation leaves none of them valid. The
	 * engine writes that even where the list looks right, as long as it has not heard of the earlier write. Returns the
	 * error that says how things are.
	 */
	private async statusChangeStopped(customer: CustomerEntity, agentId: string): Promise<AgentServiceError> {
		try {
			const agent = await this.store.getAgent(customer.customerId, agentId);
			if (!agent) return notFound();
			if (agent.status === 'suspended') {
				await this.setLiveBindingsStatus(customer, agentId, STATUS_SUSPENDED, new Set());
				return statusNotChanged();
			}
		} catch (error) {
			console.error(`Could not suspend the payment addresses of agent ${agentId} again:`, error);
		}
		return statusUnknown();
	}

	/**
	 * Soft-deletes the agent. Live authority grants and live payment address bindings are revoked first, so a
	 * deleted agent cannot keep using a credential: if that cannot be done (no engine capability, ledger failure)
	 * the agent is NOT deleted. Answers once done, or with `state: 'pending'` after the wait budget while the
	 * revocations and the delete finish in the background (see `runRemoval`).
	 */
	async remove(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		ctx: CallContext = {}
	): Promise<AgentRemoval> {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);

		// A delete already running for this agent (a retry after a gateway timeout): report on it, start nothing
		const running = this.removals.get(agentId);
		if (running) return this.awaitRemoval(running);

		const grants = await this.store.listLiveGrants(customer.customerId, agentId);
		const bindings = await this.store.listLiveBindings(customer.customerId, agentId);
		// Refused before anything is written, as before: a 501 leaves the agent and its grants untouched
		const listed = [...grants, ...bindings].flatMap((item) => statusEntryOf(item).onLedger ?? []);
		if (listed.length > 0) {
			const methods = new Set(listed.map((entry) => REVOKE_METHOD[entry.format]));
			requireCapabilities(await this.engineFor(customer), ...methods);
		}

		const progress: RemovalProgress = {
			grants: grants.map((grant) => ({ id: grant.id, grantType: grant.grantType, revoked: !!grant.revokedAt })),
			paymentAddresses: bindings.map((binding) => ({
				id: binding.id,
				account: binding.account,
				revoked: !!binding.revokedAt,
			})),
			deleted: false,
		};
		const done = this.runRemoval(customer, agentId, progress, ctx);
		const removal = { progress, done };
		this.removals.set(agentId, removal);
		done.then(
			() => this.removals.delete(agentId),
			() => this.removals.delete(agentId)
		);
		return this.awaitRemoval(removal);
	}

	/**
	 * Waits for a removal up to the wait budget: the finished result, the error if it failed in that time, or a
	 * `pending` answer while the ledger writes go on in the background (the gateway in front of Studio times out
	 * well before a delete with several revocations finishes).
	 */
	private async awaitRemoval(removal: { progress: RemovalProgress; done: Promise<void> }): Promise<AgentRemoval> {
		let timer: NodeJS.Timeout | undefined;
		const timedOut = new Promise<'pending'>((resolve) => {
			timer = setTimeout(() => resolve('pending'), this.removalWaitMs());
		});
		try {
			await Promise.race([removal.done, timedOut]);
		} finally {
			clearTimeout(timer);
		}
		return removalView(removal.progress);
	}

	/**
	 * Revokes the agent's live grants and bindings, then soft-deletes it. Entries on the same status list are revoked
	 * in one ledger write (one `revokeEntries` with every index), so a typical agent (grants from one organisation
	 * DID, bindings on the agent's own list) needs two writes instead of one per credential. Lists are written one
	 * after another: every write goes through the same payer's lock, so running them at once would only queue them.
	 * The agent is deleted only once everything is revoked; a failure leaves it in place, with whatever was revoked
	 * already marked, so deleting again finishes the job. A grant made or changed while this runs is found in the next
	 * round, because the store does not delete an agent that still has anything live. The outcome is written to the
	 * audit log.
	 */
	private async runRemoval(
		customer: CustomerEntity,
		agentId: string,
		progress: RemovalProgress,
		ctx: CallContext
	): Promise<void> {
		try {
			for (let round = 0; ; round++) {
				const outcome = await this.store.softDeleteAgent(customer.customerId, agentId);
				if (outcome === 'not-found') throw notFound();
				if (outcome === 'deleted') break;
				if (round === MAX_REVOCATION_ROUNDS) {
					throw conflict('The agent kept being given authority while it was being deleted. Try again');
				}
				await this.revokeEverything(customer, agentId, progress);
			}
			progress.deleted = true;
			await this.audit(customer, ctx, 'agent.deleted', {
				agentId,
				revokedGrants: progress.grants.length,
				revokedPaymentAddresses: progress.paymentAddresses.length,
			});
		} catch (error) {
			progress.error =
				error instanceof AgentServiceError ? error.message : 'The revocations could not be completed';
			await this.audit(customer, ctx, 'agent.delete.failed', {
				agentId,
				revokedGrants: progress.grants.filter((grant) => grant.revoked).length,
				revokedPaymentAddresses: progress.paymentAddresses.filter((binding) => binding.revoked).length,
				reason: error instanceof Error ? error.message : 'unknown error',
			});
			console.error(`Deleting agent ${agentId} failed:`, error);
			throw error;
		}
	}

	/** Revokes what is live now. A grant whose credential is replaced meanwhile stays live, for the next round. */
	private async revokeEverything(
		customer: CustomerEntity,
		agentId: string,
		progress: RemovalProgress
	): Promise<void> {
		const grants = await this.store.listLiveGrants(customer.customerId, agentId);
		const bindings = await this.store.listLiveBindings(customer.customerId, agentId);
		const known = <T extends { id: string }>(items: T[], added: T): T => {
			const found = items.find((item) => item.id === added.id);
			if (!found) items.push(added);
			return found ?? added;
		};
		const entries = [
			...grants.map((grant) => ({
				...statusEntryOf(grant),
				markRevoked: async () => {
					const { id, grantType } = grant;
					const marked = await this.store.markGrantRevoked(customer.customerId, agentId, id, grant);
					if (!marked) throw notFound('Authority grant');
					known(progress.grants, { id, grantType, revoked: false }).revoked = !!marked.revokedAt;
				},
			})),
			...bindings.map((binding) => ({
				...statusEntryOf(binding),
				markRevoked: async () => {
					const { id, account } = binding;
					if (!(await this.store.markBindingRevoked(customer.customerId, agentId, id)))
						throw notFound('Payment address binding');
					known(progress.paymentAddresses, { id, account, revoked: false }).revoked = true;
				},
			})),
		];
		const byList = new Map<string, typeof entries>();
		for (const entry of entries) {
			if (!entry.onLedger) await entry.markRevoked();
			else {
				const key = `${entry.onLedger.issuerDid} ${entry.onLedger.uri}`;
				byList.set(key, [...(byList.get(key) ?? []), entry]);
			}
		}
		if (byList.size === 0) return;
		const engine = await this.engineFor(customer);
		for (const list of byList.values()) {
			const onLedger = list.flatMap((entry) => entry.onLedger ?? []);
			await this.revokeEntries(
				engine,
				customer,
				onLedger[0],
				onLedger.map(({ index }) => index)
			);
			for (const entry of list) await entry.markRevoked();
		}
	}

	// --- Cards --------------------------------------------------------------------------------------------

	async createCard(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		input: { card: AgentCardInput; publish?: boolean; alg?: 'ES256' | 'EdDSA'; showActsFor?: boolean },
		ctx: CallContext = {}
	): Promise<AgentCardRecord> {
		const customer = requireCustomer(customerIn);
		const agent = await this.owned(customer, agentId);
		if (agent.status !== 'active') throw conflict(`The agent is ${agent.status}`);
		// Read before any key is used, so a card that cannot show who the agent acts for costs nothing (U-101)
		const actsFor = input.showActsFor ? await this.actsForForCard(customer.customerId, agent) : undefined;
		const engine = await this.engineFor(customer);
		requireCapabilities(engine, 'signWithDidKey');

		const resolved = await resolveDidKeys(engine, agent.did);
		if (resolved.deactivated) throw conflict('The agent DID is deactivated');
		const alg = input.alg ?? 'ES256';
		const key = resolved.keys.find((candidate) => candidate.alg === alg);
		if (!key) throw upstreamFailure(`The agent DID has no ${alg} key`);

		const card = buildAgentCard(agent, input.card, actsFor);
		const signed = await signAgentCard(card, didSigner(engine, customer, agent.did, key), async (did) =>
			did === agent.did ? resolved.document : (await engine.resolveDid(did)).didDocument
		);

		const version = (await this.store.latestCardVersion(customer.customerId, agentId)) + 1;
		let resourceId: string | undefined;
		let publishedAt: Date | undefined;
		if (input.publish) {
			resourceId = this.newId();
			const network = agent.did.split(':')[2] as string;
			await engine.createResource(
				network,
				{
					id: resourceId,
					collectionId: agent.did.split(':').pop() as string,
					name: `agent-card-${agent.agentId}`,
					resourceType: AGENT_CARD_RESOURCE_TYPE,
					version: String(version),
					data: fromString(JSON.stringify(signed.card)),
				},
				customer
			);
			publishedAt = this.now();
		}
		// Decided before the new card is saved: the first publication is `card-published`, every later version
		// (published or not) is `card-updated`.
		const firstPublication = input.publish && !(await this.store.latestPublishedCard(customer.customerId, agentId));
		const created = await this.store.createCard({
			agentId,
			customerId: customer.customerId,
			version,
			card: signed.card as unknown as Record<string, unknown>,
			jws: signed.jws,
			resourceId,
			publishedAt,
		});
		await this.record(customer, agentId, firstPublication ? 'card-published' : 'card-updated', ctx, {
			version,
			published: Boolean(input.publish),
		});
		return created;
	}

	async getCard(customerIn: CustomerEntity | undefined, agentId: string, version?: number): Promise<AgentCardRecord> {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);
		const card = await this.store.getCard(customer.customerId, agentId, version);
		if (!card) throw notFound('Agent card');
		return card;
	}

	// --- Authority ----------------------------------------------------------------------------------------

	/** The agent's grants, newest first, with a status worked out from `revokedAt`, `expiresAt` and the agent's status. */
	async listAuthority(customerIn: CustomerEntity | undefined, agentId: string) {
		const customer = requireCustomer(customerIn);
		const agent = await this.owned(customer, agentId);
		const now = this.now();
		const grants = await this.store.listGrants(customer.customerId, agentId);
		const stored = new Set((await this.store.listStoredCredentialOwners(customer.customerId, agentId)).grantIds);
		return grants.map((grant) => ({
			id: grant.id,
			grantType: grant.grantType,
			status: this.grantStatus(grant, agent, now),
			summary: summariseGrant(grant),
			createdAt: grant.createdAt,
			expiresAt: grant.expiresAt ?? null,
			revokedAt: grant.revokedAt ?? null,
			hasCredential: stored.has(grant.id),
			boundKey: boundKeyOf(grant),
		}));
	}

	/**
	 * The grant's current credential, for its owner to download again. After an expiry change this is the
	 * replacement (`supersedes` names the stored credential it replaced). A grant or agent that is not the caller's
	 * is a 404 like any other; a grant made before Studio kept credentials is a 404 `credential_not_stored`.
	 */
	async getAuthorityCredential(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		grantId: string
	): Promise<StoredAuthorityCredential> {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);
		if ((await this.store.countGrants(customer.customerId, agentId, grantId)) === 0)
			throw notFound('Authority grant');
		const stored = await this.store.getStoredCredential(customer.customerId, agentId, { grantId });
		if (!stored) throw credentialNotStored();
		return stored;
	}

	/** The binding's credential, for its owner to download again. Same rules as `getAuthorityCredential`. */
	async getPaymentAddressCredential(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		bindingId: string
	): Promise<StoredAuthorityCredential> {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);
		if ((await this.store.countBindings(customer.customerId, agentId, bindingId)) === 0)
			throw notFound('Payment address');
		const stored = await this.store.getStoredCredential(customer.customerId, agentId, { bindingId });
		if (!stored) throw credentialNotStored();
		return stored;
	}

	async grantAuthority(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		input: GrantInput,
		ctx: CallContext = {}
	): Promise<IssuedAuthority> {
		const customer = requireCustomer(customerIn);
		const agent = await this.owned(customer, agentId);
		if (agent.status !== 'active') throw conflict(`The agent is ${agent.status}`);

		if (input.grantType === 'delegation') this.requireDelegationsEnabled();
		const issuerDid = input.issuerDid ?? agent.actsForDid ?? undefined;
		if (!issuerDid) throw badRequest('issuerDid is required when the agent has no actsForDid');
		await this.requireOwnedDid(customer, issuerDid);
		await this.requireIssuerOnAgentEngine(issuerDid);

		const expiresAt = input.expiresAt ? new Date(input.expiresAt) : undefined;
		if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= this.now())) {
			throw badRequest('expiresAt must be a future ISO 8601 date');
		}
		if (expiresAt) this.assertWithinMaxLifetime(expiresAt, this.now());
		// A cheap early refusal, before any key is used. The store repeats the check under a row lock, which is
		// what makes it race-safe.
		if (input.grantType === 'acts-for' && (await this.hasLiveActsFor(customer.customerId, agentId))) {
			throw actsForExists();
		}
		const engine = await this.engineFor(customer);
		if (input.grantType === 'delegation') {
			const issued = await this.issueDelegation(customer, engine, agent, issuerDid, input, expiresAt);
			await this.record(customer, agentId, 'authority-granted', ctx, {
				grantId: issued.grant.id,
				grantType: 'delegation',
			});
			return issued;
		}

		requireCapabilities(engine, 'signWithDidKey', 'createTokenStatusList', 'setTokenStatus');

		// The claims first, so a bad request costs nothing: no key is used and no list index is taken.
		const agentDid = await resolveDidKeys(engine, agent.did);
		// The agent's own P-256 key when it has one, so it can present the mandate without a key Studio holds
		const ownP256 = input.grantType === 'mandate' ? await this.ownKey(customer, agentId, 'P-256') : undefined;
		const agentKey = ownP256 ?? agentDid.keys.find((key) => key.alg === 'ES256');
		const { vct, specific } = this.claimsFor(input, agentKey?.jwk);
		// Already validated by claimsFor. Kept so the settlement view needs no copy of the signed mandate.
		const mandate = input.grantType === 'mandate' ? validateOpenMandateRequest(input.mandate) : undefined;
		const policySummary = mandate?.ok ? (summariseMandate(mandate.mandate) ?? undefined) : undefined;
		const kept = this.claimsToKeep(input.grantType, specific, mandate?.ok ? mandate.mandate.type : undefined);
		// Which of the agent's own keys the mandate names, so that replacing the key lists it
		const claimsToKeep = ownP256 ? { ...kept, holderKey: ownP256.didKey } : kept;
		const holderKey = ownP256?.didKey ? { type: 'P-256', didKey: ownP256.didKey } : undefined;
		const issuer = await resolveDidKeys(engine, issuerDid);
		if (issuer.deactivated) throw conflict('The issuer DID is deactivated');
		const issuerKey = assertionKeys(issuer)[0];
		if (!issuerKey) throw upstreamFailure(`The issuer DID ${issuerDid} has no usable key`);

		const { list, index } = await this.takeStatusIndex(customer, engine, issuerDid);
		const issuedAt = Math.floor(this.now().getTime() / 1000);
		const claims: Record<string, unknown> = {
			iss: issuerDid,
			sub: agent.did,
			vct,
			...specific,
			iat: issuedAt,
			...(expiresAt ? { exp: Math.floor(expiresAt.getTime() / 1000) } : {}),
			status: { status_list: { idx: index, uri: list.uri } },
		};
		const compact = await issueSdJwtVc(didSigner(engine, customer, issuerDid, issuerKey), claims);
		const grant = await this.store.createGrant({
			agentId,
			customerId: customer.customerId,
			grantType: input.grantType,
			issuerDid,
			subjectDid: agent.did,
			format: 'sd-jwt-vc',
			vct,
			statusListId: list.registryId,
			statusIndex: index,
			statusUri: list.uri,
			expiresAt,
			policySummary,
			claims: claimsToKeep,
			holderKey,
			credential: { format: 'sd-jwt-vc', value: compact },
		});
		await this.record(customer, agentId, 'authority-granted', ctx, {
			grantId: grant.id,
			grantType: input.grantType,
		});
		return { grant: { ...grant, issuerDid }, credential: { format: 'sd-jwt-vc', value: compact } };
	}

	async revokeAuthority(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		grantId: string,
		ctx: CallContext = {}
	): Promise<AuthorityGrantWithStatus> {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);
		if ((await this.store.countGrants(customer.customerId, agentId, grantId)) === 0)
			throw notFound('Authority grant');
		const grant = await this.store.getGrant(customer.customerId, agentId, grantId);
		if (!grant) throw notFound('Authority grant');
		// Nothing to change, nothing written: the same rule as a credential revoked twice (U-58, U-86)
		if (grant.revokedAt) throw grantAlreadyRevoked();
		const revoked = await this.revokeLoaded(customer, grant);
		await this.record(customer, agentId, 'authority-revoked', ctx, { grantId, grantType: grant.grantType });
		return revoked;
	}

	/**
	 * Changes a grant's expiry without revoking it. Grants are signed credentials, so this issues a replacement
	 * with the new expiry and, in the same operation, revokes the old one on its status list; the grant keeps
	 * its id. Order: the replacement is signed first, then the old entry is revoked on the ledger, then Studio's
	 * record is switched over, so a failure at any step leaves the old credential as the only valid one (or, if the
	 * last step fails, neither valid: it fails closed, and re-granting fixes it).
	 *
	 * The switch is refused when the grant was revoked or changed by another request, on this instance or another, since
	 * it was read here. The replacement is then dropped: nobody has been given it and it is not stored, so there is no
	 * credential to revoke.
	 *
	 * Not possible for grants whose claims Studio did not keep (made before this was built; `acts-for` has none to
	 * keep) or for KYA-OS delegations made before they had a status list entry: 409. A delegation is refused with a
	 * 403 while delegations are switched off, because the change would issue a new one.
	 */
	async changeGrantExpiry(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		grantId: string,
		input: { expiresAt: unknown },
		ctx: CallContext = {}
	): Promise<IssuedAuthority & { replaced: { from: Date | null; to: Date } }> {
		const customer = requireCustomer(customerIn);
		const agent = await this.owned(customer, agentId);
		if ((await this.store.countGrants(customer.customerId, agentId, grantId)) === 0)
			throw notFound('Authority grant');
		const grant = await this.store.getGrant(customer.customerId, agentId, grantId);
		if (!grant) throw notFound('Authority grant');
		const now = this.now();
		if (grant.revokedAt) throw conflict('The grant is revoked');
		if (grant.expiresAt && grant.expiresAt <= now) throw conflict('The grant has expired');
		if (agent.status !== 'active') throw conflict(`The agent is ${agent.status}`);

		const expiresAt = typeof input.expiresAt === 'string' ? new Date(input.expiresAt) : undefined;
		if (!expiresAt || Number.isNaN(expiresAt.getTime())) throw badRequest('expiresAt must be an ISO 8601 date');
		if (expiresAt <= now) throw badRequest('expiresAt must be in the future');
		this.assertWithinMaxLifetime(expiresAt, now);

		if (grant.grantType === 'delegation') this.requireDelegationsEnabled();
		if (!grant.issuerDid || !grant.statusListUri || grant.statusIndex === null || grant.statusIndex === undefined) {
			throw conflict(
				'This grant has no status list entry, so its credential cannot be superseded. Revoke it and grant again.'
			);
		}
		let stored = (grant.claims ?? {}) as Record<string, unknown>;
		const needsClaims = grant.grantType !== 'acts-for';
		if (needsClaims && Object.keys(stored).length === 0) {
			throw conflict(
				'This grant was made before expiry changes were supported and its claims were not kept. Revoke it and grant again.'
			);
		}

		if (grant.grantType === 'mandate') stored = { ...stored, mandateId: this.mandateId(stored, grant) };
		let delegationSubject: { didKey: string; agentDid: string } | undefined;
		if (grant.grantType === 'delegation') {
			// The replacement names the key the delegation names. One the agent has since replaced is not extended
			const own = await this.ownKey(customer, agentId, 'Ed25519');
			if (typeof stored.subjectDid !== 'string' || stored.subjectDid !== own?.didKey) throw agentKeyReplaced();
			delegationSubject = { didKey: stored.subjectDid, agentDid: agent.did };
		}
		const previousExpiry = grant.expiresAt ?? null;
		const lock = `grant:${grantId}`;
		if (this.inFlight.has(lock)) throw conflict('A change to this grant is already in progress');
		this.inFlight.add(lock);
		try {
			const engine = await this.engineFor(customer);
			const replacement =
				grant.grantType === 'delegation'
					? await this.signDelegation(
							customer,
							engine,
							delegationSubject as { didKey: string; agentDid: string },
							grant.issuerDid,
							stored.scopes as string[],
							now,
							expiresAt
						)
					: await this.signReplacement(
							customer,
							engine,
							agent,
							grant.grantType,
							grant.issuerDid,
							stored,
							now,
							expiresAt
						);

			// The key may have been replaced while the replacement was signed: then the old credential is left as it is. The
			// store checks again when it writes, under the lock a key change takes
			if (
				delegationSubject &&
				(await this.ownKey(customer, agentId, 'Ed25519'))?.didKey !== delegationSubject.didKey
			)
				throw agentKeyReplaced();
			await this.revokeEntries(
				engine,
				customer,
				{ issuerDid: grant.issuerDid, uri: grant.statusListUri, format: statusFormatOf(grant) },
				[grant.statusIndex]
			);
			const replaced = await this.store.replaceGrantCredential(customer.customerId, agentId, grantId, {
				replaces: grant,
				issuerDid: grant.issuerDid,
				subjectDid: delegationSubject?.didKey ?? agent.did,
				expiresAt,
				...(grant.grantType === 'mandate'
					? { claims: { ...stored, holderKey: replacement.holderKey?.didKey ?? undefined } }
					: {}),
				...replacement,
			});
			if (!replaced) {
				const now = await this.store.getGrant(customer.customerId, agentId, grantId);
				if (!now) throw notFound('Authority grant');
				throw conflict(
					now.revokedAt ? 'The grant is revoked' : 'The grant was changed by another request. Try again'
				);
			}
			await this.record(customer, agentId, 'authority-expiry-changed', ctx, {
				grantId,
				grantType: grant.grantType,
				from: previousExpiry?.toISOString() ?? null,
				to: expiresAt.toISOString(),
			});
			return {
				grant: replaced,
				credential: replacement.credential,
				replaced: { from: previousExpiry, to: expiresAt },
				...(grant.grantType === 'delegation' ? { label: 'untested' as const } : {}),
			};
		} finally {
			this.inFlight.delete(lock);
		}
	}

	// --- Keys ---------------------------------------------------------------------------------------------

	/** The agent's keys, from its DID document and its key events. Public material only. */
	async listKeys(customerIn: CustomerEntity | undefined, agentId: string): Promise<AgentKeyView[]> {
		const customer = requireCustomer(customerIn);
		const agent = await this.owned(customer, agentId);
		const engine = await this.engineFor(customer);
		const resolved = await resolveDidKeys(engine, agent.did);
		return viewKeys(
			resolved.document,
			resolved.deactivated,
			await this.keyHistory(customer, agentId),
			agent.createdAt
		);
	}

	/**
	 * Rotates one key: a new key of the same type is made by the engine, the DID document on the ledger is updated
	 * (the old key signs the update, through the engine's payer lock and write queue), and the old key is left in the
	 * document but out of `authentication` and `assertionMethod`, so it is `rotated` and still verifies earlier
	 * credentials. Existing mandates stay bound to the key they were issued for: grant them again to bind a new key.
	 *
	 * The engine then signs the agent's status lists with its current keys. If that is left unfinished the rotation stands
	 * and is recorded, the caller gets `StatusListsNotSignedError`, and the same request again finishes the lists: the key is
	 * `rotated` by then, so nothing is rotated twice. The same goes for a rotation that reached the ledger after its request
	 * had failed, for example because the wait for it timed out: the same request again records and finishes it.
	 */
	async rotateKey(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		input: { keyId: unknown; confirm: unknown },
		ctx: CallContext = {}
	) {
		const customer = requireCustomer(customerIn);
		if (input.confirm !== true) throw badRequest('confirm must be true to rotate a key');
		if (typeof input.keyId !== 'string' || input.keyId.length === 0 || input.keyId.length > 512) {
			throw badRequest('keyId is required');
		}
		const agent = await this.owned(customer, agentId);
		return this.withAgentLock(agentId, async () => {
			const engine = await this.engineFor(customer);
			const resolved = await resolveDidKeys(engine, agent.did, true);
			if (resolved.deactivated) throw conflict('The agent DID is deactivated');
			const wanted = input.keyId as string;
			const keyId = wanted.startsWith('#')
				? `${agent.did}${wanted}`
				: wanted.includes('#')
					? wanted
					: `${agent.did}#${wanted}`;
			const history = await this.keyHistory(customer, agentId);
			const keys = viewKeys(resolved.document, false, history, agent.createdAt);
			const key = keys.find((candidate) => candidate.keyId === keyId);
			if (!key) throw notFound('Key');
			const recordRotation = async (newKeyId: string, unfinished: unknown) => {
				const detail = { oldKeyId: keyId, newKeyId };
				await this.record(customer, agentId, 'key-rotated', ctx, {
					...detail,
					keyType: key.type,
					...(unfinished ? { statusListsUnfinished: true } : {}),
				});
				await this.audit(customer, ctx, 'agent.key.rotated', { agentId, ...detail });
			};
			const replaced = keys.some((other) => other.type === key.type && other.status === 'active');
			if (key.status === 'rotated' && replaced) {
				const earlier = await this.finishKeyChange(
					engine,
					customer,
					agent.did,
					key.type,
					history,
					key,
					agent.createdAt
				);
				if (earlier?.unrecorded) await recordRotation(earlier.made.keyId, earlier.unfinished);
				if (earlier?.unfinished) throw earlier.unfinished;
				// Asked to send the request again, so it gets its answer, whoever signed the lists in the meantime
				if (earlier?.answer) {
					return { oldKeyId: keyId, newKeyId: earlier.made.keyId, didUpdate: { txHash: null } };
				}
			}
			if (key.status !== 'active') throw conflict(`The key is ${key.status}, only an active key can be rotated`);

			const created = await engine.createKey(
				key.type === 'P-256' ? 'Secp256r1' : 'Ed25519',
				customer,
				`agent-${agent.name}-${key.type === 'P-256' ? 'p256' : 'ed25519'}-rotated`
			);
			const { fragment, txHash, unfinished } = await this.writeNewKey(
				engine,
				customer,
				agent.did,
				created.kid,
				(current) => {
					// Checked again in the document that is replaced: the key may have been rotated since the check above
					if (!inForce(current).some((candidate) => candidate.kid === keyId)) throw keysChanged();
					const fragment = nextKeyFragment(current);
					const added = { fragment, type: key.type, publicKeyHex: created.publicKeyHex };
					return { fragment, document: documentWithNewKey(current, added, keyId) };
				}
			);
			const newKeyId = `${agent.did}#${fragment}`;
			await recordRotation(newKeyId, unfinished);
			if (unfinished) throw unfinished;
			return { oldKeyId: keyId, newKeyId, didUpdate: { txHash } };
		});
	}

	/**
	 * Adds an Ed25519 key to an agent that has only a P-256 key, with the same ledger rules as a rotation. 409 when
	 * an active Ed25519 key already exists. (The reverse, adding P-256, is not offered.)
	 */
	async addKey(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		input: { type: unknown },
		ctx: CallContext = {}
	): Promise<AgentKeyView> {
		const customer = requireCustomer(customerIn);
		if (input.type !== 'Ed25519') throw badRequest('type must be Ed25519');
		const agent = await this.owned(customer, agentId);
		return this.withAgentLock(agentId, async () => {
			const engine = await this.engineFor(customer);
			const resolved = await resolveDidKeys(engine, agent.did, true);
			if (resolved.deactivated) throw conflict('The agent DID is deactivated');
			const history = await this.keyHistory(customer, agentId);
			const existing = viewKeys(resolved.document, false, history, agent.createdAt);
			const present = existing.find((key) => key.type === 'Ed25519' && key.status === 'active');
			const recordAddition = async (keyId: string, unfinished: unknown) => {
				await this.record(customer, agentId, 'key-added', ctx, {
					keyId,
					keyType: 'Ed25519',
					...(unfinished ? { statusListsUnfinished: true } : {}),
				});
				await this.audit(customer, ctx, 'agent.key.added', { agentId, keyId, keyType: 'Ed25519' });
			};
			if (present) {
				// As for a rotation: the same request again finishes what an earlier one left
				const earlier = await this.finishKeyChange(
					engine,
					customer,
					agent.did,
					'Ed25519',
					history,
					undefined,
					agent.createdAt
				);
				if (earlier?.unrecorded) await recordAddition(earlier.made.keyId, earlier.unfinished);
				if (earlier?.unfinished) throw earlier.unfinished;
				if (earlier?.unrecorded) return { ...earlier.made, createdAt: this.now() };
				if (earlier?.answer) return earlier.made;
				throw conflict('The agent already has an Ed25519 key');
			}
			const created = await engine.createKey('Ed25519', customer, `agent-${agent.name}-ed25519-added`);
			const { fragment, document, unfinished } = await this.writeNewKey(
				engine,
				customer,
				agent.did,
				created.kid,
				(current) => {
					if (inForce(current).some((candidate) => candidate.alg === 'EdDSA')) throw keysChanged();
					const fragment = nextKeyFragment(current);
					const added = { fragment, type: 'Ed25519' as const, publicKeyHex: created.publicKeyHex };
					return { fragment, document: documentWithNewKey(current, added) };
				}
			);
			const keyId = `${agent.did}#${fragment}`;
			const addedAt = this.now();
			await recordAddition(keyId, unfinished);
			if (unfinished) throw unfinished;
			const added = viewKeys(
				document,
				false,
				{ ...history, createdAt: new Map([[keyId, addedAt]]) },
				agent.createdAt
			).find((key) => key.keyId === keyId);
			if (!added) throw upstreamFailure('The new key is not in the updated DID document');
			return added;
		});
	}

	// --- Keys the agent holds itself -------------------------------------------------------------------------

	/**
	 * A single-use challenge for the agent to sign with a key it holds, to register (`register`) or replace (`replace`) its
	 * key of that type. The answer gives the exact claims to sign; the proof is a compact JWS with `typ`
	 * `studio-agent-key-proof+jwt` and the public key in its header. Valid for 5 minutes.
	 */
	async ownKeyChallenge(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		input: { type?: unknown; purpose?: unknown }
	) {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);
		if (!OWN_KEY_TYPES.includes(input.type as OwnKeyType)) throw badRequest('type must be Ed25519 or P-256');
		if (!OWN_KEY_PURPOSES.includes(input.purpose as OwnKeyPurpose))
			throw badRequest('purpose must be register or replace');
		const now = this.now();
		const challenge = await this.store.ownKeys.createChallenge(customer.customerId, agentId, {
			keyType: input.type as OwnKeyType,
			purpose: input.purpose as OwnKeyPurpose,
			expiresAt: new Date(now.getTime() + CHALLENGE_LIFETIME_MS),
			now,
		});
		const claims: KeyProofClaims = {
			aud: this.studioAddress(),
			acct: customer.customerId,
			sub: agentId,
			purpose: challenge.purpose,
			nonce: challenge.id,
			iat: Math.floor(now.getTime() / 1000),
		};
		return {
			type: challenge.keyType,
			typ: KEY_PROOF_TYPE,
			alg: challenge.keyType === 'Ed25519' ? 'EdDSA' : 'ES256',
			claims,
			expiresAt: challenge.expiresAt,
		};
	}

	/**
	 * Registers the public key in a proof made for a challenge from `ownKeyChallenge`. Studio never receives the private
	 * key. Replacing a key does not move what names the old one: KYA-OS delegations name it as their subject, so the owner
	 * revokes them and grants again; mandates bound to it are revoked and granted again, or have their expiry changed.
	 */
	async registerOwnKey(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		input: { proof?: unknown },
		ctx: CallContext = {}
	): Promise<OwnKeyView & { replaced?: ReplacedOwnKey }> {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);
		const proved = verifyKeyProof(input.proof);
		const { claims } = proved;
		const now = this.now();
		if (claims.aud !== this.studioAddress()) throw keyProofRefused('it was made for another service');
		if (claims.acct !== customer.customerId || claims.sub !== agentId)
			throw keyProofRefused('it was made for another account or agent');
		if (Math.abs(claims.iat - now.getTime() / 1000) > CHALLENGE_LIFETIME_MS / 1000)
			throw keyProofRefused('`iat` is not the time of the challenge');
		const challenge = await this.store.ownKeys.useChallenge(customer.customerId, agentId, claims.nonce, now);
		if (!challenge) throw keyProofRefused('its challenge is unknown, used or expired. Ask for a new one');
		if (challenge.keyType !== proved.type || challenge.purpose !== claims.purpose)
			throw keyProofRefused('it does not match its challenge');
		const { key, replaced } = await this.store.ownKeys.addKey(
			{
				customerId: customer.customerId,
				agentId,
				type: proved.type,
				jwk: proved.jwk,
				thumbprint: proved.thumbprint,
				didKey: proved.didKey,
				provedAt: now,
			},
			claims.purpose
		);
		const detail = { keyId: key.didKey ?? key.id, keyType: key.type, heldBy: 'agent' };
		await this.record(customer, agentId, 'key-added', ctx, detail);
		await this.audit(customer, ctx, 'agent.own-key.registered', { agentId, ...detail, purpose: claims.purpose });
		return { ...ownKeyView(key), ...(replaced ? { replaced } : {}) };
	}

	/**
	 * The keys the agent holds itself and has proved: those in use, at most one of each type, or with
	 * `includeReplaced` every key it has registered, oldest first, a replaced one with its `replacedAt`.
	 */
	async listOwnKeys(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		options: { includeReplaced?: boolean } = {}
	): Promise<OwnKeyView[]> {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);
		const keys = options.includeReplaced
			? await this.store.ownKeys.allKeys(customer.customerId, agentId)
			: await this.store.ownKeys.currentKeys(customer.customerId, agentId);
		return keys.map(ownKeyView);
	}

	/** The agent's own key of a type, if it has one. */
	private async ownKey(customer: CustomerEntity, agentId: string, type: OwnKeyType) {
		return (await this.store.ownKeys.currentKeys(customer.customerId, agentId)).find((key) => key.type === type);
	}

	// --- Activity -----------------------------------------------------------------------------------------

	/** The agent's events, newest first. Customer-scoped; never staff audit data. */
	async listActivity(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		page: { limit: number; offset: number }
	): Promise<{ total: number; events: AgentEventRecord[] }> {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);
		const { items, total } = await this.store.listEvents(customer.customerId, agentId, page);
		return { total, events: items };
	}

	// --- Payment addresses (Proposed, x402) ---------------------------------------------------------------

	/** The agent's bindings, newest first. `suspended` while the agent is suspended. No credential is returned. */
	async listPaymentAddresses(customerIn: CustomerEntity | undefined, agentId: string) {
		const customer = requireCustomer(customerIn);
		const agent = await this.owned(customer, agentId);
		const bindings = await this.store.listBindings(customer.customerId, agentId);
		const stored = new Set((await this.store.listStoredCredentialOwners(customer.customerId, agentId)).bindingIds);
		return bindings.map((binding) => ({
			id: binding.id,
			account: binding.account,
			status: binding.revokedAt ? 'revoked' : agent.status === 'suspended' ? 'suspended' : 'active',
			createdAt: binding.createdAt,
			revokedAt: binding.revokedAt ?? null,
			hasCredential: stored.has(binding.id),
		}));
	}

	/**
	 * Binds a payment address (CAIP-10) to the agent with a `PaymentAddressBinding` SD-JWT VC signed by the agent's
	 * own key, with a Token Status List entry so it can be revoked. cheqd's own vocabulary, not an x402 standard.
	 * The binding is the agent's assertion: it does not prove control of the wallet. Returned here, and kept sealed
	 * so the owner can download it again.
	 */
	async bindPaymentAddress(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		input: { account: unknown }
	): Promise<IssuedPaymentAddressBinding> {
		const customer = requireCustomer(customerIn);
		const agent = await this.owned(customer, agentId);
		if (agent.status !== 'active') throw conflict(`The agent is ${agent.status}`);
		const parsed = parseCaip10(input.account);
		if (!parsed.ok) throw badRequest(parsed.error);
		const { account } = parsed.value;

		const engine = await this.engineFor(customer);
		requireCapabilities(engine, 'signWithDidKey', 'createTokenStatusList', 'setTokenStatus');

		// Everything that can be refused cheaply comes before a key is used or a list index is taken.
		const live = await this.store.listLiveBindings(customer.customerId, agentId);
		if (live.some((binding) => binding.account === account)) {
			throw conflict('This payment address is already bound to the agent');
		}
		if (live.length >= MAX_PAYMENT_ADDRESSES) {
			throw conflict(`An agent can have at most ${MAX_PAYMENT_ADDRESSES} payment addresses`);
		}
		const resolved = await resolveDidKeys(engine, agent.did);
		if (resolved.deactivated) throw conflict('The agent DID is deactivated');
		const key = resolved.keys.find((candidate) => candidate.alg === 'ES256') ?? assertionKeys(resolved)[0];
		if (!key) throw upstreamFailure('The agent DID has no usable signing key');

		const { list, index } = await this.takeStatusIndex(customer, engine, agent.did, 'agent-payment-binding');
		const claims = {
			iss: agent.did,
			sub: agent.did,
			vct: VCT.paymentAddressBinding,
			account,
			iat: Math.floor(this.now().getTime() / 1000),
			status: { status_list: { idx: index, uri: list.uri } },
		};
		const compact = await issueSdJwtVc(didSigner(engine, customer, agent.did, key), claims);
		const binding = await this.store.createBinding({
			agentId,
			customerId: customer.customerId,
			account,
			issuerDid: agent.did,
			subjectDid: agent.did,
			statusListId: list.registryId,
			statusIndex: index,
			statusUri: list.uri,
			credential: { format: 'sd-jwt-vc', value: compact },
		});
		return { binding, credential: { format: 'sd-jwt-vc', value: compact } };
	}

	async revokePaymentAddress(
		customerIn: CustomerEntity | undefined,
		agentId: string,
		bindingId: string
	): Promise<PaymentAddressBindingWithStatus> {
		const customer = requireCustomer(customerIn);
		await this.owned(customer, agentId);
		if ((await this.store.countBindings(customer.customerId, agentId, bindingId)) === 0)
			throw notFound('Payment address binding');
		const binding = await this.store.getBinding(customer.customerId, agentId, bindingId);
		if (!binding) throw notFound('Payment address binding');
		// Nothing to change, nothing written: as for a grant or a credential revoked twice (U-58, U-86)
		if (binding.revokedAt) throw bindingAlreadyRevoked();
		return this.revokeBindingLoaded(customer, binding);
	}

	// --- Settlement (Proposed, x402, read-only) -----------------------------------------------------------

	/**
	 * The agent's open AP2 payment mandate as an x402 payment policy. Derived, not stored: the policy summary kept
	 * with the mandate grant when it was issued, and the live payment address bindings. 404 when there is no open
	 * mandate (none granted, revoked, expired, or granted before summaries were kept).
	 */
	async settlement(customerIn: CustomerEntity | undefined, agentId: string): Promise<SettlementView> {
		const customer = requireCustomer(customerIn);
		const agent = await this.owned(customer, agentId);
		const now = this.now();
		const open = (await this.store.listLiveGrants(customer.customerId, agentId))
			.filter(
				(grant) =>
					grant.grantType === 'mandate' && grant.policySummary && (!grant.expiresAt || grant.expiresAt > now)
			)
			.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
		if (!open?.policySummary) throw notFound('Open mandate');
		// A suspended agent's addresses are not usable, so none are offered as pays-from.
		const bindings =
			agent.status === 'active' ? await this.store.listLiveBindings(customer.customerId, agentId) : [];
		return buildSettlementView({
			agentId,
			agentStatus: agent.status,
			grant: open,
			summary: open.policySummary,
			bindings,
		});
	}

	// --- Internals ----------------------------------------------------------------------------------------

	/** Best effort: the change it describes has already happened, so a failed event write must not undo or hide it. */
	private async record(
		customer: CustomerEntity,
		agentId: string,
		type: AgentEventType,
		ctx: CallContext,
		detail: Record<string, unknown>
	): Promise<void> {
		try {
			await this.store.addEvent({
				agentId,
				customerId: customer.customerId,
				type,
				actor: ctx.actor ?? 'owner',
				detail: sanitiseEventDetail(type, detail),
			});
		} catch (error) {
			console.error(
				`Could not record the ${type} event: ${error instanceof Error ? error.message : 'unknown error'}`
			);
		}
	}

	/** The append-only audit log, for key changes. Best effort for the same reason as `record`. */
	private async audit(
		customer: CustomerEntity,
		ctx: CallContext,
		action: string,
		metadata: Record<string, unknown>
	): Promise<void> {
		try {
			await this.store.recordAudit({
				customerId: customer.customerId,
				actor: ctx.userId ? `${ctx.actor ?? 'owner'}:${ctx.userId}` : (ctx.actor ?? 'owner'),
				action,
				reason: 'Customer request through the agent API',
				metadata,
			});
		} catch (error) {
			console.error(
				`Could not write the audit entry ${action}: ${error instanceof Error ? error.message : 'unknown error'}`
			);
		}
	}

	/**
	 * Whether a failed ledger write certainly changed nothing, so that the keys made for it can go. Only what the error
	 * itself proves counts: the ledger not showing the change proves nothing, because the node that answers can be behind
	 * and the transaction can land later. A key kept for nothing is harmless; a deleted key that is in use is lost.
	 */
	private nothingWritten(error: unknown): boolean {
		if (error instanceof LedgerUnavailableError) return !error.idempotencyKey;
		return payerNotOnChain(error) || (error as { nothingWritten?: unknown } | null)?.nothingWritten === true;
	}

	/**
	 * Best effort: removes keys made for a write that failed, so they are not left behind. Never throws, so it can
	 * not hide the error that caused it. An engine without `deleteUnusedKey` leaves them (logged).
	 */
	private async discardKeys(engine: IdentityEngine, customer: CustomerEntity, kids: string[]): Promise<void> {
		for (const kid of kids) {
			try {
				if (!engine.deleteUnusedKey) {
					console.error(
						`Could not remove the unused key ${kid}: the ${engine.name} engine cannot delete keys`
					);
					continue;
				}
				await engine.deleteUnusedKey(kid, customer);
			} catch (error) {
				console.error(
					`Could not remove the unused key ${kid}: ${error instanceof Error ? error.message : 'unknown error'}`
				);
			}
		}
	}

	/**
	 * Finishes a key change that an earlier request left, and finds the key it made: an active key of `type` that the
	 * customer holds. Refuses when the DID has such a key but Studio does not hold it, because whoever controls the DID can
	 * add one without Studio, and then no key change by Studio made it. Undefined when the engine has nothing to finish.
	 */
	private async finishKeyChange(
		engine: IdentityEngine,
		customer: CustomerEntity,
		did: string,
		type: AgentKeyType,
		history: KeyHistory & { unfinished: Map<string, string> },
		subject: { keyId: string } | undefined,
		registeredAt: Date
	): Promise<
		| (Pick<EngineDidUpdateRemainder, 'unfinished'> & { made: AgentKeyView; unrecorded: boolean; answer: boolean })
		| undefined
	> {
		const found = await engine.finishDidUpdate?.(did, customer);
		if (!found) return undefined;
		// Read again by the engine, under the lock that key changes take, so later than what the caller decided on
		const keys = viewKeys(found.document, false, history, registeredAt);
		const active = keys.filter((key) => key.status === 'active');
		const retired = subject && keys.find((key) => key.keyId === subject.keyId);
		if (retired && active.some((key) => key.publicKeyMultibase === retired.publicKeyMultibase)) throw keysChanged();
		const current = active.filter((key) => key.type === type);
		if (current.length === 0) throw keysChanged();
		const held = keys.filter((key) => key.type === type && found.heldKeys.includes(key.keyId));
		const promised = subject
			? held.find((key) => key.keyId === history.unfinished.get(subject.keyId))
			: held.find((key) => key.status === 'active' && history.unfinished.has(key.keyId));
		const recovered = current.find((key) => found.recoveredKeys.includes(key.keyId));
		const made = promised ?? recovered ?? current.find((key) => held.includes(key));
		if (!made) throw keyNotHeld(current[0].keyId, type);
		return {
			made,
			unrecorded: made === recovered,
			answer: !!promised || !!recovered || found.signedLists > 0,
			unfinished: found.unfinished,
		};
	}

	/**
	 * Puts a new key in a DID document on the ledger. `change` adds it to the document as it is when it is written. A write
	 * that fails throws, after the key is removed if it is certainly unused. `unfinished` is set when the write landed but the DID's status lists do not all follow it yet.
	 */
	private async writeNewKey(
		engine: IdentityEngine,
		customer: CustomerEntity,
		did: string,
		kid: string,
		change: (current: EngineDidDocument) => { fragment: string; document: EngineDidDocument }
	): Promise<{
		fragment: string;
		document: EngineDidDocument;
		txHash: string | null;
		unfinished?: StatusListsNotSignedError;
	}> {
		let changed: ReturnType<typeof change> | undefined;
		const written = () => {
			if (!changed) throw upstreamFailure(`The DID document of ${did} was not changed`);
			return changed;
		};
		try {
			const identifier = await engine.changeDid(did, (current) => (changed = change(current)).document, customer);
			return { ...written(), txHash: typeof identifier?.txHash === 'string' ? identifier.txHash : null };
		} catch (error) {
			if (error instanceof StatusListsNotSignedError) {
				return { ...written(), txHash: error.txHash ?? null, unfinished: error };
			}
			// With no `changed` it never got as far as a document with the key in it
			if (!changed || this.nothingWritten(error)) await this.discardKeys(engine, customer, [kid]);
			throw error;
		}
	}

	/**
	 * Runs status changes one after another across instances, so that one which has been answered is not undone by one that
	 * started earlier. One queue per customer and network, not per agent: the ledger writes of a customer's agents wait for
	 * each other anyway, and this way a customer holds at most one lock connection per network for it.
	 */
	private async oneStatusChangeAtATime<T>(customer: CustomerEntity, did: string, work: () => Promise<T>): Promise<T> {
		let started = false;
		try {
			const { customerId } = customer;
			const network = did.split(':')[2];
			const run = () => {
				started = true;
				return work();
			};
			return await this.withLock(`agent-status:${customerId}:${network}`, run, {
				customerId,
				network,
				aroundWrites: true,
			});
		} catch (error) {
			if (started || !(error instanceof LedgerUnavailableError)) throw error;
			throw new LedgerUnavailableError(
				'Another change of agent status is still being written to the ledger. Nothing was changed; try again shortly',
				error.retryAfterSeconds
			);
		}
	}

	/** One key change at a time per agent in this process: the second gets a 409 instead of racing the first. */
	private async withAgentLock<T>(agentId: string, work: () => Promise<T>): Promise<T> {
		const lock = `agent:${agentId}`;
		if (this.inFlight.has(lock)) throw conflict('A key change is already in progress for this agent');
		this.inFlight.add(lock);
		try {
			return await work();
		} finally {
			this.inFlight.delete(lock);
		}
	}

	/** `unfinished`: the new key of each change that was answered with a request to send it again, by the key it was for. */
	private async keyHistory(
		customer: CustomerEntity,
		agentId: string
	): Promise<KeyHistory & { unfinished: Map<string, string> }> {
		const { items } = await this.store.listEvents(customer.customerId, agentId, {
			limit: 500,
			offset: 0,
			types: ['key-added', 'key-rotated'],
		});
		const history = {
			createdAt: new Map<string, Date>(),
			rotatedAt: new Map<string, Date>(),
			unfinished: new Map<string, string>(),
		};
		// Newest first: keep the earliest creation and the latest rotation of each key.
		for (const event of items) {
			const detail = event.detail as {
				keyId?: string;
				oldKeyId?: string;
				newKeyId?: string;
				statusListsUnfinished?: boolean;
			};
			const [subject, made] = [detail.keyId ?? detail.oldKeyId, detail.keyId ?? detail.newKeyId];
			if (detail.statusListsUnfinished && subject && made) history.unfinished.set(subject, made);
			if (event.type === 'key-added' && detail.keyId) history.createdAt.set(detail.keyId, event.createdAt);
			if (event.type === 'key-rotated') {
				if (detail.newKeyId) history.createdAt.set(detail.newKeyId, event.createdAt);
				if (detail.oldKeyId && !history.rotatedAt.has(detail.oldKeyId)) {
					history.rotatedAt.set(detail.oldKeyId, event.createdAt);
				}
			}
		}
		return history;
	}

	private assertWithinMaxLifetime(expiresAt: Date, now: Date): void {
		const maxDays = this.maxGrantLifetimeDays();
		if (expiresAt.getTime() > now.getTime() + maxDays * DAY_MS) {
			throw badRequest(`expiresAt is later than the platform maximum (${maxDays} days from now)`);
		}
	}

	/** An acts-for grant that is active or suspended: not revoked and not expired. */
	/** The organisation and live acts-for credential a card can show (U-101), or a 409 saying what is missing. */
	private async actsForForCard(
		customerId: string,
		agent: { agentId: string; actsForDid?: string | null }
	): Promise<AgentCardActsFor> {
		const now = this.now();
		const grant = (await this.store.listLiveGrants(customerId, agent.agentId)).find(
			(candidate) => candidate.grantType === 'acts-for' && (!candidate.expiresAt || candidate.expiresAt > now)
		);
		const did = grant?.issuerDid ?? agent.actsForDid;
		if (!grant || !did) throw actsForMissing();
		const stored = await this.store.getStoredCredential(customerId, agent.agentId, { grantId: grant.id });
		const value = stored?.credential.value;
		if (typeof value !== 'string') throw credentialNotStored();
		return { did, credential: value, statusList: grant.statusListUri };
	}

	private async hasLiveActsFor(customerId: string, agentId: string): Promise<boolean> {
		const now = this.now();
		const live = await this.store.listLiveGrants(customerId, agentId);
		return live.some((grant) => grant.grantType === 'acts-for' && (!grant.expiresAt || grant.expiresAt > now));
	}

	private grantStatus(
		grant: { revokedAt?: Date | null; expiresAt?: Date | null },
		agent: AgentRecord,
		now: Date
	): 'active' | 'revoked' | 'expired' | 'suspended' {
		if (grant.revokedAt) return 'revoked';
		if (grant.expiresAt && grant.expiresAt <= now) return 'expired';
		// Studio only: a suspended agent's grants are shown as suspended (the credentials themselves are unchanged).
		return agent.status === 'suspended' ? 'suspended' : 'active';
	}

	/** Counts of the agent's active (not revoked, not expired, agent not suspended) grants, and the DID it acts for. */
	private authoritySummary(agent: AgentRecord, grants: AuthorityGrantWithStatus[], now: Date): AuthoritySummary {
		// Same rule as the grant list: only `active` grants count, so a suspended agent's grants do not.
		const active = grants.filter((grant) => this.grantStatus(grant, agent, now) === 'active');
		const count = (type: string) => active.filter((grant) => grant.grantType === type).length;
		// Newest first: the first acts-for grant is the latest. Its issuer is the DID the agent acts for.
		const actsFor = active.find((grant) => grant.grantType === 'acts-for');
		return {
			actsFor: actsFor ? (actsFor.issuerDid ?? agent.actsForDid ?? null) : null,
			grantCounts: {
				actsFor: count('acts-for'),
				mandate: count('mandate'),
				delegation: count('delegation'),
				toolScope: count('tool-scope'),
			},
		};
	}

	/** The grant-specific claims worth keeping for a reissue: policy only, never `cnf`. */
	private claimsToKeep(
		grantType: GrantType,
		specific: Record<string, unknown>,
		mandateType: string | undefined
	): Record<string, unknown> | undefined {
		if (grantType === 'tool-scope') return { tools: specific.tools };
		if (grantType === 'mandate') return { constraints: specific.constraints, mandateType };
		return undefined;
	}

	/**
	 * What a verifier counts a mandate's payments under, kept when the mandate is replaced so that its budget does not
	 * start again: the status list entry of the first credential, which names that credential and no other.
	 */
	private mandateId(stored: Record<string, unknown>, grant: AuthorityGrantWithStatus): string {
		return typeof stored.mandateId === 'string' ? stored.mandateId : `${grant.statusListUri}#${grant.statusIndex}`;
	}

	/** The vct and claims for a replacement credential, from what was kept; a mandate is rebound to the agent's current P-256 key. */
	private async claimsForReissue(
		engine: IdentityEngine,
		agent: AgentRecord,
		grantType: string,
		stored: Record<string, unknown>
	): Promise<{ vct: string; specific: Record<string, unknown>; holderKey?: { type: string; didKey: string } }> {
		switch (grantType) {
			case 'acts-for':
				return { vct: VCT.actsFor, specific: {} };
			case 'tool-scope':
				return { vct: VCT.toolScope, specific: { tools: stored.tools } };
			case 'mandate': {
				// Bound to the agent's current P-256 key: its own, if it has one
				const own = await this.ownKey(
					{ customerId: agent.customerId } as CustomerEntity,
					agent.agentId,
					'P-256'
				);
				const resolved = own ? undefined : await resolveDidKeys(engine, agent.did);
				const key = own ?? resolved?.keys.find((candidate) => candidate.alg === 'ES256');
				if (!key) throw upstreamFailure('The agent DID has no P-256 key to bind the mandate to');
				return {
					vct: stored.mandateType === 'checkout' ? VCT.checkoutOpenMandate : VCT.paymentOpenMandate,
					specific: {
						constraints: stored.constraints,
						cnf: { jwk: key.jwk },
						mandate_id: stored.mandateId,
					},
					...(own?.didKey ? { holderKey: { type: 'P-256', didKey: own.didKey } } : {}),
				};
			}
			default:
				throw conflict(`A ${grantType} grant cannot have its expiry changed`);
		}
	}

	/** Ownership by count, then a customer-scoped read. 404 for anything that is not this customer's agent. */
	private async owned(customer: CustomerEntity, agentId: string): Promise<AgentRecord> {
		if ((await this.store.countAgents(customer.customerId, agentId)) === 0) throw notFound();
		const agent = await this.store.getAgent(customer.customerId, agentId);
		if (!agent) throw notFound();
		return agent;
	}

	/** The customer's own DID, and not one made for an agent (current or deleted): an agent acts for a principal. */
	private async requireActsForDid(customer: CustomerEntity, did: string): Promise<void> {
		await this.requireOwnedDid(customer, did);
		if (await this.store.isAgentDid(customer.customerId, did)) throw actsForIsAgent(did);
	}

	/** Agent credentials are signed on Credo; an identifier recorded on Veramo, or before engines were recorded, cannot sign. */
	private async requireIssuerOnAgentEngine(did: string): Promise<void> {
		if (!this.issuerEngine) return;
		const recorded = await this.issuerEngine(did);
		if (recorded === 'veramo' || recorded === null) throw issuerNotOnAgentEngine(did);
	}

	private async requireOwnedDid(customer: CustomerEntity, did: string): Promise<void> {
		if ((await this.store.countOwnedDids(customer.customerId, did)) === 0) {
			throw notFound(`DID ${did} in your account`);
		}
	}

	/** The claims that depend on the grant type. `iss`, `sub`, `iat`, `exp` and `status` are added by the caller. */
	private claimsFor(
		input: GrantInput,
		agentKeyJwk: Record<string, unknown> | undefined
	): { vct: string; specific: Record<string, unknown> } {
		switch (input.grantType) {
			case 'acts-for':
				return { vct: VCT.actsFor, specific: {} };
			case 'tool-scope': {
				const tools = input.tools;
				if (
					!Array.isArray(tools) ||
					tools.length === 0 ||
					tools.length > 50 ||
					tools.some((t) => typeof t !== 'string' || t.length === 0 || t.length > 128)
				) {
					throw badRequest('tools must be a list of 1 to 50 tool names (1 to 128 characters each)');
				}
				return { vct: VCT.toolScope, specific: { tools } };
			}
			case 'mandate': {
				const validation = validateOpenMandateRequest(input.mandate);
				if (!validation.ok) throw badRequest(validation.error);
				// Single hop: the key binding is always the agent's own signing key, never a caller-supplied one.
				if (!agentKeyJwk) throw upstreamFailure('The agent DID has no P-256 key to bind the mandate to');
				return {
					vct: validation.mandate.type === 'payment' ? VCT.paymentOpenMandate : VCT.checkoutOpenMandate,
					specific: { constraints: validation.mandate.constraints, cnf: { jwk: agentKeyJwk } },
				};
			}
			default:
				throw badRequest(`Unsupported grantType ${String(input.grantType)}`);
		}
	}

	/** Next free index of an open status list of the issuer; opens a new list when there is none or it is full. */
	private async takeStatusIndex(
		customer: CustomerEntity,
		engine: IdentityEngine,
		issuerDid: string,
		listNamePrefix = 'agent-authority',
		format: AgentStatusListFormat = 'TokenStatusList'
	): Promise<{ list: AgentStatusListRecord; index: number }> {
		for (let attempt = 0; attempt < 2; attempt++) {
			let list = await this.store.findOpenStatusList(customer.customerId, issuerDid, format);
			if (!list) {
				const name = `${listNamePrefix}-${this.newId().slice(0, 8)}`;
				const created =
					format === 'TokenStatusList'
						? await engineMethod(engine, 'createTokenStatusList')(
								issuerDid,
								{ name, bits: 2, size: this.statusListSize },
								customer
							)
						: await engineMethod(engine, 'createBitstringRevocationList')(
								issuerDid,
								// A W3C list has a minimum size, whatever the Token Status Lists use
								{ name, size: Math.max(this.statusListSize, DEFAULT_STATUS_LIST_SIZE) },
								customer
							);
				list = await this.store.createStatusList({
					format,
					customerId: customer.customerId,
					issuerDid,
					uri: created.uri,
					name: created.name,
					size: created.size,
				});
			}
			// A list that was already there may have been signed by a key the issuer has since replaced
			else if (format === 'SignedBitstringStatusList')
				await engineMethod(engine, 'refreshBitstringList')(issuerDid, list.uri, customer);
			const index = await this.store.reserveStatusIndex(customer.customerId, list.registryId);
			if (index !== null) return { list, index };
		}
		throw conflict('No status list index is available; try again');
	}

	/** Revokes entries of one status list in a single ledger write, whichever kind of list it is. */
	private async revokeEntries(
		engine: IdentityEngine,
		customer: CustomerEntity,
		list: StatusListRef,
		indexes: number[]
	): Promise<void> {
		if (list.format === 'SignedBitstringStatusList') {
			await engineMethod(engine, 'revokeOnBitstringList')(list.issuerDid, list.uri, indexes, customer);
			return;
		}
		await engineMethod(engine, 'setTokenStatus')(
			list.issuerDid,
			list.uri,
			indexes.map((index) => ({ index, status: STATUS_REVOKED })),
			customer
		);
	}

	/**
	 * Revokes the grant's credential on the ledger, then in Studio. If the credential was replaced in between, the
	 * replacement is revoked as well before the grant counts as revoked. A failure leaves the grant unrevoked in Studio,
	 * pointing at its current credential, so it can be revoked again.
	 */
	private async revokeLoaded(
		customer: CustomerEntity,
		grant: AuthorityGrantWithStatus
	): Promise<AuthorityGrantWithStatus> {
		let current = grant;
		for (let round = 0; round < MAX_REVOCATION_ROUNDS; round++) {
			const { onLedger } = statusEntryOf(current);
			if (onLedger) {
				await this.revokeEntries(await this.engineFor(customer), customer, onLedger, [onLedger.index]);
			}
			const marked = await this.store.markGrantRevoked(customer.customerId, grant.agentId, grant.id, current);
			if (!marked) throw notFound('Authority grant');
			if (marked.revokedAt) return marked;
			current = marked;
		}
		throw conflict('The grant kept changing while it was being revoked, so it is not revoked. Try again');
	}

	private async revokeBindingLoaded(
		customer: CustomerEntity,
		binding: PaymentAddressBindingWithStatus
	): Promise<PaymentAddressBindingWithStatus> {
		if (binding.revokedAt) return binding;
		if (
			binding.statusListUri &&
			binding.issuerDid &&
			binding.statusIndex !== null &&
			binding.statusIndex !== undefined
		) {
			const engine = await this.engineFor(customer);
			requireCapabilities(engine, 'setTokenStatus');
			await engineMethod(engine, 'setTokenStatus')(
				binding.issuerDid,
				binding.statusListUri,
				[{ index: binding.statusIndex, status: STATUS_REVOKED }],
				customer
			);
		}
		const revoked = await this.store.markBindingRevoked(customer.customerId, binding.agentId, binding.id);
		if (!revoked) throw notFound('Payment address binding');
		return revoked;
	}

	/**
	 * Suspends (2) or restores (0) the status list entries of the agent's live bindings that are not in `followed`, and adds
	 * them to it. A no-op with none. `ledger.touched` is set once a write has landed, or may have.
	 */
	private async setLiveBindingsStatus(
		customer: CustomerEntity,
		agentId: string,
		status: 0 | 2,
		followed: Set<string>,
		ledger = { touched: false }
	): Promise<void> {
		const added = (await this.store.listLiveBindings(customer.customerId, agentId)).filter(
			(binding) => !followed.has(binding.id)
		);
		const live = added.filter((binding) => statusEntryOf(binding).onLedger);
		// Nothing on the ledger to change for these
		for (const binding of added) if (!live.includes(binding)) followed.add(binding.id);
		if (live.length === 0) return;
		const engine = await this.engineFor(customer);
		requireCapabilities(engine, 'setTokenStatus');
		const setStatus = engineMethod(engine, 'setTokenStatus');
		// One ledger write per list, however many of its entries change
		for (const uri of new Set(live.map((binding) => binding.statusListUri as string))) {
			const onList = live.filter((binding) => binding.statusListUri === uri);
			try {
				await setStatus(
					onList[0].issuerDid as string,
					uri,
					onList.map((binding) => ({ index: binding.statusIndex as number, status })),
					customer
				);
			} catch (error) {
				ledger.touched ||= !this.nothingWritten(error) && !unfundedPayerFailure(error);
				throw error;
			}
			ledger.touched = true;
			for (const binding of onList) followed.add(binding.id);
		}
	}

	/** The SD-JWT VC that replaces a grant's credential when its expiry changes, with an index of its own. */
	private async signReplacement(
		customer: CustomerEntity,
		engine: IdentityEngine,
		agent: AgentRecord,
		grantType: string,
		issuerDid: string,
		stored: Record<string, unknown>,
		now: Date,
		expiresAt: Date
	) {
		requireCapabilities(engine, 'signWithDidKey', 'createTokenStatusList', 'setTokenStatus');
		const { vct, specific, holderKey } = await this.claimsForReissue(engine, agent, grantType, stored);
		const issuer = await resolveDidKeys(engine, issuerDid);
		if (issuer.deactivated) throw conflict('The issuer DID is deactivated');
		const issuerKey = assertionKeys(issuer)[0];
		if (!issuerKey) throw upstreamFailure(`The issuer DID ${issuerDid} has no usable key`);

		const { list, index } = await this.takeStatusIndex(customer, engine, issuerDid);
		const claims: Record<string, unknown> = {
			iss: issuerDid,
			sub: agent.did,
			vct,
			...specific,
			iat: Math.floor(now.getTime() / 1000),
			exp: Math.floor(expiresAt.getTime() / 1000),
			status: { status_list: { idx: index, uri: list.uri } },
		};
		const value = await issueSdJwtVc(didSigner(engine, customer, issuerDid, issuerKey), claims);
		return {
			format: 'sd-jwt-vc' as const,
			vct,
			statusListId: list.registryId,
			statusIndex: index,
			statusUri: list.uri,
			credential: { format: 'sd-jwt-vc' as const, value },
			holderKey,
		};
	}

	private requireDelegationsEnabled(): void {
		if (!this.kyaOsEnabled()) {
			throw featureDisabled(
				'KYA-OS delegations are not available on this service yet. Use a tool-scope grant to limit what an agent may do.'
			);
		}
	}

	/** A signed KYA-OS delegation with an index of its own on one of the issuer's Bitstring revocation lists. */
	private async signDelegation(
		customer: CustomerEntity,
		engine: IdentityEngine,
		subject: { didKey: string; agentDid: string },
		issuerDid: string,
		scopes: string[],
		now: Date,
		expiresAt: Date
	) {
		requireCapabilities(
			engine,
			'signWithDidKey',
			'ed25519AssertionKey',
			'createBitstringRevocationList',
			'refreshBitstringList',
			'revokeOnBitstringList'
		);
		// The key first: an issuer KYA-OS would refuse costs no ledger write and no index
		await this.delegationKey(customer, engine, issuerDid);
		const statusFormat = 'SignedBitstringStatusList' as const;
		const { list, index } = await this.takeStatusIndex(
			customer,
			engine,
			issuerDid,
			'agent-delegation',
			statusFormat
		);
		// Read again: taking the index can wait on a key change, and KYA-OS refuses a key that is no longer listed
		const key = await this.delegationKey(customer, engine, issuerDid);
		const value = await issueDelegationJwt(didSigner(engine, customer, issuerDid, key), {
			id: this.newId(),
			issuerDid,
			subjectDid: subject.didKey,
			agentDid: subject.agentDid,
			scopes,
			issuedAt: now,
			expiresAt,
			status: { uri: list.uri, index },
		});
		return {
			format: 'jwt' as const,
			vct: 'DelegationCredential',
			statusListId: list.registryId,
			statusIndex: index,
			statusUri: list.uri,
			statusFormat,
			credential: { format: 'jwt' as const, value },
			holderKey: { type: 'Ed25519', didKey: subject.didKey },
		};
	}

	/** The key of the issuer, as the ledger has it now, that a delegation can be signed with. */
	private async delegationKey(customer: CustomerEntity, engine: IdentityEngine, issuerDid: string) {
		const issuer = await resolveDidKeys(engine, issuerDid, true);
		if (issuer.deactivated) throw conflict('The issuer DID is deactivated');
		const kid = await engineMethod(engine, 'ed25519AssertionKey')(issuerDid, customer);
		const key = issuer.keys.find((candidate) => candidate.kid === kid);
		if (!key) throw issuerKeyUnsupported(issuerDid);
		return key;
	}

	/** KYA-OS delegation, only reachable with `ENABLE_KYA_OS_DELEGATIONS=true`. The UI must show its label. */
	private async issueDelegation(
		customer: CustomerEntity,
		engine: IdentityEngine,
		agent: AgentRecord,
		issuerDid: string,
		input: GrantInput,
		expiresAt: Date | undefined
	): Promise<IssuedAuthority> {
		const scopes = input.scopes;
		if (
			!Array.isArray(scopes) ||
			scopes.length === 0 ||
			scopes.length > 50 ||
			scopes.some((s) => typeof s !== 'string' || s.length === 0 || s.length > 128)
		) {
			throw badRequest('scopes must be a list of 1 to 50 scope names (1 to 128 characters each)');
		}
		if (!expiresAt) throw badRequest('expiresAt is required for a KYA-OS delegation');
		// KYA-OS checks who presents a delegation only when its subject is an Ed25519 did:key: the agent's own key
		const own = await this.ownKey(customer, agent.agentId, 'Ed25519');
		if (!own?.didKey) throw agentKeyRequired();
		const subject = { didKey: own.didKey, agentDid: agent.did };
		const signed = await this.signDelegation(customer, engine, subject, issuerDid, scopes, this.now(), expiresAt);
		const grant = await this.store.createGrant({
			agentId: agent.agentId,
			customerId: customer.customerId,
			grantType: 'delegation',
			issuerDid,
			subjectDid: own.didKey,
			expiresAt,
			claims: { scopes, subjectDid: own.didKey },
			...signed,
		});
		return { grant: { ...grant, issuerDid }, credential: signed.credential, label: 'untested' };
	}
}

export interface OwnKeyView {
	type: OwnKeyType;
	/** The did:key of the key. For an Ed25519 key, the subject of the agent's KYA-OS delegations. */
	didKey?: string;
	publicKeyJwk: Record<string, unknown>;
	thumbprint: string;
	provedAt: Date;
	/** When another key of its type took its place. Only a replaced key has it. */
	replacedAt?: Date;
}

const ownKeyView = (key: OwnKeyRecord): OwnKeyView => ({
	type: key.type,
	...(key.didKey ? { didKey: key.didKey } : {}),
	publicKeyJwk: key.jwk,
	thumbprint: key.thumbprint,
	provedAt: key.provedAt,
	...(key.replacedAt ? { replacedAt: key.replacedAt } : {}),
});
