import { mkdtemp, rm } from 'node:fs/promises';
import { generateKeyPairSync, sign } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { FileNonceCacheProvider } from '@cheqd/agent-identity';
import {
	PaymentMandateChain,
	createMandateConsumptionStore,
	sha256Base64Url,
	verifyOpenPaymentMandatePresentation,
} from '@cheqd/agent-identity-ap2';
import type { MandateConsumptionStore } from '@cheqd/agent-identity-ap2';
import { AgentService } from '../../../src/services/agent/agent-service.js';
import { didSigner, resolveDidKeys } from '../../../src/services/agent/agent-engine.js';
import { validateOpenMandateRequest, verifyOpenMandate } from '../../../src/services/agent/ap2-mandate.js';
import type { MandateVerificationInput } from '../../../src/services/agent/ap2-mandate.js';
import { issueSdJwtVc } from '../../../src/services/agent/sd-jwt.js';
import type { IdentityEngine } from '../../../src/services/identity/engine/identity-engine.js';
import { AUDIENCE, presentMandate } from '../../helpers/ap2-presentation.js';
import type { PresentationOptions } from '../../helpers/ap2-presentation.js';
import { customerA, newWorld, seedOrganisationDid } from './fakes.js';
import type { World } from './fakes.js';

/**
 * Gate T10: an open mandate issued by Studio, presented by the agent and judged with `@cheqd/agent-identity-ap2`. The
 * signatures are real; only the ledger is a fake. The nonce cache and the consumption store are the toolkit's own.
 */
let world: World;
let service: AgentService;
let engine: IdentityEngine;
let directory: string;
let nonces: FileNonceCacheProvider;
let consumption: MandateConsumptionStore;

beforeEach(async () => {
	const fresh = newWorld();
	world = fresh.world;
	engine = await fresh.engineFor(customerA);
	service = new AgentService({ store: fresh.store, engineFor: fresh.engineFor });
	directory = await mkdtemp(join(tmpdir(), 'ap2-'));
	nonces = new FileNonceCacheProvider({ directory: join(directory, 'nonces') });
	consumption = createMandateConsumptionStore({ directory: join(directory, 'uses') });
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const AMOUNT = { type: 'payment.amount_range', currency: 'USD', max: 5000 };
const PAYEES = { type: 'payment.allowed_payees', allowed: [{ id: 'm1', name: 'Acme' }] };
/** Major units: 100.00 USD. */
const BUDGET = { type: 'payment.budget', currency: 'USD', max: 100 };
const closed = (amount: unknown = 1999, changes: Record<string, unknown> = {}) => ({
	vct: 'mandate.payment.1',
	transaction_id: 'tx-1',
	payee: { id: 'm1', name: 'Acme' },
	payment_amount: { amount, currency: 'USD' },
	payment_instrument: { id: 'card-1', type: 'card' },
	...changes,
});

async function issue(constraints: unknown[] = [AMOUNT, PAYEES], type = 'payment', from?: string) {
	const organisation = from ?? (await seedOrganisationDid(world, customerA));
	const agent = await service.register(customerA, { name: 'buyer', network: 'testnet', actsForDid: organisation });
	const issued = await service.grantAuthority(customerA, agent.agentId, {
		grantType: 'mandate',
		mandate: { type, constraints },
	});
	return { organisation, agent, grantId: issued.grant.id, token: issued.credential.value as string };
}
type Issued = Awaited<ReturnType<typeof issue>>;

/** The agent's P-256 private key. Read at issuance time by the tests that rotate it. */
const agentKey = async (did: string) =>
	world.privateKeyFor((await resolveDidKeys(engine, did)).keys.find((k) => k.alg === 'ES256')?.jwk as never);

let counter = 0;
async function pay(
	mandate: Issued,
	transaction: unknown = closed(),
	options: Partial<PresentationOptions> & { input?: Partial<MandateVerificationInput>; token?: string } = {}
) {
	const nonce = options.nonce ?? `n-${++counter}`;
	const presentation = await presentMandate(options.token ?? mandate.token, await agentKey(mandate.agent.did), {
		bind: transaction,
		...options,
		nonce,
	});
	return verifyOpenMandate({
		presentation,
		audience: AUDIENCE,
		nonce,
		issuerPublicJwk: (await resolveDidKeys(engine, mandate.organisation)).keys[0]?.jwk as never,
		agentKeys: (await resolveDidKeys(engine, mandate.agent.did)).keys.map((key) => key.jwk),
		closedMandate: transaction as never,
		consumeNonce: (value) => nonces.consume(value, 300),
		readStatus: (uri, index) => engine.getTokenStatus!(uri, index),
		consumption,
		...options.input,
	});
}

describe('Key Binding JWT and transaction_data', () => {
	it('accepts a mandate presented by its agent for one transaction', async () => {
		const mandate = await issue();
		expect(await pay(mandate)).toMatchObject({
			ok: true,
			reasons: [],
			vct: 'mandate.payment.open.1',
			issuer: mandate.organisation,
			subject: mandate.agent.did,
		});
	});

	it('requires transaction_data, which the toolkit alone does not', async () => {
		const mandate = await issue();
		const presentation = await presentMandate(mandate.token, await agentKey(mandate.agent.did), {
			nonce: 'n',
			bind: null,
		});
		const toolkit = await verifyOpenPaymentMandatePresentation({
			token: presentation,
			issuerPublicJwk: (await resolveDidKeys(engine, mandate.organisation)).keys[0]?.jwk as never,
			expectedAudience: AUDIENCE,
			expectedNonce: 'n',
		});
		expect(toolkit.keyBinding.transaction_data).toBeUndefined();
		expect((await pay(mandate, closed(), { bind: null })).reasons).toEqual(['transaction_data_required']);
	});

	it('refuses a closed mandate other than the one the agent signed for', async () => {
		const result = await pay(await issue(), closed(), { bind: closed(1999, { transaction_id: 'other' }) });
		expect(result.reasons).toEqual(['closed_mandate_not_bound_by_kb_jwt']);
	});

	it('refuses the bare mandate, the wrong audience, the wrong nonce and an old presentation', async () => {
		const mandate = await issue();
		const old = { iat: Math.floor(Date.now() / 1000) - 600 };
		const results = [
			await pay(mandate, closed(), { input: { presentation: mandate.token } }),
			await pay(mandate, closed(), { aud: 'did:web:someone.else' }),
			await pay(mandate, closed(), { input: { nonce: 'another' } }),
			await pay(mandate, closed(), old),
		];
		for (const result of results) expect(result.reasons[0]).toMatch(/^presentation_invalid: /);
	});

	it('refuses an altered mandate, and one not signed by the issuer’s key', async () => {
		const mandate = await issue();
		const [header, body, signature] = (mandate.token.split('~')[0] as string).split('.');
		const payload = JSON.parse(Buffer.from(body as string, 'base64url').toString());
		payload.constraints[0].max = 999999;
		const token = `${header}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}~`;
		expect((await pay(mandate, closed(), { token })).reasons[0]).toMatch(/^presentation_invalid/);
		const stranger = await issue();
		const issuerPublicJwk = (await resolveDidKeys(engine, stranger.organisation)).keys[0]?.jwk as never;
		expect((await pay(mandate, closed(), { input: { issuerPublicJwk } })).ok).toBe(false);
	});
});

describe('the cnf key is the agent DID’s key', () => {
	it('refuses a mandate bound to a key the agent’s DID document does not list', async () => {
		const mandate = await issue();
		const stranger = await service.register(customerA, { name: 'stranger', network: 'testnet' });
		const agentKeys = (await resolveDidKeys(engine, stranger.did)).keys.map((key) => key.jwk);
		expect((await pay(mandate, closed(), { input: { agentKeys } })).reasons).toEqual(['cnf_not_an_agent_key']);
	});

	it('refuses a mandate bound to a key the agent has since rotated', async () => {
		const mandate = await issue();
		const key = await agentKey(mandate.agent.did);
		await service.rotateKey(customerA, mandate.agent.agentId, { keyId: 'key-1', confirm: true });
		const presentation = await presentMandate(mandate.token, key, { nonce: 'n', bind: closed() });
		const result = await pay(mandate, closed(), { nonce: 'n', input: { presentation } });
		expect(result.reasons).toEqual(['cnf_not_an_agent_key']);
	});
});

describe('nonces are single use', () => {
	it('refuses a replayed presentation, and lets exactly one of several at once through', async () => {
		const mandate = await issue([AMOUNT, BUDGET]);
		expect((await pay(mandate, closed(100), { nonce: 'once' })).ok).toBe(true);
		expect((await pay(mandate, closed(100), { nonce: 'once' })).reasons).toEqual(['nonce_already_used']);
		const burst = await Promise.all(
			Array.from({ length: 10 }, () => pay(mandate, closed(100), { nonce: 'burst' }))
		);
		expect(burst.filter((result) => result.ok)).toHaveLength(1);
	});

	it('does not spend the nonce of a presentation that was never valid', async () => {
		const mandate = await issue();
		expect((await pay(mandate, closed(), { nonce: 'mine', bind: null })).ok).toBe(false);
		expect((await pay(mandate, closed(), { nonce: 'mine' })).ok).toBe(true);
	});
});

describe('constraints', () => {
	it.each([
		['over the cap', closed(5001), /exceeds maximum 5000/],
		['in another currency', closed(1, { payment_amount: { amount: 1, currency: 'EUR' } }), /Currency mismatch/],
		['an amount that is not a number', closed('1'), /Malformed payment_amount/],
		['a negative amount', closed(-1), /Malformed payment_amount/],
		['to another payee', closed(1, { payee: { id: 'm2', name: 'Acme' } }), /not in allowed list/],
	])('refuses a payment %s', async (_label, transaction, reason) => {
		const result = await pay(await issue(), transaction);
		expect(result.ok).toBe(false);
		expect(result.reasons.join(' ')).toMatch(reason);
	});

	it('matches a payee by id, or by name and website, and never by name alone', async () => {
		const payees = (allowed: object) => [AMOUNT, { type: 'payment.allowed_payees', allowed: [allowed] }];
		const shop = { name: 'Acme', website: 'https://acme.example' };
		const transaction = closed(1, { payee: shop });
		expect((await pay(await issue(payees(shop)), transaction)).ok).toBe(true);
		expect((await pay(await issue(payees({ name: 'Acme' })), transaction)).reasons).toEqual([
			'Payee Acme not in allowed list',
		]);
	});

	it('holds the budget across payments, in major units', async () => {
		const mandate = await issue([AMOUNT, BUDGET]);
		expect((await pay(mandate, closed(5000))).ok).toBe(true);
		expect((await pay(mandate, closed(4000))).ok).toBe(true);
		expect((await pay(mandate, closed(1001))).reasons.join()).toMatch(/Cumulative spend 10001 exceeds budget/);
		// The refused payment was not counted
		expect((await pay(mandate, closed(1000))).ok).toBe(true);
	});

	it('counts occurrences, and does not enforce the frequency', async () => {
		const recurrence = { type: 'payment.agent_recurrence', frequency: 'MONTHLY', max_occurrences: 2 };
		const mandate = await issue([AMOUNT, BUDGET, recurrence]);
		// Twice in the same second, although the mandate says monthly: count only, as in AP2 itself
		expect((await pay(mandate, closed(1))).ok).toBe(true);
		expect((await pay(mandate, closed(1))).ok).toBe(true);
		expect((await pay(mandate, closed(1))).reasons).toEqual(['Maximum occurrences exceeded: 2 >= 2']);
	});

	it('holds the payment to a window of dates, and refuses one that gives no date', async () => {
		const window = { type: 'payment.execution_date', not_before: '2027-01-01', not_after: '2027-01-31' };
		const mandate = await issue([AMOUNT, BUDGET, window]);
		expect((await pay(mandate, closed(1))).reasons).toEqual(['execution_date_required']);
		for (const execution_date of ['2027-02-01', '2026-12-31', '', null, 20270115])
			expect((await pay(mandate, closed(1, { execution_date }))).ok).toBe(false);
		expect((await pay(mandate, closed(1, { execution_date: '2027-01-15' }))).ok).toBe(true);
	});

	it('refuses a recurrence without a budget, which Studio lets a customer ask for', async () => {
		const mandate = await issue([AMOUNT, { type: 'payment.agent_recurrence', frequency: 'WEEKLY' }]);
		expect((await pay(mandate, closed(1))).reasons).toEqual([
			'payment.agent_recurrence requires payment.budget constraint',
		]);
	});

	it('checks a checkout mandate against the merchant’s checkout, once', async () => {
		const merchant = { id: 'm1', name: 'Acme' };
		const mandate = await issue([{ type: 'checkout.allowed_merchants', allowed: [merchant] }], 'checkout');
		const shop = generateKeyPairSync('ed25519');
		const merchantPublicJwk = shop.publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
		const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
		const checkout = (by: object, changes: { exp?: number; alg?: string } = {}) => {
			const body = { id: 'c1', merchant: by, line_items: [], status: 'ready_for_payment', currency: 'USD' };
			const input = `${b64({ alg: changes.alg ?? 'EdDSA' })}.${b64({ ...body, exp: changes.exp })}`;
			return `${input}.${sign(null, Buffer.from(input) as never, shop.privateKey).toString('base64url')}`;
		};
		const buy = (jwt: string, key: Record<string, unknown> | undefined = merchantPublicJwk) =>
			pay(
				mandate,
				{ vct: 'mandate.checkout.1', checkout_jwt: jwt, checkout_hash: sha256Base64Url(jwt) },
				{ input: { checkoutJwt: jwt, merchantPublicJwk: key } }
			);
		const signed = checkout(merchant);
		const stranger = generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
		for (const result of [
			await buy(`${signed.slice(0, signed.lastIndexOf('.'))}.c2ln`),
			await buy(signed, stranger),
			await buy(signed, {}),
			await buy(checkout(merchant, { alg: 'none' })),
			await buy(checkout(merchant, { exp: 1 })),
		])
			expect(result.reasons).toEqual(['checkout_jwt_not_signed_by_merchant']);
		expect((await buy(checkout({ id: 'm2', name: 'Acme' }))).reasons.join()).toMatch(/not in allowed list/);
		expect((await buy(checkout(merchant))).ok).toBe(true);
		expect((await buy(checkout(merchant))).reasons).toEqual(['mandate_already_used']);
	});
});

describe('consumption is reserved atomically', () => {
	it('never overspends a budget when payments arrive together', async () => {
		const mandate = await issue([AMOUNT, BUDGET]);
		const results = await Promise.all(Array.from({ length: 12 }, () => pay(mandate, closed(3000))));
		// 100.00 USD holds three payments of 30.00
		expect(results.filter((result) => result.ok)).toHaveLength(3);
		const { status } = results[0] as { status: { uri: string; idx: number } };
		expect(await consumption.getContext(`${mandate.organisation} ${status.uri}#${status.idx}`)).toMatchObject({
			total_amount: 9000,
			total_uses: 3,
		});
	});

	it('lets a mandate with no budget or recurrence be used once', async () => {
		const mandate = await issue();
		const results = await Promise.all(Array.from({ length: 5 }, () => pay(mandate)));
		expect(results.filter((result) => result.ok)).toHaveLength(1);
		expect((await pay(mandate)).reasons).toEqual(['mandate_already_used']);
	});

	it('refuses the payment when the store fails', async () => {
		const broken = { checkAndRecordUse: () => Promise.reject(new Error('down')) };
		const result = await pay(await issue(), closed(), { input: { consumption: broken } });
		expect(result.reasons).toEqual(['consumption_unavailable: down']);
	});
});

describe('single hop', () => {
	it('refuses to issue a mandate that asks for re-delegation', () => {
		const verdict = validateOpenMandateRequest({
			type: 'payment',
			constraints: [AMOUNT],
			delegateTo: 'did:cheqd:testnet:sub',
		});
		expect(verdict).toMatchObject({ ok: false, error: expect.stringMatching(/Single hop only/) });
	});

	it('refuses a chained presentation, and one by a sub-agent', async () => {
		const mandate = await issue();
		const sub = await service.register(customerA, { name: 'sub', network: 'testnet' });
		const hop = await presentMandate(mandate.token, await agentKey(mandate.agent.did), {
			nonce: 'hop',
			bind: closed(),
		});
		const [root, binding] = hop.split('~');
		const chained = `${root}~~${binding}~${binding}`;
		expect((await pay(mandate, closed(), { nonce: 'n', input: { presentation: chained } })).reasons).toEqual([
			'chained_mandate_not_supported',
		]);
		const bySub = await presentMandate(mandate.token, await agentKey(sub.did), { nonce: 'n', bind: closed() });
		const result = await pay(mandate, closed(), { nonce: 'n', input: { presentation: bySub } });
		expect(result.reasons[0]).toMatch(/^presentation_invalid/);
	});
});

describe('revocation through the mandate’s status list', () => {
	it('refuses a revoked mandate, which the toolkit alone does not notice', async () => {
		const mandate = await issue([AMOUNT, BUDGET]);
		expect((await pay(mandate, closed(1))).ok).toBe(true);
		await service.revokeAuthority(customerA, mandate.agent.agentId, mandate.grantId);
		expect((await pay(mandate, closed(1))).reasons).toEqual(['mandate_revoked']);
		const payload = JSON.parse(Buffer.from(mandate.token.split('.')[1] as string, 'base64url').toString());
		const context = { total_amount: 0, total_uses: 0 };
		const chain = PaymentMandateChain.parse([payload, closed(1) as never]);
		expect(chain.verify({ mandateContext: context })).toEqual([]);
	});

	it('fails closed when the list cannot be verified or read, or the mandate names none', async () => {
		const mandate = await issue();
		const readStatus = async () => ({ status: 0, verified: false });
		expect((await pay(mandate, closed(), { input: { readStatus } })).reasons).toEqual([
			'mandate_status_unverified',
		]);
		const failing = () => Promise.reject(new Error('down'));
		expect((await pay(mandate, closed(), { input: { readStatus: failing } })).reasons).toEqual([
			'mandate_status_unverified',
		]);
	});

	it('keeps counting when the expiry is changed, however often, and for a mandate used up before', async () => {
		const mandate = await issue([AMOUNT, BUDGET]);
		const changeExpiry = async (days: number) => {
			const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
			const grant = { agentId: mandate.agent.agentId, id: mandate.grantId };
			const changed = await service.changeGrantExpiry(customerA, grant.agentId, grant.id, { expiresAt });
			return { ...mandate, token: changed.credential.value as string };
		};
		expect((await pay(mandate, closed(5000))).ok).toBe(true);
		const second = await changeExpiry(1);
		expect((await pay(mandate, closed(1))).reasons).toEqual(['mandate_revoked']);
		expect((await pay(second, closed(4000))).ok).toBe(true);
		const third = await changeExpiry(2);
		expect((await pay(third, closed(1001))).reasons.join()).toMatch(/Cumulative spend 10001 exceeds budget/);
		expect((await pay(third, closed(1000))).ok).toBe(true);
	});

	it('counts two mandates of one issuer apart', async () => {
		const one = await issue();
		const two = await issue([AMOUNT, PAYEES], 'payment', one.organisation);
		expect((await pay(one)).ok).toBe(true);
		expect((await pay(two)).ok).toBe(true);
	});
});

describe('issuance', () => {
	it('signs through the engine: the issuer’s private key is never handed to Studio code', async () => {
		const { organisation } = await issue();
		expect(world.signCalls.some((call) => call.did === organisation && call.alg === 'EdDSA')).toBe(true);
	});

	it('can use any signer: the SD-JWT helper has no engine dependency', async () => {
		const agent = await service.register(customerA, { name: 'x', network: 'testnet' });
		const key = (await resolveDidKeys(engine, agent.did)).keys[0];
		const signer = didSigner(engine, customerA, agent.did, key as never);
		expect((await issueSdJwtVc(signer, { iss: agent.did, vct: 'x' })).endsWith('~')).toBe(true);
	});
});
