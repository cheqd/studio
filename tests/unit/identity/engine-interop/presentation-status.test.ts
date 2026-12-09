import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Cheqd } from '@cheqd/did-provider-cheqd';
import { alice, type Did, type Engines, type Json, type KeySpec, ledger, payload, startEngines } from './harness.js';
import {
	combineStatuses,
	statusEntriesOf,
} from '../../../../src/services/identity/providers/studio/presentation-status.js';

/**
 * Verifying a presentation with `verifyStatus`: every status entry of every credential is read, and the answer shows a
 * revoked or suspended credential wherever it stands. The lists are real ones, on the in-memory ledger.
 */

const KEY: KeySpec = { type: 'Ed25519VerificationKey2020' };
const VERIFIER = 'did:cheqd:testnet:00000000-0000-4000-8000-000000000001';
const BITSTRING = 'BitstringStatusListCredential';
const bound = { challenge: 'c-1', domain: VERIFIER };
const UNREADABLE = {
	verified: false,
	error: { message: expect.stringContaining('could not be read'), errorCode: 'status_unavailable' },
};
type Kind = 'revocation' | 'suspension' | 'bitstring';
type Format = 'jwt' | 'jsonld';

let engines: Engines;
let issuer: Did;
let index = 0;
beforeAll(async () => {
	engines = await startEngines();
	issuer = await engines.veramoDid([KEY]);
	const { lists } = engines.veramo;
	for (const statusPurpose of ['revocation', 'suspension']) {
		const options = { statusPurpose } as never;
		await lists.createUnencryptedStatusList2021(engines.agent, issuer.did, { name: 'list' } as never, options);
	}
	const options = { statusPurpose: 'message', size: 2 } as never;
	await lists.createUnencryptedBitstringStatusList(engines.agent, issuer.did, { name: 'list' } as never, options);
}, 60_000);
afterAll(async () => {
	await engines?.stop();
});
afterEach(() => {
	jest.restoreAllMocks();
});

const typeOf = (kind: Kind) => (kind === 'bitstring' ? 'BitstringStatusList' : 'StatusList2021');
const plain = (format: Format = 'jwt') => engines.veramo.issue(payload(issuer.did, issuer.did), format);
const listed = (kind: Kind, format: Format = 'jwt') =>
	engines.veramo.issue(payload(issuer.did, issuer.did), format, {
		statusListType: typeOf(kind),
		statusPurpose: kind === 'bitstring' ? 'message' : kind,
		statusListName: 'list',
		statusListIndex: ++index,
	});
async function set(kind: Kind, action: 'revoke' | 'suspend', format: Format = 'jwt') {
	const credential = await listed(kind, format);
	const change = action === 'revoke' ? 'revokeCredentials' : 'suspendCredentials';
	const result: Json = await engines.veramo.lists[change](engines.agent, credential, typeOf(kind));
	expect(result.error).toBeFalsy();
	return credential;
}
const present = (...credentials: Json[]) =>
	engines.veramo.present({ holder: issuer.did, verifiableCredential: credentials }, bound);
const verify = async (...credentials: Json[]) =>
	engines.veramo.verifyPresentation(await present(...credentials), { ...bound, verifyStatus: true });

describe.each<Format>(['jwt', 'jsonld'])('%s credentials', (format) => {
	it('answers for one list as it does for a credential', async () => {
		const revocable = await verify(await listed('revocation', format));
		expect(revocable).toMatchObject({ verified: true, revoked: false, issuer: issuer.did });
		expect(revocable).not.toHaveProperty('suspended');
		expect(revocable).not.toHaveProperty('valid');
		expect(await verify(await listed('suspension', format))).toMatchObject({ verified: true, suspended: false });
		expect(await verify(await set('revocation', 'revoke', format))).toMatchObject({
			verified: true,
			revoked: true,
		});
		expect(await verify(await set('suspension', 'suspend', format))).toMatchObject({
			verified: true,
			suspended: true,
		});

		const good = { verified: true, valid: true, status: 0, message: 'issued', revoked: false, suspended: false };
		expect(await verify(await listed('bitstring', format))).toMatchObject(good);
		expect(await verify(await set('bitstring', 'revoke', format))).toMatchObject({
			...good,
			...{ valid: false, status: 1, message: 'revoked', revoked: true },
		});
		expect(await verify(await set('bitstring', 'suspend', format))).toMatchObject({
			...good,
			...{ valid: false, status: 2, message: 'suspended', suspended: true },
		});
	});

	it.each<[Kind, 'revoke' | 'suspend']>([
		['revocation', 'revoke'],
		['suspension', 'suspend'],
		['bitstring', 'revoke'],
		['bitstring', 'suspend'],
	])('shows one set on a %s list (%s), wherever it stands among the others', async (kind, action) => {
		const bad = await set(kind, action, format);
		const other: Format = format === 'jwt' ? 'jsonld' : 'jwt';
		const good = [
			await plain(),
			await listed('revocation', other),
			await listed('suspension'),
			await listed('bitstring', other),
		];
		expect(await verify(...good)).toMatchObject({ verified: true, valid: true, revoked: false, suspended: false });
		for (let position = 0; position <= good.length; position++) {
			const credentials = [...good.slice(0, position), bad, ...good.slice(position)];
			expect(await verify(...credentials)).toMatchObject({
				verified: true,
				valid: false,
				revoked: action === 'revoke',
				suspended: action === 'suspend',
				message: action === 'revoke' ? 'revoked' : 'suspended',
			});
		}
	});
});

it('shows both when one credential is suspended and another revoked, and names the revoked one', async () => {
	const credentials = [await set('bitstring', 'suspend'), await set('revocation', 'revoke')];
	for (const order of [credentials, [...credentials].reverse()]) {
		expect(await verify(...order)).toMatchObject({
			revoked: true,
			suspended: true,
			valid: false,
			message: 'revoked',
		});
	}
	const on2021 = await verify(await set('suspension', 'suspend'), await set('revocation', 'revoke'));
	expect(on2021).toMatchObject({ verified: true, revoked: true, suspended: true });
});

it('reads every entry of one credential', async () => {
	const [revocable, suspended] = [await listed('revocation'), await set('suspension', 'suspend')];
	const both = await engines.veramo.issue({
		...payload(issuer.did, issuer.did),
		credentialStatus: [revocable.credentialStatus, suspended.credentialStatus],
	});
	expect(await verify(both)).toMatchObject({ verified: true, revoked: false, suspended: true });
});

it('reads a list that Credo made', async () => {
	const { did } = await engines.credoDid([KEY]);
	const options = { statusPurpose: 'message', size: 2 };
	await engines.engine.createUnencryptedBitstringStatusList(did, { name: 'list' } as never, options as never, alice);
	const status = { statusListType: 'BitstringStatusList', statusPurpose: 'message', statusListName: 'list' };
	const [good, bad] = [
		await engines.credo.issue(payload(did, issuer.did), 'jwt', { ...status, statusListIndex: 1 }),
		await engines.credo.issue(payload(did, issuer.did), 'jwt', { ...status, statusListIndex: 2 }),
	];
	const update = { statusListName: 'list', indices: [2], statusAction: 1 } as never;
	await engines.engine.updateUnencryptedStatusList(did, 'BitstringStatusList', update, alice);
	expect(await verify(await listed('revocation'), good)).toMatchObject({ verified: true, valid: true });
	expect(await verify(await listed('revocation'), good, bad)).toMatchObject({ valid: false, revoked: true });
});

it('agrees with Credo, which refuses a presentation where this engine reports the status', async () => {
	const presentationOf = async (...credentials: Json[]) =>
		engines.credo.verifyPresentation(await present(...credentials), { ...bound, verifyStatus: true });
	const good = [await listed('revocation'), await listed('bitstring')];
	expect(await presentationOf(...good)).toMatchObject({ verified: true });
	for (const [bad, errorCode] of [
		[await set('revocation', 'revoke'), 'revoked'],
		[await set('bitstring', 'suspend'), 'suspended'],
	]) {
		expect(await presentationOf(...good, bad)).toMatchObject({ verified: false, error: { errorCode } });
	}
});

describe('a status that cannot be read', () => {
	const withEntry = (edit: Json, from: Json) =>
		engines.veramo.issue({
			...payload(issuer.did, issuer.did),
			credentialStatus: { ...from.credentialStatus, ...edit },
		});

	it.each<[string, Kind, Json]>([
		['an unknown type', 'revocation', { type: 'OtherStatusEntry' }],
		['an unknown purpose', 'revocation', { statusPurpose: 'other' }],
		['a Bitstring purpose the list does not have', 'bitstring', { statusPurpose: 'revocation' }],
		['no index', 'revocation', { statusListIndex: '' }],
		['an index that is no number', 'bitstring', { statusListIndex: 'x' }],
		['an index outside a StatusList2021 list', 'revocation', { statusListIndex: '99999999' }],
		['an index outside a Bitstring list', 'bitstring', { statusListIndex: '99999999' }],
		['a size of nothing', 'bitstring', { statusSize: 0 }],
		['a list that is not there', 'revocation', { id: 'https://example.com/list#1' }],
		['a Bitstring list that is not there', 'bitstring', { statusListCredential: 'https://example.com/list' }],
	])('refuses the presentation in any position: %s', async (_name, kind, edit) => {
		const bad = await withEntry(edit, await listed(kind));
		const good = await listed(kind);
		expect(await verify(bad)).toMatchObject(UNREADABLE);
		expect(await verify(good, bad)).toMatchObject(UNREADABLE);
		expect(await verify(bad, good)).toMatchObject(UNREADABLE);
		const unchecked = await engines.veramo.verifyPresentation(await present(bad), bound);
		expect(unchecked).toMatchObject({ verified: true });
	});

	it('leaves the decryption conditions of an encrypted list to the route', async () => {
		const presentation = await present(await listed('revocation'));
		for (const errorCode of [
			'NodeAccessControlConditionsReturnedNotAuthorized',
			'incorrect_access_control_conditions',
		]) {
			const check = jest.spyOn(Cheqd, 'checkRevoked');
			check.mockRejectedValue(Object.assign(new Error('not met'), { errorCode }));
			const result = engines.veramo.lists.verifyPresentation(
				engines.agent,
				structuredClone(presentation) as never,
				{
					...bound,
					verifyStatus: true,
				}
			);
			await expect(result).rejects.toMatchObject({ errorCode });
			expect(check.mock.calls[0][1]).toMatchObject({
				topArgs: { fetchList: true, dkgOptions: { chain: 'cheqdTestnet', network: 'datil-dev' } },
			});
		}
	});

	it('refuses an encrypted list that cannot be decrypted', async () => {
		const credential = await listed('revocation');
		const content = ledger.content.bind(ledger);
		jest.spyOn(ledger, 'content').mockImplementation((...args) => {
			const list = structuredClone(content(...args));
			return { ...list, metadata: { ...list.metadata, encrypted: true, paymentConditions: [] } };
		});
		expect(await verify(credential)).toMatchObject(UNREADABLE);
	});
});

it('reads each list once in a request, and again in the next', async () => {
	const credentials: Json[] = [];
	for (const kind of ['revocation', 'bitstring', 'suspension'] as const) {
		credentials.push(await listed(kind), await listed(kind, 'jsonld'), await listed(kind));
	}
	const presentation = await present(...credentials);
	const read = jest.spyOn(ledger, 'content');
	for (let request = 1; request <= 2; request++) {
		const result = await engines.veramo.verifyPresentation(presentation, { ...bound, verifyStatus: true });
		expect(result).toMatchObject({ verified: true, valid: true });
		expect(read).toHaveBeenCalledTimes(3 * request);
	}
	expect(read.mock.calls.filter(([, , type]) => type === BITSTRING)).toHaveLength(2);
});

describe('combining', () => {
	const bitstring = (purpose: string, status: number, message?: string) =>
		({ type: 'BitstringStatusListEntry', purpose, status, valid: status === 0, message }) as const;

	it('adds nothing for credentials without a status', () => {
		expect(combineStatuses([])).toEqual({});
		expect(statusEntriesOf({ issuer: 'did:x' }).entries).toEqual([]);
	});

	it('reads the purposes of a Bitstring list', () => {
		expect(combineStatuses([bitstring('revocation', 1)])).toMatchObject({ revoked: true, suspended: false });
		expect(combineStatuses([bitstring('suspension', 1)])).toMatchObject({ revoked: false, suspended: true });
		const other = [bitstring('message', 0, 'valid'), bitstring('message', 3, 'under review')];
		expect(combineStatuses(other)).toEqual({
			revoked: false,
			suspended: false,
			valid: false,
			status: 3,
			purpose: 'message',
			message: 'under review',
		});
	});
});
