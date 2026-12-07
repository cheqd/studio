import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { startHarness, veramoCalls, type Harness } from './harness/app.js';

/**
 * Deactivating a DID that is already deactivated (U-72), through the real route. The resolver stub behaves like the
 * cheqd resolver: the DID document's metadata (and so `deactivated`) only comes back when the full resolution result
 * is asked for. Before the fix the route never asked, so the check never fired and the request went on to the engine.
 */
let h: Harness;

const FULL = 'application/ld+json;profile=https://w3id.org/did-resolution';

function resolverWith(deactivated: boolean) {
	return (_agent: unknown, did: string, options?: { accept?: string }) => ({
		didDocument: {
			'@context': ['https://www.w3.org/ns/did/v1'],
			id: did,
			controller: [did],
			verificationMethod: [],
		},
		didDocumentMetadata: options?.accept === FULL ? { deactivated } : {},
		didResolutionMetadata: {},
	});
}

beforeAll(async () => {
	h = await startHarness();
}, 120_000);
afterAll(async () => h && h.close());
beforeEach(() => h.resetRecorders());

describe('POST /did/deactivate/:did on a DID that is already deactivated', () => {
	it('answers 409 already_deactivated and writes nothing to the ledger', async () => {
		h.stubVeramo('resolveDid', resolverWith(true));
		const r = await h.request('POST', `/did/deactivate/${encodeURIComponent(h.tenantA.did)}`, {
			as: h.tenantA,
			body: {},
		});
		expect(r.status).toBe(409);
		expect(r.body.code).toBe('already_deactivated');
		expect(veramoCalls.map((c) => c.method)).not.toContain('deactivateDid');
	});

	it('still goes on to the engine for an active DID', async () => {
		h.stubVeramo('resolveDid', resolverWith(false));
		const r = await h.request('POST', `/did/deactivate/${encodeURIComponent(h.tenantA.did)}`, {
			as: h.tenantA,
			body: {},
		});
		expect(r.status).not.toBe(409);
	});

	it("leaves someone else's deactivated DID to the ownership check (404, as before)", async () => {
		h.stubVeramo('resolveDid', resolverWith(true));
		const r = await h.request('POST', `/did/deactivate/${encodeURIComponent(h.tenantA.did)}`, {
			as: h.tenantB,
			body: {},
		});
		expect(r.status).toBe(404);
	});
});
