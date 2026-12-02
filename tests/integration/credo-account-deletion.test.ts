import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createTestDatabase, type TestDatabase } from './helpers/credo-database.js';

/**
 * Account deletion for a customer that uses the Credo engine, against a real Askar store: the customer's Credo tenant
 * (its record and its profile) and its signing keys go with the account, and if the tenant cannot be deleted the
 * database delete is rolled back, so the account is never left half deleted.
 *
 *   CREDO_TEST_DATABASE_URL=postgres://postgres:...@localhost:5432/postgres \
 *     npx tsx --import ./tests/integration/hooks/register-credo.mjs --test tests/integration/credo-account-deletion.test.ts
 */
const adminUrl = process.env.CREDO_TEST_DATABASE_URL;
const skip = adminUrl ? false : 'set CREDO_TEST_DATABASE_URL to a disposable Postgres superuser URL';

describe('account deletion with a Credo tenant', { skip }, () => {
	let db: TestDatabase;
	// biome-ignore lint/suspicious/noExplicitAny: Studio's modules are imported dynamically by the helper
	let studio: any;
	// biome-ignore lint/suspicious/noExplicitAny: ditto
	let deletion: any;
	// biome-ignore lint/suspicious/noExplicitAny: ditto
	let deps: any;

	before(async () => {
		db = await createTestDatabase(adminUrl as string);
		studio = db.studio;
		deletion = await import('../../src/services/api/account-deletion.js');
		const live = await import('../../src/services/api/account-deletion-live-deps.js');
		// No Logto here: the customer has no user row to delete
		deps = { ...live.liveAccountDeletionDeps, findUserForCustomer: async () => null };
	});
	after(async () => {
		await db?.teardown();
	});

	/** A customer with a Credo tenant and two signing keys; returns its row, tenant id and key ids */
	async function customerWithTenant(name: string) {
		const customerId = randomUUID();
		await db.insertCustomer(customerId, name);
		const kids = [
			(await studio.engine.createKey('Ed25519', { customerId }, `${name}-1`)).kid,
			(await studio.engine.createKey('Secp256r1', { customerId }, `${name}-2`)).kid,
		];
		const [row] = await db.query<Record<string, unknown> & { credoTenantId: string }>(
			'SELECT * FROM "customer" WHERE "customerId" = $1',
			[customerId]
		);
		assert.ok(row.credoTenantId, 'the customer has a Credo tenant');
		return { row, tenantId: row.credoTenantId, kids };
	}

	const tenantExists = async (tenantId: string) => {
		try {
			await studio.engine.runtime.withTenant(tenantId, async () => undefined);
			return true;
		} catch (error) {
			// The engine's runtime reports Credo's "TenantRecord ... not found" as this error
			if ((error as { code?: string }).code === 'credo_tenant_missing') return false;
			throw error;
		}
	};
	const profileCount = async () =>
		Number((await db.adminQuery<{ n: string }>('SELECT count(*) AS n FROM studio_credo_app.profiles'))[0].n);
	const privateKeys = async (kids: string[]) =>
		Number(
			(
				await db.query<{ n: string }>('SELECT count(*) AS n FROM "private-key" WHERE "alias" = ANY($1)', [kids])
			)[0].n
		);

	it("deletes the customer's Credo tenant, its profile and its keys with the account", async () => {
		const other = await customerWithTenant('other');
		const { row, tenantId, kids } = await customerWithTenant('leaving');
		const profilesBefore = await profileCount();
		assert.equal(await privateKeys(kids), 2);

		const result = await deletion.deleteCustomerAccount(row, undefined, deps);

		assert.equal(result.success, true, JSON.stringify(result));
		assert.equal(await tenantExists(tenantId), false, 'the tenant record is gone');
		assert.equal(await profileCount(), profilesBefore - 1, "the tenant's Askar profile is gone");
		assert.equal(await privateKeys(kids), 0, 'its signing keys are gone');
		assert.equal((await db.query('SELECT 1 FROM "customer" WHERE "customerId" = $1', [row.customerId])).length, 0);
		// Another customer's tenant and keys are untouched
		assert.equal(await tenantExists(other.tenantId), true);
		assert.equal(await privateKeys(other.kids), 2);
	});

	it('rolls the database delete back when the tenant cannot be deleted, and finishes on retry', async () => {
		const { row, tenantId, kids } = await customerWithTenant('retry');
		const realDelete = studio.engine.deleteTenant;
		studio.engine.deleteTenant = async () => {
			throw new Error('Askar is unavailable');
		};
		let result;
		try {
			result = await deletion.deleteCustomerAccount(row, undefined, deps);
		} finally {
			studio.engine.deleteTenant = realDelete;
		}

		assert.equal(result.success, false);
		assert.match(result.dbDelete, /Credo tenant .* was not deleted: Askar is unavailable/);
		const [still] = await db.query<{ credoTenantId: string }>(
			'SELECT "credoTenantId" FROM "customer" WHERE "customerId" = $1',
			[row.customerId]
		);
		assert.equal(still?.credoTenantId, tenantId, 'the account is still whole');
		assert.equal(await privateKeys(kids), 2, 'its keys are still there');
		assert.equal(await tenantExists(tenantId), true);

		const retried = await deletion.deleteCustomerAccount(row, undefined, deps);
		assert.equal(retried.success, true, JSON.stringify(retried));
		assert.equal(await tenantExists(tenantId), false);
		assert.equal(await privateKeys(kids), 0);
	});

	it('finishes when the tenant is already gone from Credo', async () => {
		const { row, tenantId } = await customerWithTenant('gone');
		await studio.engine.runtime.deleteTenant(tenantId);

		const result = await deletion.deleteCustomerAccount(row, undefined, deps);

		assert.equal(result.success, true, JSON.stringify(result));
	});
});
