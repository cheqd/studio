/**
 * What a 403 for a missing scope says (U-79, U-80).
 *
 * Write scopes come from the plan roles: the Testnet role (a Basic plan, its free trial, or Build) and the Mainnet
 * role (Build). An account with no plan, or whose trial has ended, has only the portal role, so every write is
 * refused. The old message ("Your account is not authorized to carry out this action") did not say that a plan is
 * the way to get the scope. It is kept as the first sentence, so clients matching it still do, and the refusal adds
 * which plan is needed and a stable code the portal can act on.
 */
export type ScopeRefusal = { code: 'plan_required' | 'build_plan_required' | 'forbidden'; error: string };

/** A scope only the Testnet role grants; holding it means the account has a plan. */
const TESTNET_PLAN_MARKER = 'create:did:testnet';
/** A scope only the Mainnet role grants; holding it means the account is on Build. */
const MAINNET_PLAN_MARKER = 'create:did:mainnet';

export const GENERIC_REFUSAL = 'Unauthorized error: Your account is not authorized to carry out this action.';

export function scopeRefusal(requiredScope: string, callerScopes: readonly string[], path: string): ScopeRefusal {
	// Staff routes are not about plans
	if (path.startsWith('/admin/')) return { code: 'forbidden', error: GENERIC_REFUSAL };
	const scopes = new Set(callerScopes);
	if (requiredScope.endsWith(':mainnet') && !scopes.has(MAINNET_PLAN_MARKER)) {
		return {
			code: 'build_plan_required',
			error: `${GENERIC_REFUSAL} Mainnet needs the Build plan: choose Build under Plan and billing.`,
		};
	}
	if (!scopes.has(TESTNET_PLAN_MARKER)) {
		return {
			code: 'plan_required',
			error: `${GENERIC_REFUSAL} This needs a plan: start the free Basic trial under Plan and billing to create identifiers, keys and credentials, and to use the faucet.`,
		};
	}
	return { code: 'forbidden', error: GENERIC_REFUSAL };
}
