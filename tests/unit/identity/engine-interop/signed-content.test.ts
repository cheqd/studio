import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { normalizeCredential, normalizePresentation } from 'did-jwt-vc';
import { type Did, type Engines, type Json, jwtOf, payload, SCHEMA_ORG, startEngines, V1 } from './harness.js';
import { credentialFromJwt } from '../../../../src/helpers/credential-jwt.js';
import { credentialContentError, presentationContentError } from '../../../../src/helpers/signed-content.js';
import { jwtToCredential, jwtToPresentation } from '../../../../src/services/identity/engine/credo/jwt-vc.js';
import { CheqdW3CVerifiableCredential } from '../../../../src/services/w3c-credential.js';
import { CheqdW3CVerifiablePresentation } from '../../../../src/services/w3c-presentation.js';

/**
 * A credential or presentation sent as JSON with its JWT in `proof.jwt`, verified by both engines: every form Studio
 * hands out verifies, and JSON that says anything else than the JWT does not.
 */

const ENGINES = ['Veramo', 'Credo'] as const;
type Engine = (typeof ENGINES)[number];
const KINDS = ['plain', 'full'] as const;
type Kind = (typeof KINDS)[number];

const HOLDER = 'did:cheqd:testnet:00000000-0000-4000-8000-000000000002';
const OTHER = 'did:cheqd:testnet:00000000-0000-4000-8000-000000000003';
const json = (value: unknown): Json => JSON.parse(JSON.stringify(value));

/** Everything the issue endpoint can put in a credential. */
const full = (issuer: string, subject = HOLDER): Json => ({
	...payload(issuer, subject),
	issuer: { id: issuer, name: 'Example issuer' },
	id: 'urn:uuid:00000000-0000-4000-8000-000000000009',
	issuanceDate: '2026-01-02T03:04:05.678Z',
	expirationDate: '2036-01-02T03:04:05.678Z',
	credentialSubject: {
		id: subject,
		name: 'Ada',
		address: { town: 'London', lines: ['1 Main Street', { floor: 2 }] },
		accreditedFor: [{ schemaId: 'https://example.com/schema', types: ['Person'] }],
		none: null,
	},
	credentialSchema: { id: 'https://example.com/schema', type: 'JsonSchema' },
	credentialStatus: {
		id: `https://resolver.cheqd.net/1.0/identifiers/${issuer}?resourceName=list&resourceType=StatusList2021Revocation#7`,
		type: 'StatusList2021Entry',
		statusPurpose: 'revocation',
		statusListIndex: '7',
	},
	termsOfUse: {
		type: 'Policy',
		parentAccreditation: `${issuer}/resources/1`,
		rootAuthorization: `${issuer}/resources/2`,
	},
	evidence: [{ type: 'Document', number: 1 }],
	credentialName: 'A property with no place in the data model',
});

let engines: Engines;
const dids = {} as Record<Engine, Did>;
const issued = {} as Record<Engine, Record<Kind, Json>>;
const presented = {} as Record<Engine, Json>;
const on = (engine: Engine) => (engine === 'Veramo' ? engines.veramo : engines.credo);

beforeAll(async () => {
	engines = await startEngines();
	dids.Veramo = await engines.veramoDid([{ type: 'Ed25519VerificationKey2020' }]);
	dids.Credo = await engines.credoDid([{ type: 'Ed25519VerificationKey2020' }]);
	for (const engine of ENGINES) {
		const { did } = dids[engine];
		issued[engine] = {
			plain: await on(engine).issue(payload(did, HOLDER)),
			full: await on(engine).issue(full(did)),
		};
		// Credo verifies a presentation only if its holder is the subject
		const held = [await on(engine).issue(payload(did, did)), await on(engine).issue(full(did, did))];
		presented[engine] = json(
			await on(engine).present({ holder: did, verifiableCredential: held }, { challenge: 'c-1', domain: OTHER })
		);
	}
}, 60_000);
afterAll(async () => {
	await engines?.stop();
});

const reversed = (value: Json): Json =>
	Array.isArray(value)
		? value.map(reversed)
		: value && typeof value === 'object'
			? Object.fromEntries(
					Object.entries(value)
						.reverse()
						.map(([key, item]) => [key, reversed(item)])
				)
			: value;

/** The forms in which Studio has handed out a JWT credential. */
const RETURNED: [string, (credential: Json) => Json][] = [
	['as issued', (c) => c],
	['rebuilt by the issued-credentials API', (c) => credentialFromJwt(jwtOf(c))],
	['rebuilt by the Credo engine', (c) => jwtToCredential(jwtOf(c))],
	['rebuilt by Veramo', (c) => normalizeCredential(jwtOf(c))],
	['imported from JSON', (c) => new CheqdW3CVerifiableCredential(c)],
	['imported from a compact JWT', (c) => new CheqdW3CVerifiableCredential(jwtOf(c))],
];
/** The same claims, written another way. */
const REWRITTEN: [string, (credential: Json) => Json][] = [
	['keys in another order', reversed],
	['types in another order', (c) => ({ ...c, type: [...c.type].reverse() })],
	['the issuer as a DID', (c) => ({ ...c, issuer: c.issuer.id ?? c.issuer })],
	['dates without milliseconds', (c) => ({ ...c, issuanceDate: '2026-01-02T03:04:05Z' })],
	['dates as they were requested', (c) => ({ ...c, issuanceDate: '2026-01-02T03:04:05.678Z' })],
	['dates with an offset', (c) => ({ ...c, issuanceDate: '2026-01-02T04:04:05+01:00' })],
	['one subject in an array', (c) => ({ ...c, credentialSubject: [c.credentialSubject] })],
	['more proof fields', (c) => ({ ...c, proof: { ...c.proof, created: '2026-01-02T03:04:05Z' } })],
];

describe.each(ENGINES)('a JWT credential issued by %s', (issuer) => {
	describe.each(KINDS)('%s', (kind) => {
		it.each([...RETURNED, ...REWRITTEN])('is accepted: %s', async (_name, form) => {
			const credential = json(form(issued[issuer][kind]));
			expect(credentialContentError(credential)).toBeNull();
			expect(await engines.credo.verify(credential)).toMatchObject({ verified: true, issuer: dids[issuer].did });
		});
	});

	it('verifies on Veramo as issued', async () => {
		// Veramo's own comparison has no place for `issuer.name` and custom claims that Credo writes inside `vc`
		const kinds = issuer === 'Veramo' ? KINDS : (['plain'] as const);
		for (const kind of kinds) {
			expect(await engines.veramo.verify(json(issued[issuer][kind]))).toMatchObject({ verified: true });
		}
	});
});

const ALTERED: [string, (credential: Json) => void][] = [
	['a subject claim', (c) => (c.credentialSubject.name = 'Eve')],
	['a nested subject claim', (c) => (c.credentialSubject.address.town = 'Paris')],
	['a claim in an array', (c) => (c.credentialSubject.address.lines[1].floor = 3)],
	['the order of an array', (c) => c.credentialSubject.address.lines.reverse()],
	['the type of a value', (c) => (c.credentialSubject.address.lines[1].floor = '2')],
	['an added subject claim', (c) => (c.credentialSubject.role = 'admin')],
	['an added nested claim', (c) => (c.credentialSubject.address.country = 'UK')],
	['an added claim that is null', (c) => (c.credentialSubject.role = null)],
	['a removed subject claim', (c) => delete c.credentialSubject.name],
	['a removed nested claim', (c) => delete c.credentialSubject.address.town],
	['the subject id', (c) => (c.credentialSubject.id = OTHER)],
	['no subject id', (c) => delete c.credentialSubject.id],
	['a second subject', (c) => (c.credentialSubject = [c.credentialSubject, { id: OTHER }])],
	['the issuer', (c) => (c.issuer = { ...c.issuer, id: OTHER })],
	['the issuer as a DID', (c) => (c.issuer = OTHER)],
	['the issuer name', (c) => (c.issuer.name = 'Another issuer')],
	['an added issuer claim', (c) => (c.issuer.url = 'https://example.com')],
	['the issuance date', (c) => (c.issuanceDate = '2026-01-02T03:04:06.000Z')],
	['an issuance date that is no date', (c) => (c.issuanceDate = 'yesterday')],
	['the expiry', (c) => (c.expirationDate = '2046-01-02T03:04:05.000Z')],
	['the id', (c) => (c.id = 'urn:uuid:00000000-0000-4000-8000-000000000008')],
	['an added type', (c) => c.type.push('Admin')],
	['a removed type', (c) => (c.type = ['VerifiableCredential'])],
	['an added context', (c) => c['@context'].push('https://example.com/context')],
	['the order of the contexts', (c) => c['@context'].reverse()],
	['the status index', (c) => (c.credentialStatus.statusListIndex = '8')],
	['the status id', (c) => (c.credentialStatus.id = c.credentialStatus.id.replace('#7', '#8'))],
	['no status', (c) => delete c.credentialStatus],
	['an empty status', (c) => (c.credentialStatus = null)],
	['no terms of use', (c) => delete c.termsOfUse],
	['the terms of use', (c) => (c.termsOfUse.rootAuthorization = `${OTHER}/resources/2`)],
	['the schema', (c) => (c.credentialSchema.id = 'https://example.com/other')],
	['the evidence', (c) => (c.evidence[0].number = 2)],
	['a custom claim', (c) => (c.credentialName = 'Another name')],
	['an added top-level claim', (c) => (c.validUntil = '2046-01-02T03:04:05Z')],
	['an added claim named like an object method', (c) => (c.constructor = 'x')],
	['an added `vc`', (c) => (c.vc = { credentialSubject: { name: 'Eve' } })],
	['an added registered claim', (c) => (c.exp = 4102444800)],
	[
		'another proof type',
		(c) => {
			c.proof.type = 'Ed25519Signature2020';
			c.credentialSubject.name = 'Eve';
		},
	],
];

describe.each(ENGINES)('JSON that differs from the JWT of a credential issued by %s', (issuer) => {
	it.each(ALTERED)('%s', async (_name, edit) => {
		const credential = json(issued[issuer].full);
		edit(credential);
		const expected = { verified: false, error: { errorCode: 'invalid_credential' } };
		expect(await engines.credo.verify(credential)).toMatchObject(expected);
		expect(await engines.veramo.verify(credential)).toMatchObject(expected);
	});
});

/** The engines are given Studio's copy of a presentation's credentials, which has none of these fields. */
const DROPPED_BY_STUDIO = [
	'the issuer name',
	'an added issuer claim',
	'the expiry',
	'the id',
	'the schema',
	'the evidence',
	'a custom claim',
	'an added top-level claim',
	'an added claim named like an object method',
	'an added `vc`',
	'an added registered claim',
];

describe.each(ENGINES)('a JWT presentation made by %s', (holder) => {
	const bound = { challenge: 'c-1', domain: OTHER };
	const RETURNED_PRESENTATIONS: [string, (presentation: Json) => Json][] = [
		['as returned', (p) => p],
		['as a compact JWT', (p) => jwtOf(p)],
		['rebuilt by the Credo engine', (p) => jwtToPresentation(jwtOf(p))],
		['rebuilt by Veramo', (p) => normalizePresentation(jwtOf(p))],
		['read by Studio from the object', (p) => new CheqdW3CVerifiablePresentation(p)],
		['read by Studio from the JWT', (p) => new CheqdW3CVerifiablePresentation(jwtOf(p))],
		['credentials as compact JWTs', (p) => ({ ...p, verifiableCredential: p.verifiableCredential.map(jwtOf) })],
		['keys in another order', (p) => ({ ...reversed(p), verifiableCredential: p.verifiableCredential })],
	];
	it.each(RETURNED_PRESENTATIONS)('is accepted: %s', async (_name, form) => {
		const presentation = json(form(presented[holder]));
		expect(presentationContentError(presentation)).toBeNull();
		for (const engine of ENGINES) {
			expect(await on(engine).verifyPresentation(presentation, bound)).toMatchObject({ verified: true });
		}
	});

	const ALTERED_PRESENTATIONS: [string, (presentation: Json) => void][] = [
		['the holder', (p) => (p.holder = OTHER)],
		['the verifier', (p) => (p.verifier = [HOLDER])],
		['the type', (p) => (p.type = ['VerifiablePresentation', 'Other'])],
		['the issuance date', (p) => (p.issuanceDate = '2020-01-01T00:00:00.000Z')],
		['a removed credential', (p) => p.verifiableCredential.pop()],
		['no credentials', (p) => (p.verifiableCredential = [])],
		['a repeated credential', (p) => p.verifiableCredential.push(p.verifiableCredential[0])],
		['another credential in its place', (p) => (p.verifiableCredential[0] = p.verifiableCredential[1])],
		['credentials in another order', (p) => p.verifiableCredential.reverse()],
		...ALTERED.filter(([name]) => !DROPPED_BY_STUDIO.includes(name)).map(
			([name, edit]): [string, (presentation: Json) => void] => [
				`${name}, in a credential`,
				(p) => edit(p.verifiableCredential[1]),
			]
		),
	];
	it.each(ALTERED_PRESENTATIONS)('is refused with other JSON: %s', async (_name, edit) => {
		const presentation = json(presented[holder]);
		edit(presentation);
		const expected = { verified: false, error: { errorCode: 'invalid_presentation' } };
		for (const engine of ENGINES) {
			expect(await on(engine).verifyPresentation(presentation, bound)).toMatchObject(expected);
		}
	});

	it.each(ALTERED)('is refused by the route with a credential with other JSON: %s', (_name, edit) => {
		const presentation = json(presented[holder]);
		edit(presentation.verifiableCredential[1]);
		expect(presentationContentError(presentation)).toMatchObject({ errorCode: 'invalid_presentation' });
	});
});

describe('payloads written by others', () => {
	const compact = (claims: Json) =>
		[{ alg: 'EdDSA', typ: 'JWT' }, claims, 'signature']
			.map((part) => Buffer.from(typeof part === 'string' ? part : JSON.stringify(part)).toString('base64url'))
			.join('.');
	const vc = {
		'@context': [V1, SCHEMA_ORG],
		type: ['VerifiableCredential'],
		credentialSubject: { id: HOLDER, a: 1 },
	};
	const signed = { ...vc, issuer: OTHER, issuanceDate: '2026-01-02T03:04:05Z' };
	const proof = (claims: Json) => ({ type: 'JwtProof2020', jwt: compact(claims) });
	const error = (body: Json, claims: Json) => credentialContentError({ ...body, proof: proof(claims) });

	it('accepts claims that are only in `vc`, or both there and in the registered claims', () => {
		expect(error(signed, { iss: OTHER, vc: signed })).toBeNull();
		expect(error(signed, { iss: OTHER, sub: HOLDER, nbf: 1767323045, vc: signed })).toBeNull();
		expect(error(signed, { iss: OTHER, sub: '', iat: 1767323045, vc })).toBeNull();
		const subjects = { ...signed, credentialSubject: [{ id: HOLDER }, { id: OTHER }] };
		expect(error(subjects, { iss: OTHER, vc: subjects })).toBeNull();
		const single = { ...signed, '@context': V1, type: 'VerifiableCredential' };
		expect(error({ ...single, '@context': [V1], type: [single.type] }, { iss: OTHER, vc: single })).toBeNull();
	});

	it('keeps the subject id of a compact JWT that has it only in `vc`', () => {
		const read = new CheqdW3CVerifiableCredential(compact({ iss: OTHER, nbf: 1767323045, vc }));
		expect(read.credentialSubject.id).toBe(HOLDER);
		expect(credentialContentError(read)).toBeNull();
	});

	it('takes the issuer from the signer and the subject from `sub`, whatever else the payload says', () => {
		const signer = dids.Veramo.did;
		for (const claims of [
			{ iss: signer, vc: signed },
			{ iss: signer, issuer: OTHER, vc: signed },
			{ iss: signer, issuer: { id: OTHER }, vc: signed },
		]) {
			expect(error(signed, claims)?.message).toContain('(issuer)');
		}
		expect(error(signed, { iss: OTHER, sub: signer, vc: signed })?.message).toContain('(credentialSubject)');
	});

	it('refuses a JWT that cannot be read', () => {
		expect(credentialContentError({ ...signed, proof: { type: 'JwtProof2020', jwt: 'a.b.c' } })).not.toBeNull();
	});

	it('has nothing to compare in a compact JWT or a JSON-LD credential', () => {
		expect(credentialContentError(compact({ iss: OTHER, vc }))).toBeNull();
		expect(credentialContentError({ ...signed, proof: { type: 'Ed25519Signature2020' } })).toBeNull();
	});

	it('checks the credentials that a holder signed as objects', () => {
		const genuine = { ...signed, proof: proof({ iss: OTHER, vc: signed }) };
		const altered = { ...genuine, credentialSubject: { id: HOLDER, a: 2 } };
		const presentation = (credential: Json) => {
			const vp = { '@context': [V1], type: ['VerifiablePresentation'], verifiableCredential: [credential] };
			const jwt = compact({ iss: HOLDER, nbf: 1767323045, vp });
			return [jwt, { ...vp, holder: HOLDER, proof: { type: 'JwtProof2020', jwt } }];
		};
		for (const form of presentation(genuine)) expect(presentationContentError(form)).toBeNull();
		for (const form of presentation(altered)) expect(presentationContentError(form)).not.toBeNull();
	});

	it('compares a presented JSON-LD credential with the one in the JWT', () => {
		const credential = { ...signed, id: 'urn:x', proof: { type: 'Ed25519Signature2020', proofValue: 'z1' } };
		const jwt = compact({ iss: HOLDER, nbf: 1767323045, vp: { verifiableCredential: [credential] } });
		const check = (shown: Json) =>
			presentationContentError({ holder: HOLDER, verifiableCredential: [shown], proof: { jwt } });
		expect(check(credential)).toBeNull();
		expect(check(new CheqdW3CVerifiableCredential(credential as never))).toBeNull();
		expect(check({ ...credential, issuer: HOLDER })).not.toBeNull();
		expect(check({ ...credential, credentialSubject: { id: HOLDER, a: 2 } })).not.toBeNull();
		expect(check({ ...credential, proof: { ...credential.proof, proofValue: 'z2' } })).not.toBeNull();
	});
});
