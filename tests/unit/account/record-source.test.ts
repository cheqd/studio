import { describe, expect, it } from '@jest/globals';
import type { Request } from 'express';
import { AccountAuthProvider } from '../../../src/middleware/auth/routes/api/account-auth.js';
import { AuthRuleRepository } from '../../../src/middleware/auth/routes/auth-rule-repository.js';
import { SOURCE_RECORD_WINDOW_MS, isValidSource, sourceRecordableSince } from '../../../src/helpers/source.js';

describe('sourceRecordableSince', () => {
	it('is one day before now', () => {
		const now = new Date('2026-12-10T12:00:00Z');
		expect(sourceRecordableSince(now).toISOString()).toBe('2026-12-09T12:00:00.000Z');
		expect(SOURCE_RECORD_WINDOW_MS).toBe(24 * 60 * 60 * 1000);
	});
});

describe('source labels the portal sends from docs links', () => {
	it.each(['docs-credo', 'docs-veramo', 'docs-cheqd-sdk', 'docs-faucet', 'agent-quickstart'])('accepts %s', (s) => {
		expect(isValidSource(s)).toBe(true);
	});

	it.each(['Docs-Credo', 'docs_credo', '-docs', '', 'a'.repeat(33), 'docs credo'])('rejects %j', (s) => {
		expect(isValidSource(s)).toBe(false);
	});
});

describe('POST /account/source auth rule', () => {
	const repository = new AuthRuleRepository();
	repository.push(new AccountAuthProvider());
	const requestFor = (method: string, path: string) => ({ method, path }) as unknown as Request;

	it('requires read:account, which every portal user holds', () => {
		const rule = repository.match(requestFor('POST', '/account/source'));
		expect(rule).not.toBeNull();
		expect(rule?.isValidScope('read:account')).toBe(true);
	});

	it('rejects credentials without it', () => {
		const rule = repository.match(requestFor('POST', '/account/source'));
		expect(rule?.areValidScopes([])).toBe(false);
		expect(rule?.areValidScopes(['request:faucet:testnet'])).toBe(false);
	});

	it('is not open to unauthenticated callers', () => {
		const rule = repository.match(requestFor('POST', '/account/source'));
		expect(rule?.isAllowedUnauthorized()).toBe(false);
	});

	it('does not match GET or a longer path', () => {
		expect(repository.match(requestFor('GET', '/account/source'))).toBeNull();
		expect(repository.match(requestFor('POST', '/account/source/x'))).toBeNull();
	});
});
