import type Stripe from 'stripe';
import type { Request, Response } from 'express';
import * as dotenv from 'dotenv';
import type {
	SubscriptionCreateRequestBody,
	SubscriptionCreateResponseBody,
	SubscriptionCreateUnsuccessfulResponseBody,
	SubscriptionCancelResponseBody,
	SubscriptionCancelUnsuccessfulResponseBody,
	SubscriptionGetResponseBody,
	SubscriptionGetUnsuccessfulResponseBody,
	SubscriptionListResponseBody,
	SubscriptionListUnsuccessfulResponseBody,
	SubscriptionUpdateRequestBody,
	SubscriptionUpdateResponseBody,
	SubscriptionUpdateUnsuccessfulResponseBody,
	SubscriptionResumeUnsuccessfulResponseBody,
	SubscriptionResumeResponseBody,
	SubscriptionResumeRequestBody,
	SubscriptionCancelRequestBody,
	CheckoutSessionGetUnsuccessfulResponseBody,
	CheckoutSessionGetResponseBody,
} from '../../types/admin.js';
import { StatusCodes } from 'http-status-codes';
import { check } from '../validator/index.js';
import { SubscriptionService } from '../../services/admin/subscription.js';
import { DeletedAccountRecordService } from '../../services/api/deleted-account-record.js';
import { stripeService } from '../../services/admin/stripe.js';
import type { UnsuccessfulResponseBody } from '../../types/shared.js';
import { validate } from '../validator/decorator.js';
import { MaxAllowedTrialPeriodDays } from '../../types/constants.js';
import {
	NO_STRIPE_CUSTOMER,
	isMissingStripeCustomer,
	lacksStripeCustomer,
} from '../../services/admin/stripe-customer-link.js';

dotenv.config();

/** True when Stripe reports that the requested object does not exist. */
function isStripeMissing(error: unknown): boolean {
	const { code, statusCode } = (error ?? {}) as { code?: string; statusCode?: number };
	return code === 'resource_missing' || statusCode === StatusCodes.NOT_FOUND;
}

/**
 * Whether the customer may still have a free trial: one per customer. Not if their Stripe customer has ever had a
 * subscription (a trial, Basic or Build, in any state), or if this email belonged to an account that was deleted.
 */
async function trialStillAvailable(stripe: Stripe, customer: { paymentProviderId?: string; email?: string }) {
	if (customer.email && (await DeletedAccountRecordService.instance.hasPriorDeletedAccount(customer.email))) {
		return false;
	}
	const earlier = await stripe.subscriptions.list({
		customer: customer.paymentProviderId as string,
		status: 'all',
		limit: 1,
	});
	return earlier.data.length === 0;
}

/** True when a Stripe `customer` reference (an id, or an expanded object) is the caller's own Stripe customer. */
function stripeObjectBelongsTo(
	reference: string | Stripe.Customer | Stripe.DeletedCustomer | null | undefined,
	customer: { paymentProviderId?: string } | undefined
): boolean {
	const owner = typeof reference === 'string' ? reference : reference?.id;
	return Boolean(owner) && Boolean(customer?.paymentProviderId) && owner === customer?.paymentProviderId;
}

/** True when the Stripe subscription belongs to the caller's Stripe customer. */
async function ownsSubscription(
	stripe: Stripe,
	customer: { paymentProviderId?: string } | undefined,
	subscriptionId: string
): Promise<boolean> {
	if (!customer?.paymentProviderId || !subscriptionId) {
		return false;
	}
	try {
		const subscription = await stripe.subscriptions.retrieve(subscriptionId);
		return stripeObjectBelongsTo(subscription.customer, customer);
	} catch (error) {
		// Stripe answers an unknown id with an error: treat it exactly like a subscription that is not the caller's.
		if (isStripeMissing(error)) {
			return false;
		}
		throw error;
	}
}

export function syncCustomer(target: any, key: string, descriptor: PropertyDescriptor | undefined) {
	// save a reference to the original method this way we keep the values currently in the
	// descriptor and don't overwrite what another decorator might have done to the descriptor.
	if (descriptor === undefined) {
		descriptor = Object.getOwnPropertyDescriptor(target, key) as PropertyDescriptor;
	}

	const originalMethod = descriptor.value;

	//editing the descriptor/value parameter
	descriptor.value = async function (...args: any[]) {
		const response: Response = args[1];
		if (response.locals.customer) {
			try {
				await stripeService.syncCustomer(response.locals.customer);
			} catch (error) {
				return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
					error: `Internal error: ${(error as Error)?.message || error}`,
				} satisfies UnsuccessfulResponseBody);
			}
		}
		return originalMethod.apply(this, args);
	};

	// return edited descriptor as opposed to overwriting the descriptor
	return descriptor;
}

export function syncOne(target: any, key: string, descriptor: PropertyDescriptor | undefined) {
	// save a reference to the original method this way we keep the values currently in the
	// descriptor and don't overwrite what another decorator might have done to the descriptor.
	if (descriptor === undefined) {
		descriptor = Object.getOwnPropertyDescriptor(target, key) as PropertyDescriptor;
	}

	const originalMethod = descriptor.value;

	//editing the descriptor/value parameter
	descriptor.value = async function (...args: any[]) {
		const response: Response = args[1];
		if (response.locals.customer) {
			try {
				await stripeService.syncOne(response.locals.customer);
			} catch (error) {
				return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
					error: `Internal error: ${(error as Error)?.message || error}`,
				} satisfies UnsuccessfulResponseBody);
			}
		}
		return originalMethod.apply(this, args);
	};

	// return edited descriptor as opposed to overwriting the descriptor
	return descriptor;
}

export class SubscriptionController {
	static subscriptionCreateValidator = [
		check('price')
			.exists()
			.withMessage('price was not provided')
			.bail()
			.isString()
			.withMessage('price should be a string')
			.bail(),
		check('successURL')
			.exists()
			.withMessage('successURL was not provided')
			.bail()
			.isString()
			.withMessage('successURL should be a string')
			.bail(),
		check('cancelURL')
			.exists()
			.withMessage('cancelURL was not provided')
			.bail()
			.isString()
			.withMessage('cancelURL should be a string')
			.bail(),
		check('quantity').optional().isInt().withMessage('quantity should be an integer').bail(),
		check('trialPeriodDays').optional().isInt().withMessage('trialPeriodDays should be an integer').bail(),
		check('idempotencyKey').optional().isString().withMessage('idempotencyKey should be a string').bail(),
	];

	static subscriptionUpdateValidator = [
		check('returnURL')
			.exists()
			.withMessage('returnURL was not provided')
			.bail()
			.isString()
			.withMessage('returnURL should be a string')
			.bail(),
	];

	static subscriptionListValidator = [
		check('paymentProviderId').optional().isString().withMessage('customerId should be a string').bail(),
	];

	static subscriptionCancelValidator = [
		check('subscriptionId')
			.exists()
			.withMessage('subscriptionId was not provided')
			.bail()
			.isString()
			.withMessage('subscriptionId should be a string')
			.bail(),
		check('idempotencyKey').optional().isString().withMessage('idempotencyKey should be a string').bail(),
	];

	static subscriptionResumeValidator = [
		check('subscriptionId')
			.exists()
			.withMessage('subscriptionId was not provided')
			.bail()
			.isString()
			.withMessage('subscriptionId should be a string')
			.bail(),
		check('idempotencyKey').optional().isString().withMessage('idempotencyKey should be a string').bail(),
	];

	/**
	 * @openapi
	 *
	 * /admin/subscription/create:
	 *   post:
	 *     summary: Create a subscription
	 *     description: Creates a new subscription for an existing customer
	 *     tags: [Subscription]
	 *     requestBody:
	 *       content:
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/SubscriptionCreateRequestBody'
	 *     responses:
	 *       201:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/SubscriptionCreateResponseBody'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       500:
	 *         $ref: '#/components/schemas/InternalError'
	 */

	create = async (request: Request, response: Response) => {
		const body: SubscriptionCreateRequestBody = request.body;

		// ensure trials don't succeed 30 days (default)
		if (!body.trialPeriodDays || body.trialPeriodDays > MaxAllowedTrialPeriodDays) {
			body.trialPeriodDays = MaxAllowedTrialPeriodDays;
		}

		if (lacksStripeCustomer(response.locals.customer)) {
			return response
				.status(StatusCodes.CONFLICT)
				.json({ ...NO_STRIPE_CUSTOMER } satisfies SubscriptionCreateUnsuccessfulResponseBody);
		}
		try {
			if (body.trialMode) {
				return await this.startTrialForPlan(response, body);
			} else {
				return await this.createCheckoutSession(response, body);
			}
		} catch (error) {
			if (isMissingStripeCustomer(error)) {
				return response
					.status(StatusCodes.CONFLICT)
					.json({ ...NO_STRIPE_CUSTOMER } satisfies SubscriptionCreateUnsuccessfulResponseBody);
			}
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies SubscriptionCreateUnsuccessfulResponseBody);
		}
	};

	async createCheckoutSession(response: Response, body: SubscriptionCreateRequestBody) {
		const stripe = response.locals.stripe as Stripe;
		const { price, quantity = 1, cancelURL, successURL, idempotencyKey, trialPeriodDays } = body;
		// The free trial is offered once per customer, whichever plan it starts on
		const trial = (await trialStillAvailable(stripe, response.locals.customer)) ? trialPeriodDays : undefined;

		const session = await stripe.checkout.sessions.create(
			{
				mode: 'subscription',
				customer: response.locals.customer.paymentProviderId,
				line_items: [{ price, quantity }],
				success_url: successURL,
				cancel_url: cancelURL,
				subscription_data: {
					trial_period_days: trial,
				},
			},
			{ idempotencyKey }
		);

		if (session.lastResponse?.statusCode !== StatusCodes.OK) {
			return response.status(StatusCodes.BAD_GATEWAY).json({
				error: 'Checkout session was not created',
			} satisfies SubscriptionCreateUnsuccessfulResponseBody);
		}

		if (!session.url) {
			return response.status(StatusCodes.BAD_GATEWAY).json({
				error: 'Checkout session URL was not provided',
			} satisfies SubscriptionCreateUnsuccessfulResponseBody);
		}

		return response.json({
			sessionURL: session.url as string,
		} satisfies SubscriptionCreateResponseBody);
	}

	async startTrialForPlan(response: Response, body: SubscriptionCreateRequestBody): Promise<Response> {
		const stripe = response.locals.stripe as Stripe;

		if (await DeletedAccountRecordService.instance.hasPriorDeletedAccount(response.locals.customer.email)) {
			return response.status(StatusCodes.FORBIDDEN).json({
				error: 'This email previously had a cheqd Studio account. New free trials are not available for this email -- please choose a paid plan to continue.',
			} satisfies SubscriptionCreateUnsuccessfulResponseBody);
		}
		if (!(await trialStillAvailable(stripe, response.locals.customer))) {
			return response.status(StatusCodes.FORBIDDEN).json({
				error: 'This account has already had its free trial. Please choose a paid plan to continue.',
			} satisfies SubscriptionCreateUnsuccessfulResponseBody);
		}

		const { price, quantity = 1, trialPeriodDays } = body;
		const subscriptionResponse = await stripe.subscriptions.create({
			customer: response.locals.customer.paymentProviderId,
			items: [{ price: price, quantity: quantity }],
			payment_settings: {
				save_default_payment_method: 'on_subscription',
			},
			trial_period_days: trialPeriodDays,
			trial_settings: {
				end_behavior: {
					missing_payment_method: 'cancel',
				},
			},
		});

		if (subscriptionResponse.lastResponse.statusCode !== StatusCodes.OK) {
			return response.status(StatusCodes.BAD_GATEWAY).json({
				error: 'Failed to start trial plan',
			} satisfies SubscriptionCreateUnsuccessfulResponseBody);
		}

		return response.status(StatusCodes.NO_CONTENT);
	}

	/**
	 * @openapi
	 *
	 * /admin/subscription/update:
	 *   post:
	 *     summary: Update a subscription
	 *     description: Updates an existing subscription
	 *     tags: [Subscription]
	 *     requestBody:
	 *       content:
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/SubscriptionUpdateRequestBody'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/SubscriptionUpdateResponseBody'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       500:
	 *         $ref: '#/components/schemas/InternalError'
	 */
	@validate
	@syncOne
	async update(request: Request, response: Response) {
		const stripe = response.locals.stripe as Stripe;
		const { returnURL, isManagePlan, priceId } = request.body satisfies SubscriptionUpdateRequestBody;
		if (lacksStripeCustomer(response.locals.customer)) {
			return response
				.status(StatusCodes.CONFLICT)
				.json({ ...NO_STRIPE_CUSTOMER } satisfies SubscriptionUpdateUnsuccessfulResponseBody);
		}
		try {
			// Get the subscription object from the DB
			const subscription = await SubscriptionService.instance.findCurrent(response.locals.customer);
			if (!subscription) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: `Subscription was not found`,
				} satisfies SubscriptionUpdateUnsuccessfulResponseBody);
			}
			// retrieve subscription to get subscription item id, which is different from subscriptionId.
			const _sub = await stripe.subscriptions.retrieve(subscription.subscriptionId as string);
			if (_sub.lastResponse?.statusCode !== StatusCodes.OK) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: `Subscription was not found`,
				} satisfies SubscriptionGetUnsuccessfulResponseBody);
			}

			// Create portal link
			const session = await stripe.billingPortal.sessions.create({
				customer: response.locals.customer.paymentProviderId,
				return_url: returnURL,
				// based on request body, trigger a manage or confirm update flow.
				flow_data: isManagePlan
					? undefined
					: {
							type: 'subscription_update_confirm',
							subscription_update_confirm: {
								subscription: subscription.subscriptionId,
								items: [
									{
										id: _sub.items.data[0].id, // subscription item id
										price: priceId, // the new price
									},
								],
							},
							after_completion: {
								type: 'redirect',
								redirect: {
									return_url: returnURL,
								},
							},
						},
			});

			if (session.lastResponse?.statusCode !== StatusCodes.OK) {
				return response.status(StatusCodes.BAD_GATEWAY).json({
					error: 'Billing portal session for updating the subscription was not created',
				} satisfies SubscriptionUpdateUnsuccessfulResponseBody);
			}
			return response.status(StatusCodes.OK).json({
				sessionURL: session.url,
			} satisfies SubscriptionUpdateResponseBody);
		} catch (error) {
			if (isMissingStripeCustomer(error)) {
				return response
					.status(StatusCodes.CONFLICT)
					.json({ ...NO_STRIPE_CUSTOMER } satisfies SubscriptionUpdateUnsuccessfulResponseBody);
			}
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies SubscriptionUpdateUnsuccessfulResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /admin/subscription/list:
	 *  get:
	 *    summary: Get a list of subscriptions
	 *    description: Get a list of subscriptions
	 *    tags: [Subscription]
	 *    parameters:
	 *      - in: query
	 *        name: paymentProviderId
	 *        schema:
	 *          type: string
	 *          description: The customer id. If passed - returns filtered by this customer list of subscriptions.
	 *    responses:
	 *      200:
	 *        description: A list of subscriptions
	 *        content:
	 *          application/json:
	 *            schema:
	 *              $ref: '#/components/schemas/SubscriptionListResponseBody'
	 *      400:
	 *        $ref: '#/components/schemas/InvalidRequest'
	 *      401:
	 *        $ref: '#/components/schemas/UnauthorizedError'
	 *      500:
	 *        $ref: '#/components/schemas/InternalError'
	 *      404:
	 *        $ref: '#/components/schemas/NotFoundError'
	 */

	@validate
	@syncCustomer
	public async list(request: Request, response: Response) {
		const stripe = response.locals.stripe as Stripe;
		const paymentProviderId = response.locals.customer?.paymentProviderId;
		// Always scoped to the caller's own Stripe customer: without one there is nothing to list
		if (!paymentProviderId) {
			return response.status(StatusCodes.NOT_FOUND).json({
				error: `Subscriptions were not found`,
			} satisfies SubscriptionListUnsuccessfulResponseBody);
		}
		try {
			// Get the subscriptions
			const subscriptions = await stripe.subscriptions.list({
				customer: paymentProviderId as string,
			});

			if (subscriptions.lastResponse?.statusCode !== StatusCodes.OK) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: `Subscriptions were not found`,
				} satisfies SubscriptionListUnsuccessfulResponseBody);
			}
			return response.status(StatusCodes.OK).json({
				subscriptions: subscriptions,
			} satisfies SubscriptionListResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies SubscriptionListUnsuccessfulResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /admin/subscription/get:
	 *   get:
	 *     summary: Get a subscription
	 *     description: Get a subscription
	 *     tags: [Subscription]
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *                $ref: '#/components/schemas/SubscriptionGetResponseBody'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       500:
	 *         $ref: '#/components/schemas/InternalError'
	 *       404:
	 *         $ref: '#/components/schemas/NotFoundError'
	 */
	@validate
	@syncOne
	async get(request: Request, response: Response) {
		const stripe = response.locals.stripe as Stripe;
		try {
			// Get the subscriptionId from the request
			const _sub = await SubscriptionService.instance.findCurrent(response.locals.customer);
			if (!_sub) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: `Subscription was not found`,
				} satisfies SubscriptionGetUnsuccessfulResponseBody);
			}
			const subscription = await stripe.subscriptions.retrieve(_sub.subscriptionId as string);
			if (subscription.lastResponse?.statusCode !== StatusCodes.OK) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: `Subscription was not found`,
				} satisfies SubscriptionGetUnsuccessfulResponseBody);
			}
			return response.status(StatusCodes.OK).json({
				subscription: subscription,
			} satisfies SubscriptionGetResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies SubscriptionGetUnsuccessfulResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /admin/subscription/cancel:
	 *  delete:
	 *    summary: Cancel a subscription
	 *    description: Cancels an existing subscription
	 *    tags: [Subscription]
	 *    requestBody:
	 *      content:
	 *        application/json:
	 *          schema:
	 *            $ref: '#/components/schemas/SubscriptionCancelRequestBody'
	 *    responses:
	 *      200:
	 *        description: The request was successful.
	 *        content:
	 *          application/json:
	 *            schema:
	 *              $ref: '#/components/schemas/SubscriptionCancelResponseBody'
	 *      400:
	 *        $ref: '#/components/schemas/InvalidRequest'
	 *      401:
	 *        $ref: '#/components/schemas/UnauthorizedError'
	 *      500:
	 *        $ref: '#/components/schemas/InternalError'
	 *      404:
	 *        $ref: '#/components/schemas/NotFoundError'
	 */
	@validate
	@syncOne
	async cancel(request: Request, response: Response) {
		const stripe = response.locals.stripe as Stripe;
		const { subscriptionId, idempotencyKey } = request.body satisfies SubscriptionCancelRequestBody;

		try {
			if (!(await ownsSubscription(stripe, response.locals.customer, subscriptionId as string))) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: `Subscription was not found`,
				} satisfies SubscriptionCancelUnsuccessfulResponseBody);
			}
			// Cancel the subscription
			const subscription = await SubscriptionService.instance.cancel(
				stripe,
				subscriptionId as string,
				idempotencyKey
			);

			// Check if the subscription was cancelled
			if (subscription.lastResponse?.statusCode !== StatusCodes.OK) {
				return response.status(StatusCodes.BAD_GATEWAY).json({
					error: `Subscription was not deleted`,
				} satisfies SubscriptionCancelUnsuccessfulResponseBody);
			}
			return response.status(StatusCodes.OK).json({
				subscription: subscription,
			} satisfies SubscriptionCancelResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies SubscriptionCancelUnsuccessfulResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /admin/subscription/resume:
	 *   post:
	 *     summary: Resume a subscription
	 *     description: Resumes an existing subscription
	 *     tags: [Subscription]
	 *     requestBody:
	 *       content:
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/SubscriptionResumeRequestBody'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/SubscriptionResumeResponseBody'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       500:
	 *         $ref: '#/components/schemas/InternalError'
	 *       404:
	 *         $ref: '#/components/schemas/NotFoundError'
	 */
	@validate
	@syncOne
	async resume(request: Request, response: Response) {
		const stripe = response.locals.stripe as Stripe;
		const { subscriptionId, idempotencyKey } = request.body satisfies SubscriptionResumeRequestBody;
		try {
			if (!(await ownsSubscription(stripe, response.locals.customer, subscriptionId as string))) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: `Subscription was not found`,
				} satisfies SubscriptionResumeUnsuccessfulResponseBody);
			}
			// Resume the subscription
			const subscription = await stripe.subscriptions.resume(subscriptionId as string, {
				idempotencyKey: idempotencyKey,
			});

			// Check if the subscription was resumed
			if (subscription.lastResponse?.statusCode !== StatusCodes.OK) {
				return response.status(StatusCodes.BAD_GATEWAY).json({
					error: `Subscription was not resumed`,
				} satisfies SubscriptionResumeUnsuccessfulResponseBody);
			}
			return response.status(StatusCodes.OK).json({
				subscription: subscription,
			} satisfies SubscriptionResumeResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies SubscriptionResumeUnsuccessfulResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /admin/checkout/session/{id}:
	 *  get:
	 *    summary: Get a Stripe checkout session
	 *    description: Retrieves a Stripe checkout session by id
	 *    tags: [Subscription]
	 *    parameters:
	 *     - in: path
	 *       name: id
	 *       schema:
	 *         type: string
	 *         description: The session id which identifies a unique checkout session in Stripe
	 *       required: true
	 *    responses:
	 *      200:
	 *        description: A Stripe checkout session record
	 *        content:
	 *          application/json:
	 *            schema:
	 *              $ref: '#/components/schemas/CheckoutSessionGetResponseBody'
	 *      400:
	 *        $ref: '#/components/schemas/InvalidRequest'
	 *      401:
	 *        $ref: '#/components/schemas/UnauthorizedError'
	 *      500:
	 *        $ref: '#/components/schemas/InternalError'
	 *      404:
	 *        $ref: '#/components/schemas/NotFoundError'
	 */
	// @validate
	async getCheckoutSession(request: Request, response: Response) {
		const stripe = response.locals.stripe as Stripe;
		const checkoutSessionId = Array.isArray(request.params.id)
			? request.params.id[0]
			: (request.params.id as string);
		try {
			// retrieve the checkout session. An unknown id answers exactly like another customer's session.
			const checkoutSession = await stripe.checkout.sessions
				.retrieve(checkoutSessionId)
				.catch((error: unknown) => {
					if (isStripeMissing(error)) {
						return null;
					}
					throw error;
				});

			// Only the Stripe customer that opened the session may read it.
			if (!checkoutSession || !stripeObjectBelongsTo(checkoutSession.customer, response.locals.customer)) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: `Checkout session not found`,
				} satisfies CheckoutSessionGetUnsuccessfulResponseBody);
			}

			// Check if the subscription was resumed
			if (checkoutSession.lastResponse?.statusCode !== StatusCodes.OK) {
				return response.status(StatusCodes.BAD_GATEWAY).json({
					error: `Checkout session not found`,
				} satisfies CheckoutSessionGetUnsuccessfulResponseBody);
			}
			return response.status(StatusCodes.OK).json({
				session: checkoutSession,
			} satisfies CheckoutSessionGetResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies SubscriptionResumeUnsuccessfulResponseBody);
		}
	}
}
