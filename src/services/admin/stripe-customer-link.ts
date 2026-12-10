/**
 * Links a Studio customer to its Stripe customer (U-103).
 *
 * The subscription webhook can find the Studio customer by email when the subscription was started outside the
 * portal's own checkout (for example in the Stripe dashboard). The customer then has no `paymentProviderId`, and
 * every later call that needs it (switching plan, payment details, cancelling) fails. Saving the Stripe customer id
 * at that point closes the gap.
 */
export interface LinkableCustomer {
	customerId: string;
	paymentProviderId?: string | null;
}

export type StripeLinkOutcome =
	| { outcome: 'linked' }
	| { outcome: 'already-linked' }
	| { outcome: 'conflict'; existing: string };

/**
 * Saves `paymentProviderId` on a customer that has none. A customer already linked to the same Stripe customer is
 * left alone. A customer linked to a different Stripe customer is never overwritten: that is reported as a conflict
 * for someone to look at, because moving a customer between Stripe customers would move their billing history.
 */
export async function linkStripeCustomer(
	customer: LinkableCustomer,
	paymentProviderId: string,
	save: (update: { customerId: string; paymentProviderId: string }) => Promise<unknown>
): Promise<StripeLinkOutcome> {
	const existing = customer.paymentProviderId?.trim();
	if (existing === paymentProviderId) return { outcome: 'already-linked' };
	if (existing) return { outcome: 'conflict', existing };
	await save({ customerId: customer.customerId, paymentProviderId });
	customer.paymentProviderId = paymentProviderId;
	return { outcome: 'linked' };
}

/**
 * U-92: an account with no Stripe customer, or one Stripe no longer knows, cannot start a checkout, a trial or a plan
 * change. That is a state of the account, not a server fault, so it is answered with 409 and a stable code instead of
 * a 500, and the message says what to do.
 */
export const NO_STRIPE_CUSTOMER = {
	code: 'no_billing_account',
	error: 'This account has no billing record in Stripe yet, so the plan cannot be changed here. Contact support and we will set it up.',
} as const;

/** True when the account has no Stripe customer id at all. */
export const lacksStripeCustomer = (customer: { paymentProviderId?: string | null } | undefined): boolean =>
	!customer?.paymentProviderId?.trim();

/** True when Stripe refused the call because the customer it names does not exist (deleted, or another account). */
export const isMissingStripeCustomer = (error: unknown): boolean => {
	if (!error || typeof error !== 'object') return false;
	const e = error as { code?: unknown; param?: unknown; message?: unknown };
	if (e.code === 'resource_missing' && e.param === 'customer') return true;
	return typeof e.message === 'string' && /no such customer/i.test(e.message);
};
