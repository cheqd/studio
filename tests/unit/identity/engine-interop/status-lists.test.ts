import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import {
	alice,
	type Did,
	type Engines,
	fixture,
	type Json,
	type KeySpec,
	ledger,
	payload,
	refusedFetches,
	startEngines,
} from './harness.js';

/**
 * Gate T3 (interop vectors): status lists, end to end. One engine creates the list, issues a credential on it and
 * changes its status; the other verifies the credential with its status before and after.
 *
 * The engines report a revoked credential differently, as the API documents: Credo answers `verified: false`, Veramo
 * `verified: true` with `revoked`, `suspended` or `valid: false` beside it.
 */

let engines: Engines;
beforeAll(async () => {
	engines = await startEngines();
}, 60_000);
afterAll(async () => {
	await engines?.stop();
});

const KEY: KeySpec = { type: 'Ed25519VerificationKey2020' };
const NAME = 'interop';
const INDEX = 7;
const BITSTRING = 'BitstringStatusListCredential';
const DEAD_CONTEXT = 'https://w3id.org/vc-status-list-2021/v1';
type Engine = 'Veramo' | 'Credo';
const other = (engine: Engine): Engine => (engine === 'Veramo' ? 'Credo' : 'Veramo');
const on = (engine: Engine) => (engine === 'Veramo' ? engines.veramo : engines.credo);

interface Kind {
	label: string;
	listType: 'StatusList2021' | 'BitstringStatusList';
	resourceType: string;
	purpose: string;
	action: 'revoke' | 'suspend';
	options: Json;
}
const KINDS: Kind[] = [
	...(['revocation', 'suspension'] as const).map(
		(purpose): Kind => ({
			label: `StatusList2021 ${purpose}`,
			listType: 'StatusList2021',
			resourceType: purpose === 'revocation' ? 'StatusList2021Revocation' : 'StatusList2021Suspension',
			purpose,
			action: purpose === 'revocation' ? 'revoke' : 'suspend',
			options: { statusPurpose: purpose },
		})
	),
	...([1, 2] as const).map(
		(size): Kind => ({
			label: `Bitstring, ${size} bit`,
			listType: 'BitstringStatusList',
			resourceType: BITSTRING,
			purpose: 'message',
			action: size === 1 ? 'revoke' : 'suspend',
			options: { statusPurpose: 'message', size },
		})
	),
];
const BIT2 = KINDS[3];

async function createList(engine: Engine, kind: Kind): Promise<Did> {
	const did = engine === 'Veramo' ? await engines.veramoDid([KEY]) : await engines.credoDid([KEY]);
	const resource = { name: NAME } as never;
	if (engine === 'Veramo') {
		await (kind.listType === 'StatusList2021'
			? engines.veramo.lists.createUnencryptedStatusList2021(engines.agent, did.did, resource, kind.options)
			: engines.veramo.lists.createUnencryptedBitstringStatusList(
					engines.agent,
					did.did,
					resource,
					kind.options
				));
	} else {
		await (kind.listType === 'StatusList2021'
			? engines.engine.createUnencryptedStatusList2021(did.did, resource, kind.options, alice)
			: engines.engine.createUnencryptedBitstringStatusList(did.did, resource, kind.options, alice));
	}
	return did;
}

const issueOn = ({ did }: Did, engine: Engine, kind: Kind, format: 'jwt' | 'jsonld' = 'jwt'): Promise<Json> =>
	on(engine).issue(payload(did, did), format, {
		statusListType: kind.listType,
		statusPurpose: kind.purpose,
		statusListName: NAME,
		statusListIndex: INDEX,
	});

async function changeStatus({ did }: Did, engine: Engine, kind: Kind, credential: Json) {
	if (engine === 'Credo') {
		const statusAction = kind.action === 'revoke' ? 1 : 2;
		const options = { statusListName: NAME, indices: [INDEX], statusAction };
		return engines.engine.updateUnencryptedStatusList(did, kind.listType, options, alice);
	}
	return kind.action === 'revoke'
		? engines.veramo.lists.revokeCredentials(engines.agent, credential, kind.listType)
		: engines.veramo.lists.suspendCredentials(engines.agent, credential, kind.listType);
}

/** What each engine answers for a credential whose status is not set, and for one whose status is. */
function expectStatus(engine: Engine, kind: Kind, result: Json, isSet: boolean) {
	const field = kind.action === 'revoke' ? 'revoked' : 'suspended';
	if (engine === 'Credo') {
		expect(result).toMatchObject({ verified: !isSet, [field]: isSet });
		if (isSet) expect(result.error.errorCode).toBe(field);
	} else if (kind.listType === 'StatusList2021') {
		expect(result).toMatchObject({ verified: true, [field]: isSet });
	} else {
		const status = isSet ? (kind.action === 'revoke' ? 1 : 2) : 0;
		expect(result).toMatchObject({ verified: true, valid: !isSet, status });
		if (isSet) expect(result.message).toBe(field);
	}
}

const encodedListOf = (content: Json): string =>
	(content.StatusList2021 ?? content.bitstringStatusListCredential.credentialSubject).encodedList;
/** An independent decoder: neither engine's. */
const decode = (encoded: string) => gunzipSync(new Uint8Array(Buffer.from(encoded, 'base64url')));
const setEncodedList = (content: Json, value: string) => {
	(content.StatusList2021 ?? content.bitstringStatusListCredential.credentialSubject).encodedList = value;
};

const makers: Engine[] = ['Veramo', 'Credo'];

describe.each(makers)('list and credential made by %s, status read by the other engine', (maker) => {
	describe.each(KINDS.map((kind) => [kind.label, kind] as const))('%s', (_label, kind) => {
		it('JWT: the credential verifies, and is reported once its entry is set', async () => {
			const did = await createList(maker, kind);
			const credential = await issueOn(did, maker, kind);
			const read = (input: Json) => on(other(maker)).verify(input, { verifyStatus: true });
			expectStatus(other(maker), kind, await read(credential), false);

			await changeStatus(did, maker, kind, credential);
			expectStatus(other(maker), kind, await read(credential), true);
			expectStatus(other(maker), kind, await read(credential.proof.jwt), true);
		});

		// Veramo's StatusList2021 JSON-LD credentials are recorded below
		if (maker === 'Credo' || kind.listType === 'BitstringStatusList') {
			it('JSON-LD: the credential verifies, and is reported once its entry is set', async () => {
				const did = await createList(maker, kind);
				const credential = await issueOn(did, maker, kind, 'jsonld');
				const read = () => on(other(maker)).verify(credential, { verifyStatus: true });
				expectStatus(other(maker), kind, await read(), false);
				await changeStatus(did, maker, kind, credential);
				expectStatus(other(maker), kind, await read(), true);
			});
		}
	});
});

describe('issue 657: the proof of a Bitstring list does not cover encodedList', () => {
	describe.each(makers)('a list made by %s', (maker) => {
		it('carries a JWT whose payload has the purpose and no encodedList', async () => {
			const { did } = await createList(maker, BIT2);
			const list = ledger.content(did, NAME, BITSTRING).bitstringStatusListCredential;
			expect(typeof list.credentialSubject.encodedList).toBe('string');
			const signed = JSON.parse(Buffer.from(list.proof.jwt.split('.')[1], 'base64url').toString());
			expect(signed.vc.credentialSubject).toEqual({ type: 'BitstringStatusList', statusPurpose: 'message' });
		});

		it('is read by the other engine after an update that keeps the proof', async () => {
			const did = await createList(maker, BIT2);
			const before = ledger.content(did.did, NAME, BITSTRING).bitstringStatusListCredential;
			const credential = await issueOn(did, maker, BIT2);
			await changeStatus(did, maker, BIT2, credential);
			const after = ledger.content(did.did, NAME, BITSTRING).bitstringStatusListCredential;

			expect(after.credentialSubject.encodedList).not.toBe(before.credentialSubject.encodedList);
			expect(after.proof).toEqual(before.proof);
			const result = await on(other(maker)).verify(credential, { verifyStatus: true });
			expectStatus(other(maker), BIT2, result, true);
		});
	});

	it('Veramo refuses a Credo list whose signed part was changed', async () => {
		const did = await createList('Credo', BIT2);
		const credential = await issueOn(did, 'Credo', BIT2);
		ledger.edit(did.did, NAME, BITSTRING, (content) => {
			content.bitstringStatusListCredential.issuanceDate = '2020-01-01T00:00:00.000Z';
		});
		const result = await engines.veramo.verify(credential, { verifyStatus: true });
		expect(result.verified).toBe(false);
		expect(result.error.message).toContain('STATUS_VERIFICATION_ERROR');
	});

	it('Credo relies on where the list is published: it refuses one that is not under the issuer DID', async () => {
		const elsewhere = await createList('Veramo', BIT2);
		const issuer = await engines.veramoDid([KEY]);
		const { credentialStatus } = await issueOn(elsewhere, 'Veramo', BIT2);
		const credential = await engines.veramo.issue({ ...payload(issuer.did, issuer.did), credentialStatus });
		expect(await engines.credo.verify(credential)).toMatchObject({ verified: true });
		const result = await engines.credo.verify(credential, { verifyStatus: true });
		expect(result).toMatchObject({ verified: false, error: { errorCode: 'status_unavailable' } });
		expect(result.error.message).toContain('not of the issuer');
	});
});

describe('encodedList without the multibase "u" prefix', () => {
	describe.each(makers)('a list made by %s', (maker) => {
		it.each(KINDS.map((kind) => [kind.label, kind] as const))(
			'%s: is bare base64url gzip, when created and when updated, and the other engine reads it',
			async (_label, kind) => {
				const did = await createList(maker, kind);
				const credential = await issueOn(did, maker, kind);
				const created = encodedListOf(ledger.content(did.did, NAME, kind.resourceType));
				await changeStatus(did, maker, kind, credential);
				const updated = encodedListOf(ledger.content(did.did, NAME, kind.resourceType));
				for (const encoded of [created, updated]) {
					expect(encoded).toMatch(/^H4sI[\w-]+$/); // the gzip header, so never a "u"
					expect(decode(encoded).length).toBeGreaterThanOrEqual(16_384);
				}
				const result = await on(other(maker)).verify(credential, { verifyStatus: true });
				expectStatus(other(maker), kind, result, true);
			}
		);
	});

	it('with the prefix the standard asks for, Credo still reads the list and Veramo does not', async () => {
		const did = await createList('Credo', BIT2);
		const credential = await issueOn(did, 'Credo', BIT2);
		await changeStatus(did, 'Credo', BIT2, credential);
		ledger.edit(did.did, NAME, BITSTRING, (content) => setEncodedList(content, `u${encodedListOf(content)}`));

		expectStatus('Credo', BIT2, await engines.credo.verify(credential, { verifyStatus: true }), true);
		const inVeramo = await engines.veramo.verify(credential, { verifyStatus: true });
		expect(inVeramo).toMatchObject({ verified: false, threw: true });
	});

	it.each(makers)('%s refuses a list that is not gzip rather than reading it as valid', async (reader) => {
		const did = await createList(other(reader), BIT2);
		const credential = await issueOn(did, other(reader), BIT2);
		ledger.edit(did.did, NAME, BITSTRING, (content) => setEncodedList(content, 'AAAA'));
		expect((await on(reader).verify(credential, { verifyStatus: true })).verified).toBe(false);
	});
});

describe('copies of lists on mainnet', () => {
	// The lists of the mainnet DID that Studio's end-to-end tests name (tests/e2e/constants.ts), read from the public
	// resolver on 8 December 2026. `checksum` is the ledger's own SHA-256 of the resource.
	const DID = 'did:cheqd:mainnet:a6ef1d50-a040-4db3-b833-6bb3a0ff1eb6';

	it.each<['revocation' | 'suspension', string, string, string]>([
		[
			'revocation',
			'StatusList2021Revocation',
			'revoked',
			'f10bf8e73761455eb71b07d6bf658a390d431f42c9cf768479db99b7fa99c17e',
		],
		[
			'suspension',
			'StatusList2021Suspension',
			'suspended',
			'6de61404cb227d9d3dcaff69c5aaafae898d42f0c3b1a4da26f47b61c43f43f2',
		],
	])(
		'both engines read the %s list alike, and as an independent decoder does',
		async (purpose, type, field, checksum) => {
			const content = fixture(`mainnet-sl2021-${purpose}.json`);
			const data = new TextEncoder().encode(JSON.stringify(content));
			expect(createHash('sha256').update(data).digest('hex')).toBe(checksum);
			ledger.putResource(DID, { name: NAME, resourceType: type, data });
			await engines.importMainnetDid(DID);

			const bits = decode(encodedListOf(content));
			const isSet = (index: number) => ((bits[index >> 3] >> (7 - (index & 7))) & 1) === 1;
			const set = Array.from({ length: bits.length * 8 }, (_, index) => index).filter(isSet);
			expect(set).toHaveLength(1);

			for (const index of [...set, set[0] - 1, set[0] + 1, 1, bits.length * 8 - 1]) {
				const options = { statusListName: NAME, statusListIndex: index, statusPurpose: purpose };
				const expected = { [field]: isSet(index) };
				expect(await engines.engine.checkStatusList2021(DID, options, alice)).toEqual(expected);
				expect(
					await engines.veramo.lists.checkStatusList2021(engines.agent, DID, options as never)
				).toMatchObject(expected);
			}
		}
	);
});

describe('where the engines disagree on status today', () => {
	it.each([KINDS[0], KINDS[1]].map((kind) => [kind.label, kind] as const))(
		'a JSON-LD credential Veramo issued on a list (%s) is refused by Credo, with or without the status check',
		async (_label, kind) => {
			// The plugin names a context address that does not exist. Studio's Veramo engine has a copy under that name
			// (ld-status-contexts.ts) and its Credo engine does not.
			const did = await createList('Veramo', kind);
			const credential = await issueOn(did, 'Veramo', kind, 'jsonld');
			expect(credential['@context']).toContain(DEAD_CONTEXT);
			expectStatus('Veramo', kind, await engines.veramo.verify(credential, { verifyStatus: true }), false);

			refusedFetches.length = 0;
			for (const verifyStatus of [true, false]) {
				const inCredo = await engines.credo.verify(credential, { verifyStatus });
				expect(inCredo.verified).toBe(false);
				expect(inCredo.error.message).toContain(DEAD_CONTEXT);
			}
			expect([...new Set(refusedFetches)]).toEqual([DEAD_CONTEXT]);
		}
	);

	it('entry 0 of a StatusList2021 list: Credo reads it, Veramo takes 0 for a missing index', async () => {
		const { did } = await createList('Credo', KINDS[0]);
		const options = { statusListName: NAME, statusListIndex: 0, statusPurpose: 'revocation' };
		expect(await engines.engine.checkStatusList2021(did, options, alice)).toEqual({ revoked: false });
		await expect(engines.veramo.lists.checkStatusList2021(engines.agent, did, options as never)).rejects.toThrow(
			'statusListIndex is required'
		);
	});

	describe.each(makers)('a presentation made by %s with a credential on a list', (maker) => {
		it.each(KINDS.map((kind) => [kind.label, kind] as const))('%s', async (_label, kind) => {
			const did = await createList(maker, kind);
			const credential = await issueOn(did, maker, kind);
			const options = { challenge: 'challenge-1' };
			const content = { holder: did.did, verifiableCredential: [credential] };
			const presentation = await on(maker).present(content, options);
			const read = (engine: Engine) =>
				on(engine).verifyPresentation(presentation, { ...options, verifyStatus: true });
			const field = kind.action === 'revoke' ? 'revoked' : 'suspended';

			for (const isSet of [false, true]) {
				if (isSet) await changeStatus(did, maker, kind, credential);
				const inCredo = await read('Credo');
				expect(inCredo.verified).toBe(!isSet);
				if (isSet) expect(inCredo.error.errorCode).toBe(field);

				const inVeramo = await read('Veramo');
				if (kind.listType === 'StatusList2021') {
					// Reported beside `verified: true`
					expect(inVeramo).toMatchObject({ verified: true, [field]: isSet });
				} else {
					// The plugin drops the JWT before it verifies the credential again, so it refuses every one, valid or not.
					// This is why the API verifies a presentation on Credo when the issuer DID is on Credo.
					expect(inVeramo.verified).toBe(false);
					expect(inVeramo.error.errors[0].message).toContain('No matching proofs found');
				}
			}
		});
	});
});
