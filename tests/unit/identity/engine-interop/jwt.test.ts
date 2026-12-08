import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import {
	type Did,
	type Engines,
	fixture,
	type Json,
	jwtHeader,
	jwtOf,
	type KeySpec,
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

describe('where the engines disagree on JWTs today', () => {
	it('a DID document without assertionMethod: its credentials verify in Veramo and are refused by Credo', async () => {
		// Studio wrote such documents before it filled in assertionMethod. This one is on mainnet.
		const onMainnet = fixture('mainnet-did-without-assertion-method.json');
		expect(onMainnet.authentication).toHaveLength(1);
		expect(onMainnet.assertionMethod).toBeUndefined();

		const did = await engines.veramoDid([{ type: 'Ed25519VerificationKey2018' }], (document) => {
			delete document.assertionMethod;
		});
		const credential = await engines.veramo.issue(payload(did.did, did.did));
		expect(await engines.veramo.verify(credential)).toMatchObject({ verified: true });
		const inCredo = await engines.credo.verify(credential);
		expect(inCredo.verified).toBe(false);
		expect(inCredo.error.message).toMatch(/^No verification methods found for signer/);

		// Nor can such a DID issue once it is imported into an account on Credo
		await engines.importIntoCredo(did);
		await expect(engines.credo.issue(payload(did.did, did.did))).rejects.toThrow(/has no assertion key/);
	});

	it('a DID with two Ed25519 keys: Veramo names no key in the JWT, and Credo refuses to choose one', async () => {
		const { did } = await engines.veramoDid([ED25519, ED25519]);
		const credential = await engines.veramo.issue(payload(did, did));
		expect(jwtHeader(credential).kid).toBeUndefined();
		expect(await engines.veramo.verify(credential)).toMatchObject({ verified: true });
		const inCredo = await engines.credo.verify(credential);
		expect(inCredo.verified).toBe(false);
		expect(inCredo.error.message).toMatch(/^Multiple verification methods found for signer/);

		// Credo names its key, so the other direction works
		const onCredo = await engines.credoDid([ED25519, ED25519]);
		const named = await engines.credo.issue(payload(onCredo.did, onCredo.did));
		expect(jwtHeader(named).kid).toBe(`${onCredo.did}#key-1`);
		expect(await engines.veramo.verify(named)).toMatchObject({ verified: true });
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
