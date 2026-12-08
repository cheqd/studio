/**
 * Staff routes read across tenants, so a customer must never reach one, however they sign in. The stubbed roles give
 * every customer every scope, staff scopes included, so what refuses here is the staff policy itself. The control is a
 * staff member's portal session, which must get through.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { authHeaders, m2mToken, startHarness, type AuthMode, type Harness, type Tenant } from './harness/app.js';
import { stubToken } from './harness/tokens.js';
import { expectNoLeak } from './helpers.js';

let h: Harness;
beforeAll(async () => {
	h = await startHarness();
});
afterAll(async () => {
	await h?.close();
});

type StaffRoute = { route: string; path?: (t: Tenant) => string; body?: (t: Tenant) => unknown };
const routes: StaffRoute[] = [
	{ route: 'GET /admin/customers' },
	{ route: 'GET /admin/customers/:id', path: (t) => `/admin/customers/${t.customerId}` },
	{ route: 'GET /admin/customers/:id/flags', path: (t) => `/admin/customers/${t.customerId}/flags` },
	{
		route: 'POST /admin/customers/:id/email-reveal',
		path: (t) => `/admin/customers/${t.customerId}/email-reveal`,
		body: () => ({ reason: 'support request' }),
	},
	{
		route: 'PUT /admin/flags',
		body: (t) => ({ flagKey: 'newUi', value: true, customerId: t.customerId, reason: 'isolation suite' }),
	},
	{ route: 'GET /admin/audit-log' },
	{ route: 'GET /admin/analytics/overview' },
	{ route: 'GET /admin/analytics/endpoints' },
	{ route: 'GET /admin/analytics/top-accounts' },
	{ route: 'GET /admin/analytics/plan-mix' },
	{ route: 'GET /admin/analytics/funnels', path: () => '/admin/analytics/funnels?journey=first-agent' },
	{
		route: 'GET /admin/analytics/funnels/stalled',
		path: () => '/admin/analytics/funnels/stalled?journey=first-agent&step=funded',
	},
	{ route: 'GET /admin/analytics/faucet-to-ledger' },
	{ route: 'GET /admin/analytics/ledger-writes' },
];

const staffHeaders = () => ({
	authorization: `Bearer ${m2mToken()}`,
	'id-token': stubToken({
		sub: h.tenantC.logToId,
		roles: ['cheqd admin'],
		email: 'staff@cheqd.io',
		email_verified: true,
	}),
});

describe.each(routes)('$route', ({ route, path, body }) => {
	const send = (headers: Record<string, string>) => {
		const [method, pattern] = route.split(' ');
		return h.request(method, path?.(h.tenantA) ?? pattern, { headers, body: body?.(h.tenantA) });
	};

	it.each(['apikey', 'portal', 'idtoken'] as AuthMode[])(
		`[${route}] refuses a customer signed in by %s`,
		async (mode) => {
			const before = await h.snapshot(h.tenantA);
			const res = await send(authHeaders(h.tenantB, mode));
			expect(res.status).toBe(403);
			expectNoLeak(res, h.tenantA, path?.(h.tenantA));
			expect(await h.snapshot(h.tenantA)).toEqual(before);
		}
	);

	it(`[${route}] control: lets a staff session past the staff check`, async () => {
		const res = await send(staffHeaders());
		expect({ route, status: res.status, refused: [401, 403].includes(res.status) }).toEqual({
			route,
			status: res.status,
			refused: false,
		});
	});
});
