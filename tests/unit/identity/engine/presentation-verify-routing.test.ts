import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';

// `POST /presentation/verify` names the issuer of the presented credentials, so a credential issued by a Credo DID
// is verified by Credo (whose status lists Veramo cannot read), as credential verify already is.
const routedCalls: unknown[][] = [];
const verifyPresentation = jest.fn(async () => ({ verified: true }));

jest.unstable_mockModule('../../../../src/services/identity/index.js', () => ({
	IdentityServiceStrategySetup: class {
		agent = {};
		routed = async (...args: unknown[]) => {
			routedCalls.push(args);
			return { verifyPresentation };
		};
	},
}));
jest.unstable_mockModule('../../../../src/services/helpers.js', () => ({
	isIssuerDidDeactivated: async () => false,
}));
jest.unstable_mockModule('../../../../src/services/track/tracker.js', () => ({ eventTracker: { emit: () => true } }));

const { PresentationController } = await import('../../../../src/controllers/api/presentation.js');

const jwt = (payload: object) => ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'sig'].join('.');
const credential = jwt({
	iss: 'did:cheqd:testnet:issuer',
	sub: 'did:cheqd:testnet:holder',
	nbf: 1764547200,
	vc: { credentialSubject: {}, credentialStatus: { type: 'BitstringStatusListEntry', statusListIndex: '1' } },
});
const presentation = jwt({
	iss: 'did:cheqd:testnet:holder',
	nbf: 1764547200,
	vp: { verifiableCredential: [credential] },
});

function respond() {
	const response = { statusCode: 0, body: undefined as unknown } as Response & { statusCode: number; body: unknown };
	response.locals = { customer: { customerId: 'c-1' }, user: {} };
	response.status = ((code: number) => {
		response.statusCode = code;
		return response;
	}) as never;
	response.json = ((body: unknown) => {
		response.body = body;
		return response;
	}) as never;
	response.send = response.json;
	return response;
}

beforeEach(() => {
	routedCalls.length = 0;
	verifyPresentation.mockClear();
});

describe('presentation verify routing', () => {
	it("routes by the presented credential's issuer, Credo when that DID is recorded on Credo", async () => {
		const response = respond();
		await new PresentationController().verifyPresentation(
			{
				body: { presentation, verifierDid: 'did:cheqd:testnet:verifier', challenge: 'c' },
				query: { verifyStatus: true },
			} as unknown as Request,
			response
		);
		expect(routedCalls).toEqual([
			['presentation', { kind: 'did', id: 'did:cheqd:testnet:issuer' }, { credoWhenRecorded: true }],
		]);
		expect(verifyPresentation).toHaveBeenCalledTimes(1);
		expect(response.statusCode).toBe(200);
	});
});
