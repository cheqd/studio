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
	return { status: response.status, retryAfter: response.headers.get('retry-after'), body: await response.json() };
}

describe('a signed-in person with no Studio account', () => {
	it.each([
		['no user record', null],
		['a user record with no customer', { logToId: 'logto-user' }],
	])(
		'%s: answers 503 with Retry-After and the code account_not_ready, not an internal error',
		async (_label, user) => {
			const answer = await answerFor(user);
			expect(answer).toEqual({
				status: 503,
				retryAfter: '2',
				body: { error: expect.stringMatching(/not ready yet/), code: 'account_not_ready' },
			});
			expect(answer.body).not.toHaveProperty('errorId');
			expect(answer.body.error).not.toBe(INTERNAL_ERROR_MESSAGE);
		}
	);

	it('goes through once the account exists', async () => {
		const customer = { customerId: 'c-1' };
		expect(await answerFor({ logToId: 'logto-user', customer })).toEqual({
			status: 200,
			retryAfter: null,
			body: { customer },
		});
	});
});
