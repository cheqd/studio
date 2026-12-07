import { describe, expect, it, jest } from '@jest/globals';
import { CheqdDIDProvider } from '@cheqd/did-provider-cheqd';

/**
 * A DID update that lists a key Studio does not hold (patches/@cheqd+did-provider-cheqd). The ledger write succeeded and
 * then the provider looked every key up to build its answer, so the caller got a 500 for an update that had happened.
 */
const DID = 'did:cheqd:testnet:300380b8-27ec-45b9-bb18-edcb3673fb5e';
const key1 = {
	id: `${DID}#key-1`,
	type: 'Ed25519VerificationKey2018',
	controller: DID,
	publicKeyBase58: 'DeNGoNdHTPGXp4ZbEFDrtXyBhRkPzA7vHqTXzBxmQ3Ka',
};
const ownKey = {
	id: `${DID}#own-key`,
	type: 'JsonWebKey2020',
	controller: DID,
	publicKeyJwk: {
		kty: 'EC',
		crv: 'P-256',
		x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU',
		y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0',
	},
};
const before = {
	'@context': ['https://www.w3.org/ns/did/v1'],
	id: DID,
	controller: [DID],
	verificationMethod: [key1],
	authentication: [key1.id],
	assertionMethod: [key1.id],
};
const after = { ...before, verificationMethod: [key1, ownKey], assertionMethod: [key1.id, ownKey.id] };

async function update(lookupError: string) {
	const updateDidDocTx = jest.fn(async (..._args: unknown[]) => ({ code: 0 }));
	let held: string | undefined;
	const agent = {
		resolveDid: async () => ({
			didDocument: structuredClone(before),
			didDocumentMetadata: {},
			didResolutionMetadata: {},
		}),
		keyManagerGet: async ({ kid }: { kid: string }) => {
			held ??= kid; // the first key asked for is key-1, the one that signs
			if (kid !== held) throw new Error(lookupError);
			return { kid, type: 'Ed25519', kms: 'postgres', publicKeyHex: kid };
		},
		keyManagerSign: async () => Buffer.alloc(64, 1).toString('base64'),
	};
	const provider = Object.create(CheqdDIDProvider.prototype);
	provider.getCheqdSDK = async () => ({ updateDidDocTx });
	const result = provider.updateIdentifier(
		{ did: DID, document: structuredClone(after), options: { keys: [] } },
		{ agent }
	);
	return { result, updateDidDocTx };
}

describe("updating a DID that lists the customer's own key (Veramo)", () => {
	it('answers with the keys Studio holds once the ledger has the update', async () => {
		const { result, updateDidDocTx } = await update('Key not found');
		const identifier = await result;
		expect(updateDidDocTx).toHaveBeenCalledTimes(1);
		expect(identifier.did).toBe(DID);
		expect(identifier.keys).toHaveLength(1);
		expect(identifier.controllerKeyId).toBe(identifier.keys[0].kid);
		expect(identifier.controllerKeyRefs).toEqual([identifier.keys[0].kid]);
	});

	it('still reports any other failure to read a key', async () => {
		const { result } = await update('database is down');
		await expect(result).rejects.toThrow('database is down');
	});
});
