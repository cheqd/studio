import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { jest } from '@jest/globals';
import type { AgentContext, DependencyManager, Module } from '@credo-ts/core';
import type { IIdentifier } from '@veramo/core';
import { bases } from 'multiformats/basics';
import { customer, FakeStore } from '../credo-engine/fakes.js';

/**
 * Gate T3 (interop vectors): both identity engines in one process, over one in-memory cheqd ledger and one key store,
 * with no network, no Postgres and no Askar.
 *
 * What is real: Studio's Veramo agent (`Veramo.instance`, the cheqd plugin, the did:cheqd resolver, the JSON-LD suites
 * and contexts) and Studio's Credo engine (`CredoEngine` on `createCredoRuntime`: tenants, KMS, resolver, document
 * loader). All signing, encoding and verifying is the code production runs.
 *
 * What is replaced, each at the edge of the process:
 * - the ledger: DID documents are kept in the protobuf form the chain stores. Credo reads them through the cheqd SDK's
 *   own conversion, and Veramo reads the same conversion as the public resolver's answer;
 * - Askar, which stores Credo's records: an in-memory store, as unit tests may not load it (docs/testing-askar.md);
 * - outbound fetches: only the JSON-LD contexts in `REMOTE_CONTEXTS` are answered, from bundled copies.
 */

// Read when the Studio modules are first imported. CI sets these to real services.
process.env.RESOLVER_URL = 'https://resolver.cheqd.net/1.0/identifiers/';
process.env.ENABLE_VERIDA_CONNECTOR = 'false';

export const RESOLVER = process.env.RESOLVER_URL;
export const V1 = 'https://www.w3.org/2018/credentials/v1';
export const V2 = 'https://www.w3.org/ns/credentials/v2';
export const SCHEMA_ORG = 'https://schema.org';
export const alice = customer('alice');

// biome-ignore lint/suspicious/noExplicitAny: credentials, lists and DID documents are edited freely by the tests
export type Json = any;
export type MethodType = 'Ed25519VerificationKey2018' | 'Ed25519VerificationKey2020' | 'JsonWebKey2020';
export type KeySpec = { type: MethodType; curve?: 'Ed25519' | 'Secp256r1' };

export const fixture = (name: string): Json =>
	JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

interface LedgerResource {
	metadata: Json;
	data: Uint8Array;
}

/** Remote documents by URL: what a fetch of the address returns. Anything else fails as an unreachable host does. */
const REMOTE_CONTEXTS = new Map<string, unknown>();
const SCHEMA_ORG_DOCUMENT = 'https://schema.org/docs/jsonldcontext.jsonld';
/** What https://schema.org publishes: the saved copy unless a test sets another, or null for a site that is down. */
export const schemaOrgSite: { publishes: object | null; reads: number } = { publishes: null, reads: 0 };
/** Every URL an engine tried to fetch that is not answered here. */
export const refusedFetches: string[] = [];

const actualSafeFetch = await import('../../../../src/helpers/safe-fetch.js');
jest.unstable_mockModule('../../../../src/helpers/safe-fetch.js', () => ({
	...actualSafeFetch,
	safeFetch: async (url: string) => {
		if (url === SCHEMA_ORG_DOCUMENT) schemaOrgSite.reads++;
		if (url.startsWith(SCHEMA_ORG) && !schemaOrgSite.publishes) throw new Error('unreachable');
		if (url === SCHEMA_ORG) {
			// The site answers with a web page that links to the context
			const link = '</docs/jsonldcontext.jsonld>; rel="alternate"; type="application/ld+json"';
			return { status: 200, headers: { 'content-type': 'text/html', link }, body: new Uint8Array(), url };
		}
		const document = url === SCHEMA_ORG_DOCUMENT ? schemaOrgSite.publishes : REMOTE_CONTEXTS.get(url);
		if (!document) {
			refusedFetches.push(url);
			throw new Error('The remote resource could not be fetched');
		}
		return {
			status: 200,
			headers: { 'content-type': 'application/ld+json' },
			body: new TextEncoder().encode(JSON.stringify(document)),
			url,
		};
	},
}));

const { InjectionSymbols } = await import('@credo-ts/core');
const { InMemoryStorageService } = await import('../credo-key-storage/InMemoryStorageService.js');

class InMemoryAskarModule implements Module {
	private readonly storage = new InMemoryStorageService();
	register(dependencyManager: DependencyManager) {
		dependencyManager.registerInstance(InjectionSymbols.StorageService, this.storage);
	}
	async onProvisionContext(agentContext: AgentContext) {
		this.storage.createRecordsForContext(agentContext);
	}
	async onDeleteContext(agentContext: AgentContext) {
		this.storage.deleteRecordsForContext(agentContext);
	}
}
jest.unstable_mockModule('../../../../src/services/identity/engine/credo/askar-native.js', () => ({
	loadAskar: async () => ({
		AskarModule: InMemoryAskarModule,
		AskarMultiWalletDatabaseScheme: { ProfilePerWallet: 'ProfilePerWallet' },
		KdfMethod: { Raw: 'raw' },
		StoreKeyMethod: class {},
		Store: { open: async () => ({ close: async () => undefined }) },
	}),
}));

const { DIDModule } = await import('@cheqd/sdk');
const { CheqdDIDProvider, setOutboundFetch } = await import('@cheqd/did-provider-cheqd');
const { CheqdLedgerService } = await import('@credo-ts/cheqd');
const { Entities, PrivateKeyStore } = await import('@veramo/data-store');
const { KeyManagementSystem, SecretBox } = await import('@veramo/kms-local');
const { LdDefaultContexts } = await import('@veramo/credential-ld');
const { DataSource } = await import('typeorm');
const { savedSchemaOrg } = await import('../../../../src/helpers/schema-org/copies.js');
schemaOrgSite.publishes = savedSchemaOrg;
const { LdStatusContexts } = await import('../../../../src/helpers/ld-status-contexts.js');
const { fetchOnce } = await import('../../../../src/services/identity/providers/studio/resolve-once.js');
const { Veramo } = await import('../../../../src/services/identity/providers/studio/agent.js');
const { createCredoRuntime } = await import('../../../../src/services/identity/engine/credo/credo-runtime.js');
const { CredoEngine } = await import('../../../../src/services/identity/engine/credo/credo-engine.js');
const { generateKeyMaterial, keyMaterialFromPrivateKeyHex } =
	await import('../../../../src/services/identity/engine/credo/key-material.js');
const { jwkToVeramoKey } = await import('../../../../src/services/identity/credo/keyConversion.js');
const { CheqdW3CVerifiableCredential } = await import('../../../../src/services/w3c-credential.js');
const { CheqdW3CVerifiablePresentation } = await import('../../../../src/services/w3c-presentation.js');

// ------------------------------------------------------------------------------------------------------- ledger

export class Ledger {
	private readonly documents = new Map<string, Json>();
	readonly deactivated = new Set<string>();
	private readonly resources = new Map<string, LedgerResource[]>(); // by collection id, oldest first

	async putDocument(document: Json) {
		const { valid, error, protobufVerificationMethod, protobufService } =
			await DIDModule.validateSpecCompliantPayload(document);
		if (!valid) throw new Error(error);
		const list = (value: unknown) => structuredClone(value ?? []);
		this.documents.set(document.id, {
			context: list(document['@context']),
			id: document.id,
			controller: list(document.controller),
			verificationMethod: protobufVerificationMethod,
			authentication: list(document.authentication),
			assertionMethod: list(document.assertionMethod),
			capabilityInvocation: [],
			capabilityDelegation: [],
			keyAgreement: [],
			service: protobufService ?? [],
			alsoKnownAs: list(document.alsoKnownAs),
		});
	}

	/** The services of a DID in the form the chain stores. */
	services(did: string): Json[] {
		return structuredClone(this.documents.get(did)?.service ?? []);
	}

	async document(did: string): Promise<Json> {
		const stored = this.documents.get(did);
		if (!stored) throw new Error(`DID Doc not found: ${did}`);
		return DIDModule.toSpecCompliantPayload(structuredClone(stored));
	}

	putResource(did: string, payload: { id?: string; name: string; resourceType: string; data: Uint8Array }) {
		const collectionId = did.split(':')[3];
		const versions = this.resources.get(collectionId) ?? [];
		this.resources.set(collectionId, versions);
		versions.push({
			metadata: {
				id: payload.id ?? randomUUID(),
				collectionId,
				name: payload.name,
				resourceType: payload.resourceType,
				version: `${versions.length + 1}`,
				mediaType: 'application/json',
				created: new Date(Date.UTC(2026, 0, 1) + versions.length * 1000),
				checksum: '',
				alsoKnownAs: [],
				previousVersionId: '',
				nextVersionId: '',
			},
			data: payload.data,
		});
	}

	find(did: string, by: { id: string } | { name: string; type: string }): LedgerResource {
		const found = (this.resources.get(did.split(':')[3]) ?? []).filter(({ metadata }) =>
			'id' in by ? metadata.id === by.id : metadata.name === by.name && metadata.resourceType === by.type
		);
		if (found.length === 0) throw new Error('resource not found');
		return found[found.length - 1];
	}

	/** The stored content of the latest version of a list. */
	content(did: string, name: string, type: string): Json {
		return JSON.parse(new TextDecoder().decode(this.find(did, { name, type }).data));
	}

	/** Publishes `edit` of the latest version as the next one, as only a controller of the DID can. */
	edit(did: string, name: string, type: string, edit: (content: Json) => void) {
		const content = this.content(did, name, type);
		edit(content);
		this.putResource(did, { name, resourceType: type, data: new TextEncoder().encode(JSON.stringify(content)) });
	}

	all(did: string) {
		return this.resources.get(did.split(':')[3]) ?? [];
	}
}

export const ledger = new Ledger();

/** The public resolver, for the Veramo engine. */
const resolver = async (url: string | URL) => {
	const target = String(url);
	if (!target.startsWith(RESOLVER)) {
		refusedFetches.push(target);
		throw new Error(`No network in this test: ${target}`);
	}
	const [didUrl] = target.slice(RESOLVER.length).split('#');
	const did = didUrl.split(/[/?]/)[0];
	if (didUrl === did) return Response.json(await ledger.document(did));
	if (didUrl.endsWith('/metadata')) {
		return Response.json({
			didDocumentMetadata: {
				linkedResourceMetadata: ledger.all(did).map(({ metadata }) => ({
					resourceURI: `${did}/resources/${metadata.id}`,
					resourceCollectionId: metadata.collectionId,
					resourceId: metadata.id,
					resourceName: metadata.name,
					resourceType: metadata.resourceType,
					nextVersionId: null,
				})),
			},
		});
	}
	const query = new URL(`${RESOLVER}${didUrl}`).searchParams;
	const name = query.get('resourceName') as string;
	return Response.json(ledger.content(did, name, query.get('resourceType') as string));
};
setOutboundFetch(fetchOnce(resolver));

/** The chain, for the Credo engine: only the calls that leave the process are replaced. */
Object.assign(CheqdLedgerService.prototype, {
	async create(_context: unknown, document: Json) {
		await ledger.putDocument(document);
		return { code: 0, transactionHash: 'in-memory' };
	},
	async update(_context: unknown, document: Json) {
		await ledger.putDocument(document);
		return { code: 0, transactionHash: 'in-memory' };
	},
	async resolve(did: string) {
		return {
			didDocument: await ledger.document(did),
			didDocumentMetadata: { deactivated: ledger.deactivated.has(did) },
		};
	},
	async resolveCollectionResources(did: string) {
		return { resources: ledger.all(did).map(({ metadata }) => metadata) };
	},
	async createResource(_context: unknown, did: string, payload: Json) {
		ledger.putResource(did, payload);
		return { code: 0, transactionHash: 'in-memory' };
	},
	async resolveResource(did: string, _collection: string, id: string) {
		const { data, metadata } = ledger.find(did, { id });
		return { resource: { data }, metadata };
	},
	async resolveLatestResource(did: string, _collection: string, name: string, type: string) {
		const { data, metadata } = ledger.find(did, { name, type });
		return { resource: { data }, metadata };
	},
});

// ------------------------------------------------------------------------------------------------------ engines

export interface Did {
	did: string;
	/** Public key hex (and key id) of each key, in document order */
	keys: string[];
}

/** One key store and one set of tables for both engines, as in production. */
export async function startEngines() {
	for (const [url, document] of [...LdDefaultContexts, ...LdStatusContexts]) {
		// The address Studio's Veramo plugin uses for StatusList2021 does not exist on the web (ld-status-contexts.ts)
		if (url !== 'https://w3id.org/vc-status-list-2021/v1') REMOTE_CONTEXTS.set(url, document);
	}

	const db = await new DataSource({ type: 'sqljs', synchronize: true, entities: Entities }).initialize();
	const privateKeyStore = new PrivateKeyStore(db, new SecretBox('0'.repeat(64)));
	const kms = new KeyManagementSystem(privateKeyStore);
	const store = new FakeStore();
	for (const network of ['testnet', 'mainnet']) store.addPayer('alice', network);

	// The cheqd plugin's own provider. Only the broadcast is replaced.
	const writeDocument = async (_signatures: unknown, document: Json) => {
		await ledger.putDocument(document);
		return { code: 0 };
	};
	const provider = (network: 'testnet' | 'mainnet') =>
		Object.assign(Object.create(CheqdDIDProvider.prototype), {
			network,
			defaultKms: 'postgres',
			dkgOptions: { chain: 'cosmos', network: 'datil-test' },
			getWalletAccounts: async () => [{ address: 'cheqd1rnr5jrt4exl0samwj0yegv99jeskl0hsxmcz96' }],
			getCheqdSDK: async () => ({ createDidDocTx: writeDocument, updateDidDocTx: writeDocument }),
			createResource: async ({ options }: Json) => {
				ledger.putResource(`did:cheqd:${network}:${options.payload.collectionId}`, options.payload);
				return true;
			},
		});
	const providers = { testnet: provider('testnet'), mainnet: provider('mainnet') };
	const agent = Veramo.instance.createVeramoAgent({
		dbConnection: db,
		kms: { postgres: kms },
		providers: { 'did:cheqd:testnet': providers.testnet, 'did:cheqd:mainnet': providers.mainnet } as never,
		cheqdProviders: Object.values(providers) as never,
		enableCredential: true,
		enableResolver: true,
	});

	const runtime = await createCredoRuntime({
		privateKeyStore,
		onKeyCreated: async () => undefined,
		resolvePayer: async () => {
			throw new Error('nothing here pays for a write');
		},
		storage: {
			database: { host: 'none', port: 1, name: 'none', user: 'none', password: 'none', sslMode: 'disable' },
			storeKey: 'none',
			pool: { maxConnections: 1, idleTimeout: 1, connectTimeout: 1 },
		},
		networks: [{ network: 'testnet' }, { network: 'mainnet' }],
	});
	const engine = new CredoEngine({
		store,
		runtime,
		withPayerLock: (_address, work) => work(),
		resolverUrl: RESOLVER,
		ledgerSleep: async () => undefined,
	});

	/** A document in the layout Studio writes: every key for authentication and assertion. */
	function build(did: string, specs: KeySpec[], publicKeys: { hex: string; jwk: Json }[]): Json {
		const base58 = (bytes: number[]) => bases.base58btc.encode(new Uint8Array(bytes));
		const verificationMethod = specs.map(({ type }, index) => {
			const raw = [...Buffer.from(publicKeys[index].hex, 'hex')];
			const { kty, crv, x, y } = publicKeys[index].jwk;
			return {
				id: `${did}#key-${index + 1}`,
				type,
				controller: did,
				...(type === 'Ed25519VerificationKey2018' ? { publicKeyBase58: base58(raw).slice(1) } : {}),
				...(type === 'Ed25519VerificationKey2020' ? { publicKeyMultibase: base58([0xed, 0x01, ...raw]) } : {}),
				...(type === 'JsonWebKey2020' ? { publicKeyJwk: { kty, crv, x, ...(y ? { y } : {}) } } : {}),
			};
		});
		const ids = verificationMethod.map(({ id }) => id);
		return {
			'@context': ['https://www.w3.org/ns/did/v1'],
			id: did,
			controller: [did],
			verificationMethod,
			authentication: ids,
			assertionMethod: ids,
		};
	}

	const newDid = (network = 'testnet') => `did:cheqd:${network}:${randomUUID()}`;

	/** A DID the Veramo engine holds. `edit` changes the document before it is written. */
	async function veramoDid(specs: KeySpec[], edit: (document: Json) => void = () => undefined): Promise<Did> {
		const did = newDid();
		const keys = specs.map(({ curve }) => generateKeyMaterial(curve ?? 'Ed25519'));
		const document = build(
			did,
			specs,
			keys.map((key) => ({ hex: key.publicKeyHex, jwk: key.privateJwk }))
		);
		edit(document);
		await ledger.putDocument(document);
		const identifier: IIdentifier = await agent.didManagerImport({
			did,
			provider: 'did:cheqd:testnet',
			controllerKeyId: keys[0].kid,
			keys: keys.map((key) => ({
				kid: key.kid,
				kms: 'postgres',
				...(jwkToVeramoKey(key.privateJwk as never) as { type: 'Ed25519'; privateKeyHex: string }),
			})),
		});
		return { did: identifier.did, keys: keys.map((key) => key.kid) };
	}

	/** A DID created through the Credo engine, with the keys given. */
	async function credoDid(specs: KeySpec[]): Promise<Did> {
		const did = newDid();
		const keys: string[] = [];
		const publicKeys: { hex: string; jwk: Json }[] = [];
		for (const { curve } of specs) {
			const { kid } = await engine.createKey(curve ?? 'Ed25519', alice);
			const stored = await privateKeyStore.getKey({ alias: kid });
			const { privateJwk } = keyMaterialFromPrivateKeyHex(curve ?? 'Ed25519', stored.privateKeyHex);
			keys.push(kid);
			publicKeys.push({ hex: kid, jwk: privateJwk });
		}
		await engine.createDid('testnet', build(did, specs, publicKeys), alice);
		return { did, keys };
	}

	/** Gives the Credo engine a DID the Veramo engine holds, through the engine's own `/did/import` path. */
	async function importIntoCredo({ did, keys }: Did) {
		for (const kid of keys) {
			const { type } = await privateKeyStore.getKey({ alias: kid });
			await store.insertOwnedKey('alice', { kid, type, publicKeyHex: kid, kms: 'postgres' });
		}
		await engine.importDid(did, [], undefined, alice);
	}

	/** Makes alice the owner of a DID whose keys nobody here holds, so that Credo will check its lists for her. */
	const importMainnetDid = (did: string) =>
		store.saveIdentifier('alice', { did, provider: 'did:cheqd:mainnet', keyIds: [], services: [] });

	/** Lets the Veramo engine sign for a DID created on Credo: both engines read the same tables in production. */
	async function shareWithVeramo({ did, keys }: Did) {
		const stored = await Promise.all(keys.map((kid) => privateKeyStore.getKey({ alias: kid })));
		for (const kid of keys) await privateKeyStore.deleteKey({ alias: kid });
		await agent.didManagerImport({
			did,
			provider: 'did:cheqd:testnet',
			controllerKeyId: keys[0],
			keys: stored.map(({ type, privateKeyHex }, index) => ({
				kid: keys[index],
				kms: 'postgres',
				type,
				privateKeyHex,
			})),
		});
	}

	const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
	const failed = (error: unknown): Json => ({
		verified: false,
		threw: true,
		error: { message: errorMessage(error) },
	});

	return {
		agent,
		engine,
		privateKeyStore,
		veramoDid,
		credoDid,
		importIntoCredo,
		importMainnetDid,
		shareWithVeramo,
		/** Each engine as Studio calls it. Verifying hands over a copy: Veramo's path edits what it is given. */
		veramo: {
			issue: (payload: Json, format: 'jwt' | 'jsonld' = 'jwt', status: Json = null): Promise<Json> =>
				Veramo.instance.issueCredential(agent, structuredClone(payload), format, status),
			present: (payload: Json, options: Json = {}): Promise<Json> =>
				Veramo.instance.createPresentation(agent, structuredClone(payload), options),
			verify: (credential: Json, options: Json = {}): Promise<Json> =>
				Veramo.instance.verifyCredential(agent, structuredClone(credential), options).catch(failed),
			/** As the controller does it: through Studio's presentation wrapper. */
			verifyPresentation: (presentation: Json, options: Json = {}): Promise<Json> =>
				Veramo.instance
					.verifyPresentation(
						agent,
						new CheqdW3CVerifiablePresentation(structuredClone(presentation)) as never,
						options
					)
					.catch(failed),
			lists: Veramo.instance,
		},
		credo: {
			issue: (payload: Json, format: 'jwt' | 'jsonld' = 'jwt', status: Json = null): Promise<Json> =>
				engine.createCredential(structuredClone(payload), format, status, alice),
			present: (payload: Json, options: Json = {}): Promise<Json> =>
				engine.createPresentation(structuredClone(payload), options, alice),
			verify: (credential: Json, options: Json = {}): Promise<Json> =>
				engine.verifyCredential(structuredClone(credential), options, alice).catch(failed),
			verifyPresentation: (presentation: Json, options: Json = {}): Promise<Json> =>
				engine
					.verifyPresentation(
						new CheqdW3CVerifiablePresentation(structuredClone(presentation)) as never,
						options,
						alice
					)
					.catch(failed),
		},
		asController: (credential: Json) => new CheqdW3CVerifiableCredential(structuredClone(credential)),
		async stop() {
			await runtime.shutdown();
			await db.destroy();
		},
	};
}

export type Engines = Awaited<ReturnType<typeof startEngines>>;

// ------------------------------------------------------------------------------------------------------ vectors

/** A credential as `POST /credential/issue` hands it to either engine. */
export const payload = (issuer: string, subject: string, contexts: string[] = [V1, SCHEMA_ORG]): Json => ({
	'@context': contexts,
	type: ['Person', 'VerifiableCredential'],
	issuer: { id: issuer },
	credentialSubject: { id: subject, name: 'Ada' },
	issuanceDate: '2026-01-02T03:04:05.000Z',
});

export const jwtOf = (signed: Json): string => signed.proof.jwt;
export const jwtHeader = (signed: Json): Json =>
	JSON.parse(Buffer.from(jwtOf(signed).split('.')[0], 'base64url').toString());

/** Why a verification failed, with the messages that the JSON-LD libraries nest. */
export const reasonOf = ({ error }: Json): string =>
	[error?.message, ...(error?.errors ?? []).map((nested: Error) => nested.message)].join(' ');

/** The compact JWT with its payload changed and its signature kept. */
export function tamperJwt(compact: string, edit: (payload: Json) => void): string {
	const [header, body, signature] = compact.split('.');
	const decoded = JSON.parse(Buffer.from(body, 'base64url').toString());
	edit(decoded);
	return [header, Buffer.from(JSON.stringify(decoded)).toString('base64url'), signature].join('.');
}

/** Swaps the first verification method's key for another one, as a verifier would see a wrong key. */
export async function replaceKey({ did }: Did, other: Did) {
	const document = await ledger.document(did);
	const { id, controller } = document.verificationMethod[0];
	document.verificationMethod[0] = { ...(await ledger.document(other.did)).verificationMethod[0], id, controller };
	await ledger.putDocument(document);
}
