import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AgentService } from '../../../src/services/agent/agent-service.js';
import { customerA, newWorld, seedOrganisationDid } from './fakes.js';
import type { FakeStore } from './fakes.js';
import {
	bindDuringSuspension,
	holdNextStatusWrite,
	inDays,
	overlap,
	statusOf,
	suspendDuringBinding,
} from './grant-races.js';
import type { RaceSetup } from './grant-races.js';

let setup: RaceSetup;
let store: FakeStore;
let one: AgentService;
let two: AgentService;

beforeEach(() => {
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
	const fresh = newWorld();
	store = fresh.store;
	const service = () => new AgentService({ store, engineFor: fresh.engineFor, removalWaitMs: () => 5000 });
	one = service();
	two = service();
	setup = {
		world: fresh.world,
		customer: customerA,
		services: [one, two],
		newAgent: async () =>
			one.register(customerA, {
				name: 'a',
				network: 'testnet',
				actsForDid: await seedOrganisationDid(fresh.world, customerA),
			}),
	};
});

describe('overlapping changes to one grant leave no credential that cannot be revoked', () => {
	it('a revocation during an expiry change: the change is refused', async () => {
		const { outcomes, live, grantId } = await overlap(setup, ({ agentId, grantId: id }) => [
			() => one.changeGrantExpiry(customerA, agentId, id, inDays(2)),
			() => one.revokeAuthority(customerA, agentId, id),
		]);
		expect(outcomes[0].error).toMatchObject({ status: 409, message: 'The grant is revoked' });
		expect(outcomes[1].value.revokedAt).toBeInstanceOf(Date);
		expect(live()).toEqual([]);
		expect(store.storedCredentials.filter((c) => c.grantId === grantId)).toHaveLength(1);
	});

	it('an expiry change during a revocation: the replacement is revoked too', async () => {
		const { outcomes, live } = await overlap(setup, ({ agentId, grantId }) => [
			() => one.revokeAuthority(customerA, agentId, grantId),
			() => two.changeGrantExpiry(customerA, agentId, grantId, inDays(2)),
		]);
		expect(outcomes[0].value.revokedAt).toBeInstanceOf(Date);
		expect(outcomes[1].value.credential.value).toBeTruthy();
		expect(live()).toEqual([]);
	});

	it('is not reported as revoked when the replacement cannot be revoked, and can be revoked again', async () => {
		const { agentId, grantId, outcomes, live } = await overlap(setup, (ids) => [
			() => one.revokeAuthority(customerA, ids.agentId, ids.grantId),
			async () => {
				const changed = await two.changeGrantExpiry(customerA, ids.agentId, ids.grantId, inDays(2));
				// The held write applies, then the next one fails
				setup.world.beforeTokenStatus = async () => {
					throw new Error('ledger down');
				};
				return changed;
			},
		]);
		expect(outcomes[0].error?.message).toBe('ledger down');
		expect(store.grants.get(grantId)?.revokedAt).toBeNull();
		expect(live()).toHaveLength(1);
		setup.world.beforeTokenStatus = undefined;
		await one.revokeAuthority(customerA, agentId, grantId);
		expect(live()).toEqual([]);
	});

	it('two instances changing the expiry at once: one wins, and only its credential is valid', async () => {
		const { agentId, grantId, outcomes, live } = await overlap(setup, (ids) => [
			() => one.changeGrantExpiry(customerA, ids.agentId, ids.grantId, inDays(2)),
			() => two.changeGrantExpiry(customerA, ids.agentId, ids.grantId, inDays(3)),
		]);
		expect(outcomes[0].error).toMatchObject({ status: 409 });
		expect(live()).toEqual([outcomes[1].value.credential.value]);
		const stored = await one.getAuthorityCredential(customerA, agentId, grantId);
		expect(stored.credential.value).toBe(live()[0]);
		await one.revokeAuthority(customerA, agentId, grantId);
		expect(live()).toEqual([]);
	});

	it('deleting the agent during an expiry change: the change is refused', async () => {
		const { outcomes, live } = await overlap(setup, ({ agentId, grantId }) => [
			() => one.changeGrantExpiry(customerA, agentId, grantId, inDays(2)),
			() => two.remove(customerA, agentId),
		]);
		expect(outcomes[0].error).toMatchObject({ status: 404 });
		expect(outcomes[1].value).toMatchObject({ state: 'deleted', revokedGrants: 1 });
		expect(live()).toEqual([]);
	});

	it.each([
		['an expiry change', (id: string, grant: string) => two.changeGrantExpiry(customerA, id, grant, inDays(2)), 1],
		['a new grant', (id: string) => two.grantAuthority(customerA, id, { grantType: 'acts-for' }), 2],
	])('%s while the agent is being deleted: it is revoked before the agent goes', async (_label, change, revoked) => {
		const { outcomes, live } = await overlap(setup, ({ agentId, grantId }) => [
			() => one.remove(customerA, agentId),
			() => change(agentId, grantId),
		]);
		expect(outcomes[0].value).toMatchObject({ state: 'deleted', revokedGrants: revoked });
		expect(outcomes[1].value.credential.value).toBeTruthy();
		expect(live()).toEqual([]);
	});

	it.each([
		['grant', (id: string) => two.grantAuthority(customerA, id, { grantType: 'acts-for' })],
		[
			'payment address',
			(id: string) =>
				two.bindPaymentAddress(customerA, id, {
					account: 'eip155:8453:0x1111111111111111111111111111111111111111',
				}),
		],
	])('a %s signed before the agent was deleted but saved after it is refused', async (_label, create) => {
		const { agentId } = await setup.newAgent();
		const reserve = store.reserveStatusIndex.bind(store);
		store.reserveStatusIndex = async (...args) => {
			store.reserveStatusIndex = reserve;
			expect(await one.remove(customerA, agentId)).toMatchObject({ state: 'deleted' });
			return reserve(...args);
		};
		await expect(create(agentId)).rejects.toMatchObject({ status: 404 });
		expect([store.grants.size, store.bindings.size]).toEqual([0, 0]);
	});

	it('reactivating an agent does not restore a payment address revoked meanwhile', async () => {
		const { agentId } = await setup.newAgent();
		const account = 'eip155:8453:0x1111111111111111111111111111111111111111';
		const bound = await one.bindPaymentAddress(customerA, agentId, { account });
		await one.update(customerA, agentId, { status: 'suspended' });
		const held = holdNextStatusWrite(setup.world);
		const reactivated = one.update(customerA, agentId, { status: 'active' });
		await held.reached;
		await two.revokePaymentAddress(customerA, agentId, bound.binding.id);
		held.release();
		await reactivated;
		expect(statusOf(setup.world, bound.credential.value)).toBe(1);
	});
});

describe('a payment address bound while the agent is suspended is not left valid', () => {
	it('is refused when the suspension finishes first', async () => {
		const { bound, addresses } = await suspendDuringBinding(setup);
		expect(bound.error).toMatchObject({ status: 409, message: 'The agent is suspended' });
		expect(addresses).toEqual([]);
	});

	it('is suspended too when it is bound first', async () => {
		const { agent, statuses } = await bindDuringSuspension(setup);
		expect(agent.status).toBe('suspended');
		expect(statuses).toEqual([2, 2]);
	});
});
