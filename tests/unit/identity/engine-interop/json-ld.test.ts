import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { LdDefaultContexts } from '@veramo/credential-ld';
import {
	type Did,
	type Engines,
	fixture,
	type KeySpec,
	payload,
	reasonOf,
	refusedFetches,
	replaceKey,
	SCHEMA_ORG,
	startEngines,
	V1,
	V2,
} from './harness.js';

/**
 * Gate T3 (interop vectors): JSON-LD credentials from did:cheqd DIDs, made by one engine and verified by the other, with
 * contexts served from bundled copies. Studio makes JWT presentations only, so there is no JSON-LD presentation here.
 */

let engines: Engines;
beforeAll(async () => {
	engines = await startEngines();
}, 60_000);
afterAll(async () => {
	await engines?.stop();
	expect(refusedFetches).toEqual([]);
});

const P256: KeySpec = { type: 'JsonWebKey2020', curve: 'Secp256r1' };
const SUITES: [string, KeySpec][] = [
	['Ed25519Signature2018', { type: 'Ed25519VerificationKey2018' }],
	['Ed25519Signature2020', { type: 'Ed25519VerificationKey2020' }],
	['JsonWebSignature2020', { type: 'JsonWebKey2020' }],
];

const bare = (did: string, contexts: string[]) => ({
	...payload(did, did, contexts),
	type: ['VerifiableCredential'],
	credentialSubject: { id: did },
});

describe.each<['Veramo' | 'Credo', string]>([
	['Veramo', 'Credo'],
	['Credo', 'Veramo'],
])('JSON-LD made by %s, verified by %s (did:cheqd)', (from) => {
	const maker = () => (from === 'Veramo' ? engines.veramo : engines.credo);
	const checker = () => (from === 'Veramo' ? engines.credo : engines.veramo);
	const makeDid = (key: KeySpec): Promise<Did> =>
		from === 'Veramo' ? engines.veramoDid([key]) : engines.credoDid([key]);

	describe.each(SUITES)('%s', (proofType, key) => {
		it('verifies with the v1 and schema.org contexts; a changed claim is refused', async () => {
			const { did } = await makeDid(key);
			const credential = await maker().issue(payload(did, did), 'jsonld');
			expect(credential.proof.type).toBe(proofType);
			expect(await checker().verify(credential)).toMatchObject({ verified: true });

			credential.credentialSubject.name = 'Mallory';
			expect((await checker().verify(credential)).verified).toBe(false);
		});

		it('verifies with the v1 context alone; a changed subject is refused', async () => {
			const { did } = await makeDid(key);
			const credential = await maker().issue(bare(did, [V1]), 'jsonld');
			expect(await checker().verify(credential)).toMatchObject({ verified: true });

			credential.credentialSubject.id = `${did}0`;
			expect((await checker().verify(credential)).verified).toBe(false);
		});

		it('is refused when the DID document holds another key', async () => {
			const did = await makeDid(key);
			const credential = await maker().issue(payload(did.did, did.did), 'jsonld');
			await replaceKey(did, await engines.veramoDid([key]));
			const refused = await checker().verify(credential);
			expect(refused.verified).toBe(false);
			expect(reasonOf(refused)).toMatch(/signature/i);
		});

		it.each([
			['v2 only', [V2]],
			['v1 then v2', [V1, V2]],
		])('cannot be issued with %s: v1 is always added, and the two redefine each other', async (_l, contexts) => {
			const { did } = await makeDid(key);
			await expect(maker().issue(bare(did, contexts), 'jsonld')).rejects.toThrow(
				// Veramo has no copy of the v2 context and does not fetch one; Credo has it and reports the clash
				from === 'Veramo' ? /jsonld\.InvalidUrl/ : /tried to redefine a protected term/
			);
		});
	});
});

describe('JSON-LD with a P-256 key', () => {
	it('Credo signs JsonWebSignature2020 and Veramo verifies it; a changed claim is refused', async () => {
		const { did } = await engines.credoDid([P256]);
		const credential = await engines.credo.issue(payload(did, did), 'jsonld');
		expect(credential.proof.type).toBe('JsonWebSignature2020');
		expect(await engines.veramo.verify(credential)).toMatchObject({ verified: true });
		credential.credentialSubject.name = 'Mallory';
		expect((await engines.veramo.verify(credential)).verified).toBe(false);
	});

	it('Veramo cannot sign it: its suites take Ed25519 keys only', async () => {
		const { did } = await engines.veramoDid([P256]);
		await expect(engines.veramo.issue(payload(did, did), 'jsonld')).rejects.toThrow(
			/No suitable signing key found/
		);
	});
});

describe('where the engines disagree on JSON-LD today', () => {
	/**
	 * Veramo reads `https://schema.org` from a copy in its package. Credo fetches it, and the published document has since
	 * dropped the types of dates and links. The fixture is an excerpt of the one published on 8 December 2026. A signature
	 * covers the types, so a credential with such an attribute verifies only in the engine that made it.
	 */
	it('the two copies of schema.org differ in the type of birthDate, and not in name', () => {
		const bundled = (LdDefaultContexts.get(SCHEMA_ORG) as { '@context': Record<string, unknown> })['@context'];
		const published = fixture('schema-org-live-excerpt.json')['@context'];
		expect(bundled.birthDate).toEqual({ '@id': 'schema:birthDate', '@type': 'Date' });
		expect(published.birthDate).toEqual({ '@id': 'schema:birthDate' });
		expect(bundled.name).toEqual(published.name);
	});

	it.each(['Veramo', 'Credo'] as const)(
		'a credential %s made with a schema.org date is refused by the other engine',
		async (from) => {
			const key: KeySpec = { type: 'Ed25519VerificationKey2020' };
			const [maker, checker] =
				from === 'Veramo' ? [engines.veramo, engines.credo] : [engines.credo, engines.veramo];
			const { did } = from === 'Veramo' ? await engines.veramoDid([key]) : await engines.credoDid([key]);
			const content = payload(did, did);
			content.credentialSubject.birthDate = '1990-01-01';

			const credential = await maker.issue(content, 'jsonld');
			expect(await maker.verify(credential)).toMatchObject({ verified: true });
			const refused = await checker.verify(credential);
			expect(refused.verified).toBe(false);
			expect(reasonOf(refused)).toContain('Invalid signature');

			// A JWT does not depend on the contexts
			expect(await checker.verify(await maker.issue(content))).toMatchObject({ verified: true });
		}
	);
});
