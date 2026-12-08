import type { AgentService } from '../../../src/services/agent/agent-service.js';
import type { CustomerEntity } from '../../../src/database/entities/customer.entity.js';
import type { World } from './fakes.js';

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

/** The ledger's value for the status entry of an SD-JWT VC: 0 valid, 1 revoked. */
export function statusOf(world: World, credential: unknown): number {
	const body = JSON.parse(Buffer.from(String(credential).split('.')[1] as string, 'base64url').toString('utf8'));
	const { uri, idx } = body.status.status_list;
	return world.lists.get(uri)?.entries[idx] as number;
}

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
	operations: (ids: { agentId: string; grantId: string }) => [() => Promise<unknown>, () => Promise<unknown>]
) {
	const { agentId } = await newAgent();
	const issued = await services[0].grantAuthority(customer, agentId, { grantType: 'tool-scope', tools: ['search'] });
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
