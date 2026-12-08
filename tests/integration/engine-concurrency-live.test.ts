import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createTestDatabase, type TestDatabase } from './helpers/credo-database.js';

/**
 * OPT-IN live test: parallel ledger writes for ONE customer on the cheqd TESTNET, through both identity engines at
 * once, and recovery after the RPC node fails. It spends testnet CHEQ. It is skipped unless both are set, and it never
 * prints or writes the key:
 *
 *   CREDO_TEST_DATABASE_URL         superuser URL of a disposable Postgres (as for credo-engine.test.ts)
 *   CREDO_LIVE_PAYER_PRIVATE_KEY    64 hex characters: the private key of a FUNDED testnet account (secp256k1)
 *   CREDO_LIVE_TESTNET_RPC_URL      optional, defaults to https://rpc.cheqd.network:443
 *   CONCURRENT_WRITES               optional, total across both engines, defaults to 20
 *
 *   npx tsx --import ./tests/integration/hooks/register-credo.mjs --test tests/integration/engine-concurrency-live.test.ts
 *
 * A run of 20 cost about 21,000 testnet CHEQ in December 2026 (two DIDs and 24 resources at the oracle price).
 *
 * Both engines use Studio's own per-payer lock with its production settings. The RPC node is reached through a proxy
 * in this process, which counts the transactions sent and can fail on demand.
 */
const adminUrl = process.env.CREDO_TEST_DATABASE_URL;
const payerKey = process.env.CREDO_LIVE_PAYER_PRIVATE_KEY;
const skip =
	adminUrl && payerKey ? false : 'set CREDO_TEST_DATABASE_URL and CREDO_LIVE_PAYER_PRIVATE_KEY to run this live test';
const rpcUrl = process.env.CREDO_LIVE_TESTNET_RPC_URL || 'https://rpc.cheqd.network:443';
const writes = Number(process.env.CONCURRENT_WRITES || 20);

type EngineName = 'credo' | 'veramo';
type Mode = 'up' | 'down' | 'oracle-down';

/** Forwards JSON-RPC to the real node. `down` drops every connection; `oracle-down` fails price queries only. */
class RpcProxy {
	mode: Mode = 'up';
	broadcasts = 0;
	failed = 0;
	private server?: Server;

	async start(): Promise<string> {
		this.server = createServer(async (request, response) => {
			const chunks: Buffer[] = [];
			for await (const chunk of request) chunks.push(chunk as Buffer);
			const body = Buffer.concat(chunks).toString();
			const isOracle = body.includes('/cheqd.oracle.');
			if (this.mode === 'down' || (this.mode === 'oracle-down' && isOracle)) {
				this.failed++;
				if (this.mode === 'down') request.socket.destroy();
				else response.writeHead(503).end();
				return;
			}
			if (/"method":"broadcast_tx/.test(body)) this.broadcasts++;
			try {
				const answer = await fetch(new URL(request.url ?? '/', rpcUrl), {
					method: request.method,
					headers: { 'content-type': 'application/json' },
					body: request.method === 'POST' ? body : undefined,
				});
				response.writeHead(answer.status, { 'content-type': 'application/json' });
				response.end(Buffer.from(await answer.arrayBuffer()));
			} catch {
				response.writeHead(502).end();
			}
		});
		await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
		return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
	}

	stop() {
		this.server?.closeAllConnections();
		this.server?.close();
	}
}

describe('parallel writes for one customer through both engines (live testnet)', { skip }, () => {
	const proxy = new RpcProxy();
	const customer = { customerId: randomUUID() } as never;
	let db: TestDatabase;
	// biome-ignore lint/suspicious/noExplicitAny: Studio's modules are imported dynamically, after the environment is set
	let studio: any, generateDidDoc: any, engines: Record<EngineName, any>;
	const dids: Record<EngineName, string> = { credo: '', veramo: '' };

	before(async () => {
		db = await createTestDatabase(adminUrl as string, { rpcUrl: await proxy.start() });
		process.env.RESOLVER_URL ||= 'https://resolver.cheqd.net/1.0/identifiers/';
		studio = db.studio;
		await db.insertCustomer((customer as { customerId: string }).customerId, 'parallel');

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
		key.customer = customer;
		await studio.Connection.instance.dbConnection.getRepository(studio.KeyEntity).insert(key);
		const account = await studio.PaymentAccountService.instance.create('testnet', true, customer, key);
		console.log(`live test payer account: ${account.address}`);

		const { PostgresIdentityService } = await import('../../src/services/identity/providers/studio/postgres.js');
		const { defaultEngineFactories } = await import('../../src/services/identity/engine/engine-router.js');
		({ generateDidDoc } = await import('../../src/helpers/helpers.js'));
		engines = { credo: studio.engine, veramo: defaultEngineFactories.veramo(new PostgresIdentityService()) };
	});

	after(async () => {
		proxy.stop();
		await db?.teardown();
	});

	/** Publishes a small resource: the cheapest write that takes the same payer, lock and oracle fee path. */
	function write(engine: EngineName): Promise<string> {
		const id = randomUUID();
		const payload = {
			collectionId: dids[engine].split(':')[3],
			id,
			name: `parallel-${id}`,
			resourceType: 'ConcurrencyTest',
			version: '',
			alsoKnownAs: [],
			data: new TextEncoder().encode(JSON.stringify({ id })),
		};
		return engines[engine].createResource('testnet', payload, customer).then((done: unknown) => {
			assert.ok(done, 'the engine reported no success');
			return id;
		});
	}

	it('creates one DID on each engine', async () => {
		dids.credo = (await engines.credo.createDid('testnet', { id: '' }, customer)).did;
		const key = await engines.veramo.createKey('Ed25519', customer);
		const document = generateDidDoc({
			verificationMethod: 'Ed25519VerificationKey2020',
			verificationMethodId: 'key-1',
			methodSpecificIdAlgo: 'uuid',
			network: 'testnet',
			publicKey: key.publicKeyHex,
		});
		dids.veramo = (await engines.veramo.createDid('testnet', document, customer)).did;
	});

	it(`${writes} parallel writes, half on each engine, with no sequence mismatch`, async () => {
		const startedAt = Date.now();
		const sentBefore = proxy.broadcasts;
		let refused = 0;
		const outcomes = await Promise.all(
			Array.from({ length: writes }, async (_, i) => {
				const engine: EngineName = i % 2 === 0 ? 'credo' : 'veramo';
				for (;;) {
					try {
						return { engine, id: await write(engine) };
					} catch (error) {
						// The lock's bounded wait: nothing was sent and the API answers 503 with Retry-After, so do as a
						// caller would. Anything else is a failure.
						if ((error as { code?: string }).code === 'LedgerUnavailable') {
							refused++;
							continue;
						}
						const message = String((error as Error)?.message ?? error);
						console.log(`failed (${engine}, ${Date.now() - startedAt} ms): ${message}`);
						return { engine, error: message };
					}
				}
			})
		);
		const failed = outcomes.filter((outcome) => outcome.error);
		for (const engine of ['credo', 'veramo']) {
			const own = outcomes.filter((outcome) => outcome.engine === engine);
			console.log(`${engine}: ${own.filter((o) => o.id).length} of ${own.length} written`);
		}
		console.log(
			`${proxy.broadcasts - sentBefore} transactions sent, ${refused} attempts refused by the lock's time limit, ` +
				`${Date.now() - startedAt} ms in all`
		);
		assert.equal(failed.filter((o) => /sequence/i.test(o.error ?? '')).length, 0, 'account sequence mismatch');
		assert.equal(failed.length, 0, `${failed.length} of ${writes} writes failed`);
	});

	for (const mode of ['oracle-down', 'down'] as const) {
		it(`both engines fail without sending a transaction while the RPC is ${mode}, and then recover`, async () => {
			const sentBefore = proxy.broadcasts;
			const failedBefore = proxy.failed;
			proxy.mode = mode;
			try {
				const [credo, earlier] = await Promise.allSettled([write('credo'), write('veramo')]);
				for (const [engine, result] of Object.entries({ credo, veramo: earlier })) {
					const reason =
						result.status === 'rejected' ? `: ${String(result.reason?.message).slice(0, 200)}` : '';
					console.log(`${mode}: ${engine} ${result.status}${reason}`);
				}
				assert.equal(credo.status, 'rejected');
				assert.equal(earlier.status, 'rejected');
				assert.ok(proxy.failed > failedBefore, 'the failure must have been reached');
				assert.equal(proxy.broadcasts, sentBefore, 'nothing may be sent without a fee');
			} finally {
				proxy.mode = 'up';
			}
			// Same process, same engines: nothing cached from the failure may stop the next write
			await Promise.all([write('credo'), write('veramo')]);
		});
	}
});
