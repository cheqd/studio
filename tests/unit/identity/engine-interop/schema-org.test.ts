import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { LdDefaultContexts } from '@veramo/credential-ld';
import {
	alice,
	type Engines,
	type Json,
	type KeySpec,
	ledger,
	payload,
	reasonOf,
	refusedFetches,
	SCHEMA_ORG,
	schemaOrgSite,
	startEngines,
	V1,
} from './harness.js';
import { savedSchemaOrg, veramoSchemaOrg } from '../../../../src/helpers/schema-org/copies.js';

/**
 * JSON-LD signed with one version of schema.org and verified by both engines, which try the saved copy, Veramo's and the
 * published one. `later` stands for a version that schema.org has yet to publish.
 */

const { mapEngineError } = await import('../../../../src/helpers/engine-errors.js');
const { Veramo } = await import('../../../../src/services/identity/providers/studio/agent.js');

type Version = 'saved' | 'veramo' | 'later';
const later = structuredClone(savedSchemaOrg) as Json;
later['@context'].birthDate['@type'] = 'DateTime';
later['@context'].url['@type'] = 'URL';
const VERSIONS: Record<Version, object> = { saved: savedSchemaOrg, veramo: veramoSchemaOrg, later };

jest.setTimeout(120_000); // a context of 3,000 terms, many times over

let engines: Engines;
/** Engines whose Veramo signs with each version. The ledger is the same for all. */
const signers = {} as Record<Version, Engines>;

beforeAll(async () => {
	for (const version of ['saved', 'later', 'veramo'] as const) {
		LdDefaultContexts.set(SCHEMA_ORG, VERSIONS[version] as never);
		signers[version] = await startEngines();
	}
	engines = signers.veramo;
}, 120_000);
afterAll(async () => {
	for (const started of Object.values(signers)) await started.stop();
	expect(refusedFetches).toEqual([]);
});
beforeEach(() => {
	schemaOrgSite.publishes = savedSchemaOrg;
});

const SUITES: [string, KeySpec][] = [
	['Ed25519Signature2018', { type: 'Ed25519VerificationKey2018' }],
	['Ed25519Signature2020', { type: 'Ed25519VerificationKey2020' }],
	['JsonWebSignature2020', { type: 'JsonWebKey2020' }],
];
const KEY = SUITES[1][1];
const CLAIMS = {
	'terms that differ': { birthDate: '1990-01-01', url: 'https://example.com/ada' },
	'terms that do not': { jobTitle: 'Engineer', email: 'ada@example.com' },
};
type Engine = 'veramo' | 'credo';
const CHECKERS: Engine[] = ['veramo', 'credo'];

/** A credential signed with a version. Credo signs with what the site publishes, and Veramo with its own copy. */
async function issue(maker: Engine, version: Version, claims: Json, key = KEY, change: Json = {}): Promise<Json> {
	const before = schemaOrgSite.publishes;
	schemaOrgSite.publishes = VERSIONS[version];
	const signer = signers[version];
	const { did } = maker === 'veramo' ? await signer.veramoDid([key]) : await signer.credoDid([key]);
	const content = { ...payload(did, did), ...change };
	Object.assign(content.credentialSubject, claims);
	const credential = await signer[maker].issue(content, 'jsonld');
	schemaOrgSite.publishes = before;
	return credential;
}

/** Copies of the credential with a claim changed, removed and added. */
function changes(credential: Json, claims: Json): Json[] {
	const edit = (change: (subject: Json) => void) => {
		const copy = structuredClone(credential);
		change(copy.credentialSubject);
		return copy;
	};
	return [
		...Object.keys(claims).flatMap((term) => [
			edit((subject) => {
				subject[term] = `${subject[term]}0`;
			}),
			edit((subject) => {
				delete subject[term];
			}),
		]),
		edit((subject) => {
			subject.award = 'Nobel Prize';
		}),
	];
}

it('issuing on Credo with the site down answers that the context could not be loaded', async () => {
	const { did } = await engines.credoDid([KEY]);
	schemaOrgSite.publishes = null;
	const failure = await engines.credo.issue(payload(did, did), 'jsonld').catch((error: unknown) => error);
	expect(mapEngineError(failure)).toMatchObject({ status: 400, code: 'context_unavailable' });
});

describe.each(CHECKERS)('verified by %s', (checker) => {
	const verify = (credential: Json) => engines[checker].verify(credential);

	describe.each(CHECKERS)('made by %s', (maker) => {
		describe.each(['saved', 'veramo', 'later'] as Version[])('with the version "%s"', (version) => {
			it.each(Object.entries(CLAIMS))('%s: verifies, and a changed claim is refused', async (label, claims) => {
				const credential = await issue(maker, version, claims);
				const needsSite = version === 'later' && label === 'terms that differ';

				for (const publishes of [savedSchemaOrg, later, null]) {
					schemaOrgSite.publishes = publishes;
					const given = structuredClone(credential);
					const result = await verify(credential);
					expect(result.verified).toBe(!needsSite || publishes === later);
					expect(credential).toEqual(given);
					for (const changed of changes(credential, claims)) {
						expect((await verify(changed)).verified).toBe(false);
					}
				}
			});
		});
	});

	it.each(SUITES)('%s: verifies with each version, and a changed claim is refused', async (_suite, key) => {
		schemaOrgSite.publishes = later;
		const claims = CLAIMS['terms that differ'];
		for (const version of ['saved', 'veramo', 'later'] as const) {
			const credential = await issue('veramo', version, claims, key);
			expect(await verify(credential)).toMatchObject({ verified: true });
			for (const changed of changes(credential, claims)) expect((await verify(changed)).verified).toBe(false);
		}
	});

	// Veramo's own copy keeps giving the answers it gave before, so only the suite that checks this itself is asked
	const strict = checker === 'credo' ? SUITES : [SUITES[1]];
	it.each(strict)('%s: refuses a claim that is not part of what is signed', async (_suite, key) => {
		for (const version of ['saved', 'veramo'] as const) {
			const credential = await issue('credo', version, { jobTitle: 'Engineer' }, key);
			expect(await verify(credential)).toMatchObject({ verified: true });
			for (const term of ['url', 'sameAs', 'image']) {
				const changed = structuredClone(credential);
				changed.credentialSubject[term] = 'not a link';
				expect((await verify(changed)).verified).toBe(false);
			}
		}
	});

	it('answers the same whatever was verified before or is verified at the same time', async () => {
		schemaOrgSite.publishes = later;
		const claims = CLAIMS['terms that differ'];
		// A context written in the credential is one that the JSON-LD libraries keep between calls
		const change = { '@context': [V1, SCHEMA_ORG, { badge: 'https://example.com/badge' }] };
		const credentials: Json[] = [];
		for (const version of ['saved', 'veramo', 'later'] as const) {
			credentials.push(await issue('veramo', version, { ...claims, badge: 'gold' }, KEY, change));
		}
		const all = [...credentials, ...[...credentials].reverse(), ...credentials];
		for (const credential of all) expect((await verify(credential)).verified).toBe(true);
		const together = await Promise.all(
			all.flatMap((credential) => [verify(credential), verify(changes(credential, claims)[0])])
		);
		expect(together.map(({ verified }) => verified)).toEqual(all.flatMap(() => [true, false]));
	});

	it('says so when the site is down and the fixed copies do not fit', async () => {
		const credential = await issue('veramo', 'later', CLAIMS['terms that differ']);
		schemaOrgSite.publishes = null;
		expect(reasonOf(await verify(credential))).toContain('The context that schema.org publishes could not be read');
	});

	it('gives a copy to the address of schema.org only', async () => {
		const elsewhere = 'https://schema.org.example.com';
		const credential = await issue('veramo', 'veramo', CLAIMS['terms that differ']);
		credential['@context'] = credential['@context'].map((url: string) => (url === SCHEMA_ORG ? elsewhere : url));
		expect((await verify(credential)).verified).toBe(false);
		if (checker === 'credo') expect(refusedFetches.splice(0)).toContain(elsewhere);
	});

	describe('the reads it causes', () => {
		const claims = CLAIMS['terms that differ'];
		const count = async (credential: Json) => {
			const documents = jest.spyOn(ledger, 'document');
			schemaOrgSite.reads = 0;
			const { verified } = await verify(credential);
			const dids = documents.mock.calls.length;
			documents.mockRestore();
			return { verified, site: schemaOrgSite.reads, dids };
		};

		it('reads the site only when neither fixed copy fits, and a DID no more often for it', async () => {
			schemaOrgSite.publishes = later;
			const first = await count(await issue('veramo', 'saved', claims));
			expect(first).toMatchObject({ verified: true, site: 0 });
			const { dids } = first;
			expect(await count(await issue('veramo', 'veramo', claims))).toEqual({ verified: true, site: 0, dids });
			expect(await count(await issue('veramo', 'later', claims))).toEqual({ verified: true, site: 1, dids });
			const [changed] = changes(await issue('veramo', 'saved', claims), claims);
			const refused = await count(changed);
			expect(refused).toMatchObject({ verified: false, site: 1 });
			expect(refused.dids).toBeLessThanOrEqual(dids);
		});

		it('tries no other copy for an expired or malformed credential, or one without schema.org', async () => {
			const expired = await issue('veramo', 'veramo', claims, KEY, {
				expirationDate: '2026-01-03T00:00:00.000Z',
			});
			expect(await count(expired)).toMatchObject({ verified: false, site: 0 });
			const malformed = await issue('veramo', 'veramo', claims);
			malformed.proof.type = 'UnknownSignature';
			expect(await count(malformed)).toMatchObject({ verified: false, site: 0 });
			const without = await issue('veramo', 'veramo', {}, KEY, {
				'@context': [V1],
				type: ['VerifiableCredential'],
				credentialSubject: { id: 'did:example:ada' },
			});
			expect(await count(without)).toMatchObject({ verified: true, site: 0 });
			without.credentialSubject.id = 'did:example:mallory';
			expect(await count(without)).toMatchObject({ verified: false, site: 0 });
		});
	});

	describe('a JSON-LD presentation', () => {
		const bound = { challenge: 'challenge-1', domain: 'verifier.example' };
		const present = async (version: Version, credentialVersion: Version = version) => {
			const signer = signers[version];
			const { did } = await signer.veramoDid([KEY]);
			const credentials: Json[] = [];
			for (const maker of CHECKERS) {
				credentials.push(
					await issue(maker, credentialVersion, {}, KEY, {
						credentialSubject: { id: did, ...CLAIMS['terms that differ'] },
					})
				);
			}
			return signer.agent.createVerifiablePresentation({
				presentation: { holder: did, verifiableCredential: credentials, '@context': [V1], type: [] },
				proofFormat: 'lds',
				...bound,
			} as never) as Promise<Json>;
		};
		/** Below Studio's presentation wrapper, which adds empty fields that JSON-LD refuses. */
		const check = async (presentation: Json, options: Json = bound): Promise<Json> =>
			checker === 'veramo'
				? Veramo.instance.verifyPresentation(engines.agent, structuredClone(presentation), options)
				: engines.engine.verifyPresentation(structuredClone(presentation), options, alice);

		it.each(['saved', 'veramo', 'later'] as Version[])(
			'signed with "%s": verifies; changes are refused',
			async (v) => {
				schemaOrgSite.publishes = later;
				const presentation = await present(v);
				expect(await check(presentation)).toMatchObject({ verified: true });
				expect((await check(presentation, { ...bound, challenge: 'challenge-2' })).verified).toBe(false);
				for (const index of [0, 1]) {
					const changed = structuredClone(presentation);
					changed.verifiableCredential[index].credentialSubject.birthDate = '2000-01-01';
					expect((await check(changed)).verified).toBe(false);
				}
			}
		);

		it('is refused when its parts need different versions', async () => {
			expect((await check(await present('saved', 'veramo'))).verified).toBe(false);
		});
	});
});
