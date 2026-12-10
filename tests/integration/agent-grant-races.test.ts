import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { CustomerEntity } from '../../src/database/entities/customer.entity.js';
import { giveAgentOwnKey, makeAgentKey } from '../helpers/agent-own-key.js';
import { signKeyProof } from '../../src/services/agent/agent-own-keys.js';
import { FakeEngine, World, seedOrganisationDid } from '../unit/agent/fakes.js';
import {
	bindDuringSuspension,
	inDays,
	overlap,
	statusOf,
	suspendDuringActivation,
	suspendDuringBinding,
} from '../unit/agent/grant-races.js';
import type { RaceSetup } from '../unit/agent/grant-races.js';
import { createTestDatabase, type TestDatabase } from './helpers/credo-database.js';

/**
 * Overlapping changes to one authority grant, with the real store on a real Postgres and two instances of the agent
 * service. Only the ledger is a fake. Like the other Credo integration tests it uses Node's test runner:
 *
 *   docker run -d --rm --name credo-it-db -e POSTGRES_PASSWORD=postgres -p 54335:5432 postgres:17
 *   CREDO_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:54335/postgres \
 *     npx tsx --import ./tests/integration/hooks/register-credo.mjs --test tests/integration/agent-grant-races.test.ts
 */
const adminUrl = process.env.CREDO_TEST_DATABASE_URL;
const skip = adminUrl ? false : 'set CREDO_TEST_DATABASE_URL to run (see the comment at the top of this file)';

describe('overlapping changes to one grant (Postgres)', { skip }, () => {
	let db: TestDatabase;
	let setup: RaceSetup;
	/** Whether ledger writes take the payer lock. Off where a test finishes one operation while another is at its write. */
	let payerLock = false;
	const customer = { customerId: randomUUID() } as CustomerEntity;

	before(async () => {
		db = await createTestDatabase(adminUrl as string);
		const { AgentService } = await import('../../src/services/agent/agent-service.js');
		const { TypeormAgentStore } = await import('../../src/services/agent/agent-store.js');
		await db.insertCustomer(customer.customerId, 'alice');
		await db.query(
			`INSERT INTO "credentialProvider" ("providerId", "name", "providerType", "metadata", "createdAt") VALUES ('studio', 'Studio', 'studio', '{}', now())`
		);
		const { createPayerLockSource } = await import('../../src/services/identity/payer-lock-pool.js');
		const { withPayerLock } = await import('../../src/services/identity/ledger-lock.js');
		// A second copy of the module has a queue of its own, as a second instance does: only Postgres orders the two
		const other = '../../src/services/identity/ledger-lock.js?instance=2';
		const otherLock: typeof withPayerLock = (await import(other)).withPayerLock;
		assert.notEqual(withPayerLock, otherLock);
		const locks = createPayerLockSource(
			db.studio.Connection.instance.dbConnection,
			// The smallest lock pool there can be, so a status change that needs more than two connections fails
			{ max: 2, idleTimeoutMillis: 1000, connectionTimeoutMillis: 1000 }
		);
		const world = new World();
		const saveDid = (did: string) =>
			db.query(
				`INSERT INTO "identifier" ("did", "customerId", "saveDate", "updateDate") VALUES ($1, $2, now(), now())`,
				[did, customer.customerId]
			);
		class Engine extends FakeEngine {
			constructor(
				world: World,
				private readonly customer: string,
				private readonly lock: typeof withPayerLock
			) {
				super(world, customer);
			}
			async setTokenStatus(...args: Parameters<FakeEngine['setTokenStatus']>) {
				if (!payerLock) return super.setTokenStatus(...args);
				const holder = { customerId: this.customer, network: 'testnet' };
				return this.lock(locks, 'cheqd1payer', () => super.setTokenStatus(...args), { holder });
			}
			async createDid(...args: Parameters<FakeEngine['createDid']>) {
				const created = await super.createDid(...args);
				await saveDid(created.did);
				return created;
			}
		}
		const service = (lock: typeof withPayerLock) =>
			new AgentService({
				store: new TypeormAgentStore(),
				engineFor: async () => new Engine(world, customer.customerId, lock) as never,
				withLock: (key, work, holder) => lock(locks, key, work, { holder }),
				removalWaitMs: () => 10_000,
				kyaOsDelegationsEnabled: () => true,
			});
		const services: RaceSetup['services'] = [service(withPayerLock), service(otherLock)];
		setup = {
			world,
			customer,
			services,
			newAgent: async () => {
				const actsForDid = await seedOrganisationDid(world, customer);
				await saveDid(actsForDid);
				const agent = await services[0].register(customer, { name: 'a', network: 'testnet', actsForDid });
				// The key a delegation names
				await giveAgentOwnKey(services[0], customer, agent.agentId);
				return agent;
			},
		};
	});

	after(async () => {
		await db?.teardown();
	});

	it('a revocation during an expiry change', async () => {
		const [one, two] = setup.services;
		const { outcomes, live } = await overlap(setup, ({ agentId, grantId }) => [
			() => one.changeGrantExpiry(customer, agentId, grantId, inDays(2)),
			() => two.revokeAuthority(customer, agentId, grantId),
		]);
		assert.equal(outcomes[0].error?.status, 409);
		assert.ok(outcomes[1].value.revokedAt);
		assert.deepEqual(live(), []);
	});

	it('an expiry change during a revocation', async () => {
		const [one, two] = setup.services;
		const { grantId, outcomes, live } = await overlap(setup, (ids) => [
			() => one.revokeAuthority(customer, ids.agentId, ids.grantId),
			() => two.changeGrantExpiry(customer, ids.agentId, ids.grantId, inDays(2)),
		]);
		assert.ok(outcomes[0].value.revokedAt);
		assert.ok(outcomes[1].value.credential.value);
		assert.deepEqual(live(), []);
		const rows = await db.query(
			`SELECT c."status" FROM "issuedCredential" c JOIN "authorityGrant" g ON c."metadata"->>'agentId' = g."agentId"::text WHERE g."id" = $1`,
			[grantId]
		);
		assert.deepEqual(rows, [{ status: 'revoked' }, { status: 'revoked' }]);
	});

	it('two instances changing the expiry at once', async () => {
		const [one, two] = setup.services;
		const { agentId, grantId, outcomes, live } = await overlap(setup, (ids) => [
			() => one.changeGrantExpiry(customer, ids.agentId, ids.grantId, inDays(2)),
			() => two.changeGrantExpiry(customer, ids.agentId, ids.grantId, inDays(3)),
		]);
		assert.equal(outcomes[0].error?.status, 409);
		assert.deepEqual(live(), [outcomes[1].value.credential.value]);
		const stored = await one.getAuthorityCredential(customer, agentId, grantId);
		assert.equal(stored.credential.value, live()[0]);
	});

	it('deleting the agent during an expiry change, and an expiry change during the deletion', async () => {
		const [one, two] = setup.services;
		const during = await overlap(setup, ({ agentId, grantId }) => [
			() => one.changeGrantExpiry(customer, agentId, grantId, inDays(2)),
			() => two.remove(customer, agentId),
		]);
		assert.equal(during.outcomes[0].error?.status, 404, 'the agent is gone');
		assert.equal(during.outcomes[1].value.state, 'deleted');
		assert.deepEqual(during.live(), []);
		const other = await overlap(setup, ({ agentId, grantId }) => [
			() => one.remove(customer, agentId),
			() => two.changeGrantExpiry(customer, agentId, grantId, inDays(2)),
		]);
		assert.equal(other.outcomes[0].value.state, 'deleted');
		assert.deepEqual(other.live(), []);
	});

	it('the same overlaps for a KYA-OS delegation, on its signed list', async () => {
		const [one, two] = setup.services;
		const grant = () => ({ grantType: 'delegation' as const, scopes: ['read'], ...inDays(1) });
		const revoked = await overlap(
			setup,
			({ agentId, grantId }) => [
				() => one.changeGrantExpiry(customer, agentId, grantId, inDays(2)),
				() => two.revokeAuthority(customer, agentId, grantId),
			],
			grant()
		);
		assert.equal(revoked.outcomes[0].error?.status, 409);
		assert.deepEqual(revoked.live(), []);
		const changed = await overlap(
			setup,
			({ agentId, grantId }) => [
				() => one.revokeAuthority(customer, agentId, grantId),
				() => two.changeGrantExpiry(customer, agentId, grantId, inDays(2)),
			],
			grant()
		);
		assert.ok(changed.outcomes[1].value.credential.value);
		assert.deepEqual(changed.live(), []);
		const twice = await overlap(
			setup,
			({ agentId, grantId }) => [
				() => one.changeGrantExpiry(customer, agentId, grantId, inDays(2)),
				() => two.changeGrantExpiry(customer, agentId, grantId, inDays(3)),
			],
			grant()
		);
		assert.deepEqual(twice.live(), [twice.outcomes[1].value.credential.value]);
		const deleted = await overlap(
			setup,
			({ agentId, grantId }) => [
				() => one.changeGrantExpiry(customer, agentId, grantId, inDays(2)),
				() => two.remove(customer, agentId),
			],
			grant()
		);
		assert.equal(deleted.outcomes[1].value.state, 'deleted');
		assert.deepEqual(deleted.live(), []);
	});

	it('finds a list of delegations to sign again and to protect, and keeps it out of the Bitstring lists', async () => {
		const { TypeOrmStatusListOwnership, TypeOrmStatusListVersions } =
			await import('../../src/services/identity/engine/credo/status-list-ownership.js');
		const { CredentialStatusService } = await import('../../src/services/api/credential-status.js');
		const connection = db.studio.Connection.instance.dbConnection;
		const ownership = new TypeOrmStatusListOwnership(connection);
		const { agentId } = await setup.newAgent();
		const delegation = { grantType: 'delegation' as const, scopes: ['read'], ...inDays(1) };
		await setup.services[0].grantAuthority(customer, agentId, delegation);
		await setup.services[0].grantAuthority(customer, agentId, { grantType: 'acts-for' });
		const rows = await db.query<{ issuerId: string; registryName: string; registryType: string }>(
			`SELECT "issuerId", "registryName", "registryType" FROM "statusRegistry" ORDER BY "createdAt" DESC LIMIT 2`
		);
		const [token, signed] = rows;
		assert.deepEqual([token.registryType, signed.registryType], ['TokenStatusList', 'SignedBitstringStatusList']);
		const did = signed.issuerId;
		assert.deepEqual(await ownership.signedLists(customer.customerId, did), [
			{ name: token.registryName, type: 'TokenStatusList' },
			{ name: signed.registryName, type: 'SignedBitstringStatusList' },
		]);
		assert.deepEqual(await ownership.signedLists(randomUUID(), did), []);
		assert.equal(await ownership.isDelegationList(did, signed.registryName), true);
		assert.equal(await ownership.isDelegationList(did, token.registryName), false);
		assert.equal(await ownership.isDelegationList('did:cheqd:testnet:x', signed.registryName), false);

		const versions = new TypeOrmStatusListVersions(connection);
		const written = { resourceId: 'a', version: new Date().toISOString(), builtOn: 1 };
		await versions.record(did, signed.registryName, 'SignedBitstringStatusList', written);
		assert.deepEqual(await versions.last(did, signed.registryName, 'SignedBitstringStatusList'), written);

		const list = async (query: object) =>
			(await new CredentialStatusService().listStatusList({ did, ...query } as never, customer)).data?.total;
		assert.deepEqual([await list({}), await list({ listType: 'BitstringStatusList' })], [2, 0]);
	});

	it('keeps the keys agents hold themselves: one use per challenge, one key per type, no key twice', async () => {
		const [one, two] = setup.services;
		const { agentId } = await setup.newAgent();
		const settle = (work: Promise<unknown>) =>
			work.then(
				() => 'ok',
				(error: { status?: number; code?: string }) => `${error.status} ${error.code}`
			);
		const key = makeAgentKey('P-256');
		const { claims } = await one.ownKeyChallenge(customer, agentId, { type: 'P-256', purpose: 'register' });
		const proof = await signKeyProof(key.jwk, claims, key.sign);
		const same = await Promise.all([
			settle(one.registerOwnKey(customer, agentId, { proof })),
			settle(two.registerOwnKey(customer, agentId, { proof })),
		]);
		assert.deepEqual(same.sort(), ['400 key_proof_invalid', 'ok']);
		// Two keys of one type at once, on two instances: one is registered
		const other = await setup.newAgent();
		const register = async (service: typeof one) => {
			const fresh = makeAgentKey('P-256');
			const challenge = await service.ownKeyChallenge(customer, other.agentId, {
				type: 'P-256',
				purpose: 'register',
			});
			return settle(
				service.registerOwnKey(customer, other.agentId, {
					proof: await signKeyProof(fresh.jwk, challenge.claims, fresh.sign),
				})
			);
		};
		assert.deepEqual((await Promise.all([register(one), register(two)])).sort(), ['409 conflict', 'ok']);
		// The first agent's key, for the second agent
		const reuse = await one.ownKeyChallenge(customer, other.agentId, { type: 'P-256', purpose: 'replace' });
		assert.equal(
			await settle(
				one.registerOwnKey(customer, other.agentId, {
					proof: await signKeyProof(key.jwk, reuse.claims, key.sign),
				})
			),
			'409 key_in_use'
		);
		const rows = await db.query<{ keyType: string; replacedAt: Date | null }>(
			`SELECT "keyType", "replacedAt" FROM "agentOwnKey" WHERE "agentId" IN ($1, $2) AND "keyType" = 'P-256'`,
			[agentId, other.agentId]
		);
		assert.equal(rows.filter((row) => row.replacedAt === null).length, 2);
	});

	it('lists what names a replaced key, and refuses a grant that names it, on Postgres', async () => {
		const [one] = setup.services;
		const { agentId } = await setup.newAgent();
		const [own] = await one.listOwnKeys(customer, agentId);
		const day = inDays(1);
		const live = await one.grantAuthority(customer, agentId, { grantType: 'delegation', scopes: ['r'], ...day });
		const gone = await one.grantAuthority(customer, agentId, { grantType: 'delegation', scopes: ['r'], ...day });
		await one.revokeAuthority(customer, agentId, gone.grant.id);
		const next = makeAgentKey('Ed25519');
		const { claims } = await one.ownKeyChallenge(customer, agentId, { type: 'Ed25519', purpose: 'replace' });
		const answer = await one.registerOwnKey(customer, agentId, {
			proof: await signKeyProof(next.jwk, claims, next.sign),
		});
		assert.deepEqual(answer.replaced, {
			didKey: own?.didKey,
			liveGrants: [{ grantId: live.grant.id, grantType: 'delegation' }],
		});
		const { TypeormAgentStore } = await import('../../src/services/agent/agent-store.js');
		await assert.rejects(
			new TypeormAgentStore().createGrant({
				agentId,
				customerId: customer.customerId,
				grantType: 'delegation',
				issuerDid: 'did:cheqd:testnet:x',
				subjectDid: own?.didKey as string,
				format: 'jwt',
				vct: 'DelegationCredential',
				holderKey: { type: 'Ed25519', didKey: own?.didKey as string },
			}),
			{ code: 'agent_key_replaced' }
		);
		// One did:key once, at the database too
		await assert.rejects(
			db.query(
				`INSERT INTO "agentOwnKey" ("customerId", "agentId", "keyType", "publicKeyJwk", "thumbprint", "didKey", "provedAt")
				 VALUES ($1, $2, 'Ed25519', '{}', 'other', $3, now())`,
				[customer.customerId, agentId, answer.didKey]
			),
			/UQ_agentOwnKey_didKey|unique/
		);
	});

	it('takes the own-key tables away and puts them back', async () => {
		const { StudioMigrations1791702800000 } =
			await import('../../src/database/migrations/1791702800000-studio-migrations.js');
		const runner = db.studio.Connection.instance.dbConnection.createQueryRunner();
		const migration = new StudioMigrations1791702800000();
		const tables = async () =>
			(
				await db.query<{ name: string }>(
					`SELECT tablename AS name FROM pg_tables WHERE tablename IN ('agentOwnKey', 'agentKeyChallenge') ORDER BY 1`
				)
			).map((row) => row.name);
		try {
			await runner.startTransaction();
			await migration.down(runner);
			await runner.commitTransaction();
			assert.deepEqual(await tables(), []);
			await runner.startTransaction();
			await migration.up(runner);
			await runner.commitTransaction();
			assert.deepEqual(await tables(), ['agentKeyChallenge', 'agentOwnKey']);
		} finally {
			await runner.release();
		}
	});

	it('many requests at once, on both instances, with nothing held in order', async () => {
		const [one, two] = setup.services;
		for (let run = 0; run < 15; run++) {
			const { agentId } = await setup.newAgent();
			const issued = await one.grantAuthority(customer, agentId, { grantType: 'tool-scope', tools: ['search'] });
			const id = issued.grant.id;
			setup.world.beforeTokenStatus = () => new Promise((resolve) => setTimeout(resolve, Math.random() * 10));
			const work: Promise<unknown>[] = [
				one.changeGrantExpiry(customer, agentId, id, inDays(2)),
				two.changeGrantExpiry(customer, agentId, id, inDays(3)),
				two.grantAuthority(customer, agentId, { grantType: 'acts-for' }),
				one.revokeAuthority(customer, agentId, id),
				two.remove(customer, agentId),
			];
			const results = await Promise.allSettled(work);
			setup.world.beforeTokenStatus = undefined;
			assert.equal((results[4] as PromiseFulfilledResult<{ state: string }>).value?.state, 'deleted');
			const given = [issued, ...results.map((result) => (result as { value?: any }).value)].flatMap(
				(value) => value?.credential?.value ?? []
			);
			assert.ok(given.length > 0);
			assert.deepEqual([...new Set(given.map((credential) => statusOf(setup.world, credential)))], [1]);
		}
	});

	it('does not take a new grant for an agent deleted since it was read', async () => {
		const { TypeormAgentStore } = await import('../../src/services/agent/agent-store.js');
		const { agentId } = await setup.newAgent();
		assert.equal((await setup.services[0].remove(customer, agentId)).state, 'deleted');
		const grant = {
			customerId: customer.customerId,
			agentId,
			grantType: 'tool-scope',
			format: 'sd-jwt-vc' as const,
		};
		await assert.rejects(
			new TypeormAgentStore().createGrant({ ...grant, issuerDid: 'did:x', subjectDid: 'did:y', vct: 'v' }),
			{ status: 404 }
		);
	});

	it('a payment address bound during a suspension', async () => {
		const refused = await suspendDuringBinding(setup);
		assert.equal(refused.bound.error?.status, 409);
		assert.deepEqual(refused.addresses, []);
		const { agent, statuses } = await bindDuringSuspension(setup);
		assert.deepEqual([agent.status, statuses], ['suspended', [2, 2]]);
	});

	it('a suspension during a reactivation', async () => {
		payerLock = true;
		const { answers, status, onLedger } = await suspendDuringActivation(setup);
		payerLock = false;
		assert.deepEqual([answers, status, onLedger], [['active', 'suspended'], 'suspended', 2]);
	});

	it('remembers the last version of a status list beside the other metadata of its row', async () => {
		const { TypeOrmStatusListVersions } =
			await import('../../src/services/identity/engine/credo/status-list-ownership.js');
		const versions = new TypeOrmStatusListVersions(db.studio.Connection.instance.dbConnection);
		const { agentId } = await setup.newAgent();
		await setup.services[0].grantAuthority(customer, agentId, { grantType: 'acts-for' });
		const [{ issuerId, registryName }] = await db.query<{ issuerId: string; registryName: string }>(
			`SELECT "issuerId", "registryName" FROM "statusRegistry" ORDER BY "createdAt" DESC LIMIT 1`
		);
		const list = [issuerId, registryName, 'TokenStatusList'] as const;
		assert.equal(await versions.last(...list), undefined);
		await db.query(`UPDATE "statusRegistry" SET "metadata" = '{"kept": true}' WHERE "registryName" = $1`, [
			registryName,
		]);
		for (const resourceId of ['a', 'b']) {
			const written = { resourceId, version: new Date().toISOString() };
			await versions.record(...list, written);
			assert.deepEqual(await versions.last(...list), written);
		}
		assert.equal(await versions.last(issuerId, registryName, 'StatusList2021Revocation'), undefined);
		assert.equal(await versions.unsettled(...list), false);
		await versions.sending(...list);
		assert.deepEqual([await versions.unsettled(...list), (await versions.last(...list))?.resourceId], [true, 'b']);
		await versions.record(...list, { resourceId: 'c', version: new Date().toISOString() });
		assert.equal(await versions.unsettled(...list), false);
		const [row] = await db.query<{ metadata: { kept: boolean } }>(
			`SELECT "metadata" FROM "statusRegistry" WHERE "registryName" = $1`,
			[registryName]
		);
		assert.equal(row.metadata.kept, true);
	});
});
