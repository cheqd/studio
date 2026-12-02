import { describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import { requireJsonBody } from '../../../src/middleware/body-parsers.js';

// The faucet acts on its body, so a request that is not JSON is refused before it is read (U-27): a text/plain
// request was funded with the default amount, and one with no content type failed with a 500.
const requestWith = (headers: Record<string, string>) =>
	Object.assign(Object.create(express.request), { headers }) as express.Request;

const run = (headers: Record<string, string>) => {
	const response = { status: jest.fn(), json: jest.fn() };
	response.status.mockReturnValue(response);
	const next = jest.fn();
	requireJsonBody(requestWith(headers), response as unknown as express.Response, next);
	return { response, next };
};

describe('requireJsonBody', () => {
	it('passes a JSON request on', () => {
		const { response, next } = run({ 'content-type': 'application/json; charset=utf-8', 'content-length': '2' });
		expect(next).toHaveBeenCalledTimes(1);
		expect(response.status).not.toHaveBeenCalled();
	});

	it('passes a JSON request with an empty body, which takes the defaults', () => {
		const { next } = run({ 'content-type': 'application/json' });
		expect(next).toHaveBeenCalledTimes(1);
	});

	it.each([
		['text/plain', { 'content-type': 'text/plain', 'content-length': '12' }],
		['form data', { 'content-type': 'application/x-www-form-urlencoded', 'content-length': '12' }],
		['no content type and no body', {}],
	])('refuses %s with 400 without running the route', (_label, headers) => {
		const { response, next } = run(headers);
		expect(next).not.toHaveBeenCalled();
		expect(response.status).toHaveBeenCalledWith(400);
		expect((response.json.mock.calls[0][0] as { error: string }).error).toContain('application/json');
	});
});
