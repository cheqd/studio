import { mkdtemp, rm } from 'node:fs/promises';
import { createPublicKey, generateKeyPairSync, verify as cryptoVerify } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { FileNonceCacheProvider } from '@cheqd/agent-identity';
import { createMandateConsumptionStore } from '@cheqd/agent-identity-ap2';
import { AgentService } from '../../../src/services/agent/agent-service.js';
import { resolveDidKeys } from '../../../src/services/agent/agent-engine.js';
import { isStrongEd25519Point, KEY_PROOF_TYPE, signKeyProof } from '../../../src/services/agent/agent-own-keys.js';
import type { KeyProofClaims } from '../../../src/services/agent/agent-own-keys.js';
import { verifyOpenMandate } from '../../../src/services/agent/ap2-mandate.js';
import type { IdentityEngine } from '../../../src/services/identity/engine/identity-engine.js';
import { AUDIENCE, presentMandate } from '../../helpers/ap2-presentation.js';
import { giveAgentOwnKey, makeAgentKey } from '../../helpers/agent-own-key.js';
import { FakeEngine, customerA, customerB, newWorld, seedOrganisationDid } from './fakes.js';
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

describe('one key, one spelling, and no weak keys', () => {
	const hex = (value: string) => Buffer.from(value, 'hex').toString('base64url');
	const register = async (agentId: string, jwk: Record<string, unknown>, key = makeAgentKey('Ed25519')) =>
		codeOf(
			service.registerOwnKey(customerA, agentId, {
				proof: await proofWith(key, await challenge(agentId, jwk.kty === 'EC' ? 'P-256' : 'Ed25519'), { jwk }),
			})
		);

	it('refuses another spelling of a key another agent registered: padding, stray bits, or a short coordinate', async () => {
		const [first, second] = [await newAgent(), await newAgent()];
		const key = makeAgentKey('Ed25519');
		expect(await register(first.agentId, key.jwk, key)).toBe('ok');
		const x = String(key.jwk.x);
		// The same 32 bytes: with padding, and with the unused low bits of the last character set
		const strayBits =
			x.slice(0, -1) +
			'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[
				('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(x.at(-1) as string) &
					0x3c) |
					1
			];
		expect(Buffer.from(strayBits, 'base64url').equals(Buffer.from(x, 'base64url'))).toBe(true);
		for (const spelling of [`${x}=`, strayBits])
			expect(await register(second.agentId, { ...key.jwk, x: spelling }, key)).toBe('400 invalid_request');
		expect(await register(second.agentId, key.jwk, key)).toBe('409 key_in_use');

		const p256 = makeAgentKey('P-256');
		// A coordinate of 31 bytes, as an encoder that drops a leading zero byte writes it: a P-256 JWK has 32
		const short = {
			...p256.jwk,
			x: Buffer.from(String(p256.jwk.x), 'base64url').subarray(1).toString('base64url'),
		};
		expect(await register(first.agentId, short, p256)).toBe('400 invalid_request');
		expect(await register(first.agentId, { ...p256.jwk, y: `${p256.jwk.y}=` }, p256)).toBe('400 invalid_request');
		expect(await register(first.agentId, p256.jwk, p256)).toBe('ok');
	});

	it('refuses the identity point, whose forged signature verifies for any message, and the other small-order points', async () => {
		const agent = await newAgent();
		const claims = await challenge(agent.agentId);
		const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
		const identity = hex(`01${'00'.repeat(31)}`);
		const header = encode({ alg: 'EdDSA', typ: KEY_PROOF_TYPE, jwk: { kty: 'OKP', crv: 'Ed25519', x: identity } });
		// R is the identity point and S is zero: the equation holds for any message under the identity key
		const forged = `${header}.${encode(claims)}.${hex(`01${'00'.repeat(63)}`)}`;
		// Node does accept it, which is why Studio checks the point itself
		const weak = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: identity }, format: 'jwk' });
		const signed = new TextEncoder().encode(forged.split('.').slice(0, 2).join('.'));
		expect(cryptoVerify(null, signed, weak, new Uint8Array(Buffer.from(`01${'00'.repeat(63)}`, 'hex')))).toBe(true);
		expect(await codeOf(service.registerOwnKey(customerA, agent.agentId, { proof: forged }))).toBe(
			'400 key_proof_invalid'
		);
		const smallOrder = [
			`01${'00'.repeat(31)}`,
			`ec${'ff'.repeat(30)}7f`,
			'00'.repeat(32),
			`${'00'.repeat(31)}80`,
			'26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
			'26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85',
			'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
			'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa',
			// Non-canonical: y = p and y = p + 1, and x = 0 with the sign bit set
			`ed${'ff'.repeat(30)}7f`,
			`ee${'ff'.repeat(30)}7f`,
			`01${'00'.repeat(30)}80`,
		];
		for (const point of smallOrder)
			expect(isStrongEd25519Point(new Uint8Array(Buffer.from(point, 'hex')))).toBe(false);
		for (let i = 0; i < 50; i++) {
			const x = new Uint8Array(Buffer.from(String(makeAgentKey('Ed25519').jwk.x), 'base64url'));
			expect(isStrongEd25519Point(x)).toBe(true);
		}
		for (const point of smallOrder.slice(0, 4))
			expect(await register(agent.agentId, { kty: 'OKP', crv: 'Ed25519', x: hex(point) })).toBe(
				'400 key_proof_invalid'
			);
	});

	it('refuses a P-256 point off the curve or at infinity', async () => {
		const agent = await newAgent();
		const ec = (x: string, y: string) => ({ kty: 'EC', crv: 'P-256', x: hex(x), y: hex(y) });
		for (const jwk of [
			ec('00'.repeat(32), '00'.repeat(32)),
			ec('01'.repeat(32), '02'.repeat(32)),
			ec('ff'.repeat(32), '01'.repeat(32)),
		])
			expect(await register(agent.agentId, jwk, makeAgentKey('P-256'))).toBe('400 key_proof_invalid');
	});

	it('answers 400, not 500, for malformed base64url in any part of the proof', async () => {
		const agent = await newAgent();
		const key = makeAgentKey('Ed25519');
		const good = await signKeyProof(key.jwk, await challenge(agent.agentId), key.sign);
		const [header, payload, signature] = good.split('.') as [string, string, string];
		for (const proof of [
			`${header}.${payload}.${signature}A`,
			`${header}.${payload}.${signature.slice(0, -1)}`,
			`${header}A.${payload}.${signature}`,
			`${header}.${payload}A.${signature}`,
		])
			expect(await codeOf(service.registerOwnKey(customerA, agent.agentId, { proof }))).toBe(
				'400 key_proof_invalid'
			);
		expect(await register(agent.agentId, { ...key.jwk, x: `${key.jwk.x}A` }, key)).toBe('400 invalid_request');
		expect(await register(agent.agentId, { ...makeAgentKey('P-256').jwk, y: 'A' })).toBe('400 invalid_request');
	});
});

describe('replacing a key', () => {
	it('lists the grants in force that name the old key, and revokes none', async () => {
		const agent = await newAgent();
		await giveAgentOwnKey(service, customerA, agent.agentId, 'Ed25519');
		await giveAgentOwnKey(service, customerA, agent.agentId, 'P-256');
		const day = new Date(Date.now() + 86_400_000).toISOString();
		const delegation = () =>
			service.grantAuthority(customerA, agent.agentId, {
				grantType: 'delegation',
				scopes: ['r'],
				expiresAt: day,
			});
		const live = await delegation();
		const revoked = await delegation();
		await service.revokeAuthority(customerA, agent.agentId, revoked.grant.id);
		const mandate = await service.grantAuthority(customerA, agent.agentId, {
			grantType: 'mandate',
			mandate: { type: 'payment', constraints: [{ type: 'payment.amount_range', currency: 'USD', max: 5 }] },
		});
		await service.grantAuthority(customerA, agent.agentId, { grantType: 'tool-scope', tools: ['t'] });
		const [oldEd, oldP256] = await service.listOwnKeys(customerA, agent.agentId);

		const replaceEd = makeAgentKey('Ed25519');
		const edAnswer = await service.registerOwnKey(customerA, agent.agentId, {
			proof: await signKeyProof(
				replaceEd.jwk,
				await challenge(agent.agentId, 'Ed25519', 'replace'),
				replaceEd.sign
			),
		});
		expect(edAnswer.replaced).toEqual({
			didKey: oldEd?.didKey,
			liveGrants: [{ grantId: live.grant.id, grantType: 'delegation' }],
		});
		const replaceP = makeAgentKey('P-256');
		const pAnswer = await service.registerOwnKey(customerA, agent.agentId, {
			proof: await signKeyProof(replaceP.jwk, await challenge(agent.agentId, 'P-256', 'replace'), replaceP.sign),
		});
		expect(pAnswer.replaced).toEqual({
			didKey: oldP256?.didKey,
			liveGrants: [{ grantId: mandate.grant.id, grantType: 'mandate' }],
		});
		expect(store.grants.get(live.grant.id)?.revokedAt).toBeFalsy();
		expect(store.grants.get(mandate.grant.id)?.revokedAt).toBeFalsy();
		// A first key replaces nothing
		const fresh = await newAgent();
		expect((await giveAgentOwnKey(service, customerA, fresh.agentId)) as object).not.toHaveProperty('replaced');
		// A mandate's expiry change binds it to the new key, and it is listed under that key from then on
		const changed = await service.changeGrantExpiry(customerA, agent.agentId, mandate.grant.id, { expiresAt: day });
		const payload = JSON.parse(
			Buffer.from((changed.credential.value as string).split('~')[0]!.split('.')[1]!, 'base64url').toString()
		);
		expect(payload.cnf.jwk).toEqual(replaceP.jwk);
		expect(store.grants.get(mandate.grant.id)?.claims).toMatchObject({ holderKey: pAnswer.didKey });
	});

	it('lists which key each grant is bound to and who holds it, for its owner only', async () => {
		const agent = await newAgent();
		const studioMandate = await service.grantAuthority(customerA, agent.agentId, {
			grantType: 'mandate',
			mandate: { type: 'payment', constraints: [{ type: 'payment.amount_range', currency: 'USD', max: 5 }] },
		});
		const ed = await giveAgentOwnKey(service, customerA, agent.agentId, 'Ed25519');
		const p256 = await giveAgentOwnKey(service, customerA, agent.agentId, 'P-256');
		const delegation = await service.grantAuthority(customerA, agent.agentId, {
			grantType: 'delegation',
			scopes: ['r'],
			expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
		});
		const ownMandate = await service.grantAuthority(customerA, agent.agentId, {
			grantType: 'mandate',
			mandate: { type: 'payment', constraints: [{ type: 'payment.amount_range', currency: 'USD', max: 5 }] },
		});
		const tools = await service.grantAuthority(customerA, agent.agentId, { grantType: 'tool-scope', tools: ['t'] });
		const boundKeys = async () =>
			new Map((await service.listAuthority(customerA, agent.agentId)).map((grant) => [grant.id, grant.boundKey]));

		const listed = await boundKeys();
		expect(listed.get(delegation.grant.id)).toEqual({ didKey: ed.didKey, heldBy: 'agent' });
		expect(listed.get(ownMandate.grant.id)).toEqual({ didKey: p256.didKey, heldBy: 'agent' });
		expect(listed.get(studioMandate.grant.id)).toEqual({ didKey: null, heldBy: 'studio' });
		expect(listed.get(tools.grant.id)).toBeNull();

		// A replaced key is still named by the grants bound to it
		const replacement = makeAgentKey('Ed25519');
		const answer = await service.registerOwnKey(customerA, agent.agentId, {
			proof: await signKeyProof(
				replacement.jwk,
				await challenge(agent.agentId, 'Ed25519', 'replace'),
				replacement.sign
			),
		});
		expect((await boundKeys()).get(delegation.grant.id)).toEqual({ didKey: ed.didKey, heldBy: 'agent' });
		expect(answer.didKey).not.toBe(ed.didKey);

		// Another account sees neither the grants nor their keys
		expect(await codeOf(service.listAuthority(customerB, agent.agentId))).toBe('404 not_found');
	});

	it('lists the keys it replaced, with when, only when asked, and only to the agent’s owner', async () => {
		const agent = await newAgent();
		const first = await giveAgentOwnKey(service, customerA, agent.agentId, 'Ed25519');
		const p256 = await giveAgentOwnKey(service, customerA, agent.agentId, 'P-256');
		now = new Date(now.getTime() + 60_000);
		const second = makeAgentKey('Ed25519');
		const replacedAt = now;
		const answer = await service.registerOwnKey(customerA, agent.agentId, {
			proof: await signKeyProof(second.jwk, await challenge(agent.agentId, 'Ed25519', 'replace'), second.sign),
		});

		const current = await service.listOwnKeys(customerA, agent.agentId);
		expect(current.map((key) => key.didKey)).toEqual([p256.didKey, answer.didKey]);
		expect(current.every((key) => !('replacedAt' in key))).toBe(true);

		const history = await service.listOwnKeys(customerA, agent.agentId, { includeReplaced: true });
		expect(history.map((key) => [key.type, key.didKey, key.replacedAt ?? null])).toEqual([
			['Ed25519', first.didKey, replacedAt],
			['P-256', p256.didKey, null],
			['Ed25519', answer.didKey, null],
		]);
		// The grant still on the old key can be matched to it
		expect(history.find((key) => key.didKey === answer.replaced?.didKey)?.replacedAt).toEqual(replacedAt);

		expect(await codeOf(service.listOwnKeys(customerB, agent.agentId, { includeReplaced: true }))).toBe(
			'404 not_found'
		);
	});

	it('refuses an expiry change, leaving the old delegation in force, when the key is replaced while it is signed', async () => {
		const agent = await newAgent();
		await giveAgentOwnKey(service, customerA, agent.agentId, 'Ed25519');
		const issued = await service.grantAuthority(customerA, agent.agentId, {
			grantType: 'delegation',
			scopes: ['r'],
			expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
		});
		const listUri = issued.grant.statusListUri as string;
		const sign = FakeEngine.prototype.signWithDidKey;
		FakeEngine.prototype.signWithDidKey = async function (...args) {
			FakeEngine.prototype.signWithDidKey = sign;
			await giveAgentOwnKey(service, customerA, agent.agentId, 'Ed25519', 'replace');
			return sign.apply(this, args);
		};
		const change = service.changeGrantExpiry(customerA, agent.agentId, issued.grant.id, {
			expiresAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
		});
		expect(await codeOf(change)).toBe('409 agent_key_replaced');
		expect(world.bitstringLists.get(listUri)?.bits[0]).toBe(0);
		expect(store.grants.get(issued.grant.id)?.statusIndex).toBe(issued.grant.statusIndex);
	});

	it('is checked again by the store, under the agent’s lock, when the grant is written', async () => {
		const agent = await newAgent();
		const own = await giveAgentOwnKey(service, customerA, agent.agentId, 'Ed25519');
		await giveAgentOwnKey(service, customerA, agent.agentId, 'Ed25519', 'replace');
		const write = store.createGrant({
			agentId: agent.agentId,
			customerId: customerA.customerId,
			grantType: 'delegation',
			issuerDid: 'did:cheqd:testnet:x',
			subjectDid: own.didKey,
			format: 'jwt',
			vct: 'DelegationCredential',
			holderKey: { type: 'Ed25519', didKey: own.didKey },
		});
		expect(await codeOf(write)).toBe('409 agent_key_replaced');
	});
});
