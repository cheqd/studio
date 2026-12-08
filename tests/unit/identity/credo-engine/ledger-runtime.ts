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
	/** How many times a DID document was read from the ledger. */
	didReads = 0;
	/** Awaited before a DID update is broadcast, so a test can hold one while another request runs. */
	beforeUpdate: (() => Promise<void>) | undefined;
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
			const metadata = new Map(input.version ? [[WRITTEN_DID_VERSION, input.version]] : []);
			this.records.set(did, { didDocument: clone(input.didDocument), keys: [...keys.values()], metadata });
		};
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
					return session.updateDid(input);
				},
				createResource: async (did, resource) => {
					if (this.failPublish) return { state: 'failed', reason: this.failPublish };
					const text = new TextDecoder().decode(resource.data as Uint8Array);
					this.published.push({
						did,
						id: resource.id,
						name: resource.name,
						type: resource.resourceType,
						text,
					});
					return { state: 'finished' };
				},
				statusLists: createStatusListSession(this.tenantAgent() as never),
			})
		);
	}

	async resolveDid(did: string) {
		this.didReads++;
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
