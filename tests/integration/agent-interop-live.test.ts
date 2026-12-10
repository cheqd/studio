import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createHash, createPrivateKey, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { DelegationCredentialVerifier, generateRequestProof } from '@kya-os/mcp';
import { NodeCryptoProvider } from '@kya-os/mcp/providers';
import { FileNonceCacheProvider, createLedgerAnchoredStatusListResolver } from '@cheqd/agent-identity';
import { createMandateConsumptionStore } from '@cheqd/agent-identity-ap2';
import { AUDIENCE, presentMandate } from '../helpers/ap2-presentation.js';
import { jwtPart, kyaOsRelyingParty, kyaOsTool, tamperJwt } from '../helpers/kya-os-verifier.js';
import { giveAgentOwnKey, makeAgentKey, type AgentHeldKey } from '../helpers/agent-own-key.js';
import { ed25519DidKey } from '../../src/services/agent/agent-own-keys.js';
import { createTestDatabase, type TestDatabase } from './helpers/credo-database.js';

/**
 * OPT-IN live test for gates T9 (KYA-OS) and T10 (AP2): Studio's agent service, its Postgres store and the Credo engine
 * write to the cheqd TESTNET, and relying parties built from `@kya-os/mcp` and `@cheqd/agent-identity-ap2` judge the
 * result from what the public resolver serves. It spends testnet CHEQ. Skipped unless both are set; the key is never
 * printed:
 *
 *   CREDO_TEST_DATABASE_URL         superuser URL of a disposable Postgres (as for credo-engine.test.ts)
 *   CREDO_LIVE_PAYER_PRIVATE_KEY    64 hex characters: the private key of a FUNDED testnet account (secp256k1)
 *   CREDO_LIVE_TESTNET_RPC_URL      optional, defaults to https://rpc.cheqd.network:443
 *   CREDO_LIVE_RESOLVER_URL         optional, defaults to https://resolver.cheqd.net/1.0/identifiers/
 *   AGENT_LIVE_ENVELOPED            optional, `1` to also run the case of Studio's enveloped Bitstring lists (2 more
 *                                   transactions). It does not change with agent keys
 *   AP2_VECTORS_OUT                 optional: write the AP2 presentations made here to this file, as the vectors that
 *                                   tests/unit/agent/ap2-vectors.test.ts replays. Public keys and signed tokens only
 *
 *   npx tsx --import ./tests/integration/hooks/register-credo.mjs --test tests/integration/agent-interop-live.test.ts
 *
 * About 14 transactions, 2 of them new DIDs. In December 2026 a run cost about 13,400 testnet CHEQ.
 */
const adminUrl = process.env.CREDO_TEST_DATABASE_URL;
const payerKey = process.env.CREDO_LIVE_PAYER_PRIVATE_KEY;
const skip =
	adminUrl && payerKey ? false : 'set CREDO_TEST_DATABASE_URL and CREDO_LIVE_PAYER_PRIVATE_KEY to run this live test';
const rpcUrl = process.env.CREDO_LIVE_TESTNET_RPC_URL || 'https://rpc.cheqd.network:443';
const resolverUrl = process.env.CREDO_LIVE_RESOLVER_URL || 'https://resolver.cheqd.net/1.0/identifiers/';
const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

describe('agent credentials on cheqd testnet, read by KYA-OS and AP2 verifiers (live)', { skip }, () => {
	let db: TestDatabase;
	// biome-ignore lint/suspicious/noExplicitAny: Studio's modules are imported dynamically by the helper
	let studio: any;
	// biome-ignore lint/suspicious/noExplicitAny: ditto
	let modules: any;
	// biome-ignore lint/suspicious/noExplicitAny: ditto
	let service: any;
	const alice = { customerId: randomUUID() } as never;
	let organisation = '';
	let agent: { agentId: string; did: string };
	let own: Awaited<ReturnType<typeof giveAgentOwnKey>>;
	let directory = '';
	const party = kyaOsRelyingParty(fetch, resolverUrl);

	/** The public resolver answers a moment after the transaction lands. */
	async function until<T>(read: () => Promise<T>, accept: (value: T) => boolean): Promise<T> {
		let last = await read();
		for (let attempt = 0; attempt < 40 && !accept(last); attempt++) {
			await new Promise((resolve) => setTimeout(resolve, 2000));
			last = await read();
		}
		return last;
	}
	const verify = (jwt: string) => party.verifier.verifyDelegationJwt(jwt);
	const accepted = (jwt: string) =>
		until(
			() => verify(jwt),
			(result) => result.valid
		);

	/** A DID's current keys, from the public resolver and not from Studio. */
	async function publicKeys(did: string) {
		const document = await until(
			() => party.didResolver.resolve(did),
			(found) => found !== null
		);
		assert.ok(document, `${did} resolves`);
		return modules.keysFromDidDocument(document) as { kid: string; alg: string; jwk: Record<string, string> }[];
	}
	/** The agent holds its keys in Studio; here they are read from the test database to act as the agent. */
	async function privateJwk(did: string, alg: 'ES256' | 'EdDSA') {
		const key = (await publicKeys(did)).find((candidate) => candidate.alg === alg);
		assert.ok(key);
		const rows = await db.query<{ kid: string; publicKeyHex: string; type: string }>(
			`SELECT "kid", "publicKeyHex", "type" FROM "key" WHERE "type" = $1`,
			[alg === 'ES256' ? 'Secp256r1' : 'Ed25519']
		);
		const x = Buffer.from(key.jwk.x, 'base64url').toString('hex');
		const row = rows.find((candidate) => candidate.publicKeyHex.includes(x));
		assert.ok(row, 'the key is in the test database');
		const store = new studio.PrivateKeyStore(
			studio.Connection.instance.dbConnection,
			new studio.SecretBox(process.env.EXTERNAL_DB_ENCRYPTION_KEY)
		);
		const { privateKeyHex } = await store.getKey({ alias: row.kid });
		const d = Buffer.from(privateKeyHex.slice(0, 64), 'hex').toString('base64url');
		return { kid: key.kid, jwk: { ...key.jwk, d } as Record<string, string> };
	}

	before(async () => {
		db = await createTestDatabase(adminUrl as string, { rpcUrl });
		process.env.RESOLVER_URL = resolverUrl;
		studio = db.studio;
		modules = {
			...(await import('../../src/services/agent/agent-service.js')),
			...(await import('../../src/services/agent/agent-store.js')),
			...(await import('../../src/services/agent/agent-keys.js')),
			...(await import('../../src/services/agent/agent-engine.js')),
			...(await import('../../src/services/agent/kya-os-delegation.js')),
			...(await import('../../src/services/agent/ap2-mandate.js')),
		};
		await db.insertCustomer((alice as { customerId: string }).customerId, 'alice');
		// Seeded by a migration in a real deployment; every issued credential refers to it
		await db.query(
			`INSERT INTO "credentialProvider" ("providerId", "name", "providerType", "metadata", "createdAt") VALUES ('studio', 'Studio', 'studio', '{}', now())`
		);
		const privateKeyHex = (payerKey as string).replace(/^0x/, '');
		assert.match(privateKeyHex, /^[0-9a-f]{64}$/i, 'CREDO_LIVE_PAYER_PRIVATE_KEY must be 64 hex characters');
		const ecdh = createECDH('secp256k1');
		ecdh.setPrivateKey(Buffer.from(privateKeyHex, 'hex'));
		const kid = ecdh.getPublicKey(undefined, 'compressed').toString('hex');
		const store = new studio.PrivateKeyStore(
			studio.Connection.instance.dbConnection,
			new studio.SecretBox(process.env.EXTERNAL_DB_ENCRYPTION_KEY)
		);
		await store.importKey({ alias: kid, type: 'Secp256k1', privateKeyHex });
		const key = new studio.KeyEntity(kid, 'Secp256k1', kid);
		key.kms = 'postgres';
		key.customer = alice;
		await studio.Connection.instance.dbConnection.getRepository(studio.KeyEntity).insert(key);
		const account = await studio.PaymentAccountService.instance.create('testnet', true, alice, key);
		console.log(`live test payer account: ${account.address}`);

		service = new modules.AgentService({
			store: new modules.TypeormAgentStore(),
			engineFor: async () => studio.engine,
			kyaOsDelegationsEnabled: () => true,
		});
		directory = await mkdtemp(join(tmpdir(), 'agent-live-'));
		organisation = (await studio.engine.createDid('testnet', { id: '' }, alice)).did;
		agent = await service.register(alice, { name: 'live', network: 'testnet', actsForDid: organisation });
		// The key a delegation names: the agent makes it and proves it, and Studio never holds it
		own = await giveAgentOwnKey(service, alice, agent.agentId);
		console.log(`organisation ${organisation}\nagent ${agent.did}`);
		await publicKeys(organisation);
	});

	after(async () => {
		if (directory) await rm(directory, { recursive: true, force: true });
		await db?.teardown();
	});

	describe('T9: KYA-OS delegation', () => {
		let grantId = '';
		let jwt = '';
		const delegate = async (expiresAt = inDays(1)) => {
			const grant = { grantType: 'delegation', scopes: ['read:invoices'], expiresAt };
			const issued = await service.grantAuthority(alice, agent.agentId, grant);
			return { id: issued.grant.id as string, jwt: issued.credential.value as string };
		};

		it('is accepted by @kya-os/mcp, which resolves the DID and the signed list from the public resolver', async () => {
			const issued = await service.grantAuthority(alice, agent.agentId, {
				grantType: 'delegation',
				scopes: ['read:invoices'],
				expiresAt: inDays(1),
			});
			grantId = issued.grant.id;
			jwt = issued.credential.value;
			const result = await accepted(jwt);
			assert.deepEqual(
				[result.valid, result.stage, result.checks],
				[true, 'complete', { basicValid: true, signatureValid: true, statusValid: true }],
				result.reason
			);
			const list = jwtPart(jwt, 1).vc.credentialStatus.statusListCredential;
			console.log(`status list ${list}`);
			const published = await (await fetch(list)).json();
			assert.equal(published.id, list);
			const bits = gunzipSync(Buffer.from(published.credentialSubject.encodedList.slice(1), 'base64url'));
			assert.equal(bits.length * 8, 131072);
			const open = await kyaOsTool(party, 'read:invoices', { trustedRootIssuers: [organisation] });
			assert.equal(await open(jwt), 'allowed');
			const inStudio = await studio.engine.verifyCredential(jwt, { verifyStatus: true }, alice);
			assert.equal(inStudio.verified, true, JSON.stringify(inStudio));
		});

		it('is refused a replacement list through the other routes', async () => {
			const list = new URL(jwtPart(jwt, 1).vc.credentialStatus.statusListCredential);
			const name = list.searchParams.get('resourceName') as string;
			const resource = { name, resourceType: 'BitstringStatusListCredential' };
			await assert.rejects(
				studio.engine.createUnencryptedBitstringStatusList(
					organisation,
					resource,
					{ statusPurpose: 'revocation', size: 1 },
					alice
				),
				{ code: 'status_list_managed' }
			);
			const collectionId = organisation.split(':')[3];
			const data = new Uint8Array([123, 125]);
			await assert.rejects(studio.engine.createResource('testnet', { ...resource, collectionId, data }, alice), {
				code: 'status_list_managed',
			});
		});

		it('is refused when a scope is added, or the agent is changed, after signing', async () => {
			const scope = tamperJwt(jwt, (p: any) =>
				p.vc.credentialSubject.delegation.constraints.scopes.push('admin')
			);
			const subject = tamperJwt(jwt, (p: any) => {
				p.sub =
					p.vc.credentialSubject.id =
					p.vc.credentialSubject.delegation.subjectDid =
						ed25519DidKey(makeAgentKey('Ed25519').jwk);
			});
			for (const forged of [scope, subject]) {
				const result = await verify(forged);
				assert.deepEqual([result.valid, result.code], [false, 'invalid_proof']);
			}
		});

		it('is bound to the agent’s own key: the library’s gate allows the agent and refuses anyone else', async () => {
			const crypto = new NodeCryptoProvider();
			const call = { q: 'invoices' };
			const open = await kyaOsTool(party, 'read:invoices', {
				trustedRootIssuers: [organisation],
				holderBinding: 'enforce',
			});
			const proofBy = (key: AgentHeldKey, did: string, args: object = call) =>
				generateRequestProof({
					identity: key.identity(did) as never,
					crypto,
					audience: open.audience,
					toolName: 'tool',
					args: args as never,
				});
			const thief = makeAgentKey('Ed25519');
			const good = await proofBy(own, own.didKey);
			const outcome = async (args: object) => {
				const answer = await open(jwt, { ...call, ...args });
				return typeof answer === 'string' ? answer : answer.error;
			};
			const outcomes = [
				await outcome({}),
				await outcome({ _kyaos_proof: good }),
				await outcome({ _kyaos_proof: good }),
				await outcome({ _kyaos_proof: await proofBy(thief, ed25519DidKey(thief.jwk)) }),
				await outcome({ q: 'other', _kyaos_proof: await proofBy(own, own.didKey) }),
			];
			console.log(`holder binding: ${outcomes.join(', ')}`);
			assert.deepEqual(outcomes, [
				'holder_binding_failed',
				'allowed',
				'holder_binding_failed',
				'holder_binding_failed',
				'holder_binding_failed',
			]);
			assert.equal(jwtPart(jwt, 1).vc.credentialSubject.delegation.metadata.agentDid, agent.did);
		});

		it('is replaced by an expiry change: the new one is accepted, the old one refused as revoked', async () => {
			const changed = await service.changeGrantExpiry(alice, agent.agentId, grantId, { expiresAt: inDays(7) });
			const old = await until(
				() => verify(jwt),
				(result) => !result.valid
			);
			assert.deepEqual([old.code, old.statusOutcome], ['delegation_revoked', 'revoked']);
			jwt = changed.credential.value;
			assert.equal((await accepted(jwt)).valid, true);
		});

		it('is refused once the grant is revoked', async () => {
			await service.revokeAuthority(alice, agent.agentId, grantId);
			const result = await until(
				() => verify(jwt),
				(value) => !value.valid
			);
			assert.deepEqual([result.code, result.statusOutcome], ['delegation_revoked', 'revoked']);
			const open = await kyaOsTool(party, 'read:invoices', {
				trustedRootIssuers: [organisation],
				holderBinding: 'enforce',
			});
			const proof = await generateRequestProof({
				identity: own.identity(own.didKey) as never,
				crypto: new NodeCryptoProvider(),
				audience: open.audience,
				toolName: 'tool',
				args: {},
			});
			assert.equal(((await open(jwt, { _kyaos_proof: proof })) as { error: string }).error, 'delegation_invalid');
			const inStudio = await studio.engine.verifyCredential(jwt, { verifyStatus: true }, alice);
			assert.deepEqual([inStudio.verified, inStudio.error?.errorCode], [false, 'revoked']);
		});

		it('is accepted until it expires, and refused after', async () => {
			const expiresAt = new Date(Date.now() + 60_000).toISOString();
			const issued = await delegate(expiresAt);
			assert.equal((await accepted(issued.jwt)).valid, true);
			const result = await until(
				() => verify(issued.jwt),
				(value) => !value.valid
			);
			assert.deepEqual([result.code, Date.now() >= Date.parse(expiresAt) - 1000], ['delegation_expired', true]);
		});

		/**
		 * Studio's other Bitstring lists, which wrap the credential in an envelope. KYA-OS cannot read them. The toolkit's
		 * ledger-anchored check can, until the list is first updated: it asks the resolver for the list's metadata, gets
		 * every version and refuses anything but one. It fails closed, for credentials that were not revoked too.
		 */
		it(
			'an enveloped Studio list is read by the toolkit’s ledger-anchored check only until its first update',
			{
				skip:
					process.env.AGENT_LIVE_ENVELOPED === '1'
						? false
						: 'set AGENT_LIVE_ENVELOPED=1 (2 more transactions)',
			},
			async () => {
				const name = `enveloped-${randomUUID().slice(0, 8)}`;
				await studio.engine.createUnencryptedBitstringStatusList(
					organisation,
					{ name, resourceType: 'BitstringStatusListCredential', version: '1.0' },
					{ statusPurpose: 'revocation', size: 1 },
					alice
				);
				const uri = `${resolverUrl}${organisation}?resourceName=${name}&resourceType=BitstringStatusListCredential`;
				const key = (await publicKeys(organisation)).find((candidate) => candidate.alg === 'EdDSA');
				const signer = modules.didSigner(studio.engine, alice, organisation, key);
				const [revokedLater, neverRevoked] = await Promise.all(
					[5, 6].map((index) =>
						modules.issueDelegationJwt(signer, {
							id: randomUUID(),
							issuerDid: organisation,
							agentDid: agent.did,
							scopes: ['read:invoices'],
							issuedAt: new Date(),
							expiresAt: new Date(inDays(1)),
							status: { uri, index },
						})
					)
				);
				const anchored = new DelegationCredentialVerifier({
					didResolver: party.didResolver,
					statusListResolver: createLedgerAnchoredStatusListResolver({
						expectedIssuerDid: organisation,
						resolvers: [resolverUrl.replace(/\/$/, '')],
						fetch: async (url) => {
							const response = await fetch(url);
							return { status: response.status, body: new Uint8Array(await response.arrayBuffer()) };
						},
						primitives: {
							sha256Hex: (bytes) => createHash('sha256').update(bytes).digest('hex'),
							gunzip: (bytes, maxOutputLength) => new Uint8Array(gunzipSync(bytes, { maxOutputLength })),
							decodeUtf8: (bytes) => new TextDecoder().decode(bytes),
						},
					}) as never,
				});
				const read = (jwt: string) => anchored.verifyDelegationJwt(jwt);
				const first = await until(
					() => read(revokedLater),
					(result) => result.valid
				);
				assert.equal(first.valid, true, first.reason);
				const strict = await verify(revokedLater);
				assert.deepEqual([strict.valid, strict.statusOutcome], [false, 'status_unresolvable']);
				await studio.engine.updateUnencryptedStatusList(
					organisation,
					'BitstringStatusList',
					{ indices: [5], statusListName: name, statusAction: 1 },
					alice
				);
				for (const jwt of [revokedLater, neverRevoked]) {
					const result = await until(
						() => read(jwt),
						(value) => !value.valid
					);
					assert.deepEqual([result.valid, result.statusOutcome], [false, 'status_unresolvable']);
				}
			}
		);

		it('is still accepted and refused correctly after the issuer’s key is replaced and the list updated again', async () => {
			// The library keeps the result of a signature check for a minute, so each check here is by a new relying party
			const check = (value: string) => kyaOsRelyingParty(fetch, resolverUrl).verifier.verifyDelegationJwt(value);
			const published = async (url: string) => (await (await fetch(url)).json()) as Record<string, any>;
			const before = await delegate();
			assert.equal((await accepted(before.jwt)).valid, true);
			const url = jwtPart(before.jwt, 1).vc.credentialStatus.statusListCredential;
			const set = (list: Record<string, any>) => {
				const bits = gunzipSync(Buffer.from(list.credentialSubject.encodedList.slice(1), 'base64url'));
				return Array.from({ length: 64 }, (_, i) => i).filter((i) => (bits[i >> 3] >> (7 - (i % 8))) & 1);
			};
			const revokedBefore = set(await published(url));
			assert.ok(revokedBefore.length >= 2);

			const { publicKeyHex } = await studio.engine.createKey('Ed25519', alice);
			const { didDocument } = await studio.engine.resolveDid(organisation, { fresh: true });
			const key = { fragment: 'key-3', type: 'Ed25519', publicKeyHex };
			await studio.engine.updateDid(modules.documentWithNewKey(didDocument, key, `${organisation}#key-2`), alice);
			const signedAgain = await until(
				() => published(url),
				(list) => list.proof.verificationMethod === `${organisation}#key-3`
			);
			assert.equal(signedAgain.proof.verificationMethod, `${organisation}#key-3`);
			assert.deepEqual(set(signedAgain), revokedBefore);

			const after = [await delegate(), await delegate(), await delegate()];
			for (const { jwt: value } of after) {
				assert.equal(jwtPart(value, 1).vc.credentialStatus.statusListCredential, url);
				const result = await until(
					() => check(value),
					(found) => found.valid
				);
				assert.equal(result.valid, true, result.reason);
			}
			for (const revoked of after.slice(0, 2)) {
				await service.revokeAuthority(alice, agent.agentId, revoked.id);
				const result = await until(
					() => check(revoked.jwt),
					(found) => !found.valid
				);
				assert.deepEqual([result.code, result.statusOutcome], ['delegation_revoked', 'revoked']);
			}
			const codes = [];
			for (const value of [
				...after.map((issued) => issued.jwt),
				tamperJwt(after[2].jwt, (p: any) => p.vc.credentialSubject.delegation.constraints.scopes.push('admin')),
				before.jwt,
			])
				codes.push((await check(value)).code ?? 'accepted');
			// The last was signed by the key that was replaced, so KYA-OS refuses it although it was never revoked
			assert.deepEqual(codes, [
				'delegation_revoked',
				'delegation_revoked',
				'accepted',
				'invalid_proof',
				'key_not_authorized',
			]);
			const entries = after
				.slice(0, 2)
				.map(({ jwt: value }) => Number(jwtPart(value, 1).vc.credentialStatus.statusListIndex));
			assert.deepEqual(set(await published(url)), [...revokedBefore, ...entries]);
			for (const [index, expected] of [false, false, true].entries()) {
				const inStudio = await studio.engine.verifyCredential(after[index].jwt, { verifyStatus: true }, alice);
				assert.equal(inStudio.verified, expected, JSON.stringify(inStudio.error));
			}
			console.log(`after the key change: ${codes.join(', ')}`);
		});
	});

	describe('T10: AP2 open mandate', () => {
		const closed = (amount: number, changes: object = {}) => ({
			vct: 'mandate.payment.1',
			transaction_id: 'tx-1',
			payee: { id: 'm1', name: 'Example Shop' },
			payment_amount: { amount, currency: 'USD' },
			payment_instrument: { id: 'card-1', type: 'card' },
			...changes,
		});
		const vectors: object[] = [];

		it('is accepted within its limits, refused outside them, and refused once revoked', async () => {
			let issued = await service.grantAuthority(alice, agent.agentId, {
				grantType: 'mandate',
				expiresAt: inDays(1),
				mandate: {
					type: 'payment',
					constraints: [
						{ type: 'payment.amount_range', currency: 'USD', max: 5000 },
						{ type: 'payment.budget', currency: 'USD', max: 100 },
						{ type: 'payment.allowed_payees', allowed: [{ id: 'm1', name: 'Example Shop' }] },
						{ type: 'payment.agent_recurrence', frequency: 'ON_DEMAND', max_occurrences: 4 },
					],
				},
			});
			const issuerKid = jwtPart(issued.credential.value.split('~')[0], 0).kid;
			const issuerPublicJwk = (await publicKeys(organisation)).find((key) => key.kid === issuerKid)?.jwk;
			const agentKeys = (await publicKeys(agent.did)).map((key) => key.jwk);
			const signing = await privateJwk(agent.did, 'ES256');
			const agentKey = createPrivateKey({ key: signing.jwk as never, format: 'jwk' });
			const nonces = new FileNonceCacheProvider({ directory: join(directory, 'nonces') });
			const consumption = createMandateConsumptionStore({ directory: join(directory, 'uses') });

			let counter = 0;
			const pay = async (
				label: string,
				transaction: object,
				options: { nonce?: string; bind?: unknown } = {}
			) => {
				const nonce = options.nonce ?? `n-${++counter}`;
				const now = Math.floor(Date.now() / 1000);
				const bind = options.bind === undefined ? transaction : options.bind;
				const presentation = await presentMandate(issued.credential.value, agentKey, { nonce, bind, iat: now });
				const result = await modules.verifyOpenMandate({
					presentation,
					audience: AUDIENCE,
					nonce,
					issuerPublicJwk,
					agentKeys,
					closedMandate: transaction,
					consumeNonce: (value: string) => nonces.consume(value, 300),
					readStatus: (uri: string, index: number) => studio.engine.getTokenStatus(uri, index),
					consumption,
				});
				vectors.push({ label, now, nonce, presentation, closedMandate: transaction, reasons: result.reasons });
				return result.reasons as string[];
			};
			let { uri, idx } = jwtPart(issued.credential.value.split('~')[0], 1).status.status_list;
			const reading = await until(
				() => studio.engine.getTokenStatus(uri, idx) as Promise<{ verified: boolean }>,
				(value) => value.verified
			);
			assert.deepEqual(reading, { status: 0, verified: true });

			assert.deepEqual(await pay('within every limit', closed(5000)), []);
			assert.deepEqual(await pay('replayed nonce', closed(100), { nonce: 'n-1' }), ['nonce_already_used']);
			assert.deepEqual(await pay('no transaction_data', closed(100), { bind: null }), [
				'transaction_data_required',
			]);
			assert.deepEqual(await pay('bound to another transaction', closed(100), { bind: closed(1) }), [
				'closed_mandate_not_bound_by_kb_jwt',
			]);
			assert.match((await pay('over the cap', closed(5001))).join(), /exceeds maximum 5000/);
			assert.match(
				(await pay('another payee', closed(1, { payee: { id: 'm2', name: 'Other' } }))).join(),
				/not in allowed list/
			);
			const together = await Promise.all([1, 2, 3, 4].map((n) => pay(`together ${n}`, closed(2500))));
			assert.equal(together.filter((reasons) => reasons.length === 0).length, 2, '50.00 left holds two of 25.00');
			assert.match((await pay('over the budget', closed(1))).join(), /exceeds budget limit 10000/);
			// The replacement counts on from the mandate it replaces
			issued = await service.changeGrantExpiry(alice, agent.agentId, issued.grant.id, { expiresAt: inDays(2) });
			({ uri, idx } = jwtPart(issued.credential.value.split('~')[0], 1).status.status_list);
			assert.match((await pay('over the budget after an expiry change', closed(1))).join(), /past spend: 10000/);
			assert.deepEqual(await pay('last use, zero amount', closed(0)), []);
			assert.match((await pay('over the count', closed(0))).join(), /Maximum occurrences exceeded: 4 >= 4/);

			await service.revokeAuthority(alice, agent.agentId, issued.grant.id);
			await until(
				() => studio.engine.getTokenStatus(uri, idx) as Promise<{ status: number }>,
				(value) => value.status === 1
			);
			assert.deepEqual(await pay('revoked', closed(0)), ['mandate_revoked']);

			if (process.env.AP2_VECTORS_OUT) {
				const file = { audience: AUDIENCE, issuerPublicJwk, agentKeys, vectors };
				await writeFile(process.env.AP2_VECTORS_OUT, `${JSON.stringify(file, null, '\t')}\n`);
			}
		});

		it('binds a mandate to the agent’s own P-256 key, which the agent alone presents', async () => {
			const p256 = await giveAgentOwnKey(service, alice, agent.agentId, 'P-256');
			const issued = await service.grantAuthority(alice, agent.agentId, {
				grantType: 'mandate',
				expiresAt: inDays(1),
				mandate: {
					type: 'payment',
					constraints: [
						{ type: 'payment.amount_range', currency: 'USD', max: 5000 },
						{ type: 'payment.allowed_payees', allowed: [{ id: 'm1', name: 'Example Shop' }] },
					],
				},
			});
			const token = issued.credential.value as string;
			const payload = jwtPart(token.split('~')[0], 1);
			assert.deepEqual(payload.cnf.jwk, p256.jwk);
			const issuerPublicJwk = (await publicKeys(organisation)).find(
				(key) => key.kid === jwtPart(token.split('~')[0], 0).kid
			)?.jwk;
			const nonces = new FileNonceCacheProvider({ directory: join(directory, 'own-nonces') });
			const consumption = createMandateConsumptionStore({ directory: join(directory, 'own-uses') });
			const transaction = closed(100);
			const pay = async (key: ReturnType<typeof createPrivateKey>, nonce: string) => {
				const presentation = await presentMandate(token, key, { nonce, bind: transaction });
				return (
					await modules.verifyOpenMandate({
						presentation,
						audience: AUDIENCE,
						nonce,
						issuerPublicJwk,
						agentKeys: [payload.cnf.jwk],
						closedMandate: transaction,
						consumeNonce: (value: string) => nonces.consume(value, 300),
						readStatus: (uri: string, index: number) => studio.engine.getTokenStatus(uri, index),
						consumption,
					})
				).reasons as string[];
			};
			const { uri, idx } = payload.status.status_list;
			await until(
				() => studio.engine.getTokenStatus(uri, idx) as Promise<{ verified: boolean }>,
				(value) => value.verified
			);
			const studioHeld = createPrivateKey({
				key: (await privateJwk(agent.did, 'ES256')).jwk as never,
				format: 'jwk',
			});
			const byStudioKey = await pay(studioHeld, 'own-1');
			assert.ok(byStudioKey.length > 0, 'a Key Binding JWT by the key in the agent’s DID is refused');
			assert.deepEqual(await pay(p256.privateKey, 'own-2'), []);
			await service.revokeAuthority(alice, agent.agentId, issued.grant.id);
			await until(
				() => studio.engine.getTokenStatus(uri, idx) as Promise<{ status: number }>,
				(value) => value.status === 1
			);
			assert.deepEqual(await pay(p256.privateKey, 'own-3'), ['mandate_revoked']);
			console.log(
				`own P-256 key: studio-held refused (${byStudioKey.join('; ')}), own accepted, revoked refused`
			);
		});
	});
});
