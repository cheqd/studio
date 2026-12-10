import { ECDH, createPublicKey, generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { agentKeyReplaced, keyInUse, noOwnKey, ownKeyExists } from '../../../src/services/agent/agent-errors.js';
import type {
	AgentOwnKeyStore,
	KeyChallengeRecord,
	NewOwnKey,
	OwnKeyRecord,
} from '../../../src/services/agent/agent-own-key-store.js';
import type { OwnKeyPurpose, OwnKeyType } from '../../../src/services/agent/agent-own-keys.js';
import type { KeyObject } from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import type { CustomerEntity } from '../../../src/database/entities/customer.entity.js';
import type { IdentityEngine } from '../../../src/services/identity/engine/identity-engine.js';
import { ed25519AssertionKeyIds } from '../../../src/services/identity/engine/assertion-key.js';
import {
	buildRevocationList,
	isSignedByCurrentKey,
	revocationListUri,
	signRevocationList,
} from '../../../src/services/identity/engine/credo/bitstring-revocation-list.js';
import type {
	EngineBitstringRevocationList,
	EngineDidDocument,
	EngineSignRequest,
	EngineTokenStatusList,
	EngineTokenStatusListOptions,
	EngineTokenStatusReading,
	EngineTokenStatusUpdate,
} from '../../../src/services/identity/engine/types.js';
import type {
	AgentCardRecord,
	AgentEventRecord,
	AgentRecord,
	AgentStatusListFormat,
	AgentStatusListRecord,
	AuthorityGrantRecord,
	AuthorityGrantWithStatus,
	IssuedCredentialValue,
	PaymentAddressBindingRecord,
	PaymentAddressBindingWithStatus,
} from '../../../src/types/agent.js';
import type {
	AgentPatch,
	AgentStore,
	GrantReplacement,
	GrantStatusEntry,
	NewAgent,
	NewAgentCard,
	NewAgentEvent,
	NewAuditEntry,
	NewGrant,
	NewPaymentAddressBinding,
	NewStatusList,
	StoredCredentialOwner,
} from '../../../src/services/agent/agent-store.js';
import { defaultCapabilities } from '../../../src/types/agent.js';
import { actsForExists, conflict, notFound } from '../../../src/services/agent/agent-errors.js';
import { ed25519MultibaseFromPublicKeyHex, keysFromDidDocument } from '../../../src/services/agent/agent-keys.js';

export const customerA = { customerId: '11111111-1111-4111-8111-111111111111' } as CustomerEntity;
export const customerB = { customerId: '22222222-2222-4222-8222-222222222222' } as CustomerEntity;

export const RESOLVER_URL = 'https://resolver.example/1.0/identifiers/';

interface StoredKey {
	type: string;
	publicKeyHex: string;
	privateKey: KeyObject;
	owner: string;
}

/** One shared "ledger" so a fake engine per customer sees the same DIDs, resources and status lists. */
export class World {
	keys = new Map<string, StoredKey>(); // by publicKeyHex
	dids = new Map<string, { doc: EngineDidDocument; owner: string; deactivated: boolean }>();
	resources = new Map<
		string,
		{
			did: string;
			id: string;
			name: string;
			resourceType: string;
			version: string;
			data: Uint8Array;
			created: string;
		}
	>();
	lists = new Map<string, { entries: number[]; did: string; owner: string }>();
	/** Bitstring revocation lists by URL: the bits, and the signed credential a verifier would fetch. */
	bitstringLists = new Map<string, { bits: Uint8Array; did: string; owner: string; published: unknown }>();
	signCalls: EngineSignRequest[] = [];
	/** Every DID document the fake ledger was asked to update, with who asked. */
	didUpdates: Array<{ did: string; doc: EngineDidDocument; owner: string }> = [];
	/** Set to make the next `createDid` fail. With `createDidLandsFirst` the DID is written before it fails. */
	failNextCreateDid: Error | undefined;
	createDidLandsFirst = false;
	/** Set to make `deleteUnusedKey` fail, as a broken key store would. */
	failDeleteKey: Error | undefined;
	deletedKeys: string[] = [];
	/** Set to make the next `updateDid` fail, as an unfunded payer or a busy ledger would. */
	failNextDidUpdate: Error | undefined;
	/** Set to have `updateDid` report a transaction hash (the real Credo engine does not yet). */
	reportTxHash: string | undefined;
	/** Set to make the next `setTokenStatus` or `revokeOnBitstringList` fail. */
	failNextTokenStatus: Error | undefined;
	/** Awaited before each `setTokenStatus` is applied, so a test can hold one ledger write while another runs. */
	beforeTokenStatus: (() => Promise<void>) | undefined;
	/** Switch a reading off to see the verifier fail closed. */
	unverifiableLists = new Set<string>();

	privateKeyFor(jwk: Record<string, unknown>): KeyObject {
		for (const key of this.keys.values()) {
			const exported = createPublicKey(key.privateKey).export({ format: 'jwk' }) as Record<string, unknown>;
			if (exported.x === jwk.x && exported.y === jwk.y) return key.privateKey;
		}
		throw new Error('unknown key');
	}
}

/** An engine that implements only what the agent endpoints use, with real crypto and no ledger. */
export class FakeEngine {
	readonly name = 'credo' as const;
	constructor(
		readonly world: World,
		private readonly customerId: string
	) {}

	async createKey(type: string, customer?: CustomerEntity) {
		const isP256 = type === 'Secp256r1';
		const pair = isP256 ? generateKeyPairSync('ec', { namedCurve: 'prime256v1' }) : generateKeyPairSync('ed25519');
		let publicKeyHex: string;
		if (isP256) {
			const jwk = pair.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
			const uncompressed = Buffer.concat([
				Buffer.from([4]),
				Buffer.from(jwk.x, 'base64url'),
				Buffer.from(jwk.y, 'base64url'),
			] as never);
			// The engine reports a compressed point, as Askar does; the service must cope.
			publicKeyHex = Buffer.from(
				ECDH.convertKey(
					uncompressed as never,
					'prime256v1',
					undefined,
					undefined,
					'compressed'
				) as unknown as Uint8Array
			).toString('hex');
		} else {
			const jwk = pair.publicKey.export({ format: 'jwk' }) as { x: string };
			publicKeyHex = Buffer.from(jwk.x, 'base64url').toString('hex');
		}
		this.world.keys.set(publicKeyHex, {
			type,
			publicKeyHex,
			privateKey: pair.privateKey,
			owner: customer?.customerId ?? this.customerId,
		});
		return { kid: publicKeyHex, type, publicKeyHex } as never;
	}

	async deleteUnusedKey(kid: string, _customer: CustomerEntity) {
		if (this.world.failDeleteKey) throw this.world.failDeleteKey;
		this.world.deletedKeys.push(kid);
		return this.world.keys.delete(kid);
	}

	async createDid(_network: string, doc: EngineDidDocument, customer: CustomerEntity) {
		if (this.world.failNextCreateDid) {
			const failure = this.world.failNextCreateDid;
			this.world.failNextCreateDid = undefined;
			if (this.world.createDidLandsFirst) {
				this.world.dids.set(doc.id, { doc, owner: customer.customerId, deactivated: false });
			}
			throw failure;
		}
		this.world.dids.set(doc.id, { doc, owner: customer.customerId, deactivated: false });
		return { did: doc.id, provider: 'did:cheqd:testnet' };
	}

	async updateDid(doc: EngineDidDocument, customer: CustomerEntity) {
		const entry = this.world.dids.get(doc.id);
		if (!entry || entry.owner !== customer.customerId) throw new Error(`${doc.id} not found in wallet`);
		if (this.world.failNextDidUpdate) {
			const failure = this.world.failNextDidUpdate;
			this.world.failNextDidUpdate = undefined;
			throw failure;
		}
		entry.doc = doc;
		this.world.didUpdates.push({ did: doc.id, doc, owner: customer.customerId });
		return {
			did: doc.id,
			provider: 'did:cheqd:testnet',
			...(this.world.reportTxHash ? { txHash: this.world.reportTxHash } : {}),
		};
	}

	/** Like the engines: the change is made to the document as it is when it is written. */
	async changeDid(did: string, change: (current: EngineDidDocument) => EngineDidDocument, customer: CustomerEntity) {
		const entry = this.world.dids.get(did);
		if (!entry) throw new Error(`${did} not found in wallet`);
		return this.updateDid(change(structuredClone(entry.doc)), customer);
	}

	async resolveDid(did: string, options?: { resourceMetadata?: boolean }) {
		const entry = this.world.dids.get(did);
		if (!entry) return { didDocument: null, didDocumentMetadata: {}, didResolutionMetadata: { error: 'notFound' } };
		const metadata: Record<string, unknown> = { deactivated: entry.deactivated };
		if (options?.resourceMetadata) {
			metadata.linkedResourceMetadata = [...this.world.resources.values()]
				.filter((resource) => resource.did === did)
				.map((resource) => ({
					resourceId: resource.id,
					resourceName: resource.name,
					resourceType: resource.resourceType,
					version: resource.version,
					created: resource.created,
				}));
		}
		return { didDocument: entry.doc, didDocumentMetadata: metadata, didResolutionMetadata: {} };
	}

	async createResource(
		network: string,
		payload: {
			id?: string;
			collectionId?: string;
			name: string;
			resourceType: string;
			version?: string;
			data?: Uint8Array | string;
		}
	) {
		const did = `did:cheqd:${network}:${payload.collectionId}`;
		const id = payload.id ?? uuidv4();
		this.world.resources.set(id, {
			did,
			id,
			name: payload.name,
			resourceType: payload.resourceType,
			version: payload.version ?? '1',
			data: (typeof payload.data === 'string' ? Buffer.from(payload.data) : payload.data) as never,
			created: new Date(Date.now() + this.world.resources.size).toISOString(),
		});
		return true;
	}

	async resolve(didUrl: string) {
		const id = didUrl.split('/resources/')[1];
		const resource = id ? this.world.resources.get(id) : undefined;
		if (!resource) return new Response('not found', { status: 404 });
		return new Response(Buffer.from(resource.data) as never, {
			status: 200,
			headers: { 'content-type': 'application/json' },
		});
	}

	async createCredential(credential: Record<string, unknown>) {
		return { ...credential, proof: { type: 'JwtProof2020', jwt: 'fake.jwt.value' } };
	}

	async signWithDidKey(request: EngineSignRequest, customer: CustomerEntity): Promise<Uint8Array> {
		this.world.signCalls.push(request);
		const entry = this.world.dids.get(request.did);
		if (!entry || entry.owner !== customer.customerId) throw new Error(`${request.did} not found in wallet`);
		const method = (
			entry.doc.verificationMethod as Array<{
				id: string;
				publicKeyJwk?: Record<string, unknown>;
				publicKeyMultibase?: string;
			}>
		).find((candidate) => candidate.id === request.kid);
		if (!method) throw new Error('unknown kid');
		let key: KeyObject | undefined;
		if (method.publicKeyJwk) key = this.world.privateKeyFor(method.publicKeyJwk);
		else
			key = [...this.world.keys.values()].find(
				(candidate) =>
					candidate.type === 'Ed25519' &&
					ed25519MultibaseFromPublicKeyHex(candidate.publicKeyHex) === method.publicKeyMultibase
			)?.privateKey;
		if (!key) throw new Error('key not in custody');
		const data = Buffer.from(request.data) as never;
		const signature =
			request.alg === 'ES256'
				? cryptoSign('sha256', data, { key, dsaEncoding: 'ieee-p1363' })
				: cryptoSign(null, data, key);
		return new Uint8Array(signature);
	}

	async createTokenStatusList(
		did: string,
		options: EngineTokenStatusListOptions,
		customer: CustomerEntity
	): Promise<EngineTokenStatusList> {
		const entry = this.world.dids.get(did);
		if (!entry || entry.owner !== customer.customerId) throw new Error(`${did} not found in wallet`);
		const size = options.size ?? 128;
		const uri = `https://resolver.example/${did}/resources/${uuidv4()}`;
		this.world.lists.set(uri, { entries: new Array(size).fill(0), did, owner: customer.customerId });
		return { uri, name: options.name, bits: options.bits ?? 2, size };
	}

	async setTokenStatus(
		did: string,
		listUri: string,
		updates: EngineTokenStatusUpdate[],
		customer: CustomerEntity
	): Promise<void> {
		await this.world.beforeTokenStatus?.();
		if (this.world.failNextTokenStatus) {
			const failure = this.world.failNextTokenStatus;
			this.world.failNextTokenStatus = undefined;
			throw failure;
		}
		const list = this.world.lists.get(listUri);
		if (!list || list.owner !== customer.customerId || list.did !== did)
			throw new Error('status list not found in wallet');
		// As the Credo engine: a revoked entry stays revoked
		for (const update of updates) if (list.entries[update.index] !== 1) list.entries[update.index] = update.status;
	}

	async ed25519AssertionKey(did: string, customer: CustomerEntity) {
		const doc = this.world.dids.get(did)?.doc as EngineDidDocument;
		const held = keysFromDidDocument(doc).filter((key) =>
			[...this.world.keys.values()].some(
				(stored) =>
					stored.owner === customer.customerId &&
					createPublicKey(stored.privateKey).export({ format: 'jwk' }).x === key.jwk.x
			)
		);
		return ed25519AssertionKeyIds(doc).find((id) => held.some((key) => key.kid === id));
	}

	async refreshBitstringList(did: string, listUri: string, customer: CustomerEntity) {
		const list = this.world.bitstringLists.get(listUri);
		if (!list) throw new Error('status list not found in wallet');
		if (!isSignedByCurrentKey(list.published as never, this.world.dids.get(did)?.doc as EngineDidDocument))
			await this.publishBitstringList(did, listUri, list.bits, customer);
	}

	/** Signed and published as the Credo engine does it, so the real KYA-OS verifier can read the result. */
	private async publishBitstringList(did: string, uri: string, bits: Uint8Array, customer: CustomerEntity) {
		const kid = (await this.ed25519AssertionKey(did, customer)) as string;
		const now = new Date();
		const published = await signRevocationList(buildRevocationList(uri, did, bits, now), kid, now, (data) =>
			this.signWithDidKey({ did, kid, alg: 'EdDSA', data }, customer)
		);
		this.world.bitstringLists.set(uri, { bits, did, owner: customer.customerId, published });
	}

	async createBitstringRevocationList(
		did: string,
		options: { name: string; size?: number },
		customer: CustomerEntity
	): Promise<EngineBitstringRevocationList> {
		const size = options.size ?? 131072;
		const uri = revocationListUri(RESOLVER_URL, did, options.name);
		await this.publishBitstringList(did, uri, new Uint8Array(size / 8), customer);
		return { uri, name: options.name, size };
	}

	async revokeOnBitstringList(did: string, listUri: string, indexes: number[], customer: CustomerEntity) {
		await this.world.beforeTokenStatus?.();
		if (this.world.failNextTokenStatus) {
			const failure = this.world.failNextTokenStatus;
			this.world.failNextTokenStatus = undefined;
			throw failure;
		}
		const list = this.world.bitstringLists.get(listUri);
		if (!list || list.owner !== customer.customerId || list.did !== did)
			throw new Error('status list not found in wallet');
		const bits = Uint8Array.from(list.bits);
		for (const index of indexes) bits[index >> 3] = (bits[index >> 3] as number) | (0x80 >> (index % 8));
		await this.publishBitstringList(did, listUri, bits, customer);
	}

	async getTokenStatus(listUri: string, index: number): Promise<EngineTokenStatusReading> {
		const list = this.world.lists.get(listUri);
		if (!list || this.world.unverifiableLists.has(listUri))
			return { status: 0, verified: false, error: 'unreachable' };
		return { status: list.entries[index] ?? 0, verified: true };
	}
}

export function engineFor(world: World) {
	return async (customer: CustomerEntity) => new FakeEngine(world, customer.customerId) as unknown as IdentityEngine;
}

/** An organisation DID in a customer's account with one Ed25519 key, as Studio customers have today. */
export async function seedOrganisationDid(world: World, customer: CustomerEntity, suffix = uuidv4()) {
	const engine = new FakeEngine(world, customer.customerId);
	const key = (await engine.createKey('Ed25519', customer)) as unknown as { publicKeyHex: string };
	const did = `did:cheqd:testnet:${suffix}`;
	const kid = `${did}#key-1`;
	const jwk = createPublicKey(world.keys.get(key.publicKeyHex)?.privateKey as KeyObject).export({ format: 'jwk' });
	await engine.createDid(
		'testnet',
		{
			id: did,
			verificationMethod: [{ id: kid, type: 'JsonWebKey2020', controller: did, publicKeyJwk: jwk }],
			authentication: [kid],
			assertionMethod: [kid],
		},
		customer
	);
	return did;
}

/** The in-memory twin of `TypeormAgentOwnKeyStore`. */
export class FakeOwnKeyStore implements AgentOwnKeyStore {
	/** The agent's grants, for the list of what names a replaced key. Set by `FakeStore`. */
	grants: () => AuthorityGrantWithStatus[] = () => [];

	challenges = new Map<string, KeyChallengeRecord & { customerId: string; agentId: string; usedAt?: Date }>();
	keys: (OwnKeyRecord & { customerId: string })[] = [];

	async createChallenge(
		customerId: string,
		agentId: string,
		challenge: { keyType: OwnKeyType; purpose: OwnKeyPurpose; expiresAt: Date }
	) {
		const record = {
			id: uuidv4(),
			keyType: challenge.keyType,
			purpose: challenge.purpose,
			expiresAt: challenge.expiresAt,
		};
		this.challenges.set(record.id, { ...record, customerId, agentId });
		return record;
	}

	async useChallenge(customerId: string, agentId: string, id: string, now: Date) {
		const found = this.challenges.get(id);
		if (!found || found.customerId !== customerId || found.agentId !== agentId || found.usedAt) return null;
		if (found.expiresAt <= now) return null;
		found.usedAt = now;
		return { id, keyType: found.keyType, purpose: found.purpose, expiresAt: found.expiresAt };
	}

	async currentKeys(customerId: string, agentId: string) {
		return this.keys.filter((key) => key.customerId === customerId && key.agentId === agentId && !key.replacedAt);
	}

	async allKeys(customerId: string, agentId: string) {
		return this.keys
			.filter((key) => key.customerId === customerId && key.agentId === agentId)
			.sort((a, b) => a.provedAt.getTime() - b.provedAt.getTime());
	}

	async addKey(key: NewOwnKey, purpose: OwnKeyPurpose) {
		const current = (await this.currentKeys(key.customerId, key.agentId)).find((k) => k.type === key.type);
		if (purpose === 'register' && current) throw ownKeyExists(key.type);
		if (purpose === 'replace' && !current) throw noOwnKey(key.type);
		if (this.keys.some((k) => k.thumbprint === key.thumbprint)) throw keyInUse();
		const record = { ...key, id: uuidv4() };
		if (!current) {
			this.keys.push(record);
			return { key: record };
		}
		current.replacedAt = key.provedAt;
		this.keys.push(record);
		const old = current.didKey as string;
		const liveGrants = this.grants()
			.filter(
				(grant) =>
					grant.agentId === key.agentId &&
					!grant.revokedAt &&
					(!grant.expiresAt || grant.expiresAt > key.provedAt) &&
					((grant.claims as Record<string, unknown> | null)?.subjectDid === old ||
						(grant.claims as Record<string, unknown> | null)?.holderKey === old)
			)
			.map((grant) => ({ grantId: grant.id, grantType: grant.grantType as 'delegation' | 'mandate' }));
		return { key: record, replaced: { didKey: old, liveGrants } };
	}
}

export class FakeStore implements AgentStore {
	readonly ownKeys = new FakeOwnKeyStore();
	/** As the TypeORM store: the key a credential names must still be the agent's when the row is written. */
	private async assertHolderKey(customerId: string, agentId: string, holderKey?: { type: string; didKey: string }) {
		if (!holderKey) return;
		const current = await this.ownKeys.currentKeys(customerId, agentId);
		if (!current.some((key) => key.type === holderKey.type && key.didKey === holderKey.didKey))
			throw agentKeyReplaced();
	}
	agents = new Map<string, AgentRecord>();
	cards: AgentCardRecord[] = [];
	grants = new Map<string, AuthorityGrantWithStatus>();
	bindings = new Map<string, PaymentAddressBindingWithStatus>();
	/** Stored authority credentials. The TypeORM store seals them; the fake keeps them as issued. */
	storedCredentials: Array<{
		id: string;
		customerId: string;
		agentId: string;
		grantId?: string;
		bindingId?: string;
		credential: IssuedCredentialValue;
		createdAt: Date;
		supersededAt?: Date;
		supersededBy?: string;
	}> = [];
	events: AgentEventRecord[] = [];
	audit: NewAuditEntry[] = [];
	/** Set to make event writes fail, to prove the main operation does not depend on them. */
	failEvents = false;
	lists = new Map<string, AgentStatusListRecord & { customerId: string; format: AgentStatusListFormat }>();
	/** Every customerId a tenant-scoped method was called with, to prove nothing runs unscoped. */
	calls: Array<{ method: string; customerId: string | undefined }> = [];

	constructor(private readonly world: World) {
		this.ownKeys.grants = () => [...this.grants.values()];
	}

	private note(method: string, customerId: string | undefined) {
		this.calls.push({ method, customerId });
		if (!customerId) throw new Error('unscoped call');
	}

	async countOwnedDids(customerId: string, did: string) {
		this.note('countOwnedDids', customerId);
		return this.world.dids.get(did)?.owner === customerId ? 1 : 0;
	}
	async isAgentDid(customerId: string, did: string) {
		this.note('isAgentDid', customerId);
		return [...this.agents.values()].some((agent) => agent.customerId === customerId && agent.did === did);
	}
	async countAgents(customerId: string, agentId: string) {
		this.note('countAgents', customerId);
		const agent = this.agents.get(agentId);
		return agent && agent.customerId === customerId && !agent.deletedAt ? 1 : 0;
	}
	async createAgent(input: NewAgent) {
		this.note('createAgent', input.customerId);
		const now = new Date();
		const agent: AgentRecord = {
			agentId: uuidv4(),
			customerId: input.customerId,
			did: input.did,
			name: input.name,
			description: input.description ?? null,
			actsForDid: input.actsForDid ?? null,
			capabilities: input.capabilities ?? defaultCapabilities(),
			useCase: input.useCase ?? null,
			status: 'active',
			createdAt: now,
			updatedAt: now,
			deletedAt: null,
		};
		this.agents.set(agent.agentId, agent);
		return agent;
	}
	async getAgent(customerId: string, agentId: string) {
		this.note('getAgent', customerId);
		const agent = this.agents.get(agentId);
		return agent && agent.customerId === customerId && !agent.deletedAt ? agent : null;
	}
	async listAgents(customerId: string, page: { limit: number; offset: number; q?: string }) {
		this.note('listAgents', customerId);
		const needle = page.q?.trim().toLowerCase();
		const all = [...this.agents.values()].filter(
			(agent) =>
				agent.customerId === customerId &&
				!agent.deletedAt &&
				(!needle ||
					agent.name.toLowerCase().includes(needle) ||
					(agent.description ?? '').toLowerCase().includes(needle) ||
					agent.did.toLowerCase().includes(needle))
		);
		return { items: all.slice(page.offset, page.offset + page.limit), total: all.length };
	}
	async updateAgent(customerId: string, agentId: string, patch: AgentPatch) {
		this.note('updateAgent', customerId);
		const agent = await this.getAgent(customerId, agentId);
		if (!agent) return null;
		Object.assign(agent, patch, { updatedAt: new Date() });
		return agent;
	}
	async updateAgentStatus(customerId: string, agentId: string, patch: AgentPatch, followed: ReadonlySet<string>) {
		const live = [...this.bindings.values()].filter((x) => x.agentId === agentId && !x.revokedAt);
		if (live.some(({ id }) => !followed.has(id))) return 'binding-added' as const;
		return this.updateAgent(customerId, agentId, patch);
	}
	async softDeleteAgent(customerId: string, agentId: string) {
		this.note('softDeleteAgent', customerId);
		const agent = this.ownAgent(customerId, agentId);
		if (!agent) return 'not-found' as const;
		if ([...this.grants.values(), ...this.bindings.values()].some((x) => x.agentId === agentId && !x.revokedAt))
			return 'in-use' as const;
		agent.status = 'deleted';
		agent.deletedAt = new Date();
		return 'deleted' as const;
	}
	private ownAgent(customerId: string, agentId: string) {
		const agent = this.agents.get(agentId);
		return agent && agent.customerId === customerId && !agent.deletedAt ? agent : null;
	}
	/** The stored row, if it is unrevoked and still has this entry: what the TypeORM store locks. */
	private grantAt(customerId: string, agentId: string, grantId: string, entry: GrantStatusEntry) {
		const grant = this.grants.get(grantId);
		return grant &&
			grant.customerId === customerId &&
			grant.agentId === agentId &&
			!grant.revokedAt &&
			grant.statusListId === (entry.statusListId ?? null) &&
			grant.statusIndex === (entry.statusIndex ?? null)
			? grant
			: null;
	}
	async latestCardVersion(customerId: string, agentId: string) {
		this.note('latestCardVersion', customerId);
		return Math.max(
			0,
			...this.cards.filter((c) => c.customerId === customerId && c.agentId === agentId).map((c) => c.version)
		);
	}
	async createCard(card: NewAgentCard) {
		this.note('createCard', card.customerId);
		const record: AgentCardRecord = {
			id: uuidv4(),
			agentId: card.agentId,
			customerId: card.customerId,
			version: card.version,
			card: card.card,
			jws: card.jws ?? null,
			resourceId: card.resourceId ?? null,
			publishedAt: card.publishedAt ?? null,
			createdAt: new Date(),
		};
		this.cards.push(record);
		return record;
	}
	async getCard(customerId: string, agentId: string, version?: number) {
		this.note('getCard', customerId);
		const matching = this.cards
			.filter(
				(c) =>
					c.customerId === customerId &&
					c.agentId === agentId &&
					(version === undefined || c.version === version)
			)
			.sort((a, b) => b.version - a.version);
		return matching[0] ?? null;
	}
	async latestPublishedCard(customerId: string, agentId: string) {
		this.note('latestPublishedCard', customerId);
		return (
			this.cards
				.filter((c) => c.customerId === customerId && c.agentId === agentId && c.resourceId)
				.sort((a, b) => b.version - a.version)[0] ?? null
		);
	}
	async countGrants(customerId: string, agentId: string, grantId: string) {
		this.note('countGrants', customerId);
		const grant = this.grants.get(grantId);
		return grant && grant.customerId === customerId && grant.agentId === agentId ? 1 : 0;
	}
	async getGrant(customerId: string, agentId: string, grantId: string) {
		this.note('getGrant', customerId);
		const grant = this.grants.get(grantId);
		// As TypeORM: no grants through a deleted agent, and a copy, so a later change does not show through
		if (!this.ownAgent(customerId, agentId)) return null;
		return grant && grant.customerId === customerId && grant.agentId === agentId ? { ...grant } : null;
	}
	async listLiveGrants(customerId: string, agentId: string) {
		this.note('listLiveGrants', customerId);
		return [...this.grants.values()]
			.filter((g) => g.customerId === customerId && g.agentId === agentId && !g.revokedAt)
			.map((g) => ({ ...g }));
	}
	async listGrants(customerId: string, agentId: string) {
		this.note('listGrants', customerId);
		return [...this.grants.values()]
			.filter((g) => g.customerId === customerId && g.agentId === agentId)
			.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
	}
	async listGrantsForAgents(customerId: string, agentIds: string[]) {
		this.note('listGrantsForAgents', customerId);
		return [...this.grants.values()]
			.filter((g) => g.customerId === customerId && agentIds.includes(g.agentId))
			.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
	}
	async createGrant(input: NewGrant): Promise<AuthorityGrantRecord> {
		this.note('createGrant', input.customerId);
		if (!this.ownAgent(input.customerId, input.agentId)) throw notFound();
		await this.assertHolderKey(input.customerId, input.agentId, input.holderKey);
		// Same rule as the TypeORM store, which enforces it under a row lock: one live acts-for grant per agent.
		if (
			input.grantType === 'acts-for' &&
			[...this.grants.values()].some(
				(g) =>
					g.agentId === input.agentId &&
					g.grantType === 'acts-for' &&
					!g.revokedAt &&
					(!g.expiresAt || g.expiresAt > new Date())
			)
		) {
			throw actsForExists();
		}
		const list = input.statusListId ? this.lists.get(input.statusListId) : undefined;
		const grant: AuthorityGrantWithStatus = {
			id: uuidv4(),
			agentId: input.agentId,
			customerId: input.customerId,
			grantType: input.grantType,
			issuedCredentialId: uuidv4(),
			statusListId: input.statusListId ?? null,
			statusIndex: input.statusIndex ?? null,
			expiresAt: input.expiresAt ?? null,
			revokedAt: null,
			policySummary: input.policySummary ?? null,
			claims: input.claims ?? null,
			createdAt: new Date(Date.now() + this.grants.size),
			issuerDid: input.issuerDid,
			statusListUri: list?.uri ?? null,
		};
		this.grants.set(grant.id, grant);
		if (input.credential)
			this.storeCredential(input.customerId, input.agentId, { grantId: grant.id }, input.credential);
		return grant;
	}
	async markGrantRevoked(customerId: string, agentId: string, grantId: string, revoked: GrantStatusEntry) {
		this.note('markGrantRevoked', customerId);
		const grant = this.grantAt(customerId, agentId, grantId, revoked);
		if (grant) grant.revokedAt = new Date();
		return this.getGrant(customerId, agentId, grantId);
	}
	async replaceGrantCredential(customerId: string, agentId: string, grantId: string, replacement: GrantReplacement) {
		this.note('replaceGrantCredential', customerId);
		await this.assertHolderKey(customerId, agentId, replacement.holderKey);
		const grant = this.grantAt(customerId, agentId, grantId, replacement.replaces);
		if (!grant) return null;
		grant.issuedCredentialId = uuidv4();
		grant.statusListId = replacement.statusListId;
		grant.statusIndex = replacement.statusIndex;
		grant.statusListUri = replacement.statusUri;
		grant.expiresAt = replacement.expiresAt;
		if (replacement.claims) grant.claims = replacement.claims;
		const current = this.storedCredentials.find((c) => c.grantId === grantId && !c.supersededAt);
		if (current) current.supersededAt = new Date();
		if (replacement.credential) {
			const stored = this.storeCredential(customerId, agentId, { grantId }, replacement.credential);
			if (current) current.supersededBy = stored.id;
		}
		return grant;
	}
	async addEvent(input: NewAgentEvent) {
		this.note('addEvent', input.customerId);
		if (this.failEvents) throw new Error('event store down');
		const event: AgentEventRecord = {
			id: uuidv4(),
			agentId: input.agentId,
			customerId: input.customerId,
			type: input.type,
			actor: input.actor,
			detail: input.detail ?? {},
			createdAt: new Date(Date.now() + this.events.length),
		};
		this.events.push(event);
		return event;
	}
	async listEvents(customerId: string, agentId: string, page: { limit: number; offset: number; types?: string[] }) {
		this.note('listEvents', customerId);
		const all = this.events
			.filter(
				(e) =>
					e.customerId === customerId && e.agentId === agentId && (!page.types || page.types.includes(e.type))
			)
			.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
		return { items: all.slice(page.offset, page.offset + page.limit), total: all.length };
	}
	async recordAudit(entry: NewAuditEntry) {
		this.note('recordAudit', entry.customerId);
		this.audit.push(entry);
	}
	async countBindings(customerId: string, agentId: string, bindingId: string) {
		this.note('countBindings', customerId);
		const binding = this.bindings.get(bindingId);
		return binding && binding.customerId === customerId && binding.agentId === agentId ? 1 : 0;
	}
	async getBinding(customerId: string, agentId: string, bindingId: string) {
		this.note('getBinding', customerId);
		const binding = this.bindings.get(bindingId);
		return binding && binding.customerId === customerId && binding.agentId === agentId ? binding : null;
	}
	async listBindings(customerId: string, agentId: string): Promise<PaymentAddressBindingRecord[]> {
		this.note('listBindings', customerId);
		return [...this.bindings.values()]
			.filter((b) => b.customerId === customerId && b.agentId === agentId)
			.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
	}
	async listLiveBindings(customerId: string, agentId: string) {
		this.note('listLiveBindings', customerId);
		return (await this.listBindings(customerId, agentId)).filter(
			(b) => !b.revokedAt
		) as PaymentAddressBindingWithStatus[];
	}
	async createBinding(input: NewPaymentAddressBinding): Promise<PaymentAddressBindingRecord> {
		this.note('createBinding', input.customerId);
		const agent = this.ownAgent(input.customerId, input.agentId);
		if (!agent) throw notFound();
		if (agent.status !== 'active') throw conflict(`The agent is ${agent.status}`);
		for (const existing of this.bindings.values()) {
			if (existing.agentId === input.agentId && existing.account === input.account && !existing.revokedAt) {
				throw conflict('This payment address is already bound to the agent');
			}
		}
		const binding: PaymentAddressBindingWithStatus = {
			id: uuidv4(),
			agentId: input.agentId,
			customerId: input.customerId,
			account: input.account,
			issuedCredentialId: uuidv4(),
			statusListId: input.statusListId,
			statusIndex: input.statusIndex,
			revokedAt: null,
			createdAt: new Date(Date.now() + this.bindings.size),
			issuerDid: input.issuerDid,
			statusListUri: input.statusUri,
		};
		this.bindings.set(binding.id, binding);
		if (input.credential) {
			this.storeCredential(input.customerId, input.agentId, { bindingId: binding.id }, input.credential);
		}
		return binding;
	}
	async markBindingRevoked(customerId: string, agentId: string, bindingId: string) {
		this.note('markBindingRevoked', customerId);
		const binding = await this.getBinding(customerId, agentId, bindingId);
		if (!binding) return null;
		binding.revokedAt ??= new Date();
		return binding;
	}
	private storeCredential(
		customerId: string,
		agentId: string,
		owner: StoredCredentialOwner,
		credential: IssuedCredentialValue
	) {
		const row = {
			id: uuidv4(),
			customerId,
			agentId,
			...owner,
			credential,
			createdAt: new Date(Date.now() + this.storedCredentials.length),
		};
		this.storedCredentials.push(row);
		return row;
	}
	async getStoredCredential(customerId: string, agentId: string, owner: StoredCredentialOwner) {
		this.note('getStoredCredential', customerId);
		const row = this.storedCredentials.find(
			(c) =>
				c.customerId === customerId &&
				c.agentId === agentId &&
				!c.supersededAt &&
				('grantId' in owner ? c.grantId === owner.grantId : c.bindingId === owner.bindingId)
		);
		if (!row) return null;
		return {
			id: row.id,
			credential: row.credential,
			issuedAt: row.createdAt,
			supersedes: this.storedCredentials.find((c) => c.supersededBy === row.id)?.id ?? null,
		};
	}
	async listStoredCredentialOwners(customerId: string, agentId: string) {
		this.note('listStoredCredentialOwners', customerId);
		const current = this.storedCredentials.filter(
			(c) => c.customerId === customerId && c.agentId === agentId && !c.supersededAt
		);
		return {
			grantIds: current.flatMap((c) => (c.grantId ? [c.grantId] : [])),
			bindingIds: current.flatMap((c) => (c.bindingId ? [c.bindingId] : [])),
		};
	}
	async findOpenStatusList(customerId: string, issuerDid: string, format: AgentStatusListFormat) {
		this.note('findOpenStatusList', customerId);
		return (
			[...this.lists.values()].find(
				(l) =>
					l.customerId === customerId &&
					l.issuerDid === issuerDid &&
					l.format === format &&
					l.writeCursor < l.size
			) ?? null
		);
	}
	async createStatusList(list: NewStatusList) {
		this.note('createStatusList', list.customerId);
		const record = {
			registryId: uuidv4(),
			uri: list.uri,
			issuerDid: list.issuerDid,
			name: list.name,
			size: list.size,
			writeCursor: 0,
			format: list.format,
			customerId: list.customerId,
		};
		this.lists.set(record.registryId, record);
		return record;
	}
	async reserveStatusIndex(customerId: string, registryId: string) {
		this.note('reserveStatusIndex', customerId);
		const list = this.lists.get(registryId);
		if (!list || list.customerId !== customerId || list.writeCursor >= list.size) return null;
		return list.writeCursor++;
	}
}

export function newWorld() {
	const world = new World();
	return { world, store: new FakeStore(world), engineFor: engineFor(world) };
}
