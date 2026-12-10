import { describe, expect, it } from '@jest/globals';
import { GENERIC_REFUSAL, scopeRefusal } from '../../../src/middleware/auth/scope-refusal.js';

const PORTAL_ONLY = ['read:did:testnet', 'read:credential:testnet', 'create:agent'];
const TESTNET_PLAN = [...PORTAL_ONLY, 'create:did:testnet', 'request:faucet:testnet', 'create:key'];
const BUILD_PLAN = [...TESTNET_PLAN, 'create:did:mainnet'];

describe('scopeRefusal (U-79)', () => {
	it('tells an account with no plan to start the free trial, keeping the old first sentence', () => {
		const refusal = scopeRefusal('create:did:testnet', PORTAL_ONLY, '/did/create');
		expect(refusal.code).toBe('plan_required');
		expect(refusal.error.startsWith(GENERIC_REFUSAL)).toBe(true);
		expect(refusal.error).toContain('free Basic trial');
	});

	it('says the same for scopes without a network, such as keys and the faucet', () => {
		expect(scopeRefusal('create:key', PORTAL_ONLY, '/key/create').code).toBe('plan_required');
		expect(scopeRefusal('request:faucet:testnet', PORTAL_ONLY, '/account/faucet').code).toBe('plan_required');
	});

	it('names the Build plan for mainnet when the account is on Basic', () => {
		const refusal = scopeRefusal('create:did:mainnet', TESTNET_PLAN, '/did/create');
		expect(refusal.code).toBe('build_plan_required');
		expect(refusal.error.startsWith(GENERIC_REFUSAL)).toBe(true);
		expect(refusal.error).toContain('Build plan');
	});

	it('names the Build plan for mainnet when the account has no plan at all', () => {
		expect(scopeRefusal('create:did:mainnet', PORTAL_ONLY, '/did/create').code).toBe('build_plan_required');
	});

	it('keeps the generic refusal when the account has the plan and still lacks the scope', () => {
		expect(scopeRefusal('update:something', BUILD_PLAN, '/x')).toEqual({
			code: 'forbidden',
			error: GENERIC_REFUSAL,
		});
	});

	it('never talks about plans on staff routes', () => {
		expect(scopeRefusal('admin:customers', PORTAL_ONLY, '/admin/customers')).toEqual({
			code: 'forbidden',
			error: GENERIC_REFUSAL,
		});
	});
});
