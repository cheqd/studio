import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createHash, randomUUID } from 'node:crypto';
import {
	alice,
	type Did,
	type Engines,
	type Json,
	jwtOf,
	type KeySpec,
	ledger,
	payload,
	refusedFetches,
	startEngines,
	tamperJwt,
} from './harness.js';

/**
 * Both engines answer the same request, and the answers are compared field by field. An integration written against the
 * Veramo engine reads these answers and must not notice that Credo gave them.
 */

const { Veramo } = await import('../../../../src/services/identity/providers/studio/agent.js');
const { walkAccreditationChain } = await import('../../../../src/services/identity/engine/accreditation-chain.js');

let engines: Engines;
beforeAll(async () => {
	engines = await startEngines();
}, 60_000);
afterAll(async () => {
	await engines?.stop();
	expect(refusedFetches).toEqual([]);
});

const ED25519: KeySpec = { type: 'Ed25519VerificationKey2020' };
const P256: KeySpec = { type: 'JsonWebKey2020', curve: 'Secp256r1' };
const KEYS: [string, KeySpec, string][] = [
	['Ed25519VerificationKey2018', { type: 'Ed25519VerificationKey2018' }, 'publicKeyBase58'],
	['Ed25519VerificationKey2020', ED25519, 'publicKeyMultibase'],
	['Ed25519 JsonWebKey2020', { type: 'JsonWebKey2020' }, 'publicKeyJwk'],
	['P-256 JsonWebKey2020', P256, 'publicKeyJwk'],
];
const bound = { domain: 'did:cheqd:testnet:00000000-0000-4000-8000-000000000001', challenge: 'challenge-1' };
const claimsOf = (signed: Json): Json => JSON.parse(Buffer.from(jwtOf(signed).split('.')[1], 'base64url').toString());

/** A DID both engines can sign with. */
async function sharedDid(keys: KeySpec[]): Promise<Did> {
	const did = await engines.credoDid(keys);
	await engines.shareWithVeramo(did);
	return did;
}

describe('a DID that is created and updated', () => {
	const service = (did: string) => [
		{
			id: `${did}#service-1`,
			type: 'LinkedDomains',
			serviceEndpoint: ['https://example.com'],
			recipientKeys: [`${did}#key-1`],
			routingKeys: [],
			accept: ['didcomm/v2'],
			priority: 1,
		},
	];
	function documentOf(did: string, publicKeyHex: string, services: Json[] = []): Json {
		const id = `${did}#key-1`;
		const x = Buffer.from(publicKeyHex, 'hex').toString('base64url');
		return {
			'@context': ['https://www.w3.org/ns/did/v1'],
			id: did,
			controller: [did],
			verificationMethod: [
				{ id, type: 'JsonWebKey2020', controller: did, publicKeyJwk: { kty: 'OKP', crv: 'Ed25519', x } },
			],
			authentication: [id],
			assertionMethod: [id],
			service: services,
		};
	}
	/** The answers to creating a DID and then updating it, and the provider in the row that is kept. */
	async function answers(engine: 'Veramo' | 'Credo') {
		const did = `did:cheqd:testnet:${randomUUID()}`;
		let created: Json;
		let updated: Json;
		let stored: Json;
		if (engine === 'Veramo') {
			const { publicKeyHex } = await Veramo.instance.createKey(engines.agent, 'Ed25519' as never);
			created = await Veramo.instance.createDid(engines.agent, 'testnet', documentOf(did, publicKeyHex));
			const next = documentOf(did, publicKeyHex, service(did));
			updated = await Veramo.instance.updateDid(engines.agent, next, []);
			stored = await Veramo.instance.getDid(engines.agent, did);
		} else {
			const { publicKeyHex } = await engines.engine.createKey('Ed25519', alice);
			created = await engines.engine.createDid('testnet', documentOf(did, publicKeyHex), alice);
			updated = await engines.engine.updateDid(documentOf(did, publicKeyHex, service(did)), alice);
			stored = await engines.engine.getDid(did, alice);
		}
		const services = JSON.parse(JSON.stringify(updated.services).split(did).join('DID'));
		return { created: created.provider, updated: updated.provider, stored: stored.provider, services };
	}

	it('has the same provider in both answers and in the stored row, and the services that were sent', async () => {
		const veramo = await answers('Veramo');
		expect(veramo).toEqual({
			created: 'did:cheqd:testnet',
			updated: 'cheqd',
			stored: 'did:cheqd:testnet', // `/did/list?network=` selects on it
			services: service('DID'),
		});
		expect(await answers('Credo')).toEqual(veramo);
	});

	it('can be imported with either provider name, and no other', async () => {
		const { did } = await engines.credoDid([ED25519]);
		for (const provider of ['cheqd', 'did:cheqd:testnet', undefined]) {
			expect(await engines.engine.importDid(did, [], undefined, alice, provider)).toMatchObject({
				provider: 'did:cheqd:testnet',
			});
		}
		await expect(engines.engine.importDid(did, [], undefined, alice, 'did:cheqd:mainnet')).rejects.toThrow(
			/does not match/
		);
	});
});

describe('type of a new credential', () => {
	it.each([
		['as Studio sends them', ['Person', 'VerifiableCredential']],
		['several', ['Person', 'Employee', 'VerifiableCredential']],
		['already first', ['VerifiableCredential', 'Person']],
		['without the base type', ['Person']],
		['repeated', ['Person', 'Person', 'VerifiableCredential']],
		['one, as a string', 'Person'],
	])('%s: the same order in the answer and in what is signed, and each engine verifies it', async (_label, type) => {
		const { did } = await sharedDid([ED25519]);
		const content = { ...payload(did, did), type };
		const requested = structuredClone(type);

		const [veramo, credo] = [await engines.veramo.issue(content), await engines.credo.issue(content)];
		expect(veramo.type[0]).toBe('VerifiableCredential');
		expect(credo.type).toEqual(veramo.type);
		expect(claimsOf(credo)).toEqual(claimsOf(veramo));
		expect(content.type).toEqual(requested); // the request is not edited
		for (const engine of [engines.veramo, engines.credo]) {
			expect(await engine.verify(credo)).toMatchObject({ verified: true });
		}
	});

	it('JSON-LD: the same order, and each engine verifies it', async () => {
		const { did } = await sharedDid([ED25519]);
		const veramo = await engines.veramo.issue(payload(did, did), 'jsonld');
		const credo = await engines.credo.issue(payload(did, did), 'jsonld');
		expect(veramo.type).toEqual(['VerifiableCredential', 'Person']);
		expect({ ...credo, proof: null }).toEqual({ ...veramo, proof: null });
		for (const engine of [engines.veramo, engines.credo]) {
			expect(await engine.verify(credo)).toMatchObject({ verified: true });
		}
	});

	it('a credential signed with the types in another order still verifies, and is returned as it was signed', async () => {
		const { did, keys } = await sharedDid([ED25519]);
		const claims = claimsOf(await engines.credo.issue(payload(did, did)));
		claims.vc.type = ['Person', 'VerifiableCredential'];
		const part = (value: Json) => Buffer.from(JSON.stringify(value)).toString('base64url');
		const input = `${part({ alg: 'EdDSA', typ: 'JWT', kid: `${did}#key-1` })}.${part(claims)}`;
		const signature = await engines.agent.keyManagerSign({ keyRef: keys[0], data: input, algorithm: 'EdDSA' });
		const earlier = `${input}.${signature}`;

		expect(await engines.credo.verify(earlier)).toMatchObject({ verified: true });
		const hash = await engines.engine.saveCredential({ proof: { type: 'JwtProof2020', jwt: earlier } }, alice);
		expect(hash).toBe(createHash('sha256').update(earlier).digest('hex'));
		expect(await engines.engine.retrieveCredential(hash, alice)).toMatchObject({
			type: ['Person', 'VerifiableCredential'],
			proof: { jwt: earlier },
		});
	});
});

describe('signer', () => {
	describe.each(KEYS)('%s', (_label, key, publicKeyField) => {
		it.each(['Veramo', 'Credo'] as const)(
			'is the same for a JWT credential and presentation %s made',
			async (by) => {
				const { did } = await sharedDid([key]);
				const maker = by === 'Veramo' ? engines.veramo : engines.credo;
				const credential = await maker.issue(payload(did, did));
				const presentation = await maker.present({ holder: did, verifiableCredential: [credential] }, bound);

				const veramo = await engines.veramo.verify(credential);
				expect(Object.keys(veramo.signer).sort()).toEqual(['controller', 'id', publicKeyField, 'type'].sort());
				expect(veramo.signer).toMatchObject({ id: `${did}#key-1`, controller: did, type: key.type });
				expect(await engines.credo.verify(credential)).toEqual(veramo);
				expect(await engines.credo.verify(jwtOf(credential))).toEqual(veramo);

				const { policies: _veramo, ...expected } = await engines.veramo.verifyPresentation(presentation, bound);
				const { policies: _credo, ...answer } = await engines.credo.verifyPresentation(presentation, bound);
				expect(expected).toMatchObject({ verified: true, issuer: did, signer: veramo.signer });
				expect(answer).toEqual({ ...expected, holder: did });
			}
		);
	});

	it('is the key that signed, when the JWT names none and the DID has several', async () => {
		const { did } = await engines.veramoDid([ED25519, ED25519, P256]);
		const credential = await engines.veramo.issue(payload(did, did));
		// The document now lists the key that signed last
		const document = await ledger.document(did);
		for (const list of ['verificationMethod', 'authentication', 'assertionMethod']) document[list].reverse();
		await ledger.putDocument(document);

		const veramo = await engines.veramo.verify(credential);
		expect(veramo.signer.id).toBe(`${did}#key-1`);
		expect((await engines.credo.verify(credential)).signer).toEqual(veramo.signer);
	});

	it('is the authentication key, when that stands in for a missing assertionMethod', async () => {
		const { did } = await engines.veramoDid([ED25519], (document) => {
			delete document.assertionMethod;
		});
		const credential = await engines.veramo.issue(payload(did, did));
		const { signer } = await engines.veramo.verify(credential);
		expect(signer.id).toBe(`${did}#key-1`);
		expect((await engines.credo.verify(credential)).signer).toEqual(signer);
	});

	it('of a presentation is the holder, not the issuer of a credential in it', async () => {
		const issuer = await engines.veramoDid([ED25519, ED25519]);
		const holder = await sharedDid([ED25519]);
		const credential = await engines.veramo.issue(payload(issuer.did, holder.did));
		const presentation = await engines.credo.present(
			{ holder: holder.did, verifiableCredential: [credential] },
			bound
		);
		const { signer } = await engines.veramo.verifyPresentation(presentation, bound);
		expect(signer.controller).toBe(holder.did);
		expect((await engines.credo.verifyPresentation(presentation, bound)).signer).toEqual(signer);
	});

	it('is left out by both when the credential or presentation is refused', async () => {
		const { did } = await sharedDid([ED25519]);
		const credential = await engines.credo.issue(payload(did, did));
		const changed = tamperJwt(jwtOf(credential), (body) => {
			body.vc.credentialSubject.name = 'Mallory';
		});
		const expired = await engines.credo.issue({
			...payload(did, did),
			expirationDate: '2026-01-03T00:00:00.000Z',
		});
		const presentation = await engines.credo.present({ holder: did, verifiableCredential: [credential] }, bound);
		const other = { ...bound, challenge: 'challenge-2' };
		for (const engine of [engines.veramo, engines.credo]) {
			for (const refused of [
				await engine.verify(changed),
				await engine.verify(expired),
				await engine.verifyPresentation(presentation, other),
			]) {
				expect(refused.verified).toBe(false);
				expect(refused).not.toHaveProperty('signer');
			}
		}
	});

	it('is the same for an accreditation', async () => {
		const { did } = await sharedDid([ED25519]);
		const accreditedFor = [{ schemaId: 'https://example.com/schema', types: ['VerifiableCredential'] }];
		const accreditation = await engines.credo.issue({
			...payload(did, did),
			type: ['VerifiableAuthorizationForTrustChain', 'VerifiableCredential'],
			credentialSubject: { id: did, accreditedFor },
		});
		const verify = (engine: Engines['veramo'] | Engines['credo']) =>
			walkAccreditationChain(
				{
					resolve: async () => structuredClone(accreditation),
					isIssuerDeactivated: async () => false,
					verifyCredential: (credential) => engine.verify(credential),
				},
				{ didUrl: `${did}/resources/1`, subjectDid: did, accreditedFor, verifyStatus: false } as never
			);
		const veramo = await verify(engines.veramo);
		expect(veramo).toMatchObject({ success: true, data: { signer: { id: `${did}#key-1` } } });
		expect(await verify(engines.credo)).toEqual(veramo);
	});
});

describe('a new presentation', () => {
	it.each([
		['a domain and a challenge', bound],
		['a domain', { domain: bound.domain }],
		['neither', {}],
	])('made with %s has the same fields', async (_label, options) => {
		const { did } = await sharedDid([ED25519]);
		const content = { holder: did, verifiableCredential: [await engines.credo.issue(payload(did, did))] };
		const fields = ({ proof: _proof, issuanceDate: _date, ...rest }: Json) => rest;
		const veramo = await engines.veramo.present(content, options);
		expect(fields(await engines.credo.present(content, options))).toEqual(fields(veramo));
	});
});

describe('the status of a presentation', () => {
	it('has `revoked` beside `verified` in both answers, with the same signer', async () => {
		const { did } = await engines.credoDid([ED25519]);
		const list = { name: 'answers' } as never;
		await engines.engine.createUnencryptedStatusList2021(did, list, { statusPurpose: 'revocation' }, alice);
		const credential = await engines.credo.issue(payload(did, did), 'jwt', {
			statusListType: 'StatusList2021',
			statusPurpose: 'revocation',
			statusListName: 'answers',
			statusListIndex: 7,
		});
		const presentation = await engines.credo.present({ holder: did, verifiableCredential: [credential] }, bound);
		const options = { ...bound, verifyStatus: true };
		const veramo = await engines.veramo.verifyPresentation(presentation, options);
		expect(veramo).toMatchObject({ verified: true, revoked: false, signer: { id: `${did}#key-1` } });
		const { verified, revoked, issuer, signer } = veramo;
		expect(await engines.credo.verifyPresentation(presentation, options)).toMatchObject({
			verified,
			revoked,
			issuer,
			signer,
		});
	});
});
