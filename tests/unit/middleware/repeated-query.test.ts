import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CustomersAdminController } from '../../../src/controllers/admin/customers.js';
import { refuseRepeatedQueryParameters } from '../../../src/middleware/repeated-query.js';

let server: Server | undefined;
const authentication = process.env.ENABLE_AUTHENTICATION;
beforeEach(() => {
	process.env.ENABLE_AUTHENTICATION = 'false';
});
afterEach(async () => {
	process.env.ENABLE_AUTHENTICATION = authentication;
	await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
	server = undefined;
});

/** The real staff customer list route (authentication off) over a stubbed service. */
async function start() {
	const listCustomers = jest.fn(async () => ({ customers: [] }));
	const controller = new CustomersAdminController((() => ({ listCustomers })) as never);
	const app = express();
	app.use(refuseRepeatedQueryParameters);
	app.get('/admin/customers', CustomersAdminController.listValidator, controller.list.bind(controller));
	app.post('/credential-status/create/unencrypted', (request, response) => void response.json(request.query));
	server = await new Promise<Server>((resolve) => {
		const s = app.listen(0, '127.0.0.1', () => resolve(s));
	});
	return { listCustomers, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/admin/customers` };
}

describe('repeated query parameters', () => {
	it.each(['?q=a&q=b', '?status=active&status=active', '?unknown=1&unknown=2', '?q&q'])(
		'answers 400 to %s before the route runs',
		async (query) => {
			const { base, listCustomers } = await start();
			const response = await fetch(`${base}${query}`);
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({ code: 'repeated_query_parameter' });
			expect(listCustomers).not.toHaveBeenCalled();
		}
	);

	it.each(['', '?q=a&status=active', '?q=a,b', '?q='])('lets %p through', async (query) => {
		const { base } = await start();
		expect((await fetch(`${base}${query}`)).status).toBe(200);
	});

	it('lets a status list be created for several purposes, and nothing else be repeated there', async () => {
		const { base } = await start();
		const create = new URL('/credential-status/create/unencrypted', base).href;
		const purposes = 'statusPurpose=message&statusPurpose=revocation&statusPurpose=suspension';
		expect(
			await (await fetch(`${create}?listType=BitstringStatusList&${purposes}`, { method: 'POST' })).json()
		).toEqual({
			listType: 'BitstringStatusList',
			statusPurpose: ['message', 'revocation', 'suspension'],
		});
		expect((await fetch(`${create}?${purposes}&listType=a&listType=b`, { method: 'POST' })).status).toBe(400);
	});

	it('is mounted in the app before authentication and the routes', () => {
		const source = readFileSync('src/app.ts', 'utf8');
		const mounted = source.indexOf('this.express.use(refuseRepeatedQueryParameters)');
		expect(mounted).toBeGreaterThan(-1);
		expect(mounted).toBeLessThan(source.indexOf('const auth = new Authentication()'));
	});
});
