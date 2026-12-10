import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { DELEGATION_CREDENTIAL_CONTEXT, generateRequestProof, wrapDelegationAsVC } from '@kya-os/mcp';
import { NodeCryptoProvider } from '@kya-os/mcp/providers';
import { AgentService } from '../../../src/services/agent/agent-service.js';
import { didSigner, resolveDidKeys } from '../../../src/services/agent/agent-engine.js';
import { ed25519MultibaseFromPublicKeyHex } from '../../../src/services/agent/agent-keys.js';
import { issueDelegationJwt } from '../../../src/services/agent/kya-os-delegation.js';
import type { IdentityEngine } from '../../../src/services/identity/engine/identity-engine.js';
import { giveAgentOwnKey, makeAgentKey } from '../../helpers/agent-own-key.js';
import { ed25519DidKey } from '../../../src/services/agent/agent-own-keys.js';
import { jwtPart, kyaOsRelyingParty, kyaOsTool, tamperJwt } from '../../helpers/kya-os-verifier.js';
import { RESOLVER_URL, customerA, newWorld, seedOrganisationDid } from './fakes.js';
import type { FakeStore, World } from './fakes.js';

/**
 * Gate T9 without the network: what Studio issues is judged by `@kya-os/mcp` itself, over a fake cheqd resolver that
 * serves the fake ledger. `tests/integration/agent-interop-live.test.ts` runs the same verifier on testnet.
 */
let world: World;
let store: FakeStore;
let service: AgentService;
let engine: IdentityEngine;
let enabled: boolean;
let party: ReturnType<typeof kyaOsRelyingParty>;

const json = (body: unknown) =>
	new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

const resolver = (async (input: unknown) => {
	const url = String(input);
	const list = world.bitstringLists.get(url);
	if (list) return json(list.published);
	const did = world.dids.get(decodeURIComponent(url.slice(RESOLVER_URL.length)));
	return did ? json(did.doc) : new Response('{}', { status: 404 });
}) as typeof fetch;

beforeEach(async () => {
	// The library logs every refusal
	jest.spyOn(console, 'warn').mockImplementation(() => undefined);
	const fresh = newWorld();
	world = fresh.world;
	store = fresh.store;
	enabled = true;
	engine = await fresh.engineFor(customerA);
	service = new AgentService({ store, engineFor: fresh.engineFor, kyaOsDelegationsEnabled: () => enabled });
	party = kyaOsRelyingParty(resolver, RESOLVER_URL);
});

const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

async function delegate(options: { expiresAt?: string; organisation?: string } = {}) {
	const organisation = options.organisation ?? (await seedOrganisationDid(world, customerA));
	const agent = await service.register(customerA, { name: 'a', network: 'testnet', actsForDid: organisation });
	const own = await giveAgentOwnKey(service, customerA, agent.agentId);
	const issued = await service.grantAuthority(customerA, agent.agentId, {
		grantType: 'delegation',
		scopes: ['read:invoices', 'tool:search'],
		expiresAt: options.expiresAt ?? inDays(1),
	});
	return { organisation, agent, own, issued, jwt: issued.credential.value as string };
}

const codeOf = async (work: Promise<unknown>) =>
	work.then(
		() => 'ok',
		(error: { status?: number; code?: string }) => `${error.status} ${error.code}`
	);

describe('the delegation Studio issues, read by @kya-os/mcp', () => {
	it('is accepted: format, signature under the resolved did:cheqd key, and status on the signed list', async () => {
		const { jwt } = await delegate({ expiresAt: inDays(1) });
		const result = await party.verifier.verifyDelegationJwt(jwt);
		expect(result).toMatchObject({
			valid: true,
			stage: 'complete',
			checks: { basicValid: true, signatureValid: true, statusValid: true },
		});
	});

	it('needs an expiry, within the maximum for every grant', async () => {
		const actsForDid = await seedOrganisationDid(world, customerA);
		const agent = await service.register(customerA, { name: 'a', network: 'testnet', actsForDid });
		const grant = { grantType: 'delegation' as const, scopes: ['read'] };
		expect(await codeOf(service.grantAuthority(customerA, agent.agentId, grant))).toBe('400 invalid_request');
		const tooLong = service.grantAuthority(customerA, agent.agentId, { ...grant, expiresAt: inDays(366) });
		await expect(tooLong).rejects.toThrow('later than the platform maximum (365 days from now)');
		expect(world.bitstringLists.size).toBe(0);
	});

	it('is accepted after the issuer replaced its key, on the list the old key signed', async () => {
		const first = await delegate();
		await service.revokeAuthority(customerA, first.agent.agentId, first.issued.grant.id);
		const { organisation } = first;
		const doc = world.dids.get(organisation)?.doc as Record<string, any>;
		const key = (await engine.createKey('Ed25519', customerA)) as { publicKeyHex: string };
		const id = `${organisation}#key-2`;
		const publicKeyMultibase = ed25519MultibaseFromPublicKeyHex(key.publicKeyHex);
		doc.verificationMethod = [
			{ id, type: 'Ed25519VerificationKey2020', controller: organisation, publicKeyMultibase },
		];
		doc.authentication = doc.assertionMethod = [id];
		const { jwt } = await delegate({ organisation });
		expect(jwtPart(jwt, 1).vc.credentialStatus.statusListIndex).toBe('1');
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ valid: true });
		// The earlier revocation survived the new signature
		const [list] = [...world.bitstringLists.values()];
		expect(list?.bits[0]).toBe(0x80);
	});

	it('is issued and revoked with the key Studio holds, when the issuer lists one kept elsewhere first', async () => {
		const organisation = await seedOrganisationDid(world, customerA);
		const doc = world.dids.get(organisation)?.doc as Record<string, any>;
		const elsewhere = generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' });
		const id = `${organisation}#elsewhere`;
		doc.verificationMethod.unshift({
			id,
			type: 'JsonWebKey2020',
			controller: organisation,
			publicKeyJwk: elsewhere,
		});
		doc.assertionMethod.unshift(id);
		const { agent, issued, jwt } = await delegate({ organisation });
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ valid: true });
		await service.revokeAuthority(customerA, agent.agentId, issued.grant.id);
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ code: 'delegation_revoked' });
	});

	it('has the members the library itself writes, and no others', async () => {
		const { organisation, own, issued, jwt } = await delegate({ expiresAt: inDays(1) });
		const { vc, ...claims } = jwtPart(jwt, 1);
		const { delegation } = vc.credentialSubject;
		const theirs = wrapDelegationAsVC(
			{ ...delegation, vcId: vc.id, signature: '' },
			{ issuanceDate: vc.issuanceDate, credentialStatus: vc.credentialStatus }
		) as unknown as { credentialSubject: { delegation: Record<string, unknown> } };
		// The library repeats `constraints.scopes` at the top of the delegation; a verifier reads either
		delete theirs.credentialSubject.delegation.scopes;
		expect(vc).toEqual(theirs);
		expect(vc['@context'][1]).toBe(DELEGATION_CREDENTIAL_CONTEXT);
		expect(claims).toMatchObject({ iss: organisation, sub: own.didKey, jti: vc.id });
		expect(jwtPart(jwt, 0)).toEqual({ alg: 'EdDSA', typ: 'JWT', kid: `${organisation}#key-1` });
		expect(claims.exp).toBe(Math.floor((issued.grant.expiresAt as Date).getTime() / 1000));
	});

	it('opens an MCP tool behind the library’s gate, for the scopes it grants and an issuer the server trusts', async () => {
		const { jwt, organisation } = await delegate();
		const trust = { trustedRootIssuers: [organisation] };
		expect(await (await kyaOsTool(party, 'read:invoices', trust))(jwt)).toBe('allowed');
		expect(await (await kyaOsTool(party, 'read:invoices:all', trust))(jwt)).toMatchObject({
			error: 'insufficient_scope',
		});
		const stranger = { trustedRootIssuers: ['did:cheqd:testnet:someone-else'] };
		expect(await (await kyaOsTool(party, 'read:invoices', stranger))(jwt)).toMatchObject({
			error: 'delegation_invalid',
			reason: expect.stringContaining('not a trusted root issuer'),
		});
	});

	it('is on a list of 131,072 one-bit entries that states its own URL and is signed as a whole', async () => {
		const { organisation, jwt } = await delegate();
		const { credentialStatus } = jwtPart(jwt, 1).vc;
		expect(credentialStatus).toEqual({
			id: `${credentialStatus.statusListCredential}#0`,
			type: 'BitstringStatusListEntry',
			statusPurpose: 'revocation',
			statusListIndex: '0',
			statusListCredential: expect.stringContaining('&resourceType=BitstringStatusListCredential'),
		});
		const list = world.bitstringLists.get(credentialStatus.statusListCredential);
		expect((list?.bits.length as number) * 8).toBe(131072);
		expect(list?.published).toMatchObject({
			id: credentialStatus.statusListCredential,
			issuer: organisation,
			type: ['VerifiableCredential', 'BitstringStatusListCredential'],
			proof: { type: 'DataIntegrityProof', cryptosuite: 'eddsa-jcs-2022', proofPurpose: 'assertionMethod' },
		});
	});

	it('is signed with Ed25519 even when the organisation lists a P-256 key first', async () => {
		const { did } = await service.register(customerA, { name: 'two keys', network: 'testnet' });
		const { jwt } = await delegate({ organisation: await ownedCopy(did) });
		expect(jwtPart(jwt, 0)).toMatchObject({ alg: 'EdDSA', kid: expect.stringMatching(/#key-2$/) });
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ valid: true });
	});

	/** An organisation DID with the two keys (P-256 first) Studio gives every new identifier. */
	async function ownedCopy(source: string) {
		const did = `did:cheqd:testnet:${randomUUID()}`;
		const doc = JSON.parse(JSON.stringify(world.dids.get(source)?.doc).replaceAll(source, did));
		await engine.createDid('testnet', doc, customerA);
		return did;
	}
});

describe('what @kya-os/mcp refuses', () => {
	it('a delegation that has expired', async () => {
		const { jwt } = await delegate({ expiresAt: new Date(Date.now() + 60_000).toISOString() });
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ valid: true });
		const later = Date.now() + 10 * 60_000;
		const clock = jest.spyOn(Date, 'now').mockReturnValue(later);
		const result = await kyaOsRelyingParty(resolver, RESOLVER_URL).verifier.verifyDelegationJwt(jwt);
		clock.mockRestore();
		expect(result).toMatchObject({ valid: false, code: 'delegation_expired' });
	});

	it('a revoked delegation, while another on the same list stays valid', async () => {
		const first = await delegate();
		const second = await delegate({ organisation: first.organisation });
		const entry = (jwt: string) => jwtPart(jwt, 1).vc.credentialStatus;
		expect(entry(second.jwt).statusListCredential).toBe(entry(first.jwt).statusListCredential);
		await service.revokeAuthority(customerA, first.agent.agentId, first.issued.grant.id);
		expect(await party.verifier.verifyDelegationJwt(first.jwt)).toMatchObject({
			valid: false,
			stage: 'status',
			code: 'delegation_revoked',
			statusOutcome: 'revoked',
		});
		expect(await party.verifier.verifyDelegationJwt(second.jwt)).toMatchObject({ valid: true });
	});

	it('a delegation whose agent was deleted', async () => {
		const { agent, jwt } = await delegate();
		await service.grantAuthority(customerA, agent.agentId, { grantType: 'acts-for' });
		expect(await service.remove(customerA, agent.agentId)).toMatchObject({ state: 'deleted', revokedGrants: 2 });
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ code: 'delegation_revoked' });
	});

	it('a delegation with a scope, a status entry or the agent changed after signing', async () => {
		const { jwt } = await delegate();
		const other = (await service.register(customerA, { name: 'other', network: 'testnet' })).did;
		type Payload = {
			sub: string;
			vc: {
				credentialStatus?: unknown;
				credentialSubject: {
					id: string;
					delegation: { subjectDid: string; constraints: { scopes: string[] } };
				};
			};
		};
		const changes: Array<(payload: Payload) => void> = [
			(p) => p.vc.credentialSubject.delegation.constraints.scopes.push('admin'),
			(p) => delete p.vc.credentialStatus,
			(p) => {
				p.sub = p.vc.credentialSubject.id = p.vc.credentialSubject.delegation.subjectDid = other;
			},
		];
		for (const change of changes) {
			expect(await party.verifier.verifyDelegationJwt(tamperJwt(jwt, change as never))).toMatchObject({
				valid: false,
				stage: 'signature',
				code: 'invalid_proof',
			});
		}
	});

	it('a revocation cleared by whoever serves the list: the proof no longer covers the bits', async () => {
		const { agent, issued, jwt } = await delegate();
		const url = jwtPart(jwt, 1).vc.credentialStatus.statusListCredential;
		const before = structuredClone(world.bitstringLists.get(url)?.published) as {
			credentialSubject: { encodedList: string };
		};
		await service.revokeAuthority(customerA, agent.agentId, issued.grant.id);
		const published = world.bitstringLists.get(url)?.published as typeof before;
		published.credentialSubject.encodedList = before.credentialSubject.encodedList;
		const result = await party.verifier.verifyDelegationJwt(jwt);
		expect(result).toMatchObject({ valid: false, statusOutcome: 'status_unresolvable' });
	});

	it('another agent using the delegation as the parent of one of its own', async () => {
		const { jwt, own } = await delegate();
		const thief = await service.register(customerA, { name: 'thief', network: 'testnet' });
		const root = jwtPart(jwt, 1).vc;
		const child = jwtPart(jwt, 1).vc;
		child.issuer = thief.did;
		child.credentialSubject.delegation = {
			...child.credentialSubject.delegation,
			id: 'child',
			parentId: root.credentialSubject.delegation.id,
			issuerDid: thief.did,
		};
		const open = await kyaOsTool(party, 'read:invoices', {
			trustedRootIssuers: [jwtPart(jwt, 1).iss],
			resolveDelegationChain: async () => [root],
		});
		expect(await open(child)).toMatchObject({
			error: 'delegation_invalid',
			reason: expect.stringContaining(`parent subject is ${own.didKey}`),
		});
	});
});

/**
 * A delegation names the agent's own Ed25519 key as a did:key, which `@kya-os/mcp` binds to whoever presents it: with
 * `holderBinding: 'enforce'` its gate wants a request proof signed by that key, for this call and this server.
 */
describe('who presents a delegation, checked by the library’s gate', () => {
	const crypto = new NodeCryptoProvider();
	const call = { q: 'x' };
	const proof = (by: { identity: (did: string) => object }, did: string, audience: string, args: object = call) =>
		generateRequestProof({
			identity: by.identity(did) as never,
			crypto,
			audience,
			toolName: 'tool',
			args: args as never,
		});

	it('names the agent’s own key, and the agent registered in Studio beside it', async () => {
		const { agent, own, jwt } = await delegate();
		const { vc, sub } = jwtPart(jwt, 1);
		expect([sub, vc.credentialSubject.id, vc.credentialSubject.delegation.subjectDid]).toEqual([
			own.didKey,
			own.didKey,
			own.didKey,
		]);
		expect(vc.credentialSubject.delegation.metadata).toEqual({ agentDid: agent.did });
		expect(own.didKey).toMatch(/^did:key:z6Mk/);
	});

	it('allows the agent, and refuses no proof, a replay, another key, another call, another server and a revocation', async () => {
		const { organisation, agent, own, issued, jwt } = await delegate();
		const open = await kyaOsTool(party, 'read:invoices', {
			trustedRootIssuers: [organisation],
			holderBinding: 'enforce',
		});
		const thief = makeAgentKey('Ed25519');
		const thiefDid = ed25519DidKey(thief.jwk);
		const good = await proof(own, own.didKey, open.audience);
		const stolen = await proof(thief, thiefDid, open.audience);
		const outcome = async (args: object) => {
			const answer = await open(jwt, { ...call, ...args });
			return typeof answer === 'string' ? answer : answer.error;
		};
		expect(await outcome({})).toBe('holder_binding_failed');
		expect(await outcome({ _kyaos_proof: good })).toBe('allowed');
		expect(await outcome({ _kyaos_proof: good })).toBe('holder_binding_failed');
		expect(await outcome({ _kyaos_proof: stolen })).toBe('holder_binding_failed');
		const posing = { ...stolen, meta: { ...stolen.meta, did: own.didKey, kid: good.meta.kid } };
		expect(await outcome({ _kyaos_proof: posing })).toBe('holder_binding_failed');
		expect(await outcome({ q: 'y', _kyaos_proof: await proof(own, own.didKey, open.audience) })).toBe(
			'holder_binding_failed'
		);
		expect(await outcome({ _kyaos_proof: await proof(own, own.didKey, 'did:web:another.example') })).toBe(
			'holder_binding_failed'
		);
		await service.revokeAuthority(customerA, agent.agentId, issued.grant.id);
		expect(await outcome({ _kyaos_proof: await proof(own, own.didKey, open.audience) })).toBe('delegation_invalid');
	});

	it('is not checked by a server that leaves holder binding off, which is the library’s default', async () => {
		const { organisation, jwt } = await delegate();
		const open = await kyaOsTool(party, 'read:invoices', { trustedRootIssuers: [organisation] });
		expect(await open(jwt, call)).toBe('allowed');
	});

	it('needs a key the agent holds itself, and refuses to extend one that names a replaced key', async () => {
		const organisation = await seedOrganisationDid(world, customerA);
		const agent = await service.register(customerA, { name: 'a', network: 'testnet', actsForDid: organisation });
		const grant = { grantType: 'delegation' as const, scopes: ['read'], expiresAt: inDays(1) };
		expect(await codeOf(service.grantAuthority(customerA, agent.agentId, grant))).toBe('409 agent_key_required');
		expect(world.bitstringLists.size).toBe(0);
		const first = await giveAgentOwnKey(service, customerA, agent.agentId);
		const issued = await service.grantAuthority(customerA, agent.agentId, grant);
		const changed = await service.changeGrantExpiry(customerA, agent.agentId, issued.grant.id, {
			expiresAt: inDays(2),
		});
		expect(jwtPart(changed.credential.value as string, 1).sub).toBe(first.didKey);
		const second = await giveAgentOwnKey(service, customerA, agent.agentId, 'Ed25519', 'replace');
		const again = service.changeGrantExpiry(customerA, agent.agentId, issued.grant.id, { expiresAt: inDays(3) });
		expect(await codeOf(again)).toBe('409 agent_key_replaced');
		const next = await service.grantAuthority(customerA, agent.agentId, grant);
		expect(jwtPart(next.credential.value as string, 1).sub).toBe(second.didKey);
	});
});

describe('expiry changes', () => {
	it('replaces the delegation: the new one is accepted, the old one is revoked', async () => {
		const { agent, issued, jwt } = await delegate({ expiresAt: inDays(1) });
		const changed = await service.changeGrantExpiry(customerA, agent.agentId, issued.grant.id, {
			expiresAt: inDays(30),
		});
		const replacement = changed.credential.value as string;
		expect(changed).toMatchObject({ credential: { format: 'jwt' } });
		expect(changed).not.toHaveProperty('label');
		expect(await party.verifier.verifyDelegationJwt(replacement)).toMatchObject({ valid: true });
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ code: 'delegation_revoked' });
		expect(jwtPart(replacement, 1).vc.credentialSubject.delegation.constraints).toMatchObject({
			scopes: ['read:invoices', 'tool:search'],
			notAfter: jwtPart(replacement, 1).exp,
		});
		// Revoking the grant now revokes the replacement
		await service.revokeAuthority(customerA, agent.agentId, issued.grant.id);
		expect(await party.verifier.verifyDelegationJwt(replacement)).toMatchObject({ code: 'delegation_revoked' });
	});

	it('leaves the old delegation in force when the list cannot be written', async () => {
		const { agent, issued, jwt } = await delegate({ expiresAt: inDays(1) });
		world.failNextTokenStatus = new Error('ledger down');
		const change = service.changeGrantExpiry(customerA, agent.agentId, issued.grant.id, { expiresAt: inDays(30) });
		await expect(change).rejects.toThrow('ledger down');
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ valid: true });
	});

	it('is refused while delegations are switched off, but revoking still works', async () => {
		const { agent, issued, jwt } = await delegate({ expiresAt: inDays(1) });
		enabled = false;
		const change = service.changeGrantExpiry(customerA, agent.agentId, issued.grant.id, { expiresAt: inDays(30) });
		expect(await codeOf(change)).toBe('403 feature_disabled');
		const again = service.grantAuthority(customerA, agent.agentId, { grantType: 'delegation', scopes: ['read'] });
		await expect(again).rejects.toThrow(/^KYA-OS delegations are not available on this service yet\./);
		await service.revokeAuthority(customerA, agent.agentId, issued.grant.id);
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ code: 'delegation_revoked' });
	});

	it('answers 409 for a delegation made before they had a status list entry', async () => {
		const { agent, issued } = await delegate();
		Object.assign(store.grants.get(issued.grant.id) as object, { statusListUri: null, statusIndex: null });
		const change = service.changeGrantExpiry(customerA, agent.agentId, issued.grant.id, { expiresAt: inDays(30) });
		await expect(change).rejects.toThrow(/no status list entry.*grant again/);
	});
});

describe('refusals before anything is written', () => {
	it.each([
		['lists its Ed25519 key only for authentication', { assertionMethod: undefined }],
		['lists no Ed25519 key for assertions', { assertionMethod: [] }],
	])('an organisation DID that %s is a 409, because KYA-OS would refuse the signature', async (_label, change) => {
		const organisation = await seedOrganisationDid(world, customerA);
		Object.assign(world.dids.get(organisation)?.doc as object, change);
		expect(await codeOf(delegate({ organisation }))).toBe('409 issuer_key_unsupported');
		expect(world.bitstringLists.size).toBe(0);
		expect(store.grants.size).toBe(0);
	});

	it('and KYA-OS does refuse one signed by such a key', async () => {
		const organisation = await seedOrganisationDid(world, customerA);
		const { jwt } = await delegate({ organisation });
		delete world.dids.get(organisation)?.doc.assertionMethod;
		expect(await party.verifier.verifyDelegationJwt(jwt)).toMatchObject({ code: 'key_not_authorized' });
	});

	it('a P-256 signer is never used', async () => {
		const agent = await service.register(customerA, { name: 'x', network: 'testnet' });
		const key = (await resolveDidKeys(engine, agent.did)).keys[0];
		expect(key?.alg).toBe('ES256');
		const signed = issueDelegationJwt(didSigner(engine, customerA, agent.did, key as never), {} as never);
		await expect(signed).rejects.toThrow(/Ed25519/);
	});

	it('a delegation never shares a list with Token Status List credentials', async () => {
		const { agent } = await delegate();
		await service.grantAuthority(customerA, agent.agentId, { grantType: 'tool-scope', tools: ['search'] });
		expect([...store.lists.values()].map((list) => list.format).sort()).toEqual([
			'SignedBitstringStatusList',
			'TokenStatusList',
		]);
	});
});
