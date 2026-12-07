import { describe, expect, it, jest } from '@jest/globals';
import { CheqdDidRegistrar, CheqdLedgerService } from '@credo-ts/cheqd';
import { DidRepository, Kms } from '@credo-ts/core';

/**
 * Which keys sign a DID-Linked Resource write (patches/@credo-ts+cheqd). Upstream signs with every verification method,
 * so a DID that lists a key held elsewhere could not publish schemas, status lists or accreditations: the wallet was
 * asked to sign with a key it does not have.
 */
const DID = 'did:cheqd:testnet:300380b8-27ec-45b9-bb18-edcb3673fb5e';
const ED25519_A = 'DeNGoNdHTPGXp4ZbEFDrtXyBhRkPzA7vHqTXzBxmQ3Ka';
const ED25519_B = '4jaVnLZ6qWkuRgNMqPvEXhKFiQ4JXsfuBXyjQTSrwzHc';
const OWN_JWK = {
	kty: 'EC',
	crv: 'P-256',
	x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU',
	y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0',
};
const ed25519 = (fragment: string, publicKeyBase58: string) => ({
	id: `${DID}#${fragment}`,
	type: 'Ed25519VerificationKey2018',
	controller: DID,
	publicKeyBase58,
});
const external = (fragment: string) => ({
	id: `${DID}#${fragment}`,
	type: 'JsonWebKey2020',
	controller: DID,
	publicKeyJwk: OWN_JWK,
});

async function publish(document: Record<string, unknown>, held: Record<string, string>) {
	const sign = jest.fn(async ({ keyId }: { keyId: string }) => {
		if (!Object.values(held).includes(keyId)) throw new Error(`Key with key id '${keyId}' not found`);
		return { signature: new Uint8Array(64).fill(1) };
	});
	const createResource = jest.fn(async (..._args: unknown[]) => ({ code: 0 }));
	const services = new Map<unknown, unknown>([
		[
			DidRepository,
			{
				findCreatedDid: async () => ({
					keys: Object.entries(held).map(([fragment, kmsKeyId]) => ({
						didDocumentRelativeKeyId: `#${fragment}`,
						kmsKeyId,
					})),
				}),
			},
		],
		[
			CheqdLedgerService,
			{
				resolve: async () => ({
					didDocument: { '@context': ['https://www.w3.org/ns/did/v1'], id: DID, ...document },
					didDocumentMetadata: {},
				}),
				createResource,
			},
		],
		[Kms.KeyManagementApi, { sign }],
	]);
	const context = {
		dependencyManager: { resolve: (token: unknown) => services.get(token) },
		config: { logger: { error: () => undefined } },
	};
	const result = await new CheqdDidRegistrar().createResource(context as never, DID, {
		id: 'b7a1c1de-0000-4000-8000-000000000000',
		name: 'schema',
		resourceType: 'JSONSchema2020',
		data: {},
	} as never);
	const signed = createResource.mock.calls[0]?.[3] as { verificationMethodId: string }[] | undefined;
	return { state: result.resourceState, signers: signed?.map((input) => input.verificationMethodId) };
}

describe('resource write signers', () => {
	it("does not sign with the customer's own assertion key, which Studio does not hold", async () => {
		const { state, signers } = await publish(
			{
				verificationMethod: [ed25519('key-1', ED25519_A), external('own-key')],
				authentication: [`${DID}#key-1`],
				assertionMethod: [`${DID}#key-1`, `${DID}#own-key`],
			},
			{ 'key-1': 'kms-1' }
		);
		expect(state).toMatchObject({ state: 'finished' });
		expect(signers).toEqual([`${DID}#key-1`]);
	});

	it('signs with every authentication key Studio holds', async () => {
		const { signers } = await publish(
			{
				verificationMethod: [ed25519('key-1', ED25519_A), ed25519('key-2', ED25519_B)],
				authentication: [`${DID}#key-1`, `${DID}#key-2`],
			},
			{ 'key-1': 'kms-1', 'key-2': 'kms-2' }
		);
		expect(signers).toEqual([`${DID}#key-1`, `${DID}#key-2`]);
	});

	it('leaves out an authentication key held elsewhere when it holds another', async () => {
		const { state, signers } = await publish(
			{
				verificationMethod: [ed25519('key-1', ED25519_A), external('own-key')],
				authentication: [`${DID}#key-1`, `${DID}#own-key`],
			},
			{ 'key-1': 'kms-1' }
		);
		expect(state).toMatchObject({ state: 'finished' });
		expect(signers).toEqual([`${DID}#key-1`]);
	});

	it('fails, without a ledger write, when Studio holds none of the authentication keys', async () => {
		const { state, signers } = await publish(
			{ verificationMethod: [external('own-key')], authentication: [`${DID}#own-key`] },
			{}
		);
		expect(state).toMatchObject({ state: 'failed' });
		expect(signers).toBeUndefined();
	});
});
