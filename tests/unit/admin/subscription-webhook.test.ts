import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type Stripe from 'stripe';

process.env.LOGTO_TESTNET_ROLE_ID = 'testnet-role';
process.env.LOGTO_MAINNET_ROLE_ID = 'mainnet-role';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';

jest.unstable_mockModule('../../../src/database/connection/connection.js', () => ({
	// Not Postgres: the lock then uses its in-process queue, which is what orders events within one instance
	Connection: { instance: { dbConnection: { options: { type: 'sqlite' }, getRepository: () => ({}) } } },
}));

const { WebhookController } = await import('../../../src/controllers/admin/webhook.js');
const { SubscriptionService } = await import('../../../src/services/admin/subscription.js');
const { CustomerService } = await import('../../../src/services/api/customer.js');
const { DeletedAccountRecordService } = await import('../../../src/services/api/deleted-account-record.js');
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
/** The account with the email of the Stripe customer. */
let matchedByEmail: Customer | null;
/** The Stripe customers of deleted accounts. */
let deleted: string[];
/** The plan whose roles the user has: the last one assigned, or null once they were removed. */
let roles: string | null;
const saveCustomer = jest.fn(async (_update: unknown) => undefined);

const stripe = {
	subscriptions: { retrieve: jest.fn(async () => inStripe) },
	customers: { retrieve: async () => ({ email: 'a@example.com' }) },
	products: { retrieve: async (id: string) => ({ id, name: id }) },
} as unknown as Stripe;

beforeEach(() => {
	inStripe = subscription('build');
	linked = { customerId: 'c-1', paymentProviderId: 'cus_1' };
	owner = null;
	running = null;
	matchedByEmail = null;
	CustomerService.instance.customerRepository = {
		find: async () => [],
		findOne: async () => matchedByEmail,
	} as never;
	deleted = [];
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
	DeletedAccountRecordService.instance.repository = {
		findOneBy: async ({ stripeCustomerId }: { stripeCustomerId: string }) =>
			deleted.includes(stripeCustomerId) ? { stripeCustomerId } : null,
	} as never;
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
	beforeEach(() => {
		linked = null;
		matchedByEmail = other;
	});

	it('is not given a new subscription because its email matches; staff are told and the event is acknowledged', async () => {
		const created = jest.spyOn(SubscriptionService.instance, 'create').mockResolvedValue({} as never);
		await WebhookController.instance.handleSubscriptionCreate(stripe, subscription('build'));
		expect(created).not.toHaveBeenCalled();
		expect(saveCustomer).not.toHaveBeenCalled();
		expect(roles).toBe('basic');
		expect(eventTracker.notify).toHaveBeenCalledWith(
			expect.objectContaining({ severity: 'error', message: expect.stringContaining('was not applied') })
		);
	});

	it('is left alone by later events about that subscription, which are acknowledged', async () => {
		jest.spyOn(SubscriptionService.instance, 'update').mockRejectedValue(new Error('not found'));
		await update(subscription('build'));
		await cancel(subscription('build', 'canceled'));
		expect(roles).toBe('basic');
	});

	it('goes on with a subscription that is already stored', async () => {
		owner = other;
		await update(subscription('build'));
		expect(roles).toBe('build');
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

describe('the cancellation of a subscription Studio has no record of', () => {
	const missing = 'Subscription with id sub_1 not found';
	/** The event as Stripe delivers it, and the status Studio answers. */
	const deliver = async (type: string, object = subscription('build', 'canceled')) => {
		const event = { type, data: { object } };
		const response = {
			locals: { stripe: { ...stripe, webhooks: { constructEvent: () => event } } },
			status: jest.fn().mockReturnThis(),
			send: jest.fn().mockReturnThis(),
			json: jest.fn().mockReturnThis(),
		};
		const request = { body: event, headers: { 'stripe-signature': 'signed' } };
		await WebhookController.instance.handleWebhook(request as never, response as never);
		return response.status.mock.calls[0][0];
	};
	const notices = () => JSON.stringify(jest.mocked(eventTracker.notify).mock.calls);

	beforeEach(() => {
		linked = null;
		inStripe = subscription('build', 'canceled');
		jest.mocked(SubscriptionService.instance.update).mockRejectedValue(new Error(missing));
	});
	it.each(['customer.subscription.deleted', 'customer.subscription.updated'])(
		'%s is acknowledged and logged when its account was deleted',
		async (type) => {
			deleted = ['cus_1'];
			expect(await deliver(type)).toBe(200);
			expect(notices()).toContain('its account was deleted');
			expect(roles).toBe('basic');
		}
	);

	it('a late customer.subscription.created after that brings back neither the account nor the plan', async () => {
		const find = jest.fn(async () => []);
		CustomerService.instance.customerRepository = { find, findOne: async () => null } as never;
		const createCustomer = jest.spyOn(CustomerService.instance, 'create');
		const createSubscription = jest.spyOn(SubscriptionService.instance, 'create');
		const created = subscription('build', 'active');

		// Stripe could not be asked, so the event is refused and will be sent again
		jest.mocked(stripe.subscriptions.retrieve).mockRejectedValueOnce(new Error('unavailable') as never);
		expect(await deliver('customer.subscription.created', created)).toBe(500);

		deleted = ['cus_1'];
		expect(await deliver('customer.subscription.deleted')).toBe(200);
		expect(await deliver('customer.subscription.created', created)).toBe(200);
		expect(notices()).toContain('it is already canceled');
		expect(find).not.toHaveBeenCalled();
		expect(createCustomer).not.toHaveBeenCalled();
		expect(createSubscription).not.toHaveBeenCalled();
		expect(roles).toBe('basic');
	});

	it('fails, so that Stripe sends it again, when the records may only be late', async () => {
		deleted = ['cus_2'];
		expect(await deliver('customer.subscription.deleted')).toBe(500);
		expect(notices()).toContain(missing);
	});

	it('fails when Studio has the Stripe customer, whatever was deleted before', async () => {
		deleted = ['cus_1'];
		linked = { customerId: 'c-3', paymentProviderId: 'cus_1' };
		expect(await deliver('customer.subscription.deleted')).toBe(500);
	});

	it('is handled as usual when Studio still has the subscription', async () => {
		deleted = ['cus_1'];
		owner = { customerId: 'c-1' };
		jest.mocked(SubscriptionService.instance.update).mockResolvedValue({} as never);
		expect(await deliver('customer.subscription.deleted')).toBe(200);
		expect(roles).toBeNull();
	});
});

describe('a new subscription', () => {
	it('is stored as Stripe has it now, not as it was in the event', async () => {
		const create = jest.spyOn(SubscriptionService.instance, 'create').mockResolvedValue({} as never);
		inStripe = subscription('build', 'active');
		const withCustomers = { ...stripe, customers: { retrieve: async () => ({ id: 'cus_1' }) } };
		await WebhookController.instance.handleSubscriptionCreate(
			withCustomers as never,
			subscription('basic', 'trialing'),
			linked as never
		);
		expect(create.mock.calls[0].slice(0, 3)).toEqual(['sub_1', linked, 'active']);
		expect(roles).toBe('build');
	});
});
