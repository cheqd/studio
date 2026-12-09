import { createPrivateKey, sign } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CheqdLedgerService } from '@credo-ts/cheqd';
import { JwsService } from '@credo-ts/core';
import {
	MAX_CREDENTIALS_LOOKED_AT,
	MAX_KEY_TRIALS,
} from '../../../../src/services/identity/engine/credo/jwt-issuer-key.js';
import {
	type Did,
	type Engines,
	fixture,
	type Json,
	jwtHeader,
	jwtOf,
	type KeySpec,
	ledger,
	payload,
	reasonOf,
	refusedFetches,
	replaceKey,
	SCHEMA_ORG,
	startEngines,
	tamperJwt,
	V1,
	V2,
} from './harness.js';

/**
 * Gate T3 (interop vectors): JWT credentials and presentations from did:cheqd DIDs, made by one engine and verified by
 * the other. The harness says what is real. The last block records where the engines disagree today: those tests
 * describe current behaviour, so a fix is expected to change them.
 */

let engines: Engines;
beforeAll(async () => {
	engines = await startEngines();
}, 60_000);
afterAll(async () => {
	await engines?.stop();
	expect(refusedFetches).toEqual([]); // nothing needed the network
});

const ED25519: KeySpec = { type: 'Ed25519VerificationKey2020' };
const P256: KeySpec = { type: 'JsonWebKey2020', curve: 'Secp256r1' };
const KEYS: [string, string, KeySpec[]][] = [
	['Ed25519VerificationKey2018', 'EdDSA', [{ type: 'Ed25519VerificationKey2018' }]],
	['Ed25519VerificationKey2020', 'EdDSA', [ED25519]],
	['Ed25519 JsonWebKey2020', 'EdDSA', [{ type: 'JsonWebKey2020' }]],
	['P-256 JsonWebKey2020', 'ES256', [P256]],
	['P-256 and Ed25519 (the default for agents)', 'ES256', [P256, ED25519]],
];
const VERIFIER = 'did:cheqd:testnet:00000000-0000-4000-8000-000000000001';
const bound = { domain: VERIFIER, challenge: 'challenge-1' };

/** The same JWT, signed with the first (Ed25519) key of another DID. */
async function signAgain(compact: string, { keys }: Did): Promise<string> {
	const { privateKeyHex } = await engines.privateKeyStore.getKey({ alias: keys[0] });
	const pkcs8 = Buffer.from(`302e020100300506032b657004220420${privateKeyHex.slice(0, 64)}`, 'hex');
	const signed = compact.split('.').slice(0, 2).join('.');
	const key = createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
	return `${signed}.${sign(null, new TextEncoder().encode(signed), key).toString('base64url')}`;
}

const directions: ['Veramo' | 'Credo', string][] = [
	['Veramo', 'Credo'],
	['Credo', 'Veramo'],
];

describe.each(directions)('JWT made by %s, verified by %s (did:cheqd)', (from) => {
	const maker = () => (from === 'Veramo' ? engines.veramo : engines.credo);
	const checker = () => (from === 'Veramo' ? engines.credo : engines.veramo);
	const makeDid = (keys: KeySpec[]): Promise<Did> =>
		from === 'Veramo' ? engines.veramoDid(keys) : engines.credoDid(keys);

	describe.each(KEYS)('%s', (_label, alg, keys) => {
		it('a credential verifies, as an object and as a compact JWT; a changed claim is refused', async () => {
			const { did } = await makeDid(keys);
			const credential = await maker().issue(payload(did, did));
			expect(jwtHeader(credential).alg).toBe(alg);

			expect(await checker().verify(credential)).toMatchObject({ verified: true });
			expect(await checker().verify(jwtOf(credential))).toMatchObject({ verified: true });

			const changed = tamperJwt(jwtOf(credential), (body) => {
				body.vc.credentialSubject.name = 'Mallory';
			});
			expect((await checker().verify(changed)).verified).toBe(false);
		});

		it('a credential is refused when the DID document holds another key', async () => {
			const did = await makeDid(keys);
			const credential = await maker().issue(payload(did.did, did.did));
			await replaceKey(did, await engines.veramoDid(keys));
			// Credo may hold the document it signed with, so only the engine that did not sign is asked
			const refused = await checker().verify(credential);
			expect(refused.verified).toBe(false);
			expect(reasonOf(refused)).toMatch(/signature/i);
		});

		it('a presentation verifies; a wrong challenge, a wrong domain and a changed holder are refused', async () => {
			const { did } = await makeDid(keys);
			const credential = await maker().issue(payload(did, did));
			const presentation = await maker().present({ holder: did, verifiableCredential: [credential] }, bound);
			expect(jwtHeader(presentation).alg).toBe(alg);

			const verify = (candidate: Json, options: Json) => checker().verifyPresentation(candidate, options);
			expect(await verify(presentation, bound)).toMatchObject({ verified: true });
			expect(await verify(jwtOf(presentation), bound)).toMatchObject({ verified: true });
			expect((await verify(presentation, { ...bound, challenge: 'challenge-2' })).verified).toBe(false);
			expect((await verify(presentation, { ...bound, domain: `${VERIFIER}0` })).verified).toBe(false);
			const changed = tamperJwt(jwtOf(presentation), (body) => {
				body.vp.holder = VERIFIER;
			});
			expect((await verify(changed, bound)).verified).toBe(false);
		});
	});

	it.each([
		['v1 only', [V1], [V1]],
		['v1 and schema.org', [V1, SCHEMA_ORG], [V1, SCHEMA_ORG]],
		['v1 then v2', [V1, V2], [V1, V2]],
		// Both engines add v1 in front: Studio issues no credential of data model 2.0 alone
		['v2 only', [V2], [V1, V2]],
	])('contexts, %s: verifies, and a changed claim is refused', async (_label, requested, signed) => {
		const { did } = await makeDid([ED25519]);
		const credential = await maker().issue(payload(did, did, requested));
		expect(credential['@context']).toEqual(signed);
		expect(await checker().verify(credential)).toMatchObject({ verified: true });
		const changed = tamperJwt(jwtOf(credential), (body) => {
			body.vc.credentialSubject.name = 'Mallory';
		});
		expect((await checker().verify(changed)).verified).toBe(false);
	});
});

describe.each([
	['Ed25519', [ED25519]],
	['P-256 and Ed25519', [P256, ED25519]],
])('a presentation Veramo made with no challenge (%s DID created on Credo)', (_label, keys) => {
	// By default Studio creates presentations on Veramo, and verifies on Credo when the issuer DID is on Credo
	let holder: Did;
	let credential: Json;
	let presentation: Json;
	const create = (content: Json = {}, options: Json = { domain: VERIFIER }) =>
		engines.veramo.present({ holder: holder.did, verifiableCredential: [credential], ...content }, options);
	const verify = (candidate: Json, options: Json) => engines.credo.verifyPresentation(candidate, options);

	beforeAll(async () => {
		holder = await engines.credoDid(keys);
		credential = await engines.credo.issue(payload(holder.did, holder.did));
		await engines.shareWithVeramo(holder);
		presentation = await create();
	});

	it('verifies in both engines when the verifier supplies none, and Credo warns about replay', async () => {
		for (const options of [{}, { domain: VERIFIER }]) {
			const inCredo = await verify(presentation, options);
			expect(inCredo).toMatchObject({ verified: true, holder: holder.did });
			expect(inCredo.warnings).toEqual([expect.stringMatching(/^No challenge was supplied/)]);
			expect(await verify(jwtOf(presentation), options)).toMatchObject({ verified: true });
		}
		expect(await engines.veramo.verifyPresentation(presentation, { domain: VERIFIER })).toMatchObject({
			verified: true,
		});
	});

	it('is refused when the verifier supplies a challenge, or a domain it was not made for', async () => {
		expect(reasonOf(await verify(presentation, bound))).toContain("required claim 'nonce'");
		expect(reasonOf(await verify(presentation, { domain: `${VERIFIER}0` }))).toContain('does not include domain');
		const unbound = await create({}, {});
		expect(await verify(unbound, {})).toMatchObject({ verified: true });
		expect((await verify(unbound, { domain: VERIFIER })).verified).toBe(false);
	});

	it('is refused when it is changed, has expired, names another holder or holds a changed credential', async () => {
		const refused = async (edit: (body: Json) => void) => {
			expect((await verify(tamperJwt(jwtOf(presentation), edit), {})).verified).toBe(false);
		};
		await refused((body) => {
			body.nbf -= 1;
		});
		await refused((body) => {
			body.iss = VERIFIER;
		});
		await refused((body) => {
			body.vp.holder = VERIFIER;
		});
		// Taking the nonce out of a signed presentation breaks its signature
		const withNonce = await create({}, bound);
		const stripped = tamperJwt(jwtOf(withNonce), (body) => {
			delete body.nonce;
		});
		expect(reasonOf(await verify(stripped, {}))).toMatch(/signature/i);

		const expired = await create({ expirationDate: '2026-01-03T00:00:00.000Z' });
		expect(reasonOf(await verify(expired, {}))).toMatch(/expired/i);
		const changed = tamperJwt(jwtOf(credential), (body) => {
			body.vc.credentialSubject.name = 'Mallory';
		});
		const withChanged = await create({ verifiableCredential: [changed] });
		expect(reasonOf(await verify(withChanged, {}))).toMatch(/signature/i);
	});

	it('with a challenge, passes with that challenge or none, and not with another', async () => {
		const withChallenge = await create({}, bound);
		expect(await verify(withChallenge, bound)).toMatchObject({ verified: true });
		expect(await verify(withChallenge, { domain: VERIFIER })).toMatchObject({ verified: true });
		expect((await verify(withChallenge, { ...bound, challenge: 'challenge-2' })).verified).toBe(false);
	});
});

describe('a JWT that names no key, from a DID with several', () => {
	const ED25519_JWK: KeySpec = { type: 'JsonWebKey2020' };
	const edit = async (did: string, change: (document: Json) => void) => {
		const document = await ledger.document(did);
		change(document);
		await ledger.putDocument(document);
	};
	/** Veramo signs with the DID's first key. This moves it, so that Credo has to look past the others. */
	const moveSignerLast = (did: string) =>
		edit(did, (document) => {
			for (const list of ['verificationMethod', 'authentication', 'assertionMethod']) document[list].reverse();
		});

	it.each([
		['two Ed25519 keys', [ED25519, ED25519]],
		['three Ed25519 keys of different types', [ED25519, { type: 'Ed25519VerificationKey2018' }, ED25519_JWK]],
		['an Ed25519 and a P-256 key, both JsonWebKey2020', [ED25519_JWK, P256]],
	] as [string, KeySpec[]][])('%s: verifies in Credo; a changed claim is refused', async (_label, keys) => {
		const { did } = await engines.veramoDid(keys);
		await moveSignerLast(did);
		const credential = await engines.veramo.issue(payload(did, did));
		expect(jwtHeader(credential)).toEqual({ alg: 'EdDSA', typ: 'JWT' });
		expect(await engines.veramo.verify(credential)).toMatchObject({ verified: true });
		expect(await engines.credo.verify(credential)).toMatchObject({ verified: true, issuer: did });

		const changed = tamperJwt(jwtOf(credential), (body) => {
			body.vc.credentialSubject.name = 'Mallory';
		});
		expect(reasonOf(await engines.credo.verify(changed))).toContain('Invalid JWS signature');
	});

	it('is refused when the key that signed it is not an assertion key, or has left the document', async () => {
		const { did } = await engines.veramoDid([ED25519, ED25519, ED25519]);
		const credential = await engines.veramo.issue(payload(did, did));
		expect(await engines.credo.verify(credential)).toMatchObject({ verified: true });

		const signer = `${did}#key-1`;
		for (const lists of [['assertionMethod'], ['assertionMethod', 'authentication', 'verificationMethod']]) {
			await edit(did, (document) => {
				for (const list of lists) {
					document[list] = document[list].filter((entry: Json) => (entry.id ?? entry) !== signer);
				}
			});
			expect(reasonOf(await engines.credo.verify(credential))).toContain('Invalid JWS signature');
		}
	});

	it('is refused when a key of another DID signed it', async () => {
		const { did } = await engines.veramoDid([ED25519, ED25519]);
		const other = await engines.veramoDid([ED25519, ED25519]);
		const credential = jwtOf(await engines.veramo.issue(payload(did, did)));
		expect(await engines.credo.verify(await signAgain(credential, other))).toMatchObject({
			verified: false,
			error: { message: 'Invalid JWS signature' },
		});
	});

	it('verifies inside a presentation; a changed one beside a good one is refused', async () => {
		const { did: issuer } = await engines.veramoDid([ED25519, ED25519]);
		const holder = await engines.credoDid([ED25519]);
		const credential = jwtOf(await engines.veramo.issue(payload(issuer, holder.did)));
		const present = (verifiableCredential: string[]) =>
			engines.credo.present({ holder: holder.did, verifiableCredential }, bound);
		const good = await present([credential]);
		expect(await engines.credo.verifyPresentation(good, bound)).toMatchObject({ verified: true });
		expect((await engines.credo.verifyPresentation(good, { challenge: 'challenge-2' })).verified).toBe(false);

		const changed = tamperJwt(credential, (body) => {
			body.vc.credentialSubject.name = 'Mallory';
		});
		const refused = await engines.credo.verifyPresentation(await present([credential, changed]), bound);
		expect(refused).toMatchObject({ verified: false, error: { errorCode: 'credentials[1].signature' } });
	});

	describe('the work a presentation can cause', () => {
		const KEYS_PER_DID = 20;
		let issuer: Did;
		let holder: Did;
		let credential: string;
		let reads: jest.SpiedFunction<CheqdLedgerService['resolve']>;
		let checks: jest.SpiedFunction<JwsService['verifyJws']>;

		beforeAll(async () => {
			issuer = await engines.veramoDid(Array.from({ length: KEYS_PER_DID }, () => ED25519));
			await moveSignerLast(issuer.did);
			holder = await engines.credoDid([ED25519]);
			credential = jwtOf(await engines.veramo.issue(payload(issuer.did, holder.did)));
		});
		beforeEach(() => {
			reads = jest.spyOn(CheqdLedgerService.prototype, 'resolve');
			checks = jest.spyOn(JwsService.prototype, 'verifyJws');
		});
		afterEach(() => {
			reads.mockRestore();
			checks.mockRestore();
		});

		const present = async (verifiableCredential: string[]) =>
			jwtOf(await engines.credo.present({ holder: holder.did, verifiableCredential }, bound));
		/** Verifies it once, so that Credo has cached what it caches, and then counts. */
		const measure = async (presentation: string, options: Json = bound) => {
			await engines.credo.verifyPresentation(presentation, options);
			reads.mockClear();
			checks.mockClear();
			const { verified } = await engines.credo.verifyPresentation(presentation, options);
			return { verified, reads: reads.mock.calls.length, checks: checks.mock.calls.length };
		};
		const copies = (count: number, jwt = credential) => Array.from({ length: count }, () => jwt);
		const changed = () =>
			tamperJwt(credential, (body) => {
				body.vc.credentialSubject.name = 'Mallory';
			});

		it('reads the issuer once, and tries the key that signed the last credential first', async () => {
			// The first pass checks the presentation. Then 20 trials find the key, 9 confirm it, Credo checks all 11, and
			// one more names the holder's key as the `signer`
			const checks = 1 + 29 + 11 + 1;
			expect(await measure(await present(copies(10)))).toEqual({ verified: true, reads: 1, checks });
		});

		it('stops after a fixed number of trials', async () => {
			const result = await measure(await present(copies(MAX_CREDENTIALS_LOOKED_AT, changed())));
			expect(result).toEqual({ verified: false, reads: 1, checks: 1 + MAX_KEY_TRIALS });
		});

		it('does not look when there are too many, or another credential is refused for another reason', async () => {
			const none = { verified: false, reads: 0, checks: 1 };
			expect(await measure(await present(copies(MAX_CREDENTIALS_LOOKED_AT + 1)))).toEqual(none);
			const expired = jwtOf(
				await engines.veramo.issue({
					...payload(issuer.did, holder.did),
					expirationDate: '2026-01-03T00:00:00.000Z',
				})
			);
			expect(await measure(await present([credential, expired]))).toEqual(none);
		});

		it('does not look when the holder did not sign the presentation', async () => {
			const forged = await signAgain(await present(copies(10)), await engines.veramoDid([ED25519]));
			expect(await measure(forged)).toEqual({ verified: false, reads: 0, checks: 1 });
			expect(await measure(await present(copies(10)), { challenge: 'challenge-2' })).toEqual({
				verified: false,
				reads: 0,
				checks: 0,
			});
		});
	});

	it('Credo names its key, so the other direction works', async () => {
		const { did } = await engines.credoDid([ED25519, ED25519]);
		const credential = await engines.credo.issue(payload(did, did));
		expect(jwtHeader(credential).kid).toBe(`${did}#key-1`);
		expect(await engines.veramo.verify(credential)).toMatchObject({ verified: true });
	});
});

describe('a JWT from a DID whose document has no assertionMethod', () => {
	const KEY_2018: KeySpec = { type: 'Ed25519VerificationKey2018' };
	const withoutAssertion = (keys: KeySpec[] = [KEY_2018], change: (document: Json) => void = () => undefined) =>
		engines.veramoDid(keys, (document) => {
			delete document.assertionMethod;
			change(document);
		});
	const refusal = /^No verification methods found for signer/;

	it('verifies in Credo with its authentication key and a warning; a changed claim is refused', async () => {
		// Studio wrote such documents before it filled in assertionMethod. This one is on mainnet.
		const onMainnet = fixture('mainnet-did-without-assertion-method.json');
		expect(onMainnet.authentication).toHaveLength(1);
		expect(onMainnet.assertionMethod).toBeUndefined();
		expect(onMainnet.controller).toEqual([onMainnet.id]);

		const { did } = await withoutAssertion();
		const credential = await engines.veramo.issue(payload(did, did));
		expect(await engines.veramo.verify(credential)).toMatchObject({ verified: true });
		expect(await engines.credo.verify(credential)).toMatchObject({
			verified: true,
			issuer: did,
			warnings: [expect.stringContaining(`${did} has no assertionMethod`)],
		});

		const changed = tamperJwt(jwtOf(credential), (body) => {
			body.vc.credentialSubject.name = 'Mallory';
		});
		expect(reasonOf(await engines.credo.verify(changed))).toContain('Invalid JWS signature');
		const expired = await engines.veramo.issue({
			...payload(did, did),
			expirationDate: '2026-01-03T00:00:00.000Z',
		});
		expect(reasonOf(await engines.credo.verify(expired))).toMatch(/expired/i);
	});

	it('verifies inside a presentation', async () => {
		const { did: issuer } = await withoutAssertion();
		const holder = await engines.credoDid([ED25519]);
		const credential = await engines.veramo.issue(payload(issuer, holder.did));
		const presentation = await engines.credo.present(
			{ holder: holder.did, verifiableCredential: [credential] },
			bound
		);
		expect(await engines.credo.verifyPresentation(presentation, bound)).toMatchObject({
			verified: true,
			warnings: [expect.stringContaining(`${issuer} has no assertionMethod`)],
		});
		expect((await engines.credo.verifyPresentation(presentation, { challenge: 'challenge-2' })).verified).toBe(
			false
		);
	});

	it("is refused when a key that is not an authentication key, or is another DID's, signed it", async () => {
		const { did } = await withoutAssertion([KEY_2018, KEY_2018], (document) => {
			document.authentication = [document.authentication[1]];
		});
		// Veramo signs with the first key, which is now in the document for no purpose
		const credential = jwtOf(await engines.veramo.issue(payload(did, did)));
		expect(reasonOf(await engines.credo.verify(credential))).toContain('Invalid JWS signature');

		const other = await withoutAssertion();
		const forged = await signAgain(jwtOf(await engines.veramo.issue(payload(did, did))), other);
		expect(reasonOf(await engines.credo.verify(forged))).toContain('Invalid JWS signature');
	});

	it('is refused when another DID controls the issuer, so that its own keys cannot update it', async () => {
		const controller = await engines.veramoDid([ED25519]);
		for (const controllers of [[controller.did], undefined]) {
			const { did } = await withoutAssertion([KEY_2018], (document) => {
				document.controller = controllers ?? [document.id, controller.did];
			});
			const credential = await engines.veramo.issue(payload(did, did));
			expect(reasonOf(await engines.credo.verify(credential))).toMatch(refusal);
		}
	});

	it('is refused when the issuer is deactivated', async () => {
		const { did } = await withoutAssertion();
		const credential = await engines.veramo.issue(payload(did, did));
		ledger.deactivated.add(did);
		expect(reasonOf(await engines.credo.verify(credential))).toMatch(refusal);
	});

	it('is refused when the document has an assertion key, and another key signed', async () => {
		const { did } = await engines.veramoDid([ED25519, ED25519], (document) => {
			document.assertionMethod = [document.assertionMethod[1]];
		});
		const credential = await engines.veramo.issue(payload(did, did));
		expect(await engines.veramo.verify(credential)).toMatchObject({ verified: true });
		expect(reasonOf(await engines.credo.verify(credential))).toContain('Invalid JWS signature');
	});
});

describe('where the engines disagree on JWTs today', () => {
	it('a DID document without assertionMethod cannot issue once it is imported into an account on Credo', async () => {
		const did = await engines.veramoDid([{ type: 'Ed25519VerificationKey2018' }], (document) => {
			delete document.assertionMethod;
		});
		await engines.importIntoCredo(did);
		await expect(engines.credo.issue(payload(did.did, did.did))).rejects.toThrow(/has no assertion key/);
	});

	it('a holder who is not the credential subject: Veramo accepts the presentation, Credo refuses it', async () => {
		const holder = await engines.credoDid([ED25519]);
		const subject = await engines.credoDid([ED25519]);
		const credential = await engines.credo.issue(payload(holder.did, subject.did));
		const presentation = await engines.credo.present(
			{ holder: holder.did, verifiableCredential: [credential] },
			bound
		);
		expect(await engines.veramo.verifyPresentation(presentation, bound)).toMatchObject({ verified: true });
		const inCredo = await engines.credo.verifyPresentation(presentation, bound);
		expect(inCredo.verified).toBe(false);
		expect(inCredo.error.message).toContain('does not authenticate credential subject');
	});
});
