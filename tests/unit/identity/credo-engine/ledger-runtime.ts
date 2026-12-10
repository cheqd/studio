import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import {
	DidDocument,
	DidRepository,
	DidsApi,
	JsonTransformer,
	JwsService,
	Kms,
	TokenStatusListService,
} from '@credo-ts/core';
import type { WrittenDidVersion } from '../../../../src/services/identity/engine/credo/did-record.js';
import {
	createStatusListSession,
	WRITTEN_DID_VERSION,
} from '../../../../src/services/identity/engine/credo/status-lists-session.js';
import type { CredoTenantSession, DidKeyLink } from '../../../../src/services/identity/engine/credo/ports.js';
import type { EngineDidDocument } from '../../../../src/services/identity/engine/types.js';
import { authenticationMethods } from '../../../../src/services/identity/engine/credo/key-material.js';
import { FakeRuntime } from './fakes.js';

const clone = <T>(value: T): T => structuredClone(value);

export interface DidVersion {
	didDocument: EngineDidDocument;
	versionId: string;
	updated: string;
}
interface DidRecordLike {
	didDocument: EngineDidDocument;
	keys: DidKeyLink[];
	metadata: Map<string, WrittenDidVersion>;
	updatedAt: Date;
}

/**
 * A runtime over a ledger in memory: every version of each DID document and resource, and the tenant's record of each DID.
 * Lists are signed by Credo's own Token Status List, JWS and DID record code behind Studio's session.
 */
export class LedgerRuntime extends FakeRuntime {
	/** Every version of every DID document, oldest first. */
	versions = new Map<string, DidVersion[]>();
	records = new Map<string, DidRecordLike>();
	/** Every version of every resource, oldest first. */
	published: { did: string; id: string; name: string; type: string; text: string }[] = [];
	/** Documents that the next reads of the ledger answer with, as a node that is behind would. */
	behind: DidVersion[] = [];
	/** The DIDs whose document was read from the ledger, in order. */
	didReads: string[] = [];
	/** Awaited before a DID update is broadcast, so a test can hold one while another request runs. */
	beforeUpdate: (() => Promise<void>) | undefined;
	/** Set to have the next DID update reach the ledger and then fail before the tenant's record is saved. */
	loseNextRecord = false;
	/**
	 * Set to have the next resource go unheard of: it is on the ledger already, or is still on its way. One on its way lands
	 * with `arrive`, unless another was published first: both have the payer's next sequence number.
	 */
	loseNextPublish: 'landed' | 'on its way' | undefined;
	arrive = () => undefined as void;
	/** Set to make publishing fail. */
	failPublish: string | undefined;

	private kms = {
		getPublicKey: async ({ keyId }: { keyId: string }) => {
			const { d: _private, ...jwk } = this.privateJwk(keyId);
			return { ...jwk, kid: keyId };
		},
		sign: async ({ keyId, data }: { keyId: string; data: Uint8Array }) => {
			const jwk = this.privateJwk(keyId);
			const key = createPrivateKey({ key: jwk as never, format: 'jwk' });
			const signature =
				jwk.crv === 'P-256' ? sign('sha256', data, { key, dsaEncoding: 'ieee-p1363' }) : sign(null, data, key);
			return { signature: new Uint8Array(signature) };
		},
	};

	private privateJwk(keyId: string) {
		const found = this.imported.find((key) => key.keyId === keyId);
		if (!found) throw new Error(`key ${keyId} is not in the key store`);
		return found.privateJwk;
	}

	private tenantAgent() {
		const record = async (did: string) => {
			const found = this.records.get(did);
			return found && { ...found, did, didDocument: JsonTransformer.fromJSON(found.didDocument, DidDocument) };
		};
		const repository = {
			findCreatedDid: (_context: unknown, did: string) => record(did),
			getCreatedDids: async (_context: unknown, { did }: { did: string }) => [await record(did)].filter(Boolean),
		};
		const context = {} as { dependencyManager: unknown };
		const services = new Map<unknown, unknown>([
			[DidRepository, repository],
			[
				DidsApi,
				new DidsApi({} as never, {} as never, repository as never, context as never, {} as never, {} as never),
			],
			[Kms.KeyManagementApi, this.kms],
			[JwsService, new JwsService()],
		]);
		context.dependencyManager = { resolve: (token: unknown) => services.get(token) };
		const lists = new TokenStatusListService();
		return {
			context,
			dependencyManager: context.dependencyManager,
			modules: {},
			tokenStatusList: {
				createTokenStatusList: (options: never) => lists.createTokenStatusList(context as never, options),
				updateTokenStatusList: (options: never) => lists.updateTokenStatusList(context as never, options),
			},
		};
	}

	/** The document of a DID as the ledger has it now. */
	document(did: string): EngineDidDocument {
		return clone(this.versions.get(did)!.at(-1)!.didDocument);
	}

	/** Adds a version, a block later than the one before. */
	publish(didDocument: EngineDidDocument, versionId: string = randomUUID()) {
		const versions = this.versions.get(didDocument.id) ?? [];
		const updated = new Date(Date.UTC(2026, 0, 1) + versions.length * 6000).toISOString();
		this.versions.set(didDocument.id, [...versions, { didDocument: clone(didDocument), versionId, updated }]);
	}

	async withTenant<T>(tenantId: string, work: (session: CredoTenantSession) => Promise<T>) {
		const write = (input: { didDocument: EngineDidDocument; keys: DidKeyLink[]; version?: WrittenDidVersion }) => {
			const did = input.didDocument.id;
			const keys = new Map(
				[...(this.records.get(did)?.keys ?? []), ...input.keys].map((k) => [k.didDocumentRelativeKeyId, k])
			);
			this.publish(input.didDocument, input.version?.versionId);
			if (!this.loseNextRecord) record(input.didDocument, [...keys.values()], input.version);
		};
		/** Saved a second after the ledger recorded the latest version. */
		const record = (didDocument: EngineDidDocument, keys: DidKeyLink[], version?: WrittenDidVersion) => {
			const updatedAt = new Date(Date.parse(this.versions.get(didDocument.id)!.at(-1)!.updated) + 1000);
			const metadata = new Map(version ? [[WRITTEN_DID_VERSION, version]] : []);
			this.records.set(didDocument.id, { didDocument: clone(didDocument), keys, metadata, updatedAt });
		};
		/** As Credo's registrar, which signs a resource with the recorded key of each authentication method on the ledger. */
		const canSign = (did: string) =>
			authenticationMethods(this.document(did)).every((method) =>
				this.records
					.get(did)
					?.keys.some(
						(key) =>
							key.didDocumentRelativeKeyId === method.relativeId && key.kmsKeyId === method.publicKeyHex
					)
			);
		return super.withTenant(tenantId, (session) =>
			work({
				...session,
				createDid: async (input) => {
					write(input);
					return session.createDid(input);
				},
				updateDid: async (input) => {
					await this.beforeUpdate?.();
					write(input);
					if (this.loseNextRecord) {
						this.loseNextRecord = false;
						return { state: 'failed', reason: 'unknownError: the transaction was not found in time' };
					}
					return session.updateDid(input);
				},
				createResource: async (did, resource) => {
					if (this.failPublish) return { state: 'failed', reason: this.failPublish };
					if (!canSign(did)) return { state: 'failed', reason: 'unknownError: key not found' };
					const text = new TextDecoder().decode(resource.data as Uint8Array);
					const { id, name, resourceType: type } = resource;
					const land = () => {
						this.arrive = () => undefined;
						this.published.push({ did, id, name, type, text });
					};
					const lost = this.loseNextPublish;
					this.loseNextPublish = undefined;
					if (lost === 'on its way') this.arrive = land;
					else land();
					if (lost) return { state: 'failed', reason: 'unknownError: the transaction was not found in time' };
					return { state: 'finished' };
				},
				importDid: async (input) => {
					record(input.didDocument, input.keys, input.version);
					return session.importDid(input);
				},
				statusLists: createStatusListSession(this.tenantAgent() as never),
			})
		);
	}

	async resolveDid(did: string) {
		this.didReads.push(did);
		const found = this.behind.shift() ?? this.versions.get(did)?.at(-1);
		const { didDocument = null, ...didDocumentMetadata } = clone(found) ?? {};
		return { didDocument, didDocumentMetadata, didResolutionMetadata: {} };
	}
	async readTokenStatusList(did: string, name: string) {
		const found = this.published.filter((r) => r.did === did && r.name === name).at(-1);
		return found
			? {
					format: 'jwt' as const,
					statusList: found.text,
					resourceId: found.id,
					version: 'v',
					created: new Date(0),
				}
			: null;
	}
	async readResource(url: string) {
		const name = /resourceName=([^&]+)/.exec(url)?.[1];
		const found = this.published.filter((r) => (name ? r.name === name : url.endsWith(r.id))).at(-1);
		if (!found) return { error: 'notFound' };
		const meta = { id: found.id, collectionId: 'c', name: found.name, version: 'v', mediaType: 'application/json' };
		return { resource: JSON.parse(found.text), resourceMetadata: { ...meta, resourceType: found.type } };
	}
}
