import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type Stripe from 'stripe';

process.env.LOGTO_TESTNET_ROLE_ID = 'testnet-role';
process.env.LOGTO_MAINNET_ROLE_ID = 'mainnet-role';

jest.unstable_mockModule('../../../src/database/connection/connection.js', () => ({
	// Not Postgres: the lock then uses its in-process queue, which is what orders events within one instance
	Connection: { instance: { dbConnection: { options: { type: 'sqlite' }, getRepository: () => ({}) } } },
}));

const { WebhookController } = await import('../../../src/controllers/admin/webhook.js');
const { SubscriptionService } = await import('../../../src/services/admin/subscription.js');
const { CustomerService } = await import('../../../src/services/api/customer.js');
const { UserService } = await import('../../../src/services/api/user.js');
const { LogToHelper } = await import('../../../src/middleware/auth/logto-helper.js');
const { eventTracker } = await import('../../../src/services/track/tracker.js');

type Customer = { customerId: string; paymentProviderId?: string };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const subscription = (product: string, status = 'active') =>
	({
		id: 'sub_1',
		customer: 'cus_1',
		status,
		current_period_start: 1,
		current_period_end: 2,
		items: { data: [{ plan: { id: 'price', product } }] },
	}) as unknown as Stripe.Subscription;

let inStripe: Stripe.Subscription;
let linked: Customer | null;
let owner: Customer | null;
let running: unknown;
/** The plan whose roles the user has: the last one assigned, or null once they were removed. */
let roles: string | null;
const saveCustomer = jest.fn(async (_update: unknown) => undefined);

const stripe = {
	subscriptions: { retrieve: jest.fn(async () => inStripe) },
	products: { retrieve: async (id: string) => ({ id, name: id }) },
} as unknown as Stripe;

beforeEach(() => {
	inStripe = subscription('build');
	linked = { customerId: 'c-1', paymentProviderId: 'cus_1' };
	owner = null;
	running = null;
	roles = 'basic';
	saveCustomer.mockClear();
	jest.spyOn(eventTracker, 'notify').mockResolvedValue(undefined as never);
	jest.spyOn(SubscriptionService.instance, 'update').mockResolvedValue({} as never);
	jest.spyOn(SubscriptionService.instance, 'get').mockImplementation(
		async () => (owner ? { customer: owner } : null) as never
	);
	jest.spyOn(SubscriptionService.instance, 'findCurrent').mockImplementation(async () => running as never);
	jest.spyOn(CustomerService.instance, 'findbyPaymentProviderId').mockImplementation(async () => linked as never);
	jest.spyOn(CustomerService.instance, 'update').mockImplementation(saveCustomer as never);
	UserService.instance.userRepository = { findOne: async () => ({ logToId: 'u-1' }) } as never;
	jest.spyOn(LogToHelper.prototype, 'setup').mockResolvedValue({ status: 200, error: '', data: {} } as never);
	jest.spyOn(LogToHelper.prototype, 'assignCustomerPlanRoles').mockImplementation((async (
		_user: string,
		product: { id: string }
	) => {
		// Assigning Basic is the slow one, so without the queue it would finish after Build
		await pause(product.id === 'basic' ? 40 : 1);
		roles = product.id;
		return { status: 201, error: '', data: {} };
	}) as never);
	jest.spyOn(LogToHelper.prototype, 'removeLogtoRoleFromUser').mockImplementation((async () => {
		roles = null;
		return { status: 200, error: '', data: {} };
	}) as never);
});
afterEach(() => {
	jest.restoreAllMocks();
});

const update = (event: Stripe.Subscription) => WebhookController.instance.handleSubscriptionUpdate(stripe, event);
const cancel = (event: Stripe.Subscription) => WebhookController.instance.handleSubscriptionCancel(stripe, event);

describe('subscription updates', () => {
	it('uses the plan Stripe has now, not the one in a late event', async () => {
		await update(subscription('build'));
		await update(subscription('basic', 'trialing'));
		expect(roles).toBe('build');
	});

	it('ends on the newer plan when the plan changes while an earlier event is still being handled', async () => {
		inStripe = subscription('basic', 'trialing');
		const first = update(subscription('basic', 'trialing'));
		await pause(10);
		inStripe = subscription('build');
		await Promise.all([first, update(subscription('build'))]);
		expect(roles).toBe('build');
	});

	it('removes the roles when the subscription has been cancelled since', async () => {
		inStripe = subscription('build', 'canceled');
		await update(subscription('build'));
		expect(roles).toBeNull();
	});
});

describe('an account with no stored Stripe customer (#943)', () => {
	beforeEach(() => {
		linked = null;
		owner = { customerId: 'c-2' };
	});

	it('gets the roles of its new plan, and the Stripe customer is saved', async () => {
		await update(subscription('build'));
		expect(roles).toBe('build');
		expect(saveCustomer).toHaveBeenCalledWith({ customerId: 'c-2', paymentProviderId: 'cus_1' });
	});

	it('loses its roles when the plan is cancelled', async () => {
		await cancel(subscription('build', 'canceled'));
		expect(roles).toBeNull();
	});

	it('fails, so that Stripe sends the event again, when no customer is found', async () => {
		owner = null;
		await expect(update(subscription('build'))).rejects.toThrow(/No customer found/);
		await expect(cancel(subscription('build', 'canceled'))).rejects.toThrow(/No customer found/);
		expect(roles).toBe('basic');
	});
});

describe('an account linked to another Stripe customer', () => {
	const other = { customerId: 'c-3', paymentProviderId: 'cus_other' };

	it('is not given a new subscription because its email matches', async () => {
		const created = jest.spyOn(SubscriptionService.instance, 'create').mockResolvedValue({} as never);
		CustomerService.instance.customerRepository = { find: async () => [], findOne: async () => other } as never;
		const withCustomer = { ...stripe, customers: { retrieve: async () => ({ email: 'a@example.com' }) } };
		await expect(
			WebhookController.instance.handleSubscriptionCreate(withCustomer as never, subscription('build'))
		).rejects.toThrow(/was not applied/);
		expect(created).not.toHaveBeenCalled();
		expect(saveCustomer).not.toHaveBeenCalled();
		expect(roles).toBe('basic');
	});

	it('gets no roles from an update, and loses them to a cancellation', async () => {
		linked = null;
		owner = other;
		await expect(update(subscription('build'))).rejects.toThrow(/linked to another Stripe customer/);
		expect(roles).toBe('basic');
		await cancel(subscription('build', 'canceled'));
		expect(roles).toBeNull();
	});
});

describe('cancelling one of two subscriptions', () => {
	it('keeps the roles while the other is running', async () => {
		running = { subscriptionId: 'sub_2' };
		await cancel(subscription('basic', 'canceled'));
		expect(roles).toBe('basic');
	});
});
