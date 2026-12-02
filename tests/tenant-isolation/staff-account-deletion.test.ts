import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { startHarness, type Harness } from './harness/app.js';

/**
 * The staff delete, `DELETE /admin/organisation/delete`, against a real database, through the dependencies the route uses.
 *
 * It ran its own customer delete, not the self-service one, so it missed the fixes for accounts holding data: a
 * credential another account issued to one of the account's DIDs blocked the delete with a foreign-key error (500), and
 * the account's private keys and Credo tenant were left behind. A subscription Stripe no longer has also failed the
 * delete before it reached the database, though there is nothing left to bill.
 */
let h: Harness;
const credentialHash = `hash-${randomUUID()}`;
const count = async (sql: string, params: unknown[]) => Number((await h.query(sql, params))[0].count);

beforeAll(async () => {
	h = await startHarness();
	const { LogToHelper } = await import('../../src/middleware/auth/logto-helper.js');
	jest.spyOn(LogToHelper.prototype, 'deleteUser').mockResolvedValue({ status: 200, error: '', data: {} } as never);

	const { tenantA: a, tenantB: b } = h;
	// B issued a credential to A's DID; Veramo keeps it with a claim, and a message from B to A
	await h.query(
		`INSERT INTO "credential" ("hash","raw","issuanceDate","context","type","issuerDid","subjectDid") VALUES ($1,'{}',now(),'[]','[]',$2,$3)`,
		[credentialHash, b.did, a.did]
	);
	await h.query(
		`INSERT INTO "message" ("id","saveDate","updateDate","fromDid","toDid") VALUES ($1,now(),now(),$2,$3)`,
		[`msg-${randomUUID()}`, b.did, a.did]
	);
	for (const t of [a, b]) {
		await h.query(`INSERT INTO "private-key" ("alias","type","privateKeyHex") VALUES ($1,'Ed25519',$2)`, [
			t.kid,
			'00'.repeat(32),
		]);
	}
}, 120_000);
afterAll(async () => h && h.close());

describe('staff delete of an account holding data', () => {
	it('deletes it, its private keys and the links to its DIDs, and keeps the other account', async () => {
		const { tenantA: a, tenantB: b } = h;
		// The dependencies the route passes to the shared pipeline (staff sign-in itself is covered by the unit tests)
		const { deleteCustomerAccount } = await import('../../src/services/api/account-deletion.js');
		const { liveStaffDeletionDeps } = await import('../../src/services/api/account-deletion-live-deps.js');
		const customer = (await h.query('SELECT * FROM "customer" WHERE "customerId" = $1', [a.customerId]))[0];
		const result = await deleteCustomerAccount(
			customer,
			undefined,
			liveStaffDeletionDeps({ actorUserId: 'staff-1', reason: 'Duplicate or test account', metadata: {} })
		);

		expect(result).toMatchObject({ success: true, dbDelete: 'ok' });
		for (const table of ['customer', 'identifier', 'key']) {
			expect(await count(`SELECT count(*) FROM "${table}" WHERE "customerId" = $1`, [a.customerId])).toBe(0);
		}
		expect(await count('SELECT count(*) FROM "private-key" WHERE "alias" = $1', [a.kid])).toBe(0);
		const [credential] = await h.query('SELECT "issuerDid","subjectDid" FROM "credential" WHERE "hash" = $1', [
			credentialHash,
		]);
		expect(credential).toEqual({ issuerDid: b.did, subjectDid: null });
		expect(await count('SELECT count(*) FROM "customer" WHERE "customerId" = $1', [b.customerId])).toBe(1);
		expect(await count('SELECT count(*) FROM "private-key" WHERE "alias" = $1', [b.kid])).toBe(1);
		expect(
			await count(
				`SELECT count(*) FROM "adminAuditLog" WHERE "action" = 'customer.delete' AND "targetCustomerId" = $1`,
				[a.customerId]
			)
		).toBe(1);
	});
});

describe('cancelling the subscription during a delete', () => {
	it('counts a subscription Stripe no longer has as cancelled', async () => {
		const { cancelUnlessGone } = await import('../../src/services/api/account-deletion-live-deps.js');
		const gone = Object.assign(new Error("No such subscription: 'sub_x'"), {
			code: 'resource_missing',
			statusCode: 404,
		});
		await expect(cancelUnlessGone({} as never, 'sub_x', async () => Promise.reject(gone))).resolves.toBeNull();
	});

	it('still fails on any other Stripe error', async () => {
		const { cancelUnlessGone } = await import('../../src/services/api/account-deletion-live-deps.js');
		const down = Object.assign(new Error('Stripe is unavailable'), { statusCode: 503 });
		await expect(cancelUnlessGone({} as never, 'sub_x', async () => Promise.reject(down))).rejects.toThrow(
			'Stripe is unavailable'
		);
	});
});
