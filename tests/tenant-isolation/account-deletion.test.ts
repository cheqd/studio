import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { startHarness, type Harness } from './harness/app.js';

/**
 * Account deletion against a real database, through the same pipeline the self-service and admin routes use.
 *
 * Veramo's `credential`, `claim` and `message` tables name a subject or recipient identifier without belonging to any
 * customer, and their foreign keys to `identifier` do not cascade. A credential another account issued to one of this
 * account's DIDs therefore blocked the cascade from the customer row, and the deletion failed with a 500. Veramo's
 * `private-key` table has no foreign key at all, so private keys outlived the account they belonged to.
 */
let h: Harness;
let deleteCustomerAccount: typeof import('../../src/services/api/account-deletion.js').deleteCustomerAccount;
let liveDeps: typeof import('../../src/services/api/account-deletion-live-deps.js').liveAccountDeletionDeps;
const credentialHash = `hash-${randomUUID()}`;

const count = async (sql: string, params: unknown[]) => Number((await h.query(sql, params))[0].count);

beforeAll(async () => {
	h = await startHarness();
	({ deleteCustomerAccount } = await import('../../src/services/api/account-deletion.js'));
	({ liveAccountDeletionDeps: liveDeps } = await import('../../src/services/api/account-deletion-live-deps.js'));
	const { LogToHelper } = await import('../../src/middleware/auth/logto-helper.js');
	jest.spyOn(LogToHelper.prototype, 'deleteUser').mockResolvedValue({ status: 200, error: '', data: {} } as never);

	const { tenantA: a, tenantB: b } = h;
	// B issued a credential to A's DID; Veramo keeps it with a claim, and a message from B to A
	await h.query(
		`INSERT INTO "credential" ("hash","raw","issuanceDate","context","type","issuerDid","subjectDid") VALUES ($1,'{}',now(),'[]','[]',$2,$3)`,
		[credentialHash, b.did, a.did]
	);
	await h.query(
		`INSERT INTO "claim" ("hash","issuanceDate","context","credentialType","value","type","isObj","issuerDid","subjectDid","credentialHash","customerId") VALUES ($1,now(),'[]','[]','"x"','name',false,$2,$3,$4,$5)`,
		[`claim-${randomUUID()}`, b.did, a.did, credentialHash, b.customerId]
	);
	await h.query(
		`INSERT INTO "message" ("id","saveDate","updateDate","fromDid","toDid") VALUES ($1,now(),now(),$2,$3), ($4,now(),now(),$3,$2)`,
		[`msg-${randomUUID()}`, b.did, a.did, `msg-${randomUUID()}`]
	);
	// Both accounts' private keys, held by Veramo's key store under the key id
	for (const t of [a, b]) {
		await h.query(`INSERT INTO "private-key" ("alias","type","privateKeyHex") VALUES ($1,'Ed25519',$2)`, [
			t.kid,
			'00'.repeat(32),
		]);
	}
}, 120_000);
afterAll(async () => h && h.close());

describe('account deletion', () => {
	it('deletes an account holding data, including a credential another account issued to its DID', async () => {
		const { tenantA: a } = h;
		const customer = (await h.query('SELECT * FROM "customer" WHERE "customerId" = $1', [a.customerId]))[0];

		const result = await deleteCustomerAccount(customer, undefined, liveDeps);

		expect(result).toMatchObject({ success: true, dbDelete: 'ok', recordDeletion: 'ok', logtoDelete: 'ok' });
		for (const table of [
			'customer',
			'identifier',
			'key',
			'resource',
			'statusRegistry',
			'issuedCredential',
			'user',
		]) {
			expect(await count(`SELECT count(*) FROM "${table}" WHERE "customerId" = $1`, [a.customerId])).toBe(0);
		}
		expect(await count('SELECT count(*) FROM "private-key" WHERE "alias" = $1', [a.kid])).toBe(0);
		expect(await count('SELECT count(*) FROM "deletedAccountRecord"', [])).toBeGreaterThanOrEqual(1);
	});

	it("keeps the other account's records, without the link to the deleted identifier", async () => {
		const { tenantA: a, tenantB: b } = h;
		const [credential] = await h.query('SELECT "issuerDid","subjectDid" FROM "credential" WHERE "hash" = $1', [
			credentialHash,
		]);
		expect(credential).toEqual({ issuerDid: b.did, subjectDid: null });
		expect(await count('SELECT count(*) FROM "claim" WHERE "credentialHash" = $1', [credentialHash])).toBe(1);
		expect(await count('SELECT count(*) FROM "message" WHERE "fromDid" = $1 OR "toDid" = $1', [b.did])).toBe(2);
		expect(await count('SELECT count(*) FROM "message" WHERE "fromDid" = $1 OR "toDid" = $1', [a.did])).toBe(0);
		expect(await count('SELECT count(*) FROM "customer" WHERE "customerId" = $1', [b.customerId])).toBe(1);
		expect(await count('SELECT count(*) FROM "private-key" WHERE "alias" = $1', [b.kid])).toBe(1);
	});
});
