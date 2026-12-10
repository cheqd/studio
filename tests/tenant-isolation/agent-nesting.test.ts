/**
 * Agent routes that name two things. Owning the agent in the path must not open another tenant's grant or payment
 * address, and a new agent cannot be made for, or act for, another tenant.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { credoCalls, startHarness, type Harness } from './harness/app.js';
import { expectNoLeak } from './helpers.js';

let h: Harness;
beforeAll(async () => {
	h = await startHarness();
});
afterAll(async () => {
	await h?.close();
});
beforeEach(() => h.resetRecorders());

describe("another tenant's grant or payment address under the caller's own agent", () => {
	const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
	it.each([
		['GET', 'authority', 'grantId', '/credential', undefined],
		['PATCH', 'authority', 'grantId', '', { expiresAt }],
		['DELETE', 'authority', 'grantId', '', undefined],
		['GET', 'payment-addresses', 'bindingId', '/credential', undefined],
		['DELETE', 'payment-addresses', 'bindingId', '', undefined],
	] as const)('%s /agents/<own>/%s/<%s of A>%s is not found', async (method, family, id, suffix, body) => {
		const before = await h.snapshot(h.tenantA);
		const path = `/agents/${h.tenantB.agentId}/${family}/${h.tenantA[id]}${suffix}`;
		const res = await h.request(method, path, { as: h.tenantB, body });
		expect(res.status).toBe(404);
		expectNoLeak(res, h.tenantA, path);
		expect(await h.snapshot(h.tenantA)).toEqual(before);
	});
});

describe('POST /agents', () => {
	it('[POST /agents] registers the agent to the caller, not the customerId named in the request', async () => {
		const before = await h.snapshot(h.tenantA);
		const res = await h.request('POST', '/agents', {
			as: h.tenantB,
			body: { name: 'forged', customerId: h.tenantA.customerId },
			query: { customerId: h.tenantA.customerId },
			headers: { 'customer-id': h.tenantA.customerId },
		});
		expect(res.status).toBe(201);
		expect(credoCalls.map((call) => call.method)).toEqual(['createDid']);
		expect(await h.query('SELECT "customerId" FROM "agent" WHERE "name" = $1', ['forged'])).toEqual([
			{ customerId: h.tenantB.customerId },
		]);
		expect(await h.snapshot(h.tenantA)).toEqual(before);
	});

	it("[POST /agents] refuses to act for another tenant's DID, before anything is written", async () => {
		const res = await h.request('POST', '/agents', {
			as: h.tenantB,
			body: { name: 'acts-for-a', actsForDid: h.tenantA.did },
		});
		expect(res.status).toBe(404);
		expect(h.allWrites()).toEqual([]);
		expect(await h.query('SELECT 1 FROM "agent" WHERE "name" = $1', ['acts-for-a'])).toEqual([]);
	});

	it("[POST /agents/:agentId/authority] refuses another tenant's DID as the issuer", async () => {
		const res = await h.request('POST', `/agents/${h.tenantB.agentId}/authority`, {
			as: h.tenantB,
			body: { grantType: 'tool-scope', tools: ['search'], issuerDid: h.tenantA.did },
		});
		expect(res.status).toBe(404);
		expect(h.allWrites()).toEqual([]);
	});
});
