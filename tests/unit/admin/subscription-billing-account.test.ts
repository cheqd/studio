import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';

jest.unstable_mockModule('../../../src/database/connection/connection.js', () => ({
	Connection: { instance: { dbConnection: { getRepository: () => ({}) } } },
}));

const { SubscriptionController } = await import('../../../src/controllers/admin/subscriptions.js');
const { stripeService } = await import('../../../src/services/admin/stripe.js');
const { SubscriptionService } = await import('../../../src/services/admin/subscription.js');
const { isMissingStripeCustomer, NO_STRIPE_CUSTOMER } =
	await import('../../../src/services/admin/stripe-customer-link.js');

const noSuchCustomer = () =>
	Object.assign(new Error("No such customer: 'cus_gone'"), { code: 'resource_missing', param: 'customer' });

function makeResponse(paymentProviderId: string | undefined, stripe: Record<string, unknown>) {
	return {
		locals: { customer: { customerId: 'customer-1', email: 'x@example.invalid', paymentProviderId }, stripe },
		statusCode: 200,
		body: undefined as unknown,
		status(code: number) {
			this.statusCode = code;
			return this;
		},
		json(body: unknown) {
			this.body = body;
			return this;
		},
	};
}

beforeEach(() => {
	jest.spyOn(stripeService, 'syncOne').mockResolvedValue(undefined);
});
afterEach(() => {
	jest.restoreAllMocks();
});

describe('starting a plan without a Stripe customer (U-92)', () => {
	const body = { price: 'price_1', successURL: 'https://s.invalid', cancelURL: 'https://c.invalid' };

	it('answers 409 with a stable code, and never calls Stripe, when the account has no Stripe customer', async () => {
		const create = jest.fn();
		const response = makeResponse(undefined, { checkout: { sessions: { create } } });
		await new SubscriptionController().create({ body } as unknown as Request, response as unknown as Response);
		expect(response.statusCode).toBe(409);
		expect(response.body).toEqual(NO_STRIPE_CUSTOMER);
		expect(create).not.toHaveBeenCalled();
	});

	it('answers 409, not 500, when Stripe no longer knows the customer', async () => {
		const create = jest.fn(async () => {
			throw noSuchCustomer();
		});
		const response = makeResponse('cus_gone', { checkout: { sessions: { create } } });
		await new SubscriptionController().create({ body } as unknown as Request, response as unknown as Response);
		expect(response.statusCode).toBe(409);
		expect((response.body as { code: string }).code).toBe('no_billing_account');
	});

	it('still answers 500 for any other failure', async () => {
		const create = jest.fn(async () => {
			throw new Error('Stripe is down');
		});
		const response = makeResponse('cus_1', { checkout: { sessions: { create } } });
		await new SubscriptionController().create({ body } as unknown as Request, response as unknown as Response);
		expect(response.statusCode).toBe(500);
	});
});

describe('switching plan without a Stripe customer (U-92, U-103)', () => {
	const request = { body: { returnURL: 'https://r.invalid', priceId: 'price_2' } } as unknown as Request;

	it('answers 409 before looking anything up when the account has no Stripe customer', async () => {
		const findCurrent = jest.spyOn(SubscriptionService.instance, 'findCurrent');
		const response = makeResponse(undefined, {});
		await new SubscriptionController().update(request, response as unknown as Response);
		expect(response.statusCode).toBe(409);
		expect(response.body).toEqual(NO_STRIPE_CUSTOMER);
		expect(findCurrent).not.toHaveBeenCalled();
	});

	it('answers 409 when the billing portal refuses the customer', async () => {
		jest.spyOn(SubscriptionService.instance, 'findCurrent').mockResolvedValue({ subscriptionId: 'sub_1' } as never);
		const stripe = {
			subscriptions: {
				retrieve: jest.fn(async () => ({
					items: { data: [{ id: 'si_1' }] },
					lastResponse: { statusCode: 200 },
				})),
			},
			billingPortal: {
				sessions: {
					create: jest.fn(async () => {
						throw noSuchCustomer();
					}),
				},
			},
		};
		const response = makeResponse('cus_gone', stripe);
		await new SubscriptionController().update(request, response as unknown as Response);
		expect(response.statusCode).toBe(409);
	});
});

describe('isMissingStripeCustomer', () => {
	it('recognises Stripe resource_missing on the customer, and the message on its own', () => {
		expect(isMissingStripeCustomer(noSuchCustomer())).toBe(true);
		expect(isMissingStripeCustomer(new Error('No such customer: cus_x'))).toBe(true);
	});
	it('ignores other errors', () => {
		expect(
			isMissingStripeCustomer(
				Object.assign(new Error('No such price'), { code: 'resource_missing', param: 'price' })
			)
		).toBe(false);
		expect(isMissingStripeCustomer(undefined)).toBe(false);
		expect(isMissingStripeCustomer('No such customer')).toBe(false);
	});
});
