import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import express from 'express';
import Helmet from 'helmet';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { passiveContentType, sendResolverContent } from '../../../src/helpers/resolver-content.js';

let server: Server;
let base: string;
let resolved: () => globalThis.Response;
beforeAll(async () => {
	const app = express();
	app.use(Helmet());
	app.get('/did/search/x', (_request, response) => void sendResolverContent(response, resolved()));
	server = app.listen(0);
	await new Promise((resolve) => server.once('listening', resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/did/search/x`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const get = async (type: string | null, status = 200, body: string | Uint8Array<ArrayBuffer> = 'content') => {
	resolved = () => {
		const response = new globalThis.Response(body, { status });
		response.headers.delete('content-type');
		if (type) response.headers.set('content-type', type);
		return response;
	};
	return fetch(base);
};

describe('content returned by the resolver', () => {
	it.each([
		'application/ld+json;profile="https://w3id.org/did-resolution"',
		'application/did+json',
		'application/json; charset=utf-8',
		'application/statuslist+jwt',
		'text/plain',
		'image/png',
	])('keeps the type %s', async (type) => {
		const response = await get(type);
		expect(response.headers.get('content-type')?.split(';')[0]).toBe(type.split(';')[0]);
		expect(response.headers.get('content-disposition')).toBeNull();
		expect(await response.text()).toBe('content');
	});

	it.each([
		'text/html',
		'TEXT/HTML; charset=utf-8',
		'application/xhtml+xml',
		'image/svg+xml',
		'text/xml',
		'text/javascript',
		'application/javascript',
		'application/ecmascript',
		'text/css',
		'multipart/x-mixed-replace',
		null,
	])('serves %s as a download', async (type) => {
		const response = await get(type);
		expect(response.headers.get('content-type')).toMatch(/^application\/octet-stream/);
		expect(response.headers.get('content-disposition')).toBe('attachment');
	});

	it.each([
		'image/png',
		'application/pdf',
		'application/cbor',
		'application/octet-stream',
		'text/html',
		'text/plain',
		'application/json',
		'application/did+json',
		'application/statuslist+jwt',
	])('sends %s content byte for byte', async (type) => {
		// Starts with a byte order mark, and is not UTF-8
		const bytes = Uint8Array.from([0xef, 0xbb, 0xbf, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x00, 0xff, 0xfe]);
		const response = await get(type, 200, bytes);
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
	});

	it.each([
		['application/json', 'application/json; charset=utf-8'],
		['application/json;charset=UTF-8', 'application/json; charset=utf-8'],
		['Text/Plain', 'text/plain; charset=utf-8'],
		['text/plain; charset=iso-8859-1', 'text/plain; charset=iso-8859-1'],
		[
			'application/ld+json;profile="https://w3id.org/did-resolution"',
			'application/ld+json; profile="https://w3id.org/did-resolution"; charset=utf-8',
		],
		['image/png', 'image/png'],
	])('answers %s as %s', async (type, sent) => {
		expect((await get(type)).headers.get('content-type')).toBe(sent);
	});

	it.each([
		['text/plain; ,text/html=1', 'text/plain; charset=utf-8'],
		['text/plain; a="x', 'text/plain; charset=utf-8'],
		['application/json;=', 'application/json; charset=utf-8'],
		['image/png; ,text/html=1', 'image/png'],
		['application/ld+json; profile="a\\"b"; v=1', 'application/ld+json; profile="a\\"b"; v=1; charset=utf-8'],
	])('answers %s with well-formed parameters only', async (type, sent) => {
		const response = await get(type);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe(sent);
		expect(await response.text()).toBe('content');
	});

	it('is sandboxed and never sniffed, and keeps the status', async () => {
		const response = await get('application/json', 404);
		expect(response.status).toBe(404);
		expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
	});

	it('does not accept a list of types', () => {
		expect(passiveContentType('application/json, text/html')).toBe('application/octet-stream');
	});

	it.each(['did', 'resource'])('is how the %s search answers', (name) => {
		const source = readFileSync(`src/controllers/api/${name}.ts`, 'utf8');
		expect(source).toContain('sendResolverContent(response, res)');
		expect(source).not.toMatch(/setHeader\('Content-Type'/);
	});
});
