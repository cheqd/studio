import type { SessionOptions } from 'express-session';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Cookie settings for the Logto session. The cookie is never readable from page scripts and is not sent on
 * cross-site sub-requests (`sameSite: 'lax'` still allows the top-level redirect back from Logto's sign-in). In
 * production it is only sent over HTTPS. TLS ends at the platform's load balancer, so `proxy: true` lets
 * express-session read `X-Forwarded-Proto` when deciding whether the request was secure; without it a secure cookie
 * would never be set.
 */
export function sessionCookieSettings(
	env: { NODE_ENV?: string } = process.env
): Pick<SessionOptions, 'cookie' | 'proxy'> {
	const production = env.NODE_ENV === 'production';
	return {
		cookie: { maxAge: DAY_MS, httpOnly: true, sameSite: 'lax', secure: production },
		...(production ? { proxy: true } : {}),
	};
}
