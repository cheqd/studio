/**
 * Replays the recorded fixtures against this checkout of Studio, in process. It is the isolation suite's harness: the
 * real app, migrations, auth rules and Credo engine on a throwaway Postgres, with the ledger stubbed. No network, no
 * secrets, so it runs on every push. `lib/in-process.ts` lists the steps that need a ledger and the known differences.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { fileURLToPath } from 'node:url';
import { credoCalls, startHarness, type Harness } from '../../tenant-isolation/harness/app.js';
import { readEnv } from '../lib/config';
import { compare, loadFixtures, runScenario, type Comparison } from '../lib/engine';
import { KNOWN_DIFFERENCES, NEEDS_LEDGER } from '../lib/in-process';
import { buildScenario } from '../lib/scenario';

const cfg = readEnv(
	{ CONTRACT_ALLOW_MUTATIONS: 'true', CONTRACT_ALLOW_LEDGER_WRITES: 'true' },
	fileURLToPath(new URL('../fixtures', import.meta.url))
);
const fixtures = loadFixtures(cfg.fixturesDir);
const recorded = new Set(fixtures.map((f) => f.stepId));
const steps = buildScenario().filter((s) => recorded.has(s.id) && !(s.id in NEEDS_LEDGER));

let h: Harness;
let comparisons: Comparison[] = [];

/** Makes tenant A look like the account the fixtures were recorded with: new, with no artefacts and two addresses. */
async function prepareAccount() {
	const { customerId, kid } = h.tenantA;
	for (const table of ['issuedCredential', 'resource', 'agent', 'identifier', 'operation', 'paymentAccount']) {
		await h.query(`DELETE FROM "${table}" WHERE "customerId" = $1`, [customerId]);
	}
	for (const [namespace, fill] of Object.entries({ mainnet: 'q', testnet: 'p' })) {
		await h.query(
			`INSERT INTO "paymentAccount" ("address","namespace","isDefault","createdAt","customerId","kid") VALUES ($1,$2,true,now(),$3,$4)`,
			[`cheqd1${fill.repeat(38)}`, namespace, customerId, kid]
		);
	}
	const { paymentProviderId } = (fixtures.find((f) => f.stepId === 'key-create')?.exchange.response.body as any)
		.customer;
	// Milliseconds, as Studio writes it: some queries match the customer on every column, as read into a JavaScript date
	await h.query(
		`UPDATE "customer" SET "name" = $2, "email" = $2, "paymentProviderId" = $3, "updatedAt" = date_trunc('milliseconds', now()) WHERE "customerId" = $1`,
		[customerId, 'contract@example.com', paymentProviderId]
	);
}

/** A DID resolves to the last document written for it, and to nothing before that. */
function resolveWrittenDid(_agent: unknown, did: string) {
	const written = credoCalls
		.map((call) => (call.args[0] as { didDocument?: { id: string } }).didDocument)
		.filter((document) => document?.id === did)
		.at(-1);
	return {
		didDocument: written ?? null,
		didDocumentMetadata: {},
		didResolutionMetadata: written ? {} : { error: 'notFound' },
	};
}

beforeAll(async () => {
	h = await startHarness();
	await prepareAccount();
	h.stubVeramo('resolveDid', resolveWrittenDid);
	const results = await runScenario(steps, {
		baseUrl: h.baseUrl,
		apiKey: h.tenantA.apiKey,
		vars: cfg.vars,
		pin: cfg.pin,
		allow: cfg.allow,
	});
	// New response fields are compatible; removed, changed and re-typed ones are not
	comparisons = compare(results, fixtures, 'additive');
});
afterAll(async () => {
	await h?.close();
});

describe('recorded fixtures against this Studio', () => {
	it.each(steps.map((s) => [s.id, s.description]))('%s: %s', (id) => {
		const comparison = comparisons.find((c) => c.stepId === id);
		const known = KNOWN_DIFFERENCES[id] ?? [];
		const label = (d: { kind: string; path: string }) => `${d.kind} ${d.path}`;
		// Skipped is a failure here: an earlier step did not produce what this one needs
		expect({ ran: comparison?.outcome !== 'skipped', reason: comparison?.reason }).toEqual({
			ran: true,
			reason: undefined,
		});
		expect(comparison?.differences.filter((d) => !known.includes(label(d)))).toEqual([]);
		expect(comparison?.differences.map(label).sort()).toEqual([...known].sort());
	});

	it('lists only recorded steps as needing a ledger or as known differences', () => {
		const listed = [...Object.keys(NEEDS_LEDGER), ...Object.keys(KNOWN_DIFFERENCES)];
		expect(listed.filter((id) => !recorded.has(id))).toEqual([]);
	});
});
