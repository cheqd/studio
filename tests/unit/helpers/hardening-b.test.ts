import { describe, expect, it, jest } from '@jest/globals';
import { createHmac } from 'node:crypto';
import { createOriginCheck } from '../../../src/helpers/cors-origin.js';
import { verifyHookSignature } from '../../../src/helpers/helpers.js';
import { sessionCookieSettings } from '../../../src/helpers/session-cookie.js';

describe('CORS origin check: exact match', () => {
	const allows = (list: string, origin: string) => {
		const callback = jest.fn<(error: Error | null, allow?: boolean) => void>();
		createOriginCheck({ allowedOrigins: list, log: () => undefined })(origin, callback);
		return callback.mock.calls[0][1] === true;
	};

	it('accepts a listed origin, with spaces or a trailing slash on the entry', () => {
		expect(allows('https://studio.example', 'https://studio.example')).toBe(true);
		expect(allows('https://a.example, https://studio.example ', 'https://studio.example')).toBe(true);
		expect(allows('https://studio.example/', 'https://studio.example')).toBe(true);
	});

	it('refuses an origin that is only part of a listed entry', () => {
		expect(allows('https://studio.example', 'https://studio.exampl')).toBe(false);
		expect(allows('https://studio.example', 'https://studio')).toBe(false);
		expect(allows('https://studio.example', 'studio.example')).toBe(false);
		expect(allows('https://studio.example', 'http://studio.example')).toBe(false);
	});

	it('refuses lookalike origins and ignores empty entries', () => {
		expect(allows('https://studio.example', 'https://studio.example.evil.test')).toBe(false);
		expect(allows('https://studio.example,,', '')).toBe(true); // no Origin header still passes
		expect(allows('https://studio.example,,', 'https://x')).toBe(false);
	});
});

describe('Logto webhook signature', () => {
	const key = 'signing-key';
	const body = '{"event":"User.Created"}';
	const good = createHmac('sha256', key).update(body).digest('hex');

	it('accepts the right signature', () => {
		expect(verifyHookSignature(key, body, good)).toBe(true);
	});

	it('refuses a wrong, truncated, empty or missing signature', () => {
		expect(
			verifyHookSignature(
				key,
				body,
				good.replace(/.$/, (c) => (c === '0' ? '1' : '0'))
			)
		).toBe(false);
		expect(verifyHookSignature(key, body, good.slice(0, 10))).toBe(false);
		expect(verifyHookSignature(key, body, '')).toBe(false);
		expect(verifyHookSignature(key, body, undefined as unknown as string)).toBe(false);
		expect(verifyHookSignature(key, body + ' ', good)).toBe(false);
	});
});

describe('session cookie settings', () => {
	it('is secure, httpOnly and sameSite lax in production, trusting the proxy for HTTPS', () => {
		expect(sessionCookieSettings({ NODE_ENV: 'production' })).toEqual({
			cookie: { maxAge: 86_400_000, httpOnly: true, sameSite: 'lax', secure: true },
			proxy: true,
		});
	});

	it('works over plain HTTP outside production', () => {
		expect(sessionCookieSettings({})).toEqual({
			cookie: { maxAge: 86_400_000, httpOnly: true, sameSite: 'lax', secure: false },
		});
	});
});
