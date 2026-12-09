import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';

// The repository is the only database access the service makes: each test gives it the rows it should see
const rows: Record<string, unknown>[] = [];
const repository = {
	find: async () => rows,
	findOne: async ({ where }: { where: { fingerprint?: string } }) =>
		rows.find((row) => row.fingerprint === where.fingerprint) ?? null,
	save: async (row: Record<string, unknown>) => row,
};
jest.unstable_mockModule('../../../src/database/connection/connection.js', () => ({
	Connection: { instance: { dbConnection: { getRepository: () => repository } } },
}));

const { APIKeyController } = await import('../../../src/controllers/admin/api-key.js');
const { APIKeyService } = await import('../../../src/services/admin/api-key.js');
const { sha256 } = await import('../../../src/utils/index.js');
const { eventTracker } = await import('../../../src/services/track/tracker.js');

const service = APIKeyService.instance;
const OURS = { customerId: 'customer-a' };
const THEIRS = { customerId: 'customer-b' };
const ourKey = APIKeyService.generateAPIKey('user-a');
const ourOtherKey = APIKeyService.generateAPIKey('user-a');
const theirKey = APIKeyService.generateAPIKey('user-b');

/** A stored row as the database holds it: the key encrypted, its fingerprint, its owner. */
async function storedRow(apiKey: string, customer: { customerId: string }) {
	return {
		apiKeyHash: await APIKeyService.hashAPIKey(apiKey),
		apiKey: await service.encryptAPIKey(apiKey),
		fingerprint: sha256(apiKey),
		name: `key for ${customer.customerId}`,
		createdAt: new Date('2026-11-01T00:00:00Z'),
		expiresAt: new Date('2099-01-01T00:00:00Z'),
		revoked: false,
		customer,
		user: { logToId: 'user' },
	};
}

async function call(action: 'list' | 'get' | 'revoke' | 'update', input: { body?: unknown; query?: unknown } = {}) {
	const result = { status: 0, body: undefined as Record<string, unknown> | undefined };
	const response = {
		locals: { customer: OURS, user: { logToId: 'user-a' } },
		status: (code: number) => ((result.status = code), response),
		json: (body: Record<string, unknown>) => ((result.body = body), response),
	};
	const request = { body: {}, query: {}, ...input } as unknown as Request;
	await new APIKeyController()[action](request, response as unknown as Response);
	return result;
}

const revokedFlag = (apiKey: string) => rows.find((row) => row.fingerprint === sha256(apiKey))?.revoked;

beforeEach(async () => {
	jest.spyOn(eventTracker, 'notify').mockResolvedValue(undefined as never);
	rows.length = 0;
	rows.push(await storedRow(ourKey, OURS), await storedRow(ourOtherKey, OURS), await storedRow(theirKey, THEIRS));
});
afterEach(() => {
	jest.restoreAllMocks();
});

describe('APIKeyService.maskAPIKey', () => {
	it('keeps the prefix and the first and last four characters of the secret part', () => {
		const masked = APIKeyService.maskAPIKey(ourKey);
		const secret = ourKey.slice('caas_'.length);
		expect(masked).toBe(`caas_${secret.slice(0, 4)}...${secret.slice(-4)}`);
		expect(masked.length).toBeLessThan(20);
	});

	it('hides a value too short to mask safely', () => {
		expect(APIKeyService.maskAPIKey('caas_short')).toBe('caas_...');
		expect(APIKeyService.maskAPIKey('short')).toBe('...');
	});
});

describe('GET /admin/api-key/list', () => {
	it('never contains a full key, and gives each key its identifier', async () => {
		// The repository hands back every row; the route filters by customer through the query it sends
		rows.splice(2, 1);
		const { status, body } = await call('list');
		expect(status).toBe(200);
		const text = JSON.stringify(body);
		for (const key of [ourKey, ourOtherKey]) {
			expect(text).not.toContain(key);
			expect(text).not.toContain(key.slice(5, 40));
		}
		const listed = (body?.apiKeys as Record<string, unknown>[]).map((k) => [k.apiKey, k.apiKeyId]);
		expect(listed).toEqual([
			[APIKeyService.maskAPIKey(ourKey), sha256(ourKey)],
			[APIKeyService.maskAPIKey(ourOtherKey), sha256(ourOtherKey)],
		]);
	});
});

describe('GET /admin/api-key/get', () => {
	it('returns the masked key when named by identifier or by value', async () => {
		for (const query of [{ apiKeyId: sha256(ourKey) }, { apiKey: ourKey }]) {
			const { status, body } = await call('get', { query });
			expect(status).toBe(200);
			expect(body).toMatchObject({ apiKey: APIKeyService.maskAPIKey(ourKey), apiKeyId: sha256(ourKey) });
			expect(JSON.stringify(body)).not.toContain(ourKey);
		}
	});

	it("does not find another customer's key by identifier", async () => {
		expect((await call('get', { query: { apiKeyId: sha256(theirKey) } })).status).toBe(404);
	});
});

describe('DELETE /admin/api-key/revoke', () => {
	it('revokes by identifier, and answers with the masked key', async () => {
		const { status, body } = await call('revoke', { body: { apiKeyId: sha256(ourKey) } });
		expect(status).toBe(200);
		expect(body).toEqual({ apiKey: APIKeyService.maskAPIKey(ourKey), apiKeyId: sha256(ourKey), revoked: true });
		expect(revokedFlag(ourKey)).toBe(true);
		expect(revokedFlag(ourOtherKey)).toBe(false);
	});

	it('still revokes by the full key, for older callers', async () => {
		const { status, body } = await call('revoke', { body: { apiKey: ourOtherKey } });
		expect(status).toBe(200);
		expect(body).toMatchObject({ apiKeyId: sha256(ourOtherKey), revoked: true });
		expect(JSON.stringify(body)).not.toContain(ourOtherKey);
		expect(revokedFlag(ourOtherKey)).toBe(true);
	});

	it("refuses another customer's identifier, as if it did not exist", async () => {
		const theirs = await call('revoke', { body: { apiKeyId: sha256(theirKey) } });
		const unknown = await call('revoke', { body: { apiKeyId: sha256('caas_unknown') } });
		expect(theirs).toEqual(unknown);
		expect(theirs.status).toBe(404);
		expect(revokedFlag(theirKey)).toBe(false);
	});

	it("refuses another customer's full key", async () => {
		expect((await call('revoke', { body: { apiKey: theirKey } })).status).toBe(404);
		expect(revokedFlag(theirKey)).toBe(false);
	});

	it('treats a key that is already revoked as not found', async () => {
		expect((await call('revoke', { body: { apiKeyId: sha256(ourKey) } })).status).toBe(200);
		expect((await call('revoke', { body: { apiKeyId: sha256(ourKey) } })).status).toBe(404);
		expect((await call('revoke', { body: { apiKey: ourKey } })).status).toBe(404);
	});
});

describe('POST /admin/api-key/update', () => {
	it('renames by identifier and answers with the masked key', async () => {
		const { status, body } = await call('update', { body: { apiKeyId: sha256(ourKey), name: 'renamed' } });
		expect(status).toBe(200);
		expect(body).toMatchObject({ apiKey: APIKeyService.maskAPIKey(ourKey), name: 'renamed' });
	});

	it("refuses another customer's identifier", async () => {
		expect((await call('update', { body: { apiKeyId: sha256(theirKey), name: 'x' } })).status).toBe(404);
		expect(rows[2].name).toBe('key for customer-b');
	});
});

describe('request validation', () => {
	const errorsFor = async (validators: unknown[], body: unknown) => {
		const request = { body, query: {} } as unknown as Request;
		for (const validator of validators as { run: (req: Request) => Promise<unknown> }[])
			await validator.run(request);
		const { validationResult } = await import('../../../src/controllers/validator/index.js');
		return validationResult(request)
			.array()
			.map((e) => e.msg);
	};

	it.each([
		['revoke', APIKeyController.apiKeyRevokeValidator],
		['update', APIKeyController.apiKeyUpdateValidator],
	])('%s needs the key or its identifier', async (_name, validators) => {
		expect(await errorsFor(validators, {})).toContain('API key is not specified');
		expect(await errorsFor(validators, { apiKeyId: 'abc' })).toEqual([]);
		expect(await errorsFor(validators, { apiKey: 'caas_x' })).toEqual([]);
	});
});
