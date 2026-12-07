import { SubscriptionService } from '../admin/subscription.js';
import { UserService } from './user.js';
import { CustomerService } from './customer.js';
import { LogToHelper } from '../../middleware/auth/logto-helper.js';
import { DeletedAccountRecordService } from './deleted-account-record.js';
import type { AccountDeletionDeps } from './account-deletion.js';
import { Connection } from '../../database/connection/connection.js';
import { withAuditedCustomerDelete, type StaffDeletionAudit } from '../admin/staff-deletion.js';

/**
 * Deletes the customer's Credo tenant inside the database transaction that deletes the customer, so a failure here
 * rolls the database delete back. Credo is loaded only for customers that have a tenant.
 */
export async function deleteCredoTenant(credoTenantId: string | null): Promise<void> {
	if (!credoTenantId) return;
	const { getCredoEngine } = await import('../identity/engine/credo/factory.js');
	try {
		await getCredoEngine().deleteTenant(credoTenantId);
	} catch (error) {
		throw new Error(`Credo tenant ${credoTenantId} was not deleted: ${(error as Error)?.message || error}`);
	}
}

/** True when Stripe reports that the requested object does not exist. */
export function isStripeMissing(error: unknown): boolean {
	const { code, statusCode } = (error ?? {}) as { code?: string; statusCode?: number };
	return code === 'resource_missing' || statusCode === 404;
}

/**
 * Cancels the subscription. One Stripe no longer has (already deleted there, or made in another Stripe account) has
 * nothing left to bill, so it counts as cancelled rather than blocking the account's deletion.
 */
export async function cancelUnlessGone(
	stripe: Parameters<AccountDeletionDeps['cancelSubscription']>[0],
	subscriptionId: string,
	cancel: AccountDeletionDeps['cancelSubscription'] = (s, id) => SubscriptionService.instance.cancel(s, id)
): Promise<unknown> {
	try {
		return await cancel(stripe, subscriptionId);
	} catch (error) {
		if (isStripeMissing(error)) return null;
		throw error;
	}
}

/**
 * The real Stripe/Logto/DB dependencies for deleteCustomerAccount. Kept in its own file, separate from
 * account-deletion.ts, so unit tests for the pipeline logic don't have to import (and therefore construct)
 * the whole singleton graph, several of which need real secrets (EXTERNAL_DB_ENCRYPTION_KEY etc.) just to
 * be instantiated.
 */
export const liveAccountDeletionDeps: AccountDeletionDeps = {
	findCurrentSubscription: (customer) => SubscriptionService.instance.findCurrent(customer),
	cancelSubscription: (stripe, subscriptionId) => cancelUnlessGone(stripe, subscriptionId),
	findUserForCustomer: (customer) => UserService.instance.findOne({ customer: { customerId: customer.customerId } }),
	deleteLogtoUser: (logToId) => new LogToHelper().deleteUser(logToId),
	recordAccountDeletion: (customer) =>
		DeletedAccountRecordService.instance.record(customer.email, customer.customerId, customer.paymentProviderId),
	restorePriorDeletionRecord: (customer, previous) =>
		DeletedAccountRecordService.instance.restore(
			customer.email,
			previous as Awaited<ReturnType<typeof DeletedAccountRecordService.instance.record>>
		),
	deleteCustomer: (customer) => CustomerService.instance.delete(customer, { beforeCommit: deleteCredoTenant }),
};

/**
 * The live dependencies for a staff delete: the same steps as a self-service delete, with the audit row written in the
 * transaction that deletes the customer.
 */
export const liveStaffDeletionDeps = (audit: StaffDeletionAudit): AccountDeletionDeps =>
	withAuditedCustomerDelete(
		liveAccountDeletionDeps,
		audit,
		(work) => Connection.instance.dbConnection.transaction(work),
		(manager, customer) => CustomerService.deleteWithin(manager, customer, { beforeCommit: deleteCredoTenant })
	);
