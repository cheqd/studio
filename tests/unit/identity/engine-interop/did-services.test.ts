import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { alice, type Engines, type Json, ledger, payload, refusedFetches, startEngines } from './harness.js';

/**
 * Services of a DID document, sent to both engines. The ledger has to end up with the same services, and they have to
 * survive being resolved, imported and updated on Credo. Credo's own classes for the DIDComm service types accept fewer
 * endpoints than the ledger does, so Studio reads every service as a plain one (patches/@credo-ts+core).
 */

const { Veramo } = await import('../../../../src/services/identity/providers/studio/agent.js');

let engines: Engines;
beforeAll(async () => {
	engines = await startEngines();
}, 60_000);
afterAll(async () => {
	await engines?.stop();
	expect(refusedFetches).toEqual([]);
});

const URI = 'https://example.com/didcomm';
const TYPES = ['did-communication', 'DIDCommMessaging', 'DIDComm', 'IndyAgent', 'LinkedDomains'];
const ENDPOINTS: [string, Json][] = [
	['a string', URI],
	['an array of one string', [URI]],
	['an array of two strings', [URI, 'wss://example.com/didcomm']],
	['a string that is not a URI', 'example.com'],
];
const CASES = TYPES.flatMap((type) => ENDPOINTS.map(([label, endpoint]) => [type, label, endpoint] as const));

type Name = 'Veramo' | 'Credo';
const service = (did: string, type: string, serviceEndpoint: Json, extra: Json = {}): Json => ({
	id: `${did}#service-1`,
	type,
	serviceEndpoint,
	...extra,
});
const didCommFields = (did: string) => ({
	recipientKeys: [`${did}#key-1`],
	routingKeys: ['did:example:mediator#key-1'],
	accept: ['didcomm/v2'],
	priority: 2,
});

function documentOf(did: string, publicKeyHex: string, services: Json[]): Json {
	const id = `${did}#key-1`;
	const publicKeyJwk = { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(publicKeyHex, 'hex').toString('base64url') };
	return {
		'@context': ['https://www.w3.org/ns/did/v1'],
		id: did,
		controller: [did],
		verificationMethod: [{ id, type: 'JsonWebKey2020', controller: did, publicKeyJwk }],
		authentication: [id],
		assertionMethod: [id],
		service: services,
	};
}

async function create(engine: Name, services: (did: string) => Json[]): Promise<{ did: string; key: string }> {
	const did = `did:cheqd:testnet:${randomUUID()}`;
	if (engine === 'Veramo') {
		const { publicKeyHex: key } = await Veramo.instance.createKey(engines.agent, 'Ed25519' as never);
		await Veramo.instance.createDid(engines.agent, 'testnet', documentOf(did, key, services(did)));
		return { did, key };
	}
	const { publicKeyHex: key } = await engines.engine.createKey('Ed25519', alice);
	await engines.engine.createDid('testnet', documentOf(did, key, services(did)), alice);
	return { did, key };
}

const update = (engine: Name, document: Json): Promise<unknown> =>
	engine === 'Veramo'
		? Veramo.instance.updateDid(engines.agent, document, [])
		: engines.engine.updateDid(document, alice);

/** What the chain holds, with the DID taken out so that two DIDs compare. */
const published = (did: string): Json => JSON.parse(JSON.stringify(ledger.services(did)).split(did).join('DID'));
const resolved = async (did: string): Promise<Json> =>
	(await engines.engine.resolveDid(did, { fresh: true })).didDocument;

describe.each(CASES)('%s with %s as its endpoint', (type, _label, endpoint) => {
	it.each([
		['the endpoint alone', () => ({})],
		['every DIDComm field', didCommFields],
		['a recipient key of another DID', () => ({ recipientKeys: ['did:example:other#key-1'] })],
	] as [string, (did: string) => Json][])('%s: both engines publish the same', async (_fields, extra) => {
		const services = (did: string) => [service(did, type, endpoint, extra(did))];
		const veramo = await create('Veramo', services);
		const credo = await create('Credo', services);
		expect(published(veramo.did)).toHaveLength(1);
		expect(published(credo.did)).toEqual(published(veramo.did));
		expect((await resolved(credo.did)).service).toEqual((await ledger.document(credo.did)).service);

		// Added by an update instead
		const later = await create('Credo', () => []);
		await update('Credo', documentOf(later.did, later.key, services(later.did)));
		expect(published(later.did)).toEqual(published(veramo.did));
	});

	it('created on Veramo: Credo verifies its credentials, imports it, and keeps the service in an update', async () => {
		const held = await create('Veramo', (did) => [service(did, type, endpoint, didCommFields(did))]);
		const before = ledger.services(held.did);
		const credential = await engines.veramo.issue(payload(held.did, held.did));
		expect(await engines.credo.verify(credential)).toMatchObject({ verified: true });

		await engines.importIntoCredo({ did: held.did, keys: [held.key] });
		expect(ledger.services(held.did)).toEqual(before);

		// As `/did/update` does it: resolve, change one thing, write the whole document back
		const document = await resolved(held.did);
		document.service.push({
			id: `${held.did}#site`,
			type: 'LinkedDomains',
			serviceEndpoint: ['https://a.example'],
		});
		await update('Credo', document);
		expect(ledger.services(held.did)).toHaveLength(2);
		expect(ledger.services(held.did)[0]).toEqual(before[0]);

		// And again, from the record Credo has kept by now
		await update('Credo', await resolved(held.did));
		expect(ledger.services(held.did)[0]).toEqual(before[0]);
	});
});
