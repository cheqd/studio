import { SubscriptionService } from '../admin/subscription.js';
import { UserService } from './user.js';
import { CustomerService } from './customer.js';
import { LogToHelper } from '../../middleware/auth/logto-helper.js';
import { DeletedAccountRecordService } from './deleted-account-record.js';
import type { AccountDeletionDeps } from './account-deletion.js';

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

/**
 * The real Stripe/Logto/DB dependencies for deleteCustomerAccount. Kept in its own file, separate from
 * account-deletion.ts, so unit tests for the pipeline logic don't have to import (and therefore construct)
 * the whole singleton graph, several of which need real secrets (EXTERNAL_DB_ENCRYPTION_KEY etc.) just to
 * be instantiated.
 */
export const liveAccountDeletionDeps: AccountDeletionDeps = {
	findCurrentSubscription: (customer) => SubscriptionService.instance.findCurrent(customer),
	cancelSubscription: (stripe, subscriptionId) => SubscriptionService.instance.cancel(stripe, subscriptionId),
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
