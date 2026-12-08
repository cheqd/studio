import type { CustomerEntity } from '../../database/entities/customer.entity.js';
import { withPayerLock } from '../identity/ledger-lock.js';
import type { AgentEngineProvider } from './agent-engine.js';
import { AgentService } from './agent-service.js';

export * from './agent-errors.js';
export type { AgentEngineProvider } from './agent-engine.js';
export { AgentService } from './agent-service.js';
export type { AgentStore } from './agent-store.js';

/**
 * The engine for a customer's agent calls. The `EngineRouter` always answers Credo for the `agent` route family
 * (engine spec 4.1): no flag applies, and Veramo has none of the agent methods. Imported lazily so loading this module does not load the identity services.
 */
export const routedEngine: AgentEngineProvider = async (customer: CustomerEntity) => {
	const [{ IdentityServiceStrategySetup }, { engineRouter }] = await Promise.all([
		import('../identity/index.js'),
		import('../identity/engine/index.js'),
	]);
	const service = new IdentityServiceStrategySetup(customer.customerId).agent;
	return engineRouter.engineFor({ customerId: customer.customerId, route: 'agent' }, service);
};

/** The engine Studio recorded for an identifier (U-82). Imported lazily, like the router. */
export const recordedDidEngine = async (did: string): Promise<unknown> => {
	// Without Studio's database nothing is recorded, which is not the same as a legacy row
	if (process.env.ENABLE_EXTERNAL_DB !== 'true') return undefined;
	const { DbArtifactEngineLookup } = await import('../identity/engine/db-lookups.js');
	return new DbArtifactEngineLookup().recordedEngine({ kind: 'did', id: did });
};

export interface AgentServices {
	agents: AgentService;
}

let services: AgentServices | undefined;

/** The wired services. The TypeORM store (and with it every entity) is imported on first use, not at start-up. */
export async function agentServices(): Promise<AgentServices> {
	if (!services) {
		const { TypeormAgentStore } = await import('./agent-store.js');
		const { sharedPayerLockSource } = await import('../identity/payer-lock-pool.js');
		const store = new TypeormAgentStore();
		services = {
			agents: new AgentService({
				store,
				engineFor: routedEngine,
				issuerEngine: recordedDidEngine,
				// The lock pool: not the main one, and with no ledger holder so it does not count against the customer's share
				// of it, which the ledger writes inside need
				withLock: (key, work) => withPayerLock(sharedPayerLockSource(), key, work),
			}),
		};
	}
	return services;
}
