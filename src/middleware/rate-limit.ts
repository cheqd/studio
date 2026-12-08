import { createHmac, randomBytes } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { parseV6 } from '../helpers/safe-fetch.js';

/**
 * A small in-memory fixed-window rate limiter.
 *
 * Counters live in this process only. With more than one instance each instance enforces its own limit, so the
 * effective limit is the configured one multiplied by the number of instances; a shared store (for example Redis) or
 * an ingress-level limit is needed for an exact global figure.
 *
 * Behind a reverse proxy or load balancer, set TRUST_PROXY (see `trustProxySetting`) so that `request.ip` is the
 * client address and not the proxy's; otherwise every client shares one per-IP counter.
 */

export interface RateLimiterOptions {
	/** Window length in milliseconds */
	windowMs: number;
	/** Requests allowed per key and window */
	max: number;
	/** Counter key for a request, or undefined to not count it */
	key: (request: Request, response: Response) => string | undefined;
	/** Requests that are never counted (health, readiness, static documentation) */
	skip?: (request: Request) => boolean;
	now?: () => number;
	/** Keys that get a counter of their own; past it, new keys share a fixed set of counters. No live counter is dropped */
	maxKeys?: number;
}

interface Counter {
	count: number;
	resetAt: number;
}

const DEFAULT_MAX_KEYS = 100_000;
const SHARED_COUNTERS = 1024;

export function createRateLimiter(options: RateLimiterOptions): RequestHandler & { reset(): void } {
	const now = options.now ?? Date.now;
	const maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS;
	// A counter is removed and added again when its window restarts, so the map stays in order of `resetAt`
	const counters = new Map<string, Counter>();
	// Used by new keys while `counters` is full. Keys are spread with a secret, so nobody can choose whom to share with
	const shared = new Map<number, Counter>();
	const secret = randomBytes(32).toString('hex');
	const sharedSlot = (key: string) =>
		createHmac('sha256', secret).update(key).digest().readUInt32BE(0) % SHARED_COUNTERS;

	const sweep = () => {
		const current = now();
		for (const [key, counter] of counters) {
			if (counter.resetAt > current) break;
			counters.delete(key);
		}
		for (const [slot, counter] of shared) if (counter.resetAt <= current) shared.delete(slot);
	};

	const counterFor = (key: string, current: number): Counter => {
		const own = counters.get(key);
		if (own && own.resetAt > current) return own;
		if (counters.size >= maxKeys) sweep();
		const fresh = { count: 0, resetAt: current + options.windowMs };
		const full = counters.size >= maxKeys && !own;
		if (full || shared.size > 0) {
			// A key stays on its shared counter until that window ends, so room in the map does not restart its count
			const slot = sharedSlot(key);
			const existing = shared.get(slot);
			if (existing && existing.resetAt > current) return existing;
			if (full) {
				shared.set(slot, fresh);
				return fresh;
			}
		}
		counters.delete(key);
		counters.set(key, fresh);
		return fresh;
	};
	const timer = setInterval(sweep, Math.max(options.windowMs, 1000));
	timer.unref();

	const handler = ((request: Request, response: Response, next: NextFunction) => {
		if (options.skip?.(request)) return next();
		const key = options.key(request, response);
		if (key === undefined) return next();

		const current = now();
		const counter = counterFor(key, current);
		counter.count++;

		const retryAfter = Math.max(1, Math.ceil((counter.resetAt - current) / 1000));
		response.setHeader('RateLimit-Limit', String(options.max));
		response.setHeader('RateLimit-Remaining', String(Math.max(0, options.max - counter.count)));
		response.setHeader('RateLimit-Reset', String(retryAfter));
		if (counter.count > options.max) {
			response.setHeader('Retry-After', String(retryAfter));
			return response
				.status(StatusCodes.TOO_MANY_REQUESTS)
				.json({ error: 'Too many requests. Try again later.', code: 'rate_limited' });
		}
		return next();
	}) as RequestHandler & { reset(): void };
	handler.reset = () => {
		counters.clear();
		shared.clear();
	};
	return handler;
}

// --------------------------------------------------------------------------------------------- configuration

export interface RateLimitConfig {
	enabled: boolean;
	windowSeconds: number;
	ipMax: number;
	customerMax: number;
}

type Env = Record<string, string | undefined>;

const positiveInt = (value: string | undefined, fallback: number, name: string): number => {
	if (!value?.trim()) return fallback;
	const parsed = Number(value);
	if (Number.isInteger(parsed) && parsed > 0) return parsed;
	console.warn(`Ignoring invalid ${name}="${value}": expected a positive whole number. Using ${fallback}.`);
	return fallback;
};

/**
 * Defaults: 1000 requests per minute per IP address and 600 per minute per customer. RATE_LIMIT_ENABLED=false turns
 * both off (for a deployment that limits at the ingress).
 */
export function rateLimitConfig(env: Env = process.env): RateLimitConfig {
	return {
		enabled: env.RATE_LIMIT_ENABLED !== 'false',
		windowSeconds: positiveInt(env.RATE_LIMIT_WINDOW_SECONDS, 60, 'RATE_LIMIT_WINDOW_SECONDS'),
		ipMax: positiveInt(env.RATE_LIMIT_IP_MAX, 1000, 'RATE_LIMIT_IP_MAX'),
		customerMax: positiveInt(env.RATE_LIMIT_CUSTOMER_MAX, 600, 'RATE_LIMIT_CUSTOMER_MAX'),
	};
}

/** Liveness, readiness and static documentation are never limited. */
const EXEMPT_PREFIXES = [
	'/health',
	'/healthz',
	'/ready',
	'/readyz',
	'/readiness',
	'/live',
	'/livez',
	'/swagger',
	'/admin/swagger',
];
export const isRateLimitExempt = (request: Pick<Request, 'path'>): boolean =>
	request.path === '/' ||
	EXEMPT_PREFIXES.some((prefix) => request.path === prefix || request.path.startsWith(`${prefix}/`));

/**
 * The counter key for a client address. One IPv6 customer holds at least a /64 and can use any address in it, so public
 * IPv6 addresses are counted by /64. Private ones (unique-local, link-local) are a platform's own proxies, not clients
 * that can pick an address, and stay apart. An IPv4 address mapped or translated (NAT64) into IPv6 is counted as itself.
 */
export function clientAddressKey(address: string | undefined): string {
	if (!address) return 'unknown';
	if (!address.includes(':')) return address;
	const bytes = parseV6(address);
	if (!bytes) return address;
	const mapped = bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
	const translated = [0, 0x64, 0xff, 0x9b, 0, 0, 0, 0, 0, 0, 0, 0].every((b, i) => bytes[i] === b);
	if (mapped || translated) return bytes.slice(12).join('.');
	const isPrivate = (bytes[0] & 0xfe) === 0xfc || (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80);
	if (isPrivate) return address;
	return `${Buffer.from(bytes.slice(0, 8)).toString('hex')}/64`;
}

/** Per-IP limiter. Mount it before body parsing and authentication. */
export function ipRateLimiter(config: RateLimitConfig = rateLimitConfig()) {
	return createRateLimiter({
		windowMs: config.windowSeconds * 1000,
		max: config.ipMax,
		skip: isRateLimitExempt,
		key: (request) => `ip:${clientAddressKey(request.ip ?? request.socket?.remoteAddress)}`,
	});
}

/** Per-customer limiter. Mount it after authentication; requests with no customer are left to the IP limiter. */
export function customerRateLimiter(config: RateLimitConfig = rateLimitConfig()) {
	return createRateLimiter({
		windowMs: config.windowSeconds * 1000,
		max: config.customerMax,
		skip: isRateLimitExempt,
		key: (_request, response) => {
			const customerId = response.locals?.customer?.customerId;
			return typeof customerId === 'string' ? `customer:${customerId}` : undefined;
		},
	});
}

/**
 * Value for Express's `trust proxy` setting from TRUST_PROXY: unset or "false" leaves it off, a whole number is the
 * number of proxy hops, and anything else (an address list or preset such as "loopback") is passed to Express as it is.
 *
 * "true", or a range that covers every address, would make Express take the client address from the start of
 * `X-Forwarded-For`, which the client itself writes. Such a value is ignored with a warning: the connection's address is
 * used, as when the variable is unset.
 */
export function trustProxySetting(value: string | undefined): false | number | string | undefined {
	const setting = value?.trim();
	if (!setting) return undefined;
	if (setting.toLowerCase() === 'false') return false;
	if (setting.toLowerCase() === 'true' || setting.split(',').some((range) => /\/0+$/.test(range.trim()))) {
		console.warn(
			`Ignoring TRUST_PROXY="${setting}": it would trust a forwarded address written by the client. Set the number of proxies in front of Studio, or their addresses.`
		);
		return undefined;
	}
	return /^\d+$/.test(setting) ? Number(setting) : setting;
}
