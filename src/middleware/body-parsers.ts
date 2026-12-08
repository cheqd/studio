import express, { type RequestHandler } from 'express';

/**
 * JSON body parsing with a small default limit.
 *
 * Every route accepts JSON up to JSON_BODY_LIMIT (default 1mb). The few routes that legitimately carry more get
 * JSON_BODY_LIMIT_LARGE (default 10mb), and only those:
 *
 *   - POST /resource/create/:did   DID-Linked Resource content, sent encoded inside the JSON body
 *   - POST /credentials/import     batches of received credentials
 *   - POST /admin/webhook          payment-provider events, whose signature is checked against the raw body
 */
export const LARGE_BODY_ROUTES = ['/resource/create/:did', '/credentials/import', '/admin/webhook'] as const;

type Env = Record<string, string | undefined>;

export interface BodyLimits {
	defaultLimit: string;
	largeLimit: string;
}

export function bodyLimits(env: Env = process.env): BodyLimits {
	return {
		defaultLimit: env.JSON_BODY_LIMIT?.trim() || '1mb',
		largeLimit: env.JSON_BODY_LIMIT_LARGE?.trim() || '10mb',
	};
}

/** Parsers to mount in order. Large-limit routes come first: a parser skips a request that is already parsed. */
export function jsonBodyParsers(
	verify: (req: express.Request & { rawBody?: Buffer }, res: unknown, buf: Buffer) => void,
	limits: BodyLimits = bodyLimits()
): { path?: string; handler: RequestHandler }[] {
	const large = express.json({ limit: limits.largeLimit, verify: verify as never });
	const standard = express.json({ limit: limits.defaultLimit, verify: verify as never });
	return [...LARGE_BODY_ROUTES.map((path) => ({ path, handler: large })), { handler: standard }];
}

/**
 * Refuses a request whose body is not JSON (400), for routes that act on what the body asks for. Without it a
 * request with another content type reached the handler with no parsed body: the faucet funded the default amount
 * on a text/plain request and failed with a 500 on one with no content type (U-27).
 */
export const requireJsonBody: RequestHandler = (request, response, next) => {
	// Read from the header, not `request.is`, so a JSON request with an empty body (the faucet's defaults) passes
	const type = String(request.headers['content-type'] ?? '')
		.split(';')[0]
		.trim()
		.toLowerCase();
	if (type === 'application/json' || type.endsWith('+json')) return next();
	return response.status(400).json({
		error: 'Send the request body as JSON, with the header Content-Type: application/json.',
		code: 'invalid_request',
	});
};

/**
 * The answer for an error a body parser raised: its own 4xx status (413 for a body over the limit, 400 for invalid
 * JSON) and a message for the caller. Undefined for any other error.
 */
export function requestBodyRefusal(error: unknown): { status: number; error: string } | undefined {
	const { status, expose, type, message } = (error ?? {}) as {
		status?: unknown;
		expose?: unknown;
		type?: unknown;
		message?: unknown;
	};
	// body-parser marks its errors with a `type` such as `entity.too.large`
	if (typeof type !== 'string' || typeof status !== 'number' || status < 400 || status >= 500 || !expose) return;
	if (type === 'entity.too.large') return { status, error: 'The request body is too large.' };
	if (type === 'entity.parse.failed') return { status, error: `The request body is not valid JSON: ${message}` };
	return { status, error: String(message) };
}
