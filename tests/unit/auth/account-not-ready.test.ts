import { afterEach, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { hideInternalErrors, INTERNAL_ERROR_MESSAGE } from '../../../src/middleware/internal-errors.js';

jest.unstable_mockModule('../../../src/database/connection/connection.js', () => ({
	Connection: { instance: { dbConnection: { options: { type: 'sqlite' }, getRepository: () => ({}) } } },
}));
const { UserInfoHelper } = await import('../../../src/middleware/auth/user-info-fetcher/base.js');
const { UserService } = await import('../../../src/services/api/user.js');

let server: Server | undefined;
afterEach(async () => {
	jest.restoreAllMocks();
	await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
});

/** What a signed-in person gets from any route, through the middleware that hides the text of a 500. */
async function answerFor(user: unknown) {
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
	jest.spyOn(UserService.instance, 'get').mockResolvedValue(user as never);
	const app = express();
	app.use(hideInternalErrors);
	app.get('/', async (_request, response) => {
		if (await new UserInfoHelper().setUserEntity('logto-user', response)) return;
		response.json({ customer: response.locals.customer });
	});
	server = await new Promise<Server>((resolve) => {
		const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
	});
	const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
	return { status: response.status, body: await response.json() };
}

describe('a signed-in person with no Studio account', () => {
	it.each([
		['no user record', null],
		['a user record with no customer', { logToId: 'logto-user' }],
	])('%s: answers 500 with the code account_not_ready and no detail', async (_label, user) => {
		expect(await answerFor(user)).toEqual({
			status: 500,
			body: { error: INTERNAL_ERROR_MESSAGE, errorId: expect.any(String), code: 'account_not_ready' },
		});
	});

	it('goes through once the account exists', async () => {
		const customer = { customerId: 'c-1' };
		expect(await answerFor({ logToId: 'logto-user', customer })).toEqual({ status: 200, body: { customer } });
	});
});
