import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AgentService } from '../../../../src/services/agent/agent-service.js';
import { relationshipIds } from '../../../../src/services/agent/agent-keys.js';
import { CredoEngine } from '../../../../src/services/identity/engine/credo/credo-engine.js';
import { withPayerLock } from '../../../../src/services/identity/ledger-lock.js';
import { FakeStore as FakeAgentStore, World } from '../../agent/fakes.js';
import { customer, FakeStore } from './fakes.js';
import { LedgerRuntime } from './ledger-runtime.js';

/**
 * Overlapping updates of one DID document by two instances of Studio: two engines and two agent services that share the
 * ledger, the database and the payer lock, and nothing else.
 */
const alice = customer('alice');
const inMemory = { options: { type: 'memory' }, transaction: () => Promise.reject(new Error('not used')) };
const service = (did: string) => [{ id: `${did}#web`, type: 'LinkedDomains', serviceEndpoint: ['https://a.example'] }];

let runtime: LedgerRuntime;
let agentStore: FakeAgentStore;
let one: { engine: CredoEngine; agents: AgentService };
let two: typeof one;
let pauses: number;

beforeEach(() => {
	const store = new FakeStore();
	store.addPayer('alice', 'testnet');
	runtime = new LedgerRuntime();
	agentStore = new FakeAgentStore(new World());
	pauses = 0;
	const instance = () => {
		const engine = new CredoEngine({
			store,
			runtime,
			withPayerLock: (address, work, holder) => withPayerLock(inMemory, address, work, { holder }),
			ledgerSleep: async () => void pauses++,
		});
		return { engine, agents: new AgentService({ store: agentStore, engineFor: async () => engine }) };
	};
	one = instance();
	two = instance();
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
	jest.restoreAllMocks();
});

const register = () => one.agents.register(alice, { name: 'a', network: 'testnet' });
const rotation = ({ agents }: typeof one, agentId: string, keyId = '#key-1') =>
	agents.rotateKey(alice, agentId, { keyId, confirm: true });
const addService = ({ engine }: typeof one, did: string) =>
	engine.changeDid(did, (current) => ({ ...current, service: service(did) }), alice);
const inForce = (did: string) => relationshipIds(runtime.document(did), 'authentication');

/** Starts `second` while the ledger write of `first` is under way, and waits for both. */
async function during<A, B>(first: () => Promise<A>, second: () => Promise<B>) {
	let release!: () => void;
	const held = new Promise<void>((resolve) => (release = resolve));
	const writing = new Promise<void>((resolve) => {
		runtime.beforeUpdate = async () => {
			runtime.beforeUpdate = undefined;
			resolve();
			await held;
		};
	});
	const a = first();
	await writing;
	const b = second();
	// Long enough for the second to read everything it reads before it waits for the lock
	await new Promise((resolve) => setTimeout(resolve, 20));
	release();
	return Promise.allSettled([a, b]);
}

describe('a DID update that waits for another', () => {
	it('keeps a key rotation when it changes one section', async () => {
		const { agentId, did } = await register();
		const outcomes = await during(
			() => rotation(one, agentId),
			() => addService(two, did)
		);
		expect(outcomes.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
		expect(inForce(did)).toEqual([`${did}#key-3`, `${did}#key-2`]);
		expect(runtime.document(did).service).toEqual(service(did));
	});

	it('is kept by a key rotation', async () => {
		const { agentId, did } = await register();
		await during(
			() => addService(one, did),
			() => rotation(two, agentId)
		);
		expect(inForce(did)).toEqual([`${did}#key-3`, `${did}#key-2`]);
		expect(runtime.document(did).service).toEqual(service(did));
	});

	it('gives each of two rotations a key of its own', async () => {
		const { agentId, did } = await register();
		await during(
			() => rotation(one, agentId, '#key-1'),
			() => rotation(two, agentId, '#key-2')
		);
		expect(inForce(did)).toEqual([`${did}#key-3`, `${did}#key-4`]);
	});

	it('does not rotate the same key twice, and leaves no key behind', async () => {
		const { agentId, did } = await register();
		const [, second] = await during(
			() => rotation(one, agentId),
			() => rotation(two, agentId)
		);
		expect(second).toMatchObject({ status: 'rejected', reason: { status: 409 } });
		expect(inForce(did)).toEqual([`${did}#key-3`, `${did}#key-2`]);
		expect(runtime.deletedKeys).toHaveLength(1);
	});

	it('is refused when it would replace the whole document', async () => {
		const { agentId, did } = await register();
		const whole = { ...runtime.document(did), service: service(did) };
		const [, second] = await during(
			() => rotation(one, agentId),
			() => two.engine.updateDid(whole, alice)
		);
		expect(second).toMatchObject({
			status: 'rejected',
			reason: { status: 409, code: 'did_changed', nothingWritten: true },
		});
		expect(inForce(did)).toEqual([`${did}#key-3`, `${did}#key-2`]);
	});

	it('goes on when it is the same request sent twice', async () => {
		const { did } = await register();
		const whole = { ...runtime.document(did), service: service(did) };
		const outcomes = await during(
			() => one.engine.updateDid(whole, alice),
			() => two.engine.updateDid(whole, alice)
		);
		expect(outcomes.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
	});
});

describe('a DID update after another, answered by a node that is behind', () => {
	it('keeps the other when it changes one section', async () => {
		const { agentId, did } = await register();
		await rotation(one, agentId);
		const [old] = runtime.versions.get(did)!;
		runtime.behind = [old, old];
		await addService(two, did);
		expect(pauses).toBe(2);
		expect(inForce(did)).toEqual([`${did}#key-3`, `${did}#key-2`]);
	});

	it('is not mistaken for one that overlapped when it replaces the whole document', async () => {
		const { did } = await register();
		await addService(one, did);
		const [old] = runtime.versions.get(did)!;
		const whole = { ...runtime.document(did), service: [] };
		runtime.behind = [old, old];
		await two.engine.updateDid(whole, alice);
		expect(runtime.document(did).service).toEqual([]);
	});

	it('is refused, with nothing written, when the node does not catch up', async () => {
		const { agentId, did } = await register();
		await rotation(one, agentId);
		const [old] = runtime.versions.get(did)!;
		runtime.behind = Array(50).fill(old);
		await expect(addService(two, did)).rejects.toMatchObject({ code: 'LedgerUnavailable' });
		expect(runtime.versions.get(did)).toHaveLength(2);
	});

	it('builds on a later version that was written outside Studio', async () => {
		const { did } = await register();
		await addService(one, did);
		runtime.publish({ ...runtime.document(did), alsoKnownAs: ['https://elsewhere.example'] });
		await addService(two, did);
		expect(pauses).toBe(0);
		expect(runtime.document(did).alsoKnownAs).toEqual(['https://elsewhere.example']);
	});
});

it('a Bitstring list created during a key change is signed with the new key', async () => {
	const { agentId, did } = await register();
	const options = { statusPurpose: 'revocation' };
	const [, created] = await during(
		() => rotation(one, agentId, '#key-2'),
		() => two.engine.createUnencryptedBitstringStatusList(did, { name: 'bits' } as never, options, alice)
	);
	expect(created.status).toBe('fulfilled');
	const { jwt } = JSON.parse(runtime.published.at(-1)!.text).bitstringStatusListCredential.proof;
	expect(JSON.parse(Buffer.from(jwt.split('.')[0], 'base64url').toString()).kid).toBe(`${did}#key-3`);
});
