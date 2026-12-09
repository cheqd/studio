import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { type Did, type Engines, type Json, payload, SCHEMA_ORG, startEngines, V1 } from './harness.js';
import { READ_FIELDS } from '../../../../src/helpers/schema-org/read-fields.js';

/**
 * A JSON-LD credential or presentation is refused when it gives the issuer, holder, dates or status other than under the
 * key Studio reads them from: under the field's IRI, or under a term of an inline context. Genuine ones verify.
 */

const CREDENTIALS = 'https://www.w3.org/2018/credentials#';
const STATUS_LIST = 'https://w3id.org/vc/status-list/2021/v1';
const KEY = { type: 'Ed25519VerificationKey2020' } as const;
const OTHER = 'did:cheqd:testnet:00000000-0000-4000-8000-000000000003';
const dateTime = (value: string) => ({ '@value': value, '@type': 'http://www.w3.org/2001/XMLSchema#dateTime' });

let engines: Engines;
const dids = {} as Record<'Veramo' | 'Credo', Did>;
beforeAll(async () => {
	engines = await startEngines();
	dids.Veramo = await engines.veramoDid([KEY]);
	dids.Credo = await engines.credoDid([KEY]);
}, 60_000);
afterAll(async () => {
	await engines?.stop();
});

type Engine = 'Veramo' | 'Credo';
const ENGINES: Engine[] = ['Veramo', 'Credo'];
const on = (engine: Engine) => (engine === 'Veramo' ? engines.veramo : engines.credo);

/** What each field is given, in expanded form and as the value of a term. */
const VALUES: Record<string, { expanded: Json; term: Json }> = {
	issuer: { expanded: { '@id': OTHER }, term: { '@type': '@id' } },
	holder: { expanded: { '@id': OTHER }, term: { '@type': '@id' } },
	issuanceDate: { expanded: dateTime('2020-01-01T00:00:00Z'), term: {} },
	expirationDate: { expanded: dateTime('2021-01-01T00:00:00Z'), term: {} },
	validFrom: { expanded: dateTime('2020-01-01T00:00:00Z'), term: {} },
	validUntil: { expanded: dateTime('2021-01-01T00:00:00Z'), term: {} },
	credentialStatus: {
		expanded: { '@id': 'https://example.com/list#7', '@type': `${STATUS_LIST}#StatusList2021Entry` },
		term: {},
	},
};

/** The field under its IRI, or under `field2` defined by an inline context. */
function hidden(document: Json, field: string, form: 'IRI' | 'alias'): Json {
	const { expanded, term } = VALUES[field];
	if (form === 'IRI') return { ...document, [`${CREDENTIALS}${field}`]: expanded };
	const value = expanded['@value'] ?? expanded['@id'] ?? expanded;
	const definition = {
		'@id': `${CREDENTIALS}${field}`,
		...term,
		...(expanded['@value'] ? { '@type': expanded['@type'] } : {}),
	};
	return {
		...document,
		'@context': [...document['@context'], { [`${field}2`]: definition }],
		[`${field}2`]: value,
	};
}

const credentialFields = READ_FIELDS.filter((field) => field !== 'holder');
const CASES = credentialFields.flatMap((field) => (['IRI', 'alias'] as const).map((form) => [field, form] as const));

describe.each(ENGINES)('a JSON-LD credential signed by %s', (signer) => {
	it.each(CASES)('is refused with %s given by its %s, by both engines and in a presentation', async (field, form) => {
		const content = hidden(payload(dids[signer].did, dids[signer].did), field, form);
		const signed = await on(signer).issue(content, 'jsonld');
		expect(signed.proof).toBeDefined();
		for (const engine of ENGINES) {
			const result = await on(engine).verify(signed, { verifyStatus: true });
			expect(result).toMatchObject({ verified: false, error: { errorCode: 'invalid_credential' } });
			expect(JSON.stringify(result.error)).toContain(`${CREDENTIALS}${field}`);
		}
		const holder = dids.Veramo.did;
		const presentation = await engines.veramo.present(
			{ holder, verifiableCredential: [signed] },
			{ challenge: 'c', domain: OTHER }
		);
		const refused = await engines.veramo.verifyPresentation(presentation, { challenge: 'c', domain: OTHER });
		expect(refused).toMatchObject({ verified: false });
		expect(JSON.stringify(refused.error)).toContain(`${CREDENTIALS}${field}`);
	});

	it('verifies as issued, with schema.org, an expiry and an inline context of other terms', async () => {
		const { did } = dids[signer];
		const plain = await on(signer).issue(payload(did, did), 'jsonld');
		const inline = await on(signer).issue(
			{
				...payload(did, did),
				'@context': [V1, SCHEMA_ORG, { nickname: 'https://example.com/nickname' }],
				credentialSubject: { id: did, name: 'Ada', nickname: 'A' },
				expirationDate: '2090-01-01T00:00:00Z',
			},
			'jsonld'
		);
		for (const credential of [plain, inline]) {
			for (const engine of ENGINES) {
				expect(await on(engine).verify(credential, { verifyStatus: true })).toMatchObject({ verified: true });
			}
		}
	});
});

describe('a JSON-LD presentation', () => {
	const sign = async (presentation: Json) =>
		engines.agent.createVerifiablePresentation({
			presentation,
			proofFormat: 'lds',
			challenge: 'c',
			domain: OTHER,
		});

	it.each((['IRI', 'alias'] as const).flatMap((form) => READ_FIELDS.map((field) => [field, form] as const)))(
		'is refused with %s given by its %s, in itself or in a credential',
		async (field, form) => {
			const holder = dids.Veramo.did;
			const credential = await engines.veramo.issue(payload(holder, holder), 'jsonld');
			const plain = {
				'@context': [V1],
				type: ['VerifiablePresentation'],
				holder,
				verifiableCredential: [credential],
			};
			const documents = [hidden(plain, field, form)];
			if (field !== 'holder') {
				const inside = await engines.veramo.issue(hidden(payload(holder, holder), field, form), 'jsonld');
				documents.push({ ...plain, verifiableCredential: [inside] });
			}
			for (const document of documents) {
				const presentation = await sign(document);
				const answers = [
					await engines.agent.verifyPresentation({ presentation, challenge: 'c', domain: OTHER }),
					await engines.engine.verifyPresentation(presentation, { challenge: 'c', domain: OTHER }, {
						customerId: 'alice',
					} as never),
				];
				for (const answer of answers) {
					expect(answer.verified).toBe(false);
					expect(JSON.stringify(answer.error)).toContain(`${CREDENTIALS}${field}`);
				}
			}
		}
	);

	it('verifies when it is genuine', async () => {
		const holder = dids.Veramo.did;
		const credential = await engines.veramo.issue(payload(holder, holder), 'jsonld');
		const presentation = await sign({
			'@context': [V1],
			type: ['VerifiablePresentation'],
			holder,
			verifiableCredential: [credential],
		});
		expect(await engines.agent.verifyPresentation({ presentation, challenge: 'c', domain: OTHER })).toMatchObject({
			verified: true,
		});
	});
});
