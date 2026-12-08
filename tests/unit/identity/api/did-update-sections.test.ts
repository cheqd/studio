import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';

// POST /did/update with sections: they go into the document as it is when it is written, not as it was when the request
// was checked.
const did = 'did:cheqd:testnet:5f3b3b2e-0000-4000-8000-000000000001';
type Document = Record<string, unknown>;
let ledger: Document;
const updateDid = jest.fn(async (next: Document) => {
	ledger = next;
	return { did };
});
const changeDid = async (_did: string, change: (current: Document) => Document) => updateDid(change(ledger));

jest.unstable_mockModule('../../../../src/services/identity/index.js', () => ({
	IdentityServiceStrategySetup: class {
		agent = {
			resolveDid: async () => {
				const didDocument = structuredClone(ledger);
				// A key change lands just after this read
				ledger = { ...ledger, authentication: ['#key-3'] };
				return { didDocument, didDocumentMetadata: {} };
			},
		};
		engine = async () => ({ updateDid, changeDid });
	},
}));
jest.unstable_mockModule('../../../../src/services/identity/providers/index.js', () => ({
	DockIdentityService: class {},
}));
jest.unstable_mockModule('../../../../src/services/api/operation.js', () => ({
	OperationService: { instance: { create: async () => ({}) } },
}));

const { DIDController } = await import('../../../../src/controllers/api/did.js');
const { DidChangedError } = await import('../../../../src/services/identity/engine/errors.js');
const { eventTracker } = await import('../../../../src/services/track/tracker.js');

async function update(body: unknown) {
	const sent = { status: 0, body: undefined as unknown };
	const response = {
		locals: { customer: { customerId: 'c-1' }, user: {} },
		status: (code: number) => Object.assign(response, void (sent.status = code)),
		json: (value: unknown) => Object.assign(response, void (sent.body = value)),
	} as unknown as Response;
	await new DIDController().updateDid({ body } as Request, response);
	return sent;
}

beforeEach(() => {
	ledger = { id: did, authentication: ['#key-1'], service: [] };
	updateDid.mockClear();
	jest.spyOn(eventTracker, 'emit').mockReturnValue(true as never);
	jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('POST /did/update', () => {
	it('keeps a key change that lands while a section is being updated', async () => {
		const service = { id: `${did}#web`, type: 'LinkedDomains', serviceEndpoint: ['https://a.example'] };
		expect((await update({ did, service })).status).toBe(200);
		expect(ledger).toEqual({ id: did, authentication: ['#key-3'], service: [service] });
	});

	it('passes a whole document on as it is', async () => {
		const didDocument = { id: did, authentication: ['#key-1'] };
		expect((await update({ did, didDocument })).status).toBe(200);
		expect(ledger).toEqual(didDocument);
	});

	it('answers 409 when the document changed while a whole one was waiting', async () => {
		updateDid.mockRejectedValueOnce(new DidChangedError(did));
		expect(await update({ did, didDocument: { id: did } })).toMatchObject({
			status: 409,
			body: { code: 'did_changed', error: expect.stringContaining('Nothing was written') },
		});
	});
});
