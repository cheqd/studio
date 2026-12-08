import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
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
import { decodeBitstring, getBitstringStatus } from '@credo-ts/cheqd';
import { CredentialPlugin } from '@veramo/credential-w3c';
import { Cheqd } from '@cheqd/did-provider-cheqd';
import { AgentService } from '../../../../src/services/agent/agent-service.js';
import { documentWithNewKey } from '../../../../src/services/agent/agent-keys.js';
import { CredoEngine } from '../../../../src/services/identity/engine/credo/credo-engine.js';
import { createStatusListSession } from '../../../../src/services/identity/engine/credo/status-lists-session.js';
import type { CredoTenantSession, DidKeyLink } from '../../../../src/services/identity/engine/credo/ports.js';
import type { EngineDidDocument } from '../../../../src/services/identity/engine/types.js';
import { mapEngineError } from '../../../../src/helpers/engine-errors.js';
import { kyaOsRelyingParty } from '../../../helpers/kya-os-verifier.js';
import { FakeStore as FakeAgentStore, World } from '../../agent/fakes.js';
import { customer, FakeRuntime, FakeStore } from './fakes.js';

/**
 * Status lists of a DID whose keys change. The lists are made by Credo's own Token Status List, JWS and DID record code
 * behind Studio's session, published to a ledger in memory, and read back by a verifier that resolves the DID document.
 */
const alice = customer('alice');
const clone = <T>(value: T): T => structuredClone(value);

class LedgerRuntime extends FakeRuntime {
	documents = new Map<string, EngineDidDocument>();
	records = new Map<string, { didDocument: EngineDidDocument; keys: DidKeyLink[] }>();
	/** Every version of every resource, oldest first. */
	published: { did: string; id: string; name: string; type: string; text: string }[] = [];
	/** Documents that the next reads of the ledger answer with, as a node that is behind would. */
	behind: EngineDidDocument[] = [];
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

	async withTenant<T>(tenantId: string, work: (session: CredoTenantSession) => Promise<T>) {
		const write = (input: { didDocument: EngineDidDocument; keys: DidKeyLink[] }) => {
			const did = input.didDocument.id;
			const keys = new Map(
				[...(this.records.get(did)?.keys ?? []), ...input.keys].map((k) => [k.didDocumentRelativeKeyId, k])
			);
			this.documents.set(did, clone(input.didDocument));
			this.records.set(did, { didDocument: clone(input.didDocument), keys: [...keys.values()] });
		};
		return super.withTenant(tenantId, (session) =>
			work({
				...session,
				createDid: async (input) => {
					write(input);
					return session.createDid(input);
				},
				updateDid: async (input) => {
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
		const didDocument = clone(this.behind.shift() ?? this.documents.get(did) ?? null);
		return { didDocument, didDocumentMetadata: {}, didResolutionMetadata: {} };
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

let store: FakeStore;
let runtime: LedgerRuntime;
let engine: CredoEngine;
let agents: AgentService;
let agentStore: FakeAgentStore;
let bitstrings: string[];
let pauses: number;
let failLookup: boolean;

beforeEach(() => {
	store = new FakeStore();
	store.addPayer('alice', 'testnet');
	runtime = new LedgerRuntime();
	agentStore = new FakeAgentStore(new World());
	bitstrings = [];
	pauses = 0;
	failLookup = false;
	engine = new CredoEngine({
		store,
		runtime,
		withPayerLock: async (_address, work) => work(),
		statusListOwnership: {
			countClaimedByOthers: async () => 0,
			isDelegationList: async () => false,
			signedLists: async (_customerId, did) => {
				if (failLookup) throw new Error('database gone');
				return [
					...[...agentStore.lists.values()]
						.filter((list) => list.issuerDid === did)
						.map(({ name, format }) => ({ name, type: format })),
					...bitstrings.map((name) => ({ name, type: 'BitstringStatusListCredential' })),
				];
			},
		},
		statusListSleep: async () => void pauses++,
	});
	agents = new AgentService({ store: agentStore, engineFor: async () => engine, statusListSize: 64 });
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
	jest.restoreAllMocks();
});

/** An agent with a payment address, so with a list under its own DID. */
async function agentWithList() {
	const agent = await agents.register(alice, { name: 'a', network: 'testnet' });
	const account = `eip155:8453:0x${randomUUID().replaceAll('-', '')}00000000`;
	const { binding } = await agents.bindPaymentAddress(alice, agent.agentId, { account });
	const [list] = [...agentStore.lists.values()];
	return { agent, did: agent.did, binding, uri: list.uri };
}
const kidOf = (token: string) => JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString()).kid;
const latest = () => runtime.published.at(-1)!.text;
const rotate = (agentId: string, keyId: string) => agents.rotateKey(alice, agentId, { keyId, confirm: true });

describe('Token Status Lists of a DID whose key changes', () => {
	it('verify after a rotation, and after the next update', async () => {
		const { agent, did, binding, uri } = await agentWithList();
		expect(kidOf(latest())).toBe('#key-1');
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 0, verified: true });

		await rotate(agent.agentId, '#key-1');
		expect(kidOf(latest())).toBe('#key-3');
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 0, verified: true });

		await agents.revokePaymentAddress(alice, agent.agentId, binding.id);
		expect(kidOf(latest())).toBe('#key-3');
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 1, verified: true });
		expect(JSON.parse(Buffer.from(latest().split('.')[1], 'base64url').toString())).toMatchObject({
			iss: did,
			sub: uri,
		});
	});

	it('keep their statuses through a rotation, and are left alone when their key stays', async () => {
		const { agent, did, uri } = await agentWithList();
		await engine.setTokenStatus(did, uri, [{ index: 7, status: 2 }], alice);
		const before = runtime.published.length;
		await rotate(agent.agentId, '#key-2');
		expect(runtime.published).toHaveLength(before);
		await rotate(agent.agentId, '#key-1');
		expect(runtime.published).toHaveLength(before + 1);
		expect(await engine.getTokenStatus(uri, 7)).toEqual({ status: 2, verified: true });
	});

	it('are put right by the next update when an earlier version names a key that did not sign it', async () => {
		const { did, uri } = await agentWithList();
		const [header, ...rest] = latest().split('.');
		const wrong = { ...JSON.parse(Buffer.from(header, 'base64url').toString()), kid: '#key-9' };
		runtime.published.at(-1)!.text = [Buffer.from(JSON.stringify(wrong)).toString('base64url'), ...rest].join('.');
		expect((await engine.getTokenStatus(uri, 3)).verified).toBe(false);
		await engine.setTokenStatus(did, uri, [{ index: 3, status: 1 }], alice);
		expect(await engine.getTokenStatus(uri, 3)).toEqual({ status: 1, verified: true });

		// Also by an update that changes no status
		runtime.published.at(-1)!.text = latest().replace(
			/^[^.]+/,
			Buffer.from(JSON.stringify(wrong)).toString('base64url')
		);
		await engine.setTokenStatus(did, uri, [{ index: 3, status: 0 }], alice);
		expect(await engine.getTokenStatus(uri, 3)).toEqual({ status: 1, verified: true });
	});

	it.each(['a new key under the same id', 'the key removed'])('verify after a DID update: %s', async (change) => {
		const { did, uri } = await agentWithList();
		const document = clone(runtime.documents.get(did)!);
		const [first, second] = document.verificationMethod as Record<string, unknown>[];
		if (change === 'the key removed') {
			Object.assign(document, {
				verificationMethod: [second],
				authentication: [second.id],
				assertionMethod: [second.id],
			});
		} else {
			const key = await engine.createKey('Secp256r1', alice);
			const added = documentWithNewKey(document, {
				fragment: 'x',
				type: 'P-256',
				publicKeyHex: key.publicKeyHex,
			});
			first.publicKeyJwk = (added.verificationMethod as Record<string, unknown>[]).at(-1)!.publicKeyJwk;
		}
		await engine.updateDid(document, alice);
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 0, verified: true });
	});

	it('are signed by a linked key when the DID lists another held key for assertion only', async () => {
		const { did, uri } = await agentWithList();
		const key = await engine.createKey('Secp256r1', alice);
		const document = documentWithNewKey(clone(runtime.documents.get(did)!), {
			fragment: 'extra',
			type: 'P-256',
			publicKeyHex: key.publicKeyHex,
		});
		document.authentication = [`${did}#key-1`, `${did}#key-2`];
		document.assertionMethod = [`${did}#extra`, `${did}#key-1`];
		await engine.updateDid(document, alice);
		await engine.setTokenStatus(did, uri, [{ index: 2, status: 1 }], alice);
		expect(await engine.getTokenStatus(uri, 2)).toEqual({ status: 1, verified: true });
		const created = await engine.createTokenStatusList(did, { name: 'second' }, alice);
		expect(await engine.getTokenStatus(created.uri, 0)).toEqual({ status: 0, verified: true });
		const bits = { statusPurpose: 'revocation' };
		const list = await engine.createUnencryptedBitstringStatusList(did, { name: 'b' } as never, bits, alice);
		expect(list.created).toBe(true);
	});

	it('are not signed with the old key when the node that answers still has the old document', async () => {
		const { agent, did, uri } = await agentWithList();
		const old = clone(runtime.documents.get(did)!);
		await rotate(agent.agentId, '#key-1');
		runtime.behind = [old];
		await engine.setTokenStatus(did, uri, [{ index: 4, status: 1 }], alice);
		expect(kidOf(latest())).toBe('#key-2'); // in the old document and in the new one
		expect(await engine.getTokenStatus(uri, 4)).toEqual({ status: 1, verified: true });

		// A verifier that kept the old document reads it again before it gives up
		await rotate(agent.agentId, '#key-2');
		runtime.behind = [old];
		expect(await engine.getTokenStatus(uri, 4)).toEqual({ status: 1, verified: true });
	});

	it('wait for the ledger to show the update before they are signed', async () => {
		const { did, uri } = await agentWithList();
		const old = clone(runtime.documents.get(did)!);
		const key = await engine.createKey('Secp256r1', alice);
		const next = documentWithNewKey(
			old,
			{ fragment: 'key-3', type: 'P-256', publicKeyHex: key.publicKeyHex },
			`${did}#key-1`
		);
		runtime.behind = [old, old, old]; // the first is read by the update itself
		await engine.updateDid(next, alice);
		expect(pauses).toBe(2);
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 0, verified: true });
	});
});

describe('a rotation whose lists cannot be signed', () => {
	it('says the key is rotated and the lists are not, and the same request finishes them', async () => {
		const { agent, did, uri } = await agentWithList();
		const name = [...agentStore.lists.values()][0].name;
		runtime.failPublish = 'node unreachable';
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({
			status: 502,
			code: 'status_lists_not_signed',
			resumable: true,
			lists: [name],
			message: expect.stringMatching(/is updated on the ledger.*Send the same request again/),
		});
		// The rotation stands: recorded, with its new key kept
		expect(agentStore.events.map((event) => event.type)).toContain('key-rotated');
		expect(runtime.deletedKeys).toEqual([]);
		expect((await engine.getTokenStatus(uri, 0)).verified).toBe(false);

		// Still failing: still the truth, and nothing is rotated again
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({ code: 'status_lists_not_signed' });
		runtime.failPublish = undefined;
		expect(await rotate(agent.agentId, '#key-1')).toEqual({
			oldKeyId: `${did}#key-1`,
			newKeyId: `${did}#key-3`,
			didUpdate: { txHash: null },
		});
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 0, verified: true });
		expect(runtime.calls.filter((call) => call.method === 'updateDid')).toHaveLength(1);
		// Finished: from here it is a key that is already rotated
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({ status: 409 });
	});

	it('names a payer without funds as the reason', async () => {
		const { agent } = await agentWithList();
		runtime.failPublish = 'insufficient funds: spendable balance 1ncheq is smaller than 2ncheq';
		await expect(rotate(agent.agentId, '#key-1')).rejects.toThrow(/does not have enough CHEQ/);
	});

	it('says so too when the lists cannot be looked up', async () => {
		const { agent, uri } = await agentWithList();
		failLookup = true;
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({ code: 'status_lists_not_signed' });
		failLookup = false;
		await rotate(agent.agentId, '#key-1');
		expect((await engine.getTokenStatus(uri, 0)).verified).toBe(true);
	});

	it('is finished for a DID update by the same update', async () => {
		const { did, uri } = await agentWithList();
		const document = clone(runtime.documents.get(did)!);
		document.assertionMethod = document.authentication = [`${did}#key-2`];
		runtime.failPublish = 'node unreachable';
		await expect(engine.updateDid(document, alice)).rejects.toMatchObject({ code: 'status_lists_not_signed' });
		runtime.failPublish = undefined;
		await engine.updateDid(document, alice);
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 0, verified: true });
	});
});

describe('the proof of a Bitstring list whose key changes', () => {
	const veramo = new CredentialPlugin();
	const verified = async () => {
		const list = JSON.parse(latest()).bitstringStatusListCredential;
		const agent: any = {
			resolveDid: (args: { didUrl: string }) => runtime.resolveDid(args.didUrl.split(/[?#]/)[0]),
			verifyCredential: (args: any) => veramo.verifyCredential(args, { agent } as any),
		};
		const verify = (Cheqd.prototype as any).VerifyStatusListCredential;
		return (await verify.call(undefined, { credential: list }, { agent })).verified;
	};
	const list = async () => {
		const { did } = await agents.register(alice, { name: 'a', network: 'testnet' });
		await engine.createUnencryptedBitstringStatusList(
			did,
			{ name: 'bits' } as never,
			{ statusPurpose: 'revocation' },
			alice
		);
		const document = clone(runtime.documents.get(did)!);
		document.verificationMethod = (document.verificationMethod as { id: string }[]).slice(0, 1); // key-2 signed it
		document.authentication = document.assertionMethod = [`${did}#key-1`];
		return { did, document };
	};

	it('is signed again with a DID update that removes it', async () => {
		const { document } = await list();
		bitstrings = ['bits'];
		expect(await verified()).toBe(true);
		await engine.updateDid(document, alice);
		expect(runtime.published).toHaveLength(2);
		expect(await verified()).toBe(true);
	});

	it('is put right by the next status change', async () => {
		const { did, document } = await list();
		await engine.updateDid(document, alice); // the list is not registered, so this leaves it alone
		expect(await verified()).toBe(false);
		const update = { statusListName: 'bits', statusAction: 1, indices: [5] };
		const result = await engine.updateUnencryptedStatusList(did, 'BitstringStatusList', update, alice);
		expect(result).toMatchObject({ updated: [true], published: true });
		expect(await verified()).toBe(true);
	});
});

describe('the list of KYA-OS delegations, read by @kya-os/mcp, when the organisation’s keys change', () => {
	const RESOLVER = 'https://resolver.cheqd.net/1.0/identifiers/';
	// A new relying party each time: the library keeps the result of a signature check for a while
	const party = () =>
		kyaOsRelyingParty(
			(async (input: unknown) => {
				const url = String(input).slice(RESOLVER.length);
				const body = url.includes('?')
					? (await runtime.readResource(url)).resource
					: runtime.documents.get(url);
				const headers = { 'content-type': 'application/json' };
				return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404, headers });
			}) as typeof fetch,
			RESOLVER
		);
	const verify = (jwt: string) => party().verifier.verifyDelegationJwt(jwt);
	const revokedByKya = { valid: false, code: 'delegation_revoked' };
	let organisation: string;
	let delegations: AgentService;

	beforeEach(async () => {
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		organisation = (await engine.createDid('testnet', { id: '' }, alice)).did;
		jest.spyOn(agentStore, 'countOwnedDids').mockResolvedValue(1);
		delegations = new AgentService({
			store: agentStore,
			engineFor: async () => engine,
			kyaOsDelegationsEnabled: () => true,
		});
	});

	async function delegate() {
		const { agentId } = await delegations.register(alice, {
			name: 'a',
			network: 'testnet',
			actsForDid: organisation,
		});
		const issued = await delegations.grantAuthority(alice, agentId, {
			grantType: 'delegation',
			scopes: ['read'],
			expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
		});
		const revoke = () => delegations.revokeAuthority(alice, agentId, issued.grant.id);
		return { jwt: issued.credential.value as string, revoke };
	}
	/** The organisation's document with `key-<old>` replaced by a new key of the same type. */
	async function replacing(old: 1 | 2, fragment: string) {
		const type = old === 1 ? 'P-256' : 'Ed25519';
		const { publicKeyHex } = await engine.createKey(old === 1 ? 'Secp256r1' : 'Ed25519', alice);
		const document = clone(runtime.documents.get(organisation)!);
		return documentWithNewKey(document, { fragment, type, publicKeyHex }, `${organisation}#key-${old}`);
	}
	const signer = () => JSON.parse(latest()).proof.verificationMethod.split('#')[1];

	it('is signed again and keeps every revocation, through a key change and the updates after it', async () => {
		const before = [await delegate(), await delegate()];
		await before[0].revoke();
		expect([await verify(before[0].jwt), await verify(before[1].jwt)]).toMatchObject([
			revokedByKya,
			{ valid: true },
		]);
		const versions = runtime.published.length;

		await engine.updateDid(await replacing(2, 'key-3'), alice);
		expect([runtime.published.length, signer()]).toEqual([versions + 1, 'key-3']);
		const after = [await delegate(), await delegate(), await delegate()];
		// The list needed no further signature, and these are on it
		expect(runtime.published).toHaveLength(versions + 1);
		for (const { jwt } of after) expect(await verify(jwt)).toMatchObject({ valid: true });

		await after[0].revoke();
		await after[1].revoke();
		expect(await verify(after[0].jwt)).toMatchObject(revokedByKya);
		expect(await verify(after[1].jwt)).toMatchObject(revokedByKya);
		expect(await verify(after[2].jwt)).toMatchObject({ valid: true });
		const bits = decodeBitstring(JSON.parse(latest()).credentialSubject.encodedList);
		expect([0, 1, 2, 3, 4].map((index) => getBitstringStatus(bits, index, 1))).toEqual([1, 0, 1, 1, 0]);
		// One signed by the key that was replaced is refused for that, whatever the list says
		expect(await verify(before[1].jwt)).toMatchObject({ valid: false, code: 'key_not_authorized' });
	});

	it('is left alone, with its delegations, when another key changes', async () => {
		const { jwt } = await delegate();
		const versions = runtime.published.length;
		await engine.updateDid(await replacing(1, 'key-3'), alice);
		expect(runtime.published).toHaveLength(versions);
		expect(await verify(jwt)).toMatchObject({ valid: true });
	});

	it('is named when it could not be signed, and put right before the next delegation goes on it', async () => {
		await (await delegate()).revoke();
		const next = await replacing(2, 'key-3');
		runtime.failPublish = 'node unreachable';
		const [{ name }] = [...agentStore.lists.values()];
		await expect(engine.updateDid(next, alice)).rejects.toMatchObject({
			code: 'status_lists_not_signed',
			lists: [name],
		});
		runtime.failPublish = undefined;
		expect(signer()).toBe('key-2');
		const { jwt } = await delegate();
		expect(signer()).toBe('key-3');
		expect(await verify(jwt)).toMatchObject({ valid: true });
	});

	it('is not signed with the old key when the node that answers still has the old document', async () => {
		const { revoke } = await delegate();
		const old = clone(runtime.documents.get(organisation)!);
		await engine.updateDid(await replacing(2, 'key-3'), alice);
		const versions = runtime.published.length;
		runtime.behind = [old, old];
		pauses = 0;
		await revoke();
		expect([pauses, runtime.published.length, signer()]).toEqual([2, versions + 1, 'key-3']);
	});

	it('takes a delegation signed by the new key when the key changes while its index is taken', async () => {
		const next = await replacing(2, 'key-3');
		const reserve = agentStore.reserveStatusIndex.bind(agentStore);
		jest.spyOn(agentStore, 'reserveStatusIndex').mockImplementationOnce(async (...args) => {
			await engine.updateDid(next, alice);
			return reserve(...args);
		});
		const { jwt } = await delegate();
		expect(kidOf(jwt)).toBe(`${organisation}#key-3`);
		expect(await verify(jwt)).toMatchObject({ valid: true });
	});

	it('is signed by a held key the organisation lists for assertion only', async () => {
		const added = await replacing(2, 'key-3');
		Object.assign(added, {
			authentication: [`${organisation}#key-1`],
			assertionMethod: [`${organisation}#key-3`],
		});
		await engine.updateDid(added, alice);
		const { jwt, revoke } = await delegate();
		const inStudio = () => engine.verifyCredential(jwt, { verifyStatus: true }, alice);
		expect(await inStudio()).toMatchObject({ verified: true });
		expect(signer()).toBe('key-3');
		expect(await verify(jwt)).toMatchObject({ valid: true });
		await revoke();
		expect(await verify(jwt)).toMatchObject(revokedByKya);
		expect(await inStudio()).toMatchObject({ verified: false, error: { errorCode: 'revoked' } });
	});

	it('cannot be signed once the organisation has no Ed25519 key, and says so', async () => {
		const { jwt, revoke } = await delegate();
		const document = clone(runtime.documents.get(organisation)!);
		document.authentication = document.assertionMethod = [`${organisation}#key-1`];
		await expect(engine.updateDid(document, alice)).rejects.toMatchObject({ code: 'status_lists_not_signed' });
		const refused = await revoke().catch((error: unknown) => error);
		expect(mapEngineError(refused)).toMatchObject({ status: 409, code: 'issuer_key_unsupported' });
		expect(await verify(jwt)).toMatchObject({ valid: false });
	});
});
