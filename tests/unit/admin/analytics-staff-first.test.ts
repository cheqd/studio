import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';
import { AnalyticsAdminController } from '../../../src/controllers/admin/analytics.js';
import { LedgerIndexer } from '../../../src/services/ledger/ledger-indexer.js';
import { staffIdentity } from './staff-identity-fixture.js';

const before = process.env.ENABLE_AUTHENTICATION;
let maybeRun: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
	process.env.ENABLE_AUTHENTICATION = 'true';
	maybeRun = jest.spyOn(LedgerIndexer.instance, 'maybeRun').mockImplementation(() => undefined);
	jest.spyOn(console, 'warn').mockImplementation(() => undefined);
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
	process.env.ENABLE_AUTHENTICATION = before;
	jest.restoreAllMocks();
});

const report = jest.fn<() => Promise<unknown>>();
const controller = new AnalyticsAdminController(
	(() => ({ faucetToLedger: report, planMix: report })) as never,
	(() => ({ ledgerWrites: report })) as never
);

async function call(route: 'faucetToLedger' | 'ledgerWritesReport' | 'planMix', staff: boolean) {
	const result = { status: 0, body: undefined as unknown };
	const response = {
		locals: staff
			? { scopes: ['admin:analytics:read'], staffIdentity: staffIdentity() }
			: { scopes: ['admin:analytics:read'] },
		status: (code: number) => ((result.status = code), response),
		json: (body: unknown) => ((result.body = body), response),
	};
	const request = { method: 'GET', path: '/admin/analytics', query: {} } as unknown as Request;
	await controller[route](request, response as unknown as Response);
	return result;
}

describe('staff analytics', () => {
	it.each(['faucetToLedger', 'ledgerWritesReport'] as const)(
		'%s starts the ledger indexer for staff only',
		async (route) => {
			report.mockResolvedValue({});
			expect((await call(route, false)).status).toBe(403);
			expect(maybeRun).not.toHaveBeenCalled();
			expect((await call(route, true)).status).toBe(200);
			expect(maybeRun).toHaveBeenCalledTimes(1);
		}
	);

	it('answers a failure with an error id and none of the error text', async () => {
		report.mockRejectedValue(new Error('relation "secretTable" does not exist'));
		const { status, body } = await call('planMix', true);
		expect(status).toBe(500);
		expect(body).toEqual({ error: expect.any(String), errorId: expect.any(String) });
		expect(JSON.stringify(body)).not.toContain('secretTable');
	});
});
