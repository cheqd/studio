import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { decodeBitstring, getBitstringStatus } from '@credo-ts/cheqd';
import { CredentialPlugin } from '@veramo/credential-w3c';
import { Cheqd } from '@cheqd/did-provider-cheqd';
import { AgentService } from '../../../../src/services/agent/agent-service.js';
import { giveAgentOwnKey } from '../../../helpers/agent-own-key.js';
import { documentWithNewKey, ed25519MultibaseFromPublicKeyHex } from '../../../../src/services/agent/agent-keys.js';
import { CredoEngine } from '../../../../src/services/identity/engine/credo/credo-engine.js';
import { mapEngineError } from '../../../../src/helpers/engine-errors.js';
import { kyaOsRelyingParty } from '../../../helpers/kya-os-verifier.js';
import { FakeStore as FakeAgentStore, World } from '../../agent/fakes.js';
import { customer, FakeStore } from './fakes.js';
import { LedgerRuntime } from './ledger-runtime.js';

/**
 * Status lists of a DID whose keys change. The lists are made by Credo's own Token Status List, JWS and DID record code
 * behind Studio's session, published to a ledger in memory, and read back by a verifier that resolves the DID document.
 */
const alice = customer('alice');

let store: FakeStore;
let runtime: LedgerRuntime;
let engine: CredoEngine;
let agents: AgentService;
let agentStore: FakeAgentStore;
let bitstrings: string[];
let pauses: number;
let failLookup: boolean;
let unsettled: Set<string>;

beforeEach(() => {
	store = new FakeStore();
	store.addPayer('alice', 'testnet');
	runtime = new LedgerRuntime();
	agentStore = new FakeAgentStore(new World());
	bitstrings = [];
	pauses = 0;
	failLookup = false;
	unsettled = new Set();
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
		statusListVersions: {
			last: async () => undefined,
			record: async (_did, name) => void unsettled.delete(name),
			sending: async (_did, name) => void unsettled.add(name),
			unsettled: async (_did, name) => unsettled.has(name),
		},
		ledgerSleep: async () => void pauses++,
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

	it('are not written again for a status they already have', async () => {
		const { did, uri } = await agentWithList();
		await engine.setTokenStatus(did, uri, [{ index: 7, status: 2 }], alice);
		const before = runtime.published.length;
		await engine.setTokenStatus(did, uri, [{ index: 7, status: 2 }], alice);
		expect(runtime.published).toHaveLength(before);
		await engine.setTokenStatus(did, uri, [{ index: 7, status: 0 }], alice);
		expect(runtime.published).toHaveLength(before + 1);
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
		const document = runtime.document(did);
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
		const document = documentWithNewKey(runtime.document(did), {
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
		const [old] = runtime.versions.get(did)!;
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
		const [old] = runtime.versions.get(did)!;
		const key = await engine.createKey('Secp256r1', alice);
		const next = documentWithNewKey(
			runtime.document(did),
			{ fragment: 'key-3', type: 'P-256', publicKeyHex: key.publicKeyHex },
			`${did}#key-1`
		);
		runtime.behind = [old, old, old, old]; // the first two are read by the update itself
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
		// The request that was to be sent again keeps its answer, and changes nothing more
		const before = runtime.published.length;
		await rotate(agent.agentId, '#key-3');
		expect((await rotate(agent.agentId, '#key-1')).newKeyId).toBe(`${did}#key-3`);
		expect(runtime.versions.get(did)).toHaveLength(3);
		expect(runtime.published).toHaveLength(before + 1);
		// One that was answered the first time is a key that is already rotated
		await expect(rotate(agent.agentId, '#key-3')).rejects.toMatchObject({ status: 409 });
	});

	it('is finished by the same request when something else has signed the lists since', async () => {
		const { agent, did, binding, uri } = await agentWithList();
		runtime.failPublish = 'node unreachable';
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({ code: 'status_lists_not_signed' });
		runtime.failPublish = undefined;
		await agents.revokePaymentAddress(alice, agent.agentId, binding.id);
		expect((await rotate(agent.agentId, '#key-1')).newKeyId).toBe(`${did}#key-3`);
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 1, verified: true });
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
		const document = runtime.document(did);
		document.assertionMethod = document.authentication = [`${did}#key-2`];
		runtime.failPublish = 'node unreachable';
		await expect(engine.updateDid(document, alice)).rejects.toMatchObject({ code: 'status_lists_not_signed' });
		runtime.failPublish = undefined;
		await engine.updateDid(document, alice);
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 0, verified: true });
	});
});

describe('a node that is behind after a DID update', () => {
	/** Every read of the ledger after the next update answers with the version before it. */
	const fallBehind = (did: string) => {
		runtime.beforeUpdate = async () => {
			runtime.beforeUpdate = undefined;
			runtime.behind = Array(500).fill(runtime.versions.get(did)!.at(-1));
		};
	};

	it('is not waited for when no list needs a new signature', async () => {
		const { agent, did } = await agentWithList();
		fallBehind(did);
		await rotate(agent.agentId, '#key-2'); // key-1 signed the list
		expect(pauses).toBe(0);
		runtime.behind = [];

		const document = runtime.document(did);
		document.authentication = document.assertionMethod = [`${did}#key-1`];
		await engine.updateDid(document, alice);
		fallBehind(did);
		expect(await agents.addKey(alice, agent.agentId, { type: 'Ed25519' })).toMatchObject({ status: 'active' });
		expect(pauses).toBe(0);
	});

	it('is waited for once, however many lists there are', async () => {
		const { agent, did } = await agentWithList();
		for (const name of ['b', 'c', 'd', 'e']) {
			const uri = (await engine.createTokenStatusList(did, { name, size: 64 }, alice)).uri;
			await agentStore.createStatusList({
				format: 'TokenStatusList',
				customerId: 'alice',
				issuerDid: did,
				uri,
				name,
				size: 64,
			});
		}
		fallBehind(did);
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({
			code: 'status_lists_not_signed',
			lists: expect.arrayContaining(['b', 'c', 'd', 'e']),
		});
		expect(pauses).toBe(9);
	});

	it('is not asked about the keys by an update that leaves them alone', async () => {
		const { did } = await agentWithList();
		runtime.didReads = [];
		await engine.changeDid(did, (current) => ({ ...current, alsoKnownAs: ['https://a.example'] }), alice);
		expect(runtime.didReads).toEqual([did]); // the document the change is made to
	});
});

describe('a DID update that reached the ledger but was not recorded', () => {
	/** An agent whose only key, if `single`, or whose P-256 key has been rotated without Studio hearing of it. */
	async function lostRotation(single: boolean) {
		const made = await agentWithList();
		const { agent, did } = made;
		if (single) {
			const document = runtime.document(did);
			document.authentication = document.assertionMethod = [`${did}#key-1`];
			await engine.updateDid(document, alice);
		}
		runtime.loseNextRecord = true;
		await expect(rotate(agent.agentId, '#key-1')).rejects.toThrow('not found in time');
		return made;
	}
	const recorded = (did: string) => runtime.records.get(did)!.didDocument.authentication;

	it.each([true, false])('is finished by the same request again (a single key: %s)', async (single) => {
		const { agent, did, uri } = await lostRotation(single);
		expect(runtime.deletedKeys).toEqual([]);
		expect(await rotate(agent.agentId, '#key-1')).toEqual({
			oldKeyId: `${did}#key-1`,
			newKeyId: `${did}#key-3`,
			didUpdate: { txHash: null },
		});
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 0, verified: true });
		expect(recorded(did)).toEqual(runtime.document(did).authentication);
		expect((await store.getIdentifier('alice', did))?.keys).toHaveLength(3);
		expect(agentStore.events.filter((event) => event.type === 'key-rotated')).toHaveLength(1);
		expect(agentStore.audit.filter((entry) => entry.action === 'agent.key.rotated')).toHaveLength(1);
		// And from here it is a key that is already rotated
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({ status: 409 });
	});

	it('is recorded once when its lists cannot be signed at first', async () => {
		const { agent } = await lostRotation(true);
		runtime.failPublish = 'node unreachable';
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({ code: 'status_lists_not_signed' });
		runtime.failPublish = undefined;
		await rotate(agent.agentId, '#key-1');
		expect(agentStore.events.filter((event) => event.type === 'key-rotated')).toHaveLength(1);
	});

	it.each([true, false])('does not stop the next revocation (a single key: %s)', async (single) => {
		const { agent, binding, uri } = await lostRotation(single);
		await agents.revokePaymentAddress(alice, agent.agentId, binding.id);
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 1, verified: true });
		expect(pauses).toBe(0);
	});

	it('does not stop the next resource, or a record from before versions were kept', async () => {
		const { did } = await lostRotation(true);
		runtime.records.get(did)!.metadata.clear();
		const resource = { collectionId: did.split(':')[3], name: 'r', resourceType: 'T', data: new Uint8Array([1]) };
		await engine.createResource('testnet', resource, alice);
		expect(recorded(did)).toEqual([`${did}#key-3`]);
	});

	it('is an added key that the same request again answers with', async () => {
		const { agent, did } = await agentWithList();
		const document = runtime.document(did);
		document.verificationMethod = (document.verificationMethod as { id: string }[]).slice(0, 1);
		document.authentication = document.assertionMethod = [`${did}#key-1`];
		await engine.updateDid(document, alice);
		runtime.loseNextRecord = true;
		const add = () => agents.addKey(alice, agent.agentId, { type: 'Ed25519' });
		await expect(add()).rejects.toThrow('not found in time');
		expect(await add()).toMatchObject({ keyId: `${did}#key-2`, status: 'active' });
		await expect(add()).rejects.toMatchObject({ status: 409 });
		expect(agentStore.events.filter((event) => event.type === 'key-added')).toHaveLength(1);
	});

	it.each([
		['a key of their own', { publicKeyMultibase: ed25519MultibaseFromPublicKeyHex('ab'.repeat(32)) }],
		['a key Studio cannot read', {}],
	])('is not taken in when somebody else authenticates with %s', async (_label, material) => {
		const { did, uri } = await agentWithList();
		const document = runtime.document(did);
		const theirs = { id: `${did}#theirs`, type: 'Ed25519VerificationKey2020', controller: did, ...material };
		document.verificationMethod = [...(document.verificationMethod as object[]), theirs] as never;
		document.authentication = [...(document.authentication as string[]), theirs.id];
		runtime.publish(document);
		expect(await engine.finishDidUpdate(did, alice)).toMatchObject({ recoveredKeys: [], signedLists: 0 });
		expect(recorded(did)).toEqual([`${did}#key-1`, `${did}#key-2`]);
		expect(await engine.getTokenStatus(uri, 0)).toEqual({ status: 0, verified: true });
	});

	it('is not confused with an older copy from a node that is behind', async () => {
		const { agent, did } = await agentWithList();
		await rotate(agent.agentId, '#key-1');
		const [old] = runtime.versions.get(did)!;
		runtime.behind = [old];
		expect(await engine.finishDidUpdate(did, alice)).toMatchObject({ recoveredKeys: [], signedLists: 0 });
		expect(recorded(did)).toEqual([`${did}#key-3`, `${did}#key-2`]);
	});
});

describe('a reactivation whose ledger write is not heard of again', () => {
	const setStatus = (agentId: string, status: string) => agents.update(alice, agentId, { status });
	const onLedger = async (uri: string) => (await engine.getTokenStatus(uri, 0)).status;
	const suspended = async () => {
		const made = await agentWithList();
		await setStatus(made.agent.agentId, 'suspended');
		return { ...made, agentId: made.agent.agentId };
	};

	it.each(['landed', 'on its way'] as const)('is taken back, and says so, when the write is %s', async (where) => {
		const { agentId, uri } = await suspended();
		runtime.loseNextPublish = where;
		await expect(setStatus(agentId, 'active')).rejects.toMatchObject({ status: 502, code: 'status_not_changed' });
		runtime.arrive();
		expect([(await agents.get(alice, agentId)).status, await onLedger(uri)]).toEqual(['suspended', 2]);
		// And it can be sent again
		await setStatus(agentId, 'active');
		expect(await onLedger(uri)).toBe(0);
	});

	it.each(['landed', 'on its way'] as const)(
		'says the outcome is unknown when it cannot be taken back, and the status sent again holds (%s)',
		async (where) => {
			const { agentId, uri } = await suspended();
			runtime.loseNextPublish = where;
			const sign = runtime.withTenant.bind(runtime);
			// Every write after the lost one fails
			const spy = jest.spyOn(runtime, 'withTenant').mockImplementation((tenantId, work) => {
				if (unsettled.size > 0 && !runtime.loseNextPublish) runtime.failPublish = 'node unreachable';
				return sign(tenantId, work);
			});
			await expect(setStatus(agentId, 'active')).rejects.toMatchObject({ status: 502, code: 'status_unknown' });
			spy.mockRestore();
			runtime.failPublish = undefined;
			expect((await setStatus(agentId, 'suspended')).status).toBe('suspended');
			runtime.arrive();
			expect(await onLedger(uri)).toBe(2);
		}
	);

	it('is not taken for one when nothing was sent', async () => {
		const { agentId, uri } = await suspended();
		runtime.failPublish = "Account 'cheqd1abc' does not exist on chain";
		await expect(setStatus(agentId, 'active')).rejects.toThrow('does not exist on chain');
		expect(await onLedger(uri)).toBe(2);
	});
});

describe('a key that was put in force without Studio', () => {
	/** A verification method whose private key Studio has never had. */
	const foreign = (did: string, type: 'P-256' | 'Ed25519') => {
		const pair =
			type === 'P-256' ? generateKeyPairSync('ec', { namedCurve: 'P-256' }) : generateKeyPairSync('ed25519');
		const publicKeyJwk = pair.publicKey.export({ format: 'jwk' });
		return { id: `${did}#theirs`, type: 'JsonWebKey2020', controller: did, publicKeyJwk };
	};
	const publishWith = (did: string, method: { id: string }, authentication: string[], assertion: string[]) => {
		const document = runtime.document(did);
		runtime.publish({
			...document,
			verificationMethod: [method, ...(document.verificationMethod as { id: string }[])],
			authentication: authentication.map((id) => `${did}${id}`),
			assertionMethod: assertion.map((id) => `${did}${id}`),
		} as never);
	};
	const keyEvents = () => agentStore.events.filter((event) => event.type.startsWith('key-'));

	it.each([true, false])('is not reported as the result of a rotation (a list to sign: %s)', async (withList) => {
		const { agentId, did } = withList
			? (await agentWithList()).agent
			: await agents.register(alice, { name: 'a', network: 'testnet' });
		publishWith(did, foreign(did, 'P-256'), ['#key-2'], ['#theirs', '#key-2']);
		for (let attempt = 0; attempt < 2; attempt++) {
			await expect(rotate(agentId, '#key-1')).rejects.toMatchObject({
				status: 409,
				message: expect.stringContaining(`Studio does not hold (${did}#theirs)`),
			});
		}
		expect(keyEvents()).toEqual([]);
	});

	it.each([true, false])('is not reported as an added key (a list to sign: %s)', async (signAgain) => {
		const { agent, did } = await agentWithList();
		const only = signAgain ? '#key-2' : '#key-1';
		const document = runtime.document(did);
		// Leaves one P-256 key in force; with `signAgain` it is not the one that signed the list
		if (signAgain) {
			const key = await engine.createKey('Secp256r1', alice);
			const methods = document.verificationMethod as Record<string, unknown>[];
			const next = documentWithNewKey(document, { fragment: 'x', type: 'P-256', publicKeyHex: key.publicKeyHex });
			methods[1] = { ...(next.verificationMethod as Record<string, unknown>[]).at(-1), id: `${did}#key-2` };
		}
		runtime.publish(document);
		publishWith(did, foreign(did, 'Ed25519'), [only], ['#theirs', only]);
		await expect(agents.addKey(alice, agent.agentId, { type: 'Ed25519' })).rejects.toMatchObject({
			status: 409,
			message: expect.stringContaining(`Studio does not hold (${did}#theirs)`),
		});
		expect(keyEvents()).toEqual([]);
	});

	it('is passed over for the key that the rotation did make', async () => {
		const { agent, did } = await agentWithList();
		runtime.loseNextRecord = true;
		await expect(rotate(agent.agentId, '#key-1')).rejects.toThrow('not found in time');
		publishWith(did, foreign(did, 'P-256'), ['#key-3', '#key-2'], ['#theirs', '#key-3', '#key-2']);
		expect((await rotate(agent.agentId, '#key-1')).newKeyId).toBe(`${did}#key-3`);
	});

	it.each(['#key-1', '#again'])('does not count as a rotation while the old key is in force, as %s', async (id) => {
		const { agent, did } = await agentWithList();
		runtime.failPublish = 'node unreachable';
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({ code: 'status_lists_not_signed' });
		runtime.failPublish = undefined;
		const rotated = runtime.versions.get(did)!.at(-1)!;
		const [old] = rotated.didDocument.verificationMethod as { id: string }[];
		publishWith(did, { ...old, id: `${did}${id}` }, [id, '#key-3', '#key-2'], ['#key-3']);
		runtime.behind = [rotated]; // the first read is of the version before
		await expect(rotate(agent.agentId, '#key-1')).rejects.toMatchObject({ status: 409 });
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
		const document = runtime.document(did);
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
					: runtime.versions.get(url)?.at(-1)?.didDocument;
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
		await giveAgentOwnKey(delegations, alice, agentId);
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
		const document = runtime.document(organisation);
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
		const old = runtime.versions.get(organisation)!.at(-1)!;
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
		const document = runtime.document(organisation);
		document.authentication = document.assertionMethod = [`${organisation}#key-1`];
		await expect(engine.updateDid(document, alice)).rejects.toMatchObject({ code: 'status_lists_not_signed' });
		const refused = await revoke().catch((error: unknown) => error);
		expect(mapEngineError(refused)).toMatchObject({ status: 409, code: 'issuer_key_unsupported' });
		expect(await verify(jwt)).toMatchObject({ valid: false });
	});
});
