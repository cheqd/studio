import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';

jest.unstable_mockModule('../../../src/database/connection/connection.js', () => ({
	Connection: { instance: { dbConnection: { getRepository: () => ({}) } } },
}));

const { SubscriptionController } = await import('../../../src/controllers/admin/subscriptions.js');
const { stripeService } = await import('../../../src/services/admin/stripe.js');
const { SubscriptionService } = await import('../../../src/services/admin/subscription.js');
const { DeletedAccountRecordService } = await import('../../../src/services/api/deleted-account-record.js');
const { isMissingStripeCustomer, NO_STRIPE_CUSTOMER } =
	await import('../../../src/services/admin/stripe-customer-link.js');

const noSuchCustomer = () =>
	Object.assign(new Error("No such customer: 'cus_gone'"), { code: 'resource_missing', param: 'customer' });

function makeResponse(paymentProviderId: string | undefined, stripe: Record<string, unknown>) {
	return {
		locals: {
			customer: { customerId: 'customer-1', email: 'x@example.invalid', paymentProviderId },
			// No earlier subscription unless a test says otherwise
			stripe: { subscriptions: { list: async () => ({ data: [] }) }, ...stripe },
		},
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

let priorDeletedAccount = false;
beforeEach(() => {
	priorDeletedAccount = false;
	jest.spyOn(stripeService, 'syncOne').mockResolvedValue(undefined);
	jest.spyOn(DeletedAccountRecordService.instance, 'hasPriorDeletedAccount').mockImplementation(
		async () => priorDeletedAccount
	);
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

describe('one free trial per customer', () => {
	const body = { price: 'price_build', successURL: 'https://s.invalid', cancelURL: 'https://c.invalid' };
	const checkout = () => {
		const create = jest.fn(async (_params: { subscription_data: { trial_period_days?: number } }) => ({
			lastResponse: { statusCode: 200 },
			url: 'https://checkout.stripe.invalid/session',
		}));
		return create;
	};
	const earlier = (count: number) => ({
		list: jest.fn(async () => ({ data: Array.from({ length: count }, () => ({})) })),
	});

	it('offers the 30-day trial at checkout to a customer who has never had a subscription', async () => {
		const create = checkout();
		const response = makeResponse('cus_1', { checkout: { sessions: { create } }, subscriptions: earlier(0) });
		await new SubscriptionController().create({ body } as unknown as Request, response as unknown as Response);
		expect(response.statusCode).toBe(200);
		expect(create.mock.calls[0][0].subscription_data.trial_period_days).toBe(30);
	});

	it('offers no trial at checkout once the customer has had any subscription, such as the Basic trial', async () => {
		const create = checkout();
		const subscriptions = earlier(1);
		const response = makeResponse('cus_1', { checkout: { sessions: { create } }, subscriptions });
		await new SubscriptionController().create({ body } as unknown as Request, response as unknown as Response);
		expect(response.statusCode).toBe(200);
		expect(create.mock.calls[0][0].subscription_data.trial_period_days).toBeUndefined();
		expect(subscriptions.list).toHaveBeenCalledWith({ customer: 'cus_1', status: 'all', limit: 1 });
	});

	it('offers no trial at checkout to an email whose earlier account was deleted', async () => {
		priorDeletedAccount = true;
		const create = checkout();
		const response = makeResponse('cus_1', { checkout: { sessions: { create } }, subscriptions: earlier(0) });
		await new SubscriptionController().create({ body } as unknown as Request, response as unknown as Response);
		expect(create.mock.calls[0][0].subscription_data.trial_period_days).toBeUndefined();
	});

	it('refuses to start a second trial directly', async () => {
		const create = jest.fn();
		const response = makeResponse('cus_1', { subscriptions: { ...earlier(1), create } });
		await new SubscriptionController().create(
			{ body: { ...body, trialMode: true } } as unknown as Request,
			response as unknown as Response
		);
		expect(response.statusCode).toBe(403);
		expect(create).not.toHaveBeenCalled();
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
