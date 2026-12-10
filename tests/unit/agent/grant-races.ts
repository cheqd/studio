import type { AgentService, GrantInput } from '../../../src/services/agent/agent-service.js';
import type { CustomerEntity } from '../../../src/database/entities/customer.entity.js';
import { FakeEngine, type World } from './fakes.js';

/**
 * Operations on one grant that overlap, as they do when the ledger is slow or two instances serve the account. Shared
 * by the unit test (fake store) and the integration test (Postgres). `services` are two instances of Studio.
 */
export interface RaceSetup {
	world: World;
	customer: CustomerEntity;
	services: [AgentService, AgentService];
	/** A new agent acting for an organisation DID of the customer. */
	newAgent: () => Promise<{ agentId: string }>;
}

export const inDays = (days: number) => ({
	expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString(),
});

/** Holds the next ledger status write until `release`. `reached` resolves once the write is waiting. */
export function holdNextStatusWrite(world: World) {
	let release!: () => void;
	let arrived!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	const reached = new Promise<void>((resolve) => (arrived = resolve));
	world.beforeTokenStatus = async () => {
		world.beforeTokenStatus = undefined;
		arrived();
		await released;
	};
	return { reached, release };
}

/** The ledger's value for the status entry of an SD-JWT VC or a delegation: 0 valid, 1 revoked. */
export function statusOf(world: World, credential: unknown): number {
	const body = JSON.parse(Buffer.from(String(credential).split('.')[1] as string, 'base64url').toString('utf8'));
	if (body.vc) {
		const { statusListCredential, statusListIndex } = body.vc.credentialStatus;
		const bits = world.bitstringLists.get(statusListCredential)?.bits as Uint8Array;
		return ((bits[statusListIndex >> 3] as number) >> (7 - (statusListIndex % 8))) & 1;
	}
	const { uri, idx } = body.status.status_list;
	return world.lists.get(uri)?.entries[idx] as number;
}

/** Binds a payment address, and suspends the agent on the other instance after the binding is signed, before it is kept. */
export async function suspendDuringBinding({ customer, services, newAgent }: RaceSetup) {
	const { agentId } = await newAgent();
	const sign = FakeEngine.prototype.signWithDidKey;
	FakeEngine.prototype.signWithDidKey = async function (...args) {
		FakeEngine.prototype.signWithDidKey = sign;
		await services[1].update(customer, agentId, { status: 'suspended' });
		return sign.apply(this, args);
	};
	const bound = await settle(services[0].bindPaymentAddress(customer, agentId, { account: account('a') }));
	return { bound, addresses: await services[0].listPaymentAddresses(customer, agentId) };
}

/** Suspends an agent with one payment address, and binds another while the suspension is at its ledger write. */
export async function bindDuringSuspension({ world, customer, services, newAgent }: RaceSetup) {
	const { agentId } = await newAgent();
	const first = await services[0].bindPaymentAddress(customer, agentId, { account: account('a') });
	const held = holdNextStatusWrite(world);
	const suspension = services[0].update(customer, agentId, { status: 'suspended' });
	await held.reached;
	const second = await services[1].bindPaymentAddress(customer, agentId, { account: account('b') });
	held.release();
	const agent = await suspension;
	return { agent, statuses: [first, second].map(({ credential }) => statusOf(world, credential.value)) };
}
/** Reactivates a suspended agent, and suspends it again on the other instance while that is at its ledger write. */
export async function suspendDuringActivation({ world, customer, services, newAgent }: RaceSetup) {
	const { agentId } = await newAgent();
	const { credential } = await services[0].bindPaymentAddress(customer, agentId, { account: account('a') });
	await services[0].update(customer, agentId, { status: 'suspended' });
	const held = holdNextStatusWrite(world);
	const activation = services[0].update(customer, agentId, { status: 'active' });
	await held.reached;
	const suspension = services[1].update(customer, agentId, { status: 'suspended' });
	// Time for a suspension that does not wait to be answered
	await Promise.race([suspension, new Promise((resolve) => setTimeout(resolve, 50))]);
	held.release();
	const answers = [(await activation).status, (await suspension).status];
	const { status } = await services[0].get(customer, agentId);
	return { answers, status, onLedger: statusOf(world, credential.value) };
}
const account = (digit: string) => `eip155:8453:0x${digit.repeat(40)}`;

type Outcome = { value?: any; error?: { status?: number; code?: string; message?: string } };
const settle = (work: Promise<unknown>): Promise<Outcome> =>
	work.then(
		(value) => ({ value }),
		(error) => ({ error })
	);

/**
 * Starts `first`, holds it at its ledger write, runs `second` to the end, then lets `first` finish. Returns both
 * outcomes and every credential a caller was given, with its status on the ledger.
 */
export async function overlap(
	{ world, customer, services, newAgent }: RaceSetup,
	operations: (ids: { agentId: string; grantId: string }) => [() => Promise<unknown>, () => Promise<unknown>],
	grant: GrantInput = { grantType: 'tool-scope', tools: ['search'] }
) {
	const { agentId } = await newAgent();
	const issued = await services[0].grantAuthority(customer, agentId, grant);
	const [first, second] = operations({ agentId, grantId: issued.grant.id });
	const held = holdNextStatusWrite(world);
	const firstOutcome = settle(first());
	await held.reached;
	const secondOutcome = await settle(second());
	held.release();
	const outcomes = [await firstOutcome, secondOutcome] as const;
	const handedOut = [issued.credential.value, ...outcomes.map((o) => o.value?.credential?.value)].filter(Boolean);
	return {
		agentId,
		grantId: issued.grant.id,
		outcomes,
		live: () => handedOut.filter((c) => statusOf(world, c) === 0),
	};
}
