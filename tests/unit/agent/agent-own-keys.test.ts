import { mkdtemp, rm } from 'node:fs/promises';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { FileNonceCacheProvider } from '@cheqd/agent-identity';
import { createMandateConsumptionStore } from '@cheqd/agent-identity-ap2';
import { AgentService } from '../../../src/services/agent/agent-service.js';
import { resolveDidKeys } from '../../../src/services/agent/agent-engine.js';
import { KEY_PROOF_TYPE, signKeyProof } from '../../../src/services/agent/agent-own-keys.js';
import type { KeyProofClaims } from '../../../src/services/agent/agent-own-keys.js';
import { verifyOpenMandate } from '../../../src/services/agent/ap2-mandate.js';
import type { IdentityEngine } from '../../../src/services/identity/engine/identity-engine.js';
import { AUDIENCE, presentMandate } from '../../helpers/ap2-presentation.js';
import { giveAgentOwnKey, makeAgentKey } from '../../helpers/agent-own-key.js';
import { customerA, customerB, newWorld, seedOrganisationDid } from './fakes.js';
import type { FakeStore, World } from './fakes.js';

const STUDIO = 'https://studio-api.example';
let world: World;
let store: FakeStore;
let engine: IdentityEngine;
let service: AgentService;
let now: Date;

beforeEach(async () => {
	const fresh = newWorld();
	world = fresh.world;
	store = fresh.store;
	engine = await fresh.engineFor(customerA);
	now = new Date();
	service = new AgentService({
		store,
		engineFor: fresh.engineFor,
		studioAddress: () => STUDIO,
		now: () => now,
		kyaOsDelegationsEnabled: () => true,
	});
});

const codeOf = (work: Promise<unknown>) =>
	work.then(
		() => 'ok',
		(error: { status?: number; code?: string }) => `${error.status} ${error.code}`
	);
const newAgent = async (customer = customerA) => {
	const actsForDid = await seedOrganisationDid(world, customer);
	return service.register(customer, { name: 'a', network: 'testnet', actsForDid });
};
const challenge = async (agentId: string, type = 'Ed25519', purpose = 'register') =>
	(await service.ownKeyChallenge(customerA, agentId, { type, purpose })).claims;
/** A proof with its header or claims changed, still signed by `key`. */
async function proofWith(
	key: ReturnType<typeof makeAgentKey>,
	claims: KeyProofClaims,
	header: Record<string, unknown> = {}
) {
	const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
	const alg = key.type === 'Ed25519' ? 'EdDSA' : 'ES256';
	const input = `${encode({ alg, typ: KEY_PROOF_TYPE, jwk: key.jwk, ...header })}.${encode(claims)}`;
	return `${input}.${Buffer.from(await key.sign(new TextEncoder().encode(input))).toString('base64url')}`;
}

describe('registering a key the agent holds itself', () => {
	it('gives a challenge bound to Studio, the account, the agent and the purpose, valid for 5 minutes', async () => {
		const agent = await newAgent();
		const answer = await service.ownKeyChallenge(customerA, agent.agentId, { type: 'P-256', purpose: 'register' });
		expect(answer).toMatchObject({
			type: 'P-256',
			typ: KEY_PROOF_TYPE,
			alg: 'ES256',
			claims: { aud: STUDIO, acct: customerA.customerId, sub: agent.agentId, purpose: 'register' },
		});
		expect(answer.expiresAt.getTime() - now.getTime()).toBe(5 * 60 * 1000);
		expect(
			await codeOf(service.ownKeyChallenge(customerB, agent.agentId, { type: 'P-256', purpose: 'register' }))
		).toBe('404 not_found');
		for (const bad of [
			{ type: 'secp256k1', purpose: 'register' },
			{ type: 'Ed25519', purpose: 'rotate' },
		])
			expect(await codeOf(service.ownKeyChallenge(customerA, agent.agentId, bad))).toBe('400 invalid_request');
	});

	it('registers Ed25519 and P-256 keys, with their did:key, and lists them', async () => {
		const agent = await newAgent();
		const ed = await giveAgentOwnKey(service, customerA, agent.agentId, 'Ed25519');
		const p256 = await giveAgentOwnKey(service, customerA, agent.agentId, 'P-256');
		expect(ed.didKey).toMatch(/^did:key:z6Mk/);
		expect(p256.didKey).toMatch(/^did:key:zDn/);
		const listed = await service.listOwnKeys(customerA, agent.agentId);
		expect(listed.map((key) => [key.type, key.didKey, key.publicKeyJwk])).toEqual([
			['Ed25519', ed.didKey, ed.jwk],
			['P-256', p256.didKey, p256.jwk],
		]);
		expect(JSON.stringify(listed)).not.toMatch(/"d"/);
		const events = store.events.filter((event) => event.type === 'key-added');
		expect(events.map((event) => event.detail)).toEqual([
			{ keyId: ed.didKey, keyType: 'Ed25519', heldBy: 'agent' },
			{ keyId: p256.didKey, keyType: 'P-256', heldBy: 'agent' },
		]);
		expect(await codeOf(service.listOwnKeys(customerB, agent.agentId))).toBe('404 not_found');
	});

	it('refuses a private key, a key type the libraries do not bind, and a proof that is not this kind of token', async () => {
		const agent = await newAgent();
		const key = makeAgentKey('Ed25519');
		const claims = await challenge(agent.agentId);
		const register = (proof: unknown) => codeOf(service.registerOwnKey(customerA, agent.agentId, { proof }));
		const privateJwk = key.privateKey.export({ format: 'jwk' });
		expect(await register(await proofWith(key, claims, { jwk: privateJwk }))).toBe('400 invalid_request');
		const secp256k1 = generateKeyPairSync('ec', { namedCurve: 'secp256k1' }).publicKey.export({ format: 'jwk' });
		expect(await register(await proofWith(key, claims, { jwk: secp256k1 }))).toBe('400 invalid_request');
		const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'jwk' });
		expect(await register(await proofWith(key, claims, { jwk: rsa }))).toBe('400 invalid_request');
		expect(await register(await proofWith(key, claims, { typ: 'JWT' }))).toBe('400 key_proof_invalid');
		expect(await register(await proofWith(key, claims, { alg: 'ES256' }))).toBe('400 key_proof_invalid');
		expect(await register(await proofWith(key, claims, { kid: 'x' }))).toBe('400 key_proof_invalid');
		expect(await register('not.a.jws')).toBe('400 key_proof_invalid');
		expect(await register(42)).toBe('400 invalid_request');
		// Signed by another key than the one in its header
		const other = makeAgentKey('Ed25519');
		const forged = (await proofWith(key, claims)).split('.');
		forged[2] = (await proofWith(other, claims)).split('.')[2] as string;
		expect(await register(forged.join('.'))).toBe('400 key_proof_invalid');
		// None of these used the challenge: the right proof still registers
		expect(await register(await signKeyProof(key.jwk, claims, key.sign))).toBe('ok');
	});

	it('refuses a proof made for another service, account, agent, purpose or type, or a challenge used or expired', async () => {
		const agent = await newAgent();
		const other = await newAgent();
		const key = makeAgentKey('Ed25519');
		const register = async (claims: KeyProofClaims, agentId = agent.agentId, signer = key) =>
			codeOf(
				service.registerOwnKey(customerA, agentId, {
					proof: await signKeyProof(signer.jwk, claims, signer.sign),
				})
			);
		const refused = '400 key_proof_invalid';
		expect(await register({ ...(await challenge(agent.agentId)), aud: 'https://elsewhere.example' })).toBe(refused);
		expect(await register({ ...(await challenge(agent.agentId)), acct: customerB.customerId })).toBe(refused);
		expect(await register(await challenge(other.agentId), agent.agentId)).toBe(refused);
		expect(await register({ ...(await challenge(agent.agentId)), purpose: 'replace' })).toBe(refused);
		expect(await register(await challenge(agent.agentId, 'P-256'))).toBe(refused);
		expect(await register({ ...(await challenge(agent.agentId)), nonce: crypto.randomUUID() })).toBe(refused);
		const late = await challenge(agent.agentId);
		now = new Date(now.getTime() + 5 * 60 * 1000 + 1);
		expect(await register(late)).toBe(refused);
		now = new Date();
		const once = await challenge(agent.agentId);
		expect(await register(once)).toBe('ok');
		expect(await register(once, agent.agentId, makeAgentKey('Ed25519'))).toBe(refused);
	});

	it('refuses a key another agent uses, or used, and a second key without replacing the first', async () => {
		const [first, second] = [await newAgent(), await newAgent()];
		const key = makeAgentKey('Ed25519');
		const register = async (agentId: string, purpose = 'register', signer = key) =>
			codeOf(
				service.registerOwnKey(customerA, agentId, {
					proof: await signKeyProof(signer.jwk, await challenge(agentId, 'Ed25519', purpose), signer.sign),
				})
			);
		expect(await register(first.agentId)).toBe('ok');
		expect(await register(second.agentId)).toBe('409 key_in_use');
		expect(await register(first.agentId, 'register', makeAgentKey('Ed25519'))).toBe('409 conflict');
		expect(await register(second.agentId, 'replace', makeAgentKey('Ed25519'))).toBe('409 conflict');
		const next = makeAgentKey('Ed25519');
		expect(await register(first.agentId, 'replace', next)).toBe('ok');
		// The key it replaced cannot come back, here or elsewhere
		expect(await register(second.agentId, 'register', key)).toBe('409 key_in_use');
		const keys = await service.listOwnKeys(customerA, first.agentId);
		expect(keys.map((k) => k.publicKeyJwk)).toEqual([next.jwk]);
	});
});

describe('an AP2 mandate bound to the agent’s own P-256 key', () => {
	let directory: string;
	beforeEach(async () => {
		directory = await mkdtemp(join(tmpdir(), 'own-key-'));
	});
	afterEach(() => rm(directory, { recursive: true, force: true }));

	const closed = { vct: 'mandate.payment.1', transaction_id: 't', payee: { id: 'm1', name: 'Acme' } };
	const transaction = {
		...closed,
		payment_amount: { amount: 100, currency: 'USD' },
		payment_instrument: { id: 'c', type: 'card' },
	};

	it('names that key in `cnf`, and verifies with a Key Binding JWT the agent signs with it', async () => {
		const agent = await newAgent();
		const own = await giveAgentOwnKey(service, customerA, agent.agentId, 'P-256');
		const issued = await service.grantAuthority(customerA, agent.agentId, {
			grantType: 'mandate',
			mandate: {
				type: 'payment',
				constraints: [
					{ type: 'payment.amount_range', currency: 'USD', max: 5000 },
					{ type: 'payment.allowed_payees', allowed: [{ id: 'm1', name: 'Acme' }] },
				],
			},
		});
		const token = issued.credential.value as string;
		const payload = JSON.parse(Buffer.from(token.split('~')[0]!.split('.')[1]!, 'base64url').toString());
		expect(payload.cnf.jwk).toEqual(own.jwk);
		const organisation = (await resolveDidKeys(engine, issued.grant.issuerDid as string)).keys[0]!;
		const consumption = createMandateConsumptionStore({ directory: join(directory, 'uses') });
		const nonces = new FileNonceCacheProvider({ directory: join(directory, 'nonces') });
		const pay = async (signer: ReturnType<typeof makeAgentKey>['privateKey'], nonce: string) =>
			verifyOpenMandate({
				presentation: await presentMandate(token, signer, { nonce, bind: transaction }),
				audience: AUDIENCE,
				nonce,
				issuerPublicJwk: organisation.jwk,
				// The relying party pins the agent's key from the mandate, which the issuer signed
				agentKeys: [payload.cnf.jwk],
				closedMandate: transaction as never,
				consumeNonce: (value) => nonces.consume(value, 300),
				readStatus: (uri, index) => engine.getTokenStatus!(uri, index),
				consumption,
			});
		const studioHeld = (await resolveDidKeys(engine, agent.did)).keys.find((key) => key.alg === 'ES256');
		const studioPrivate = world.privateKeyFor(studioHeld?.jwk as never);
		expect((await pay(studioPrivate, 'n-1')).ok).toBe(false);
		expect(await pay(own.privateKey, 'n-2')).toMatchObject({ ok: true, reasons: [] });
		await service.revokeAuthority(customerA, agent.agentId, issued.grant.id);
		expect((await pay(own.privateKey, 'n-3')).reasons).toEqual(['mandate_revoked']);
	});

	it('is bound to the key in the agent’s DID when it has none of its own, as before', async () => {
		const agent = await newAgent();
		const issued = await service.grantAuthority(customerA, agent.agentId, {
			grantType: 'mandate',
			mandate: { type: 'payment', constraints: [{ type: 'payment.amount_range', currency: 'USD', max: 5 }] },
		});
		const payload = JSON.parse(
			Buffer.from((issued.credential.value as string).split('~')[0]!.split('.')[1]!, 'base64url').toString()
		);
		const inDid = (await resolveDidKeys(engine, agent.did)).keys.find((key) => key.alg === 'ES256');
		expect(payload.cnf.jwk).toEqual(inDid?.jwk);
	});
});
