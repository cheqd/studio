import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

jest.unstable_mockModule('../../../src/database/connection/connection.js', () => ({
	Connection: { instance: { dbConnection: { getRepository: () => ({}) } } },
}));
const { jsonBodyParsers } = await import('../../../src/middleware/body-parsers.js');
const { Authentication } = await import('../../../src/middleware/authentication.js');

let server: Server;
let base: string;
beforeAll(async () => {
	const app = express();
	for (const { path, handler } of jsonBodyParsers(() => undefined, { defaultLimit: '1kb', largeLimit: '2kb' })) {
		if (path) app.use(path, handler);
		else app.use(handler);
	}
	app.use('/auth', () => {
		throw new Error('token expired');
	});
	app.use(Authentication.prototype.handleError);
	server = app.listen(0);
	await new Promise((resolve) => server.once('listening', resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const post = async (path: string, body: string) => {
	const response = await fetch(base + path, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body,
	});
	return { status: response.status, body: await response.json() };
};

describe('a request body Studio cannot read', () => {
	it('answers 413 when it is over the limit', async () => {
		expect(await post('/credential/verify', JSON.stringify({ a: 'x'.repeat(2000) }))).toEqual({
			status: 413,
			body: { error: 'The request body is too large.' },
		});
	});
	it('answers 400 when it is not valid JSON', async () => {
		expect(await post('/credential/verify', '{bad')).toEqual({
			status: 400,
			body: { error: expect.stringMatching(/^The request body is not valid JSON: /) },
		});
	});
	it('still answers 401 for an authentication error', async () => {
		expect(await post('/auth', '{}')).toEqual({ status: 401, body: { error: 'token expired' } });
	});
});
