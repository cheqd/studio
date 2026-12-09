import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { giveAgentOwnKey } from '../helpers/agent-own-key.js';
import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { kyaOsRelyingParty } from '../helpers/kya-os-verifier.js';
import { createTestDatabase, type TestDatabase } from './helpers/credo-database.js';

/**
 * Agent key rotation through the real Credo engine and registrar, on a real Postgres and Askar store, with the cheqd
 * ledger replaced by an in-memory one. The fake ledger runs the same pre-broadcast check `@cheqd/sdk` runs on every
 * update (`DIDModule.validateAuthenticationAgainstSignaturesKeyRotation`), which is what refused every rotation on
 * staging ("signature from key …#key-2 is not required"), so the test fails without `StudioCheqdDidRegistrar`.
 *
 * Like the other Credo integration tests it uses Node's test runner and is not part of `npm run test:unit`:
 *
 *   docker run -d --rm --name credo-it-db -e POSTGRES_PASSWORD=postgres -p 54335:5432 postgres:16
 *   CREDO_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:54335/postgres \
 *     npx tsx --import ./tests/integration/hooks/register-credo.mjs --test tests/integration/agent-key-rotation.test.ts
 */
const adminUrl = process.env.CREDO_TEST_DATABASE_URL;
const skip = adminUrl ? false : 'set CREDO_TEST_DATABASE_URL to run (see the comment at the top of this file)';

type LedgerEntry = { didDocument: Record<string, unknown>; versionId: string; updated: string };
type SignInput = { verificationMethodId: string };

describe('agent key rotation through the Credo engine (ledger in memory)', { skip }, () => {
	let db: TestDatabase;
	// biome-ignore lint/suspicious/noExplicitAny: Studio's modules are imported dynamically by the helper
	let studio: any;
	const alice = { customerId: randomUUID() } as never;
	const ledger = new Map<string, LedgerEntry>();
	const updates: { signers: string[] }[] = [];
	const resources: { id: string; name: string; version: string; data: Uint8Array; created: Date }[] = [];

	/** Set to have the next DID update or resource land with its answer lost, as when the wait for it times out. */
	let loseAnswer = false;
	/** Awaited while an update is being written, with the payer lock held. */
	let beforeUpdateLands: (() => Promise<void>) | undefined;

	before(async () => {
		db = await createTestDatabase(adminUrl as string);
		studio = db.studio;

		const { CheqdLedgerService } = await import('@credo-ts/cheqd');
		const { DIDModule } = await import('@cheqd/sdk');
		const fake = CheqdLedgerService.prototype as unknown as Record<string, unknown>;
		const store = (payload: { id: string }, versionId: string) =>
			ledger.set(payload.id, {
				didDocument: structuredClone(payload),
				versionId,
				updated: new Date().toISOString(),
			});
		fake.connect = async () => undefined;
		fake.create = async (_context: unknown, payload: { id: string }, _signers: unknown, versionId: string) => {
			store(payload, versionId);
			return { code: 0 };
		};
		fake.update = async (
			_context: unknown,
			payload: { id: string },
			signInputs: SignInput[],
			versionId: string
		) => {
			const previous = ledger.get(payload.id);
			assert.ok(previous, 'the DID is on the fake ledger');
			const check = await DIDModule.validateAuthenticationAgainstSignaturesKeyRotation(
				structuredClone(payload) as never,
				signInputs as never,
				{} as never,
				structuredClone(previous.didDocument) as never
			);
			if (!check.valid) throw new Error(`DID authentication is not valid: ${check.error}`);
			updates.push({ signers: signInputs.map((input) => input.verificationMethodId) });
			await beforeUpdateLands?.();
			store(payload, versionId);
			if (loseAnswer) {
				loseAnswer = false;
				throw new Error('Transaction was submitted but was not yet found on the chain');
			}
			return { code: 0, transactionHash: `TX-UPDATE-${updates.length}` };
		};
		fake.resolve = async (did: string) => {
			const entry = ledger.get(did);
			if (!entry) throw new Error(`${did} not found`);
			return {
				didDocument: structuredClone(entry.didDocument),
				didDocumentMetadata: { versionId: entry.versionId, updated: entry.updated, deactivated: false },
			};
		};
		fake.createResource = async (_context: unknown, _did: string, payload: (typeof resources)[number]) => {
			resources.push({ ...payload, created: new Date(Date.UTC(2026, 0, 1) + resources.length * 6000) });
			if (loseAnswer) {
				loseAnswer = false;
				throw new Error('Transaction was submitted but was not yet found on the chain');
			}
			return { code: 0 };
		};
		fake.resolveLatestResource = async (_did: string, _collection: string, name: string) => {
			const metadata = resources.filter((resource) => resource.name === name).at(-1);
			if (!metadata) throw new Error('not found');
			return { resource: { data: metadata.data }, metadata: { ...metadata, mediaType: 'application/json' } };
		};
		fake.resolveCollectionResources = async () => ({ resources: [] });

		// A testnet payment account for alice, so the engine has a fee payer (nothing is broadcast)
		await db.insertCustomer((alice as { customerId: string }).customerId, 'alice');
		const privateKeyHex = randomBytes(32).toString('hex');
		const ecdh = createECDH('secp256k1');
		ecdh.setPrivateKey(Buffer.from(privateKeyHex, 'hex'));
		const kid = ecdh.getPublicKey(undefined, 'compressed').toString('hex');
		const keys = new studio.PrivateKeyStore(
			studio.Connection.instance.dbConnection,
			new studio.SecretBox(process.env.EXTERNAL_DB_ENCRYPTION_KEY)
		);
		await keys.importKey({ alias: kid, type: 'Secp256k1', privateKeyHex });
		const key = new studio.KeyEntity(kid, 'Secp256k1', kid);
		key.kms = 'postgres';
		key.customer = alice;
		await studio.Connection.instance.dbConnection.getRepository(studio.KeyEntity).insert(key);
		await studio.PaymentAccountService.instance.create('testnet', true, alice, key);
	});

	after(async () => {
		await db?.teardown();
	});

	it('rotates key-1 and then key-2 of an agent DID, each signed by the added and the removed key only', async () => {
		const agentKeys = await import('../../src/services/agent/agent-keys.js');
		const agentEngine = await import('../../src/services/agent/agent-engine.js');
		const engine = studio.engine;

		const p256 = await engine.createKey('Secp256r1', alice, 'agent-it-p256');
		const ed25519 = await engine.createKey('Ed25519', alice, 'agent-it-ed25519');
		const created = agentKeys.buildAgentDidDocument({
			network: 'testnet',
			id: randomUUID(),
			p256PublicKeyHex: p256.publicKeyHex,
			ed25519PublicKeyHex: ed25519.publicKeyHex,
		});
		const did = created.id;
		await engine.createDid('testnet', created, alice);

		// What AgentService.rotateKey does, step for step
		const rotate = async (oldFragment: string, type: 'P-256' | 'Ed25519') => {
			const resolved = await agentEngine.resolveDidKeys(engine, did);
			const key = await engine.createKey(type === 'P-256' ? 'Secp256r1' : 'Ed25519', alice, `rotated-${type}`);
			const fragment = agentKeys.nextKeyFragment(resolved.document);
			const next = agentKeys.documentWithNewKey(
				resolved.document,
				{ fragment, type, publicKeyHex: key.publicKeyHex },
				`${did}#${oldFragment}`
			);
			const identifier = await engine.updateDid(next, alice);
			return { fragment, txHash: identifier.txHash };
		};

		// The update's ledger transaction comes back with the identifier, for the rotation response (U-86)
		assert.deepEqual(await rotate('key-1', 'P-256'), { fragment: 'key-3', txHash: 'TX-UPDATE-1' });
		assert.deepEqual(updates[0].signers.sort(), [`${did}#key-1`, `${did}#key-3`]);

		assert.deepEqual(await rotate('key-2', 'Ed25519'), { fragment: 'key-4', txHash: 'TX-UPDATE-2' });
		assert.deepEqual(updates[1].signers.sort(), [`${did}#key-2`, `${did}#key-4`]);

		const after = (await agentEngine.resolveDidKeys(engine, did)).document;
		assert.deepEqual(agentKeys.relationshipIds(after, 'authentication'), [`${did}#key-3`, `${did}#key-4`]);
		assert.equal((after.verificationMethod as unknown[]).length, 4, 'rotated keys stay so old credentials verify');
	});

	it("signs the agent's status list with its new key, so the list still verifies", async () => {
		const { AgentService } = await import('../../src/services/agent/agent-service.js');
		const { TypeormAgentStore } = await import('../../src/services/agent/agent-store.js');
		await db.query(
			`INSERT INTO "credentialProvider" ("providerId", "name", "providerType", "metadata", "createdAt") VALUES ('studio', 'Studio', 'studio', '{}', now())`
		);
		const engine = studio.engine;
		const agents = new AgentService({ store: new TypeormAgentStore(), engineFor: async () => engine });
		const { agentId } = await agents.register(alice, { name: 'listed', network: 'testnet' });
		const account = `eip155:8453:0x${'ab'.repeat(20)}`;
		const { binding } = await agents.bindPaymentAddress(alice, agentId, { account });
		const [{ uri }] = await db.query<{ uri: string }>(`SELECT "uri" FROM "statusRegistry"`);
		const kid = () => {
			const [header] = new TextDecoder().decode(resources.at(-1)?.data).split('.');
			return JSON.parse(Buffer.from(header, 'base64url').toString()).kid;
		};
		assert.deepEqual([kid(), await engine.getTokenStatus(uri, 0)], ['#key-1', { status: 0, verified: true }]);
		await agents.rotateKey(alice, agentId, { keyId: '#key-1', confirm: true });
		assert.deepEqual([kid(), await engine.getTokenStatus(uri, 0)], ['#key-3', { status: 0, verified: true }]);
		await agents.revokePaymentAddress(alice, agentId, binding.id);
		assert.deepEqual([kid(), await engine.getTokenStatus(uri, 0)], ['#key-3', { status: 1, verified: true }]);
		const [{ last }] = await db.query<{ last: { resourceId: string; builtOn: number } }>(
			`SELECT "metadata"->'lastWritten' AS "last" FROM "statusRegistry"`
		);
		assert.deepEqual([last.resourceId, last.builtOn], [resources.at(-1)?.id, resources.at(-2)?.created.getTime()]);
	});

	it("signs an organisation's list of delegations with its new key, and KYA-OS reads it", async () => {
		const { AgentService } = await import('../../src/services/agent/agent-service.js');
		const { TypeormAgentStore } = await import('../../src/services/agent/agent-store.js');
		const { documentWithNewKey } = await import('../../src/services/agent/agent-keys.js');
		const engine = studio.engine;
		const agents = new AgentService({
			store: new TypeormAgentStore(),
			engineFor: async () => engine,
			kyaOsDelegationsEnabled: () => true,
		});
		const resolver = 'https://resolver.cheqd.net/1.0/identifiers/';
		const serve = (async (input: unknown) => {
			const url = new URL(String(input));
			const name = url.searchParams.get('resourceName');
			const text = name
				? new TextDecoder().decode(resources.filter((resource) => resource.name === name).at(-1)?.data)
				: JSON.stringify(ledger.get(decodeURIComponent(url.pathname.split('/').at(-1) as string))?.didDocument);
			return new Response(text, { headers: { 'content-type': 'application/json' } });
		}) as typeof fetch;
		const verify = async (jwt: string) => {
			const result = await kyaOsRelyingParty(serve, resolver).verifier.verifyDelegationJwt(jwt);
			const { verified } = await engine.verifyCredential(jwt, { verifyStatus: true }, alice);
			return [result.valid, result.code, verified];
		};
		const { did } = await engine.createDid('testnet', { id: '' }, alice);
		const delegate = async () => {
			const { agentId } = await agents.register(alice, { name: 'd', network: 'testnet', actsForDid: did });
			await giveAgentOwnKey(agents, alice, agentId);
			const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
			const grant = { grantType: 'delegation' as const, scopes: ['read'], expiresAt };
			const issued = await agents.grantAuthority(alice, agentId, grant);
			const revoke = () => agents.revokeAuthority(alice, agentId, issued.grant.id);
			return { jwt: issued.credential.value as string, revoke };
		};
		const signer = () =>
			JSON.parse(new TextDecoder().decode(resources.at(-1)?.data)).proof.verificationMethod.split('#')[1];

		const first = await delegate();
		assert.deepEqual([signer(), await verify(first.jwt)], ['key-2', [true, undefined, true]]);
		await first.revoke();
		assert.deepEqual(await verify(first.jwt), [false, 'delegation_revoked', false]);

		const { publicKeyHex } = await engine.createKey('Ed25519', alice);
		const { didDocument } = await engine.resolveDid(did, { fresh: true });
		const key = { fragment: 'key-3', type: 'Ed25519' as const, publicKeyHex };
		await engine.updateDid(documentWithNewKey(didDocument, key, `${did}#key-2`), alice);
		assert.equal(signer(), 'key-3');
		const [second, third, fourth] = [await delegate(), await delegate(), await delegate()];
		await second.revoke();
		await third.revoke();
		assert.deepEqual(await verify(second.jwt), [false, 'delegation_revoked', false]);
		assert.deepEqual(await verify(third.jwt), [false, 'delegation_revoked', false]);
		assert.deepEqual(await verify(fourth.jwt), [true, undefined, true]);
		const [{ last }] = await db.query<{ last: { resourceId: string; builtOn: number } }>(
			`SELECT "metadata"->'lastWritten' AS "last" FROM "statusRegistry" WHERE "issuerId" = $1`,
			[did]
		);
		const lists = resources.filter((resource) => resource.name.startsWith('agent-delegation'));
		assert.deepEqual([last.resourceId, last.builtOn], [lists.at(-1)?.id, lists.at(-2)?.created.getTime()]);
	});

	it('finishes a rotation that landed with its answer lost, and loses no key', async () => {
		const { AgentService } = await import('../../src/services/agent/agent-service.js');
		const { TypeormAgentStore } = await import('../../src/services/agent/agent-store.js');
		const engine = studio.engine;
		const agents = new AgentService({ store: new TypeormAgentStore(), engineFor: async () => engine });
		const { agentId, did } = await agents.register(alice, { name: 'lost', network: 'testnet' });
		const account = `eip155:8453:0x${'cd'.repeat(20)}`;
		const { binding } = await agents.bindPaymentAddress(alice, agentId, { account });
		const rotate = (keyId: string) => agents.rotateKey(alice, agentId, { keyId, confirm: true });
		// A first rotation, so the second is compared with a version that was noted in Credo's store
		await rotate('#key-2');
		loseAnswer = true;
		await assert.rejects(rotate('#key-1'), /not yet found/);
		assert.deepEqual(await rotate('#key-1'), {
			oldKeyId: `${did}#key-1`,
			newKeyId: `${did}#key-4`,
			didUpdate: { txHash: null },
		});
		await assert.rejects(rotate('#key-1'), { status: 409 });
		const [{ uri }] = await db.query<{ uri: string }>(`SELECT "uri" FROM "statusRegistry" WHERE "issuerId" = $1`, [
			did,
		]);
		await agents.revokePaymentAddress(alice, agentId, binding.id);
		assert.deepEqual(await engine.getTokenStatus(uri, 0), { status: 1, verified: true });
		// The recovered key signs the next rotation
		assert.equal((await rotate('#key-4')).newKeyId, `${did}#key-5`);
	});

	it('takes a reactivation back when its answer is lost', async () => {
		const { AgentService } = await import('../../src/services/agent/agent-service.js');
		const { TypeormAgentStore } = await import('../../src/services/agent/agent-store.js');
		const engine = studio.engine;
		const agents = new AgentService({ store: new TypeormAgentStore(), engineFor: async () => engine });
		const { agentId, did } = await agents.register(alice, { name: 'paused', network: 'testnet' });
		await agents.bindPaymentAddress(alice, agentId, { account: `eip155:8453:0x${'ef'.repeat(20)}` });
		const [{ uri }] = await db.query<{ uri: string }>(`SELECT "uri" FROM "statusRegistry" WHERE "issuerId" = $1`, [
			did,
		]);
		await agents.update(alice, agentId, { status: 'suspended' });
		loseAnswer = true;
		await assert.rejects(agents.update(alice, agentId, { status: 'active' }), { code: 'status_not_changed' });
		assert.equal((await agents.get(alice, agentId)).status, 'suspended');
		assert.deepEqual(await engine.getTokenStatus(uri, 0), { status: 2, verified: true });
	});

	it('keeps a rotation that lands while another update waits for the payer lock', async () => {
		const { AgentService } = await import('../../src/services/agent/agent-service.js');
		const { TypeormAgentStore } = await import('../../src/services/agent/agent-store.js');
		const { relationshipIds } = await import('../../src/services/agent/agent-keys.js');
		const engine = studio.engine;
		const agents = new AgentService({ store: new TypeormAgentStore(), engineFor: async () => engine });
		const { agentId, did } = await agents.register(alice, { name: 'overlap', network: 'testnet' });
		const before = (await engine.resolveDid(did, { fresh: true })).didDocument;
		const service = [{ id: `${did}#web`, type: 'LinkedDomains', serviceEndpoint: ['https://a.example'] }];
		let waiting: Promise<PromiseSettledResult<unknown>[]> | undefined;
		beforeUpdateLands = async () => {
			beforeUpdateLands = undefined;
			waiting = Promise.allSettled([
				engine.changeDid(did, (current: object) => ({ ...current, service }), alice),
				engine.updateDid({ ...before, service }, alice),
			]);
			await new Promise((resolve) => setTimeout(resolve, 300));
		};
		await agents.rotateKey(alice, agentId, { keyId: '#key-1', confirm: true });
		const [section, whole] = (await waiting) as PromiseSettledResult<unknown>[];
		assert.equal(section.status, 'fulfilled');
		assert.equal(whole.status === 'rejected' && whole.reason.code, 'did_changed');
		const after = (await engine.resolveDid(did, { fresh: true })).didDocument;
		assert.deepEqual(relationshipIds(after, 'authentication'), [`${did}#key-3`, `${did}#key-2`]);
		assert.equal(after.service.length, 1);
	});
});
