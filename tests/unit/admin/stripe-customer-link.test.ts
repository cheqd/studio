import { describe, expect, it, jest } from '@jest/globals';
import { linkStripeCustomer } from '../../../src/services/admin/stripe-customer-link.js';

describe('linkStripeCustomer (U-103)', () => {
	it('saves the Stripe customer on a customer matched by email that has none', async () => {
		const save = jest.fn(async () => undefined);
		const customer: { customerId: string; paymentProviderId?: string | null } = {
			customerId: 'c1',
			paymentProviderId: null,
		};
		await expect(linkStripeCustomer(customer, 'cus_1', save)).resolves.toEqual({ outcome: 'linked' });
		expect(save).toHaveBeenCalledWith({ customerId: 'c1', paymentProviderId: 'cus_1' });
		expect(customer.paymentProviderId).toBe('cus_1');
	});

	it('treats an empty string as no link', async () => {
		const save = jest.fn(async () => undefined);
		await expect(linkStripeCustomer({ customerId: 'c1', paymentProviderId: '  ' }, 'cus_1', save)).resolves.toEqual(
			{
				outcome: 'linked',
			}
		);
		expect(save).toHaveBeenCalledTimes(1);
	});

	it('leaves a customer already linked to the same Stripe customer alone', async () => {
		const save = jest.fn(async () => undefined);
		await expect(
			linkStripeCustomer({ customerId: 'c1', paymentProviderId: 'cus_1' }, 'cus_1', save)
		).resolves.toEqual({
			outcome: 'already-linked',
		});
		expect(save).not.toHaveBeenCalled();
	});

	it('never moves a customer to a different Stripe customer', async () => {
		const save = jest.fn(async () => undefined);
		const customer = { customerId: 'c1', paymentProviderId: 'cus_old' };
		await expect(linkStripeCustomer(customer, 'cus_new', save)).resolves.toEqual({
			outcome: 'conflict',
			existing: 'cus_old',
		});
		expect(save).not.toHaveBeenCalled();
		expect(customer.paymentProviderId).toBe('cus_old');
	});
});
