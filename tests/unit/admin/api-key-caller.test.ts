import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';

jest.unstable_mockModule('../../../src/database/connection/connection.js', () => ({
	Connection: { instance: { dbConnection: { getRepository: () => ({}) } } },
}));

const { APIKeyController } = await import('../../../src/controllers/admin/api-key.js');
const { APIKeyService } = await import('../../../src/services/admin/api-key.js');
const { APITokenUserInfoFetcher } = await import('../../../src/middleware/auth/user-info-fetcher/api-token.js');
const { sha256 } = await import('../../../src/utils/index.js');
const { eventTracker } = await import('../../../src/services/track/tracker.js');

const customer = { customerId: 'customer-1' };
const PRESENTED = 'caas_presented';
const OTHER = 'caas_other';
const entity = (apiKey: string) => ({
	apiKey,
	name: 'key',
	createdAt: new Date(),
	expiresAt: new Date(Date.now() + 86_400_000),
	revoked: false,
	fingerprint: sha256(apiKey),
	customer,
	user: { logToId: 'user-1' },
});

type Action = 'create' | 'update' | 'list' | 'get' | 'revoke';

/** Locals as the real API key fetcher leaves them. */
async function apiKeyLocals() {
	const response = { locals: {} as Record<string, unknown> };
	const provider = { getUserScopes: async () => ({ status: 200, data: ['admin:api-key:list'] }) };
	await new APITokenUserInfoFetcher(PRESENTED, provider as never).verifyToken(response as never);
	return response.locals;
}

async function call(action: Action, locals: Record<string, unknown>, input: { body?: unknown; query?: unknown } = {}) {
	const result = { status: 0, body: undefined as Record<string, unknown> | undefined };
	const response = {
		locals,
		status: (code: number) => ((result.status = code), response),
		json: (body: Record<string, unknown>) => ((result.body = body), response),
	};
	const request = { body: {}, query: {}, ...input } as unknown as Request;
	await new APIKeyController()[action](request, response as unknown as Response);
	return result;
}

const service = APIKeyService.instance;
let touched: ReturnType<typeof jest.spyOn>[];
beforeEach(() => {
	jest.spyOn(eventTracker, 'notify').mockResolvedValue(undefined as never);
	// The test entities hold plain keys, so "decrypting" returns them as they are
	jest.spyOn(service, 'decryptAPIKey').mockImplementation(async (stored) => stored);
	jest.spyOn(service, 'authenticate').mockResolvedValue(entity(PRESENTED) as never);
	touched = [
		jest.spyOn(service, 'countActive').mockResolvedValue(0),
		jest.spyOn(service, 'create').mockResolvedValue(entity('caas_new') as never),
		jest.spyOn(service, 'updateEntity').mockImplementation(
			async (existing, changes) =>
				({
					...existing,
					...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
				}) as never
		),
		jest.spyOn(service, 'find').mockResolvedValue([entity(PRESENTED), entity(OTHER)] as never),
		jest.spyOn(service, 'getOwned').mockImplementation(async (key) => entity(key) as never),
		jest
			.spyOn(service, 'getOwnedById')
			.mockImplementation(async (id) => entity(id === sha256(PRESENTED) ? PRESENTED : OTHER) as never),
		jest.spyOn(service, 'findOne').mockImplementation(async (where) => {
			// The newest key of the customer is the other one
			const { fingerprint } = where as { fingerprint?: string };
			return entity(fingerprint === sha256(PRESENTED) ? PRESENTED : OTHER) as never;
		}),
	];
});
afterEach(() => {
	jest.restoreAllMocks();
});

const cases: [string, Action, { body?: unknown; query?: unknown }, number][] = [
	['create a key', 'create', { body: { name: 'n' } }, 201],
	['list keys', 'list', {}, 200],
	['update another key', 'update', { body: { apiKey: OTHER, name: 'n' } }, 200],
	['extend the presented key', 'update', { body: { apiKey: PRESENTED, expiresAt: new Date() } }, 200],
	['read another key', 'get', { query: { apiKey: OTHER } }, 200],
	['revoke another key', 'revoke', { body: { apiKey: OTHER } }, 200],
	['read another key by identifier', 'get', { query: { apiKeyId: sha256(OTHER) } }, 200],
	['revoke another key by identifier', 'revoke', { body: { apiKeyId: sha256(OTHER) } }, 200],
	[
		'revoke another key, naming it by identifier beside the presented key',
		'revoke',
		{ body: { apiKey: PRESENTED, apiKeyId: sha256(OTHER) } },
		200,
	],
];

describe('API key routes called with an API key', () => {
	it.each(cases)('refuses to %s, before any lookup', async (_name, action, input) => {
		const result = await call(action, await apiKeyLocals(), input);
		expect(result.status).toBe(403);
		expect(result.body).toEqual({ error: expect.any(String), code: 'api_key_not_allowed' });
		for (const spy of touched) expect(spy).not.toHaveBeenCalled();
	});

	it('returns the presented key, not the newest one, when no key is named', async () => {
		expect(await call('get', await apiKeyLocals())).toMatchObject({
			status: 200,
			body: { apiKeyId: sha256(PRESENTED) },
		});
	});

	it('can read and revoke itself', async () => {
		const locals = await apiKeyLocals();
		expect(await call('get', locals, { query: { apiKey: PRESENTED } })).toMatchObject({ status: 200 });
		expect(await call('revoke', locals, { body: { apiKey: PRESENTED } })).toMatchObject({
			status: 200,
			body: { apiKeyId: sha256(PRESENTED), revoked: true },
		});
		expect(await call('revoke', locals, { body: { apiKeyId: sha256(PRESENTED) } })).toMatchObject({
			status: 200,
			body: { apiKeyId: sha256(PRESENTED), revoked: true },
		});
	});
});

describe('API key routes called from a signed-in session', () => {
	const locals = { customer, user: { logToId: 'user-1' } };
	it.each(cases)('can %s', async (_name, action, input, status) => {
		expect((await call(action, locals, input)).status).toBe(status);
	});

	it('gets the newest key when no key is named', async () => {
		expect(await call('get', locals)).toMatchObject({ status: 200, body: { apiKeyId: sha256(OTHER) } });
	});
});
