import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { bases } from 'multiformats/basics';
import {
	alice,
	type Did,
	type Engines,
	type Json,
	jwtOf,
	type KeySpec,
	ledger,
	payload,
	replaceKey,
	startEngines,
	tamperJwt,
	V1,
} from './harness.js';
import { generateKeyMaterial } from '../../../../src/services/identity/engine/credo/key-material.js';
import { jwkToVeramoKey } from '../../../../src/services/identity/credo/keyConversion.js';

/** A presentation verifies only if each credential in it does: signature, issuer key and dates, whatever its format. */

const ED25519: KeySpec = { type: 'Ed25519VerificationKey2020' };
const P256: KeySpec = { type: 'JsonWebKey2020', curve: 'Secp256r1' };
const VERIFIER = 'did:cheqd:testnet:00000000-0000-4000-8000-000000000001';
const bound = { challenge: 'c-1', domain: VERIFIER };
const REFUSED = {
	verified: false,
	error: {
		message: expect.stringMatching(/^A credential in the presentation does not verify: ./),
		errorCode: 'invalid_credential',
	},
};

let engines: Engines;
let holder: Did;
let veramoIssuer: Did;
let credoIssuer: Did;
beforeAll(async () => {
	engines = await startEngines();
	holder = await engines.veramoDid([ED25519]);
	veramoIssuer = await engines.veramoDid([ED25519]);
	credoIssuer = await engines.credoDid([ED25519]);
}, 60_000);
afterAll(async () => {
	await engines?.stop();
});
afterEach(() => {
	jest.restoreAllMocks();
});

const present = (...credentials: Json[]) =>
	engines.veramo.present({ holder: holder.did, verifiableCredential: credentials }, bound);
const verify = async (credentials: Json[], options: Json = {}) =>
	engines.veramo.verifyPresentation(await present(...credentials), { ...bound, ...options });

/** A did:key that the Veramo engine signs for. */
async function keyDid(curve: 'Ed25519' | 'Secp256r1'): Promise<string> {
	const key = generateKeyMaterial(curve);
	const { x, y } = key.privateJwk as { x: string; y?: string };
	const bytes = [...Buffer.from(x, 'base64url')];
	const multicodec = y ? [0x80, 0x24, 2 + (Buffer.from(y, 'base64url')[31] & 1), ...bytes] : [0xed, 0x01, ...bytes];
	const did = `did:key:${bases.base58btc.encode(new Uint8Array(multicodec))}`;
	await engines.agent.didManagerImport({
		did,
		provider: 'did:cheqd:testnet',
		controllerKeyId: key.kid,
		keys: [{ kid: key.kid, kms: 'postgres', ...(jwkToVeramoKey(key.privateJwk as never) as any) }],
	});
	return did;
}

const jwt = (issuer = veramoIssuer.did, extra: Json = {}) =>
	engines.veramo.issue({ ...payload(issuer, holder.did), ...extra });
const jsonLd = (issuer = veramoIssuer.did, extra: Json = {}) =>
	engines.veramo.issue({ ...payload(issuer, holder.did), ...extra }, 'jsonld');
const altered = (credential: Json): Json => {
	const changed = structuredClone(credential);
	if (!changed.proof.jwt) changed.credentialSubject.name = 'Eve';
	else return tamperJwt(jwtOf(changed), (claims) => (claims.vc.credentialSubject.name = 'Eve'));
	return changed;
};

const PAST = { issuanceDate: '2020-01-01T00:00:00Z', expirationDate: '2021-01-01T00:00:00Z' };
const FUTURE = { issuanceDate: '2090-01-01T00:00:00Z' };
const FORMATS: [string, (issuer?: string, extra?: Json) => Promise<Json>][] = [
	['JWT', jwt],
	['JSON-LD', jsonLd],
];

describe('verifies with', () => {
	const credo = (format: 'jwt' | 'jsonld', specs: KeySpec[]) => async () => {
		const { did } = await engines.credoDid(specs);
		return [await engines.credo.issue(payload(did, holder.did), format)];
	};
	const veramo = (format: 'jwt' | 'jsonld', spec: KeySpec) => async () => {
		const { did } = await engines.veramoDid([spec]);
		return [await engines.veramo.issue(payload(did, holder.did), format)];
	};
	const GENUINE: [string, () => Promise<Json[]>][] = [
		['a Veramo JWT, Ed25519 2018', veramo('jwt', { type: 'Ed25519VerificationKey2018' })],
		['a Veramo JWT, Ed25519 2020', veramo('jwt', ED25519)],
		['a Veramo JWT, Ed25519 JWK', veramo('jwt', { type: 'JsonWebKey2020' })],
		['a Veramo JWT, P-256', veramo('jwt', P256)],
		['a Credo JWT, Ed25519', credo('jwt', [ED25519])],
		['a Credo JWT, P-256', credo('jwt', [P256])],
		['a Credo JWT, P-256 and Ed25519', credo('jwt', [P256, ED25519])],
		['a did:key JWT, Ed25519', async () => [await jwt(await keyDid('Ed25519'))]],
		['a did:key JWT, P-256', async () => [await jwt(await keyDid('Secp256r1'))]],
		['a schema.org JSON-LD credential, Ed25519 2018', veramo('jsonld', { type: 'Ed25519VerificationKey2018' })],
		['a schema.org JSON-LD credential, Ed25519 2020', veramo('jsonld', ED25519)],
		['a schema.org JSON-LD credential, JWK', veramo('jsonld', { type: 'JsonWebKey2020' })],
		['a Credo JSON-LD credential, Ed25519', credo('jsonld', [ED25519])],
		['a Credo JSON-LD credential, P-256', credo('jsonld', [P256])],
		[
			'a JSON-LD credential with an id, an expiry and a named issuer',
			async () => [
				await jsonLd(undefined, {
					'@context': [V1, 'https://schema.org'],
					id: 'urn:uuid:00000000-0000-4000-8000-000000000009',
					expirationDate: '2090-01-01T00:00:00Z',
					issuer: { id: veramoIssuer.did, name: 'Example issuer' },
				}),
			],
		],
		[
			'issuers and formats of every kind',
			async () => [
				await jwt(),
				await jsonLd(),
				await engines.credo.issue(payload(credoIssuer.did, holder.did)),
				await jwt(await keyDid('Ed25519')),
			],
		],
		[
			'copies of one credential',
			async () => {
				const [credential, linked] = [await jwt(), await jsonLd()];
				return [credential, linked, credential, jwtOf(credential), linked];
			},
		],
		['no credentials', async () => []],
	];
	it.each(GENUINE)('%s', async (_name, credentials) => {
		const presentation = await present(...(await credentials()));
		for (const form of [presentation, jwtOf(presentation)]) {
			expect(await engines.veramo.verifyPresentation(form, bound)).toMatchObject({ verified: true });
			const withStatus = await engines.veramo.verifyPresentation(form, { ...bound, verifyStatus: true });
			expect(withStatus).toMatchObject({ verified: true });
		}
	});
});

describe.each(FORMATS)('a %s credential that does not verify', (_format, issue) => {
	it('is refused alone, first or last', async () => {
		const [good, bad] = [await issue(), altered(await issue())];
		for (const credentials of [[bad], [bad, good], [good, bad]]) {
			expect(await verify(credentials)).toMatchObject(REFUSED);
			expect(await verify(credentials, { verifyStatus: true })).toMatchObject(REFUSED);
		}
	});

	it('is refused when its issuer has another key or is not found', async () => {
		const issuer = await engines.veramoDid([ED25519]);
		const credential = await issue(issuer.did);
		expect(await verify([credential])).toMatchObject({ verified: true });
		await replaceKey(issuer, holder);
		expect(await verify([credential])).toMatchObject(REFUSED);
		const unknown = await present(await issue());
		const document = ledger.document.bind(ledger);
		jest.spyOn(ledger, 'document').mockImplementation(async (did) => {
			if (did === veramoIssuer.did) throw new Error('not found');
			return document(did);
		});
		expect(await engines.veramo.verifyPresentation(unknown, bound)).toMatchObject(REFUSED);
	});

	it.each([
		['expired', PAST, 'expirationDate'],
		['not yet valid', FUTURE, 'issuanceDate'],
	])('is refused when it is %s, unless the policies leave that date out', async (_name, dates, policy) => {
		const credential = await issue(undefined, dates);
		expect(await verify([credential])).toMatchObject(REFUSED);
		expect(await verify([credential], { policies: { [policy]: false } })).toMatchObject({ verified: true });
		const other = policy === 'issuanceDate' ? 'expirationDate' : 'issuanceDate';
		expect(await verify([credential], { policies: { [other]: false } })).toMatchObject(REFUSED);
	});

	it('is refused whatever the policies leave out', async () => {
		const names =
			'now nbf iat exp aud issuanceDate expirationDate audience credentialStatus format signature proof';
		const policies = Object.fromEntries(names.split(' ').map((name) => [name, false]));
		expect(await verify([await issue()], { policies })).toMatchObject({ verified: true });
		expect(await verify([altered(await issue())], { policies })).toMatchObject(REFUSED);
	});
});

it('refuses a credential without a proof', async () => {
	const credential = await jsonLd();
	expect(await verify([{ ...credential, proof: {} }])).toMatchObject(REFUSED);
	expect(await verify([{ ...credential, proof: { type: credential.proof.type } }])).toMatchObject(REFUSED);
});

describe('with the status of the credentials', () => {
	const entry = (type: string) => ({
		id: `https://resolver.cheqd.net/1.0/identifiers/${veramoIssuer.did}?resourceName=s&resourceType=x#7`,
		type,
		statusPurpose: 'revocation',
		statusListIndex: '7',
	});

	it('checks the signatures after a StatusList2021 check', async () => {
		const { did } = veramoIssuer;
		const purpose = { statusPurpose: 'revocation' } as never;
		const name = { name: 's' } as never;
		await engines.veramo.lists.createUnencryptedStatusList2021(engines.agent, did, name, purpose);
		const listed = await engines.veramo.issue(payload(did, holder.did), 'jwt', {
			statusListType: 'StatusList2021',
			statusPurpose: 'revocation',
			statusListName: 's',
			statusListIndex: 7,
		});
		for (const others of [[], [await jwt()], [await jsonLd()]]) {
			const result = await verify([listed, ...others], { verifyStatus: true });
			expect(result).toMatchObject({ verified: true, revoked: false });
		}
		for (const bad of [[altered(listed)], [listed, altered(await jwt())], [listed, altered(await jsonLd())]]) {
			expect(await verify(bad, { verifyStatus: true })).toMatchObject(REFUSED);
		}
	});

	it.each<[string, 'cheqdVerifyPresentation' | 'cheqdVerifyPresentationWithStatusList']>([
		['StatusList2021Entry', 'cheqdVerifyPresentation'],
		['BitstringStatusListEntry', 'cheqdVerifyPresentationWithStatusList'],
	])('does not take the answer of the plugin for a %s as a signature check', async (type, method) => {
		const plugin = jest.spyOn(engines.agent, method).mockImplementation(async () => ({ verified: true }) as never);
		const listed = await jwt(undefined, { credentialStatus: entry(type) });
		expect(await verify([listed], { verifyStatus: true })).toMatchObject({ verified: true });
		expect(await verify([altered(listed)], { verifyStatus: true })).toMatchObject(REFUSED);
		expect(plugin).toHaveBeenCalledTimes(2);
	});
});

describe('the work for one request', () => {
	it('verifies each credential once and resolves each DID once', async () => {
		const credentials = [await jwt(), await jwt(undefined, PAST), await jsonLd()];
		const presentation = await present(...credentials, ...credentials);
		const resolved = jest.spyOn(ledger, 'document');
		const verified = jest.spyOn(engines.agent, 'verifyCredential');
		const options = { ...bound, policies: { expirationDate: false } };
		for (let request = 1; request <= 2; request++) {
			expect(await engines.veramo.verifyPresentation(presentation, options)).toMatchObject({ verified: true });
			expect(verified).toHaveBeenCalledTimes(3 * request);
			// The holder and the issuer, again for each request
			expect(resolved).toHaveBeenCalledTimes(2 * request);
		}
	});

	it('stops at the first credential that does not verify, and checks none if the holder does not', async () => {
		const presentation = await present(await jwt(), altered(await jwt()), await jsonLd());
		const verified = jest.spyOn(engines.agent, 'verifyCredential');
		expect(await engines.veramo.verifyPresentation(presentation, bound)).toMatchObject(REFUSED);
		expect(verified).toHaveBeenCalledTimes(2);
		verified.mockClear();
		const other = await engines.veramo.verifyPresentation(presentation, { ...bound, challenge: 'c-2' });
		expect(other.verified).toBe(false);
		expect(verified).not.toHaveBeenCalled();
	});
});

describe('the Credo engine', () => {
	const check = async (...credentials: Json[]) =>
		engines.engine.verifyPresentation(
			(await engines.credo.present(
				{ holder: credoIssuer.did, verifiableCredential: credentials },
				bound
			)) as never,
			bound,
			alice
		);
	const own = (format: 'jwt' | 'jsonld' = 'jwt') =>
		engines.credo.issue(payload(credoIssuer.did, credoIssuer.did), format);

	it('verifies each JWT credential in a presentation', async () => {
		const fromVeramo = await engines.veramo.issue(payload(veramoIssuer.did, credoIssuer.did));
		expect(await check(await own(), fromVeramo)).toMatchObject({ verified: true });
		expect((await check(await own(), altered(fromVeramo))).verified).toBe(false);
		expect((await check(altered(await own()), fromVeramo)).verified).toBe(false);
	});

	it('takes no JSON-LD credential in a JWT presentation, alone or beside a JWT credential', async () => {
		expect((await check(await own('jsonld'))).verified).toBe(false);
		expect((await check(await own(), await own('jsonld'))).verified).toBe(false);
		expect((await check(await own(), altered(await own('jsonld')))).verified).toBe(false);
	});
});
