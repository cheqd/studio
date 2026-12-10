import type Stripe from 'stripe';
import type { Request, Response } from 'express';
import * as dotenv from 'dotenv';
import { StatusCodes } from 'http-status-codes';
import { EventTracker, eventTracker } from '../../services/track/tracker.js';
import type { INotifyMessage } from '../../types/track.js';
import { OperationNameEnum } from '../../types/constants.js';
import { SubscriptionService } from '../../services/admin/subscription.js';
import { CustomerService } from '../../services/api/customer.js';
import { LogToHelper } from '../../middleware/auth/logto-helper.js';
import { DeletedAccountRecordService } from '../../services/api/deleted-account-record.js';
import { UserService } from '../../services/api/user.js';
import type { CustomerEntity } from '../../database/entities/customer.entity.js';
import { buildSubscriptionData } from '../../services/track/helpers.js';
import { linkStripeCustomer } from '../../services/admin/stripe-customer-link.js';
import { withPayerLock } from '../../services/identity/ledger-lock.js';
import { sharedPayerLockSource } from '../../services/identity/payer-lock-pool.js';

dotenv.config();
export class WebhookController {
	public static instance = new WebhookController();

	public async handleWebhook(request: Request, response: Response) {
		// Signature verification and webhook handling is placed in the same method
		// cause stripe uses the mthod which validate the signature and provides the event.
		let event = request.body;
		const stripe = response.locals.stripe as Stripe;

		if (!process.env.STRIPE_WEBHOOK_SECRET) {
			await eventTracker.notify({
				message: 'Stripe webhook secret not found. Webhook ID: ${request.body.id}.',
				severity: 'error',
			} satisfies INotifyMessage);
			return response.sendStatus(StatusCodes.BAD_REQUEST);
		}

		const signature = request.headers['stripe-signature'];
		if (!signature) {
			await eventTracker.notify({
				message: 'Webhook signature not found. Webhook ID: ${request.body.id}.',
				severity: 'error',
			} satisfies INotifyMessage);
			return response.sendStatus(StatusCodes.BAD_REQUEST);
		}

		try {
			event = stripe.webhooks.constructEvent(request.rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
		} catch (err) {
			await eventTracker.notify({
				message: `Webhook signature verification failed. Webhook ID: ${request.body.id}. Error: ${(err as Record<string, unknown>)?.message || err}`,
				severity: 'error',
			} satisfies INotifyMessage);
			return response.sendStatus(StatusCodes.BAD_REQUEST);
		}

		try {
			// Handle the event
			switch (event.type) {
				case 'customer.subscription.deleted':
					await WebhookController.instance.handleSubscriptionCancel(stripe, event.data.object);
					break;
				case 'customer.subscription.created':
					await WebhookController.instance.handleSubscriptionCreate(stripe, event.data.object);
					break;
				case 'customer.subscription.updated':
					await WebhookController.instance.handleSubscriptionUpdate(stripe, event.data.object);
					break;
				default:
					// Unexpected event type
					await eventTracker.notify({
						message: EventTracker.compileBasicNotification(
							`Unexpected event: ${event} with type: ${event?.type}`,
							'Stripe Webhook: unexpected'
						),
						severity: 'error',
					} satisfies INotifyMessage);
			}
			// Return a 200 response to acknowledge receipt of the event
			return response.status(StatusCodes.OK).send();
		} catch (error) {
			// Unexpected event type
			await eventTracker.notify({
				message: EventTracker.compileBasicNotification(
					`Webhook failed: ${(error as Error)?.message || error} with type: ${event?.type}`,
					'Stripe Webhook: unexpected'
				),
				severity: 'error',
			} satisfies INotifyMessage);

			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			});
		}
	}

	/**
	 * Stripe can deliver a customer's events together and out of order. Each is handled on its own, so an older one
	 * cannot finish after a newer one and put back the roles of the plan the customer has left. The lock is the one
	 * ledger writes use: it waits in memory and has its own connection pool, so a burst of events cannot use up the
	 * main pool that the work itself needs.
	 */
	private oneAtATime<T>(stripeSubscription: Stripe.Subscription, work: () => Promise<T>): Promise<T> {
		const { paymentProviderId } = buildSubscriptionData(stripeSubscription);
		return withPayerLock(sharedPayerLockSource(), `stripe-customer:${paymentProviderId}`, work);
	}

	async handleSubscriptionCreate(
		stripe: Stripe,
		stripeSubscription: Stripe.Subscription,
		customer?: CustomerEntity
	): Promise<void> {
		return this.oneAtATime(stripeSubscription, async () => {
			// As for an update, only Stripe knows how it is now. A late event must not bring back a plan that has ended
			const current = await stripe.subscriptions.retrieve(stripeSubscription.id);
			if (current.status !== 'canceled') return this.createSubscription(stripe, current, customer);
			await eventTracker.notify({
				message: EventTracker.compileBasicNotification(
					`Subscription with id: ${current.id} was not created: it is already canceled.`,
					OperationNameEnum.SUBSCRIPTION_CREATE
				),
				severity: 'info',
			});
		});
	}

	private async createSubscription(
		stripe: Stripe,
		stripeSubscription: Stripe.Subscription,
		customer?: CustomerEntity
	): Promise<void> {
		const data = buildSubscriptionData(stripeSubscription);
		const operation = OperationNameEnum.SUBSCRIPTION_CREATE;

		await eventTracker.notify({
			message: EventTracker.compileBasicNotification(
				`Subscription status is ${stripeSubscription.status} for subscription with id: ${stripeSubscription.id}`,
				'Stripe Webhook: customer.subscription.created'
			),
			severity: 'info',
		} satisfies INotifyMessage);

		const [product, stripeCustomer] = await Promise.all([
			stripe.products.retrieve(data.productId),
			stripe.customers.retrieve(data.paymentProviderId),
		]);
		if (!customer) {
			const customers = await CustomerService.instance.customerRepository.find({
				where: { paymentProviderId: data.paymentProviderId },
			});
			if (customers.length === 0) {
				// we add an additional check in case that a customer was created locally with email and no paymentProviderId
				if (!stripeCustomer.deleted && stripeCustomer.email) {
					const customerWithoutPaymentProviderId = await CustomerService.instance.customerRepository.findOne({
						where: { email: stripeCustomer.email },
					});

					if (!customerWithoutPaymentProviderId) {
						await eventTracker.notify({
							message: EventTracker.compileBasicNotification(
								`Customer not found for Cheqd Studio, creating new customer record with paymentProviderId: ${data.paymentProviderId}`,
								operation
							),
							severity: 'info',
						});

						const customerName = stripeCustomer.name ?? stripeCustomer.email;
						customers.push(
							await CustomerService.instance.create(
								customerName,
								stripeCustomer.email,
								undefined,
								data.paymentProviderId
							)
						);
					} else {
						// Matched by email: save the Stripe customer on it, or plan changes and payment details fail
						// later for want of `paymentProviderId` (U-103).
						const link = await linkStripeCustomer(
							customerWithoutPaymentProviderId,
							data.paymentProviderId,
							(update) => CustomerService.instance.update(update)
						);
						if (link.outcome === 'conflict') {
							// For staff to put right: sending the event again would not help, so it is acknowledged
							await eventTracker.notify({
								message: EventTracker.compileBasicNotification(
									`Customer ${customerWithoutPaymentProviderId.customerId} matched by email is already linked to another Stripe customer; subscription ${data.subscriptionId} was not applied. Stripe customer: ${data.paymentProviderId}`,
									operation
								),
								severity: 'error',
							});
							return;
						}
						customers.push(customerWithoutPaymentProviderId);
					}
				} else {
					const message = EventTracker.compileBasicNotification(
						`Customer not found for Cheqd Studio, cannot create new customer without a email id: ${data.paymentProviderId}`,
						operation
					);
					await eventTracker.notify({
						message,
						severity: 'error',
					});
					throw new Error(message);
				}
			} else if (customers.length !== 1) {
				const message = EventTracker.compileBasicNotification(
					`Only one Stripe account should be associated with CaaS customer. Stripe accountId: ${data.paymentProviderId}.`,
					operation
				);
				await eventTracker.notify({
					message,
					severity: 'error',
				});
				throw new Error(message);
			}

			customer = customers[0];
		}

		const subscription = await SubscriptionService.instance.create(
			data.subscriptionId,
			customer,
			data.status,
			data.currentPeriodStart,
			data.currentPeriodEnd,
			data.trialStart as Date,
			data.trialEnd as Date
		);
		if (!subscription) {
			const message = EventTracker.compileBasicNotification(
				`Failed to create a new subscription with id: ${data.subscriptionId}.`,
				operation
			);
			await eventTracker.notify({
				message,
				severity: 'error',
			});
			throw new Error(message);
		}

		await this.syncLogtoRoles(operation, customer.customerId, product);

		await eventTracker.notify({
			message: EventTracker.compileBasicNotification(
				`Subscription created with id: ${data.subscriptionId}.`,
				operation
			),
			severity: 'info',
		});
	}

	async handleSubscriptionUpdate(stripe: Stripe, stripeSubscription: Stripe.Subscription): Promise<void> {
		return this.oneAtATime(stripeSubscription, async () => {
			// The event holds the subscription as it was when the event was made; only Stripe knows how it is now
			const current = await stripe.subscriptions.retrieve(stripeSubscription.id);
			if (await this.leftUnapplied(stripe, current)) return;
			if (current.status === 'canceled') return this.cancelSubscription(current);
			return this.updateSubscription(stripe, current);
		});
	}

	async handleSubscriptionCancel(stripe: Stripe, stripeSubscription: Stripe.Subscription): Promise<void> {
		return this.oneAtATime(stripeSubscription, async () => {
			if (await this.leftUnapplied(stripe, stripeSubscription)) return;
			return this.cancelSubscription(stripeSubscription);
		});
	}

	/**
	 * Whether `createSubscription` left the subscription out because its account is linked to another Stripe customer. Staff
	 * were told then, and there is nothing to change now. A subscription that is only missing may not have been stored yet,
	 * so its event still fails and Stripe sends it again.
	 */
	private async leftUnapplied(stripe: Stripe, stripeSubscription: Stripe.Subscription): Promise<boolean> {
		const { subscriptionId, paymentProviderId } = buildSubscriptionData(stripeSubscription);
		if (await CustomerService.instance.findbyPaymentProviderId(paymentProviderId)) return false;
		if (await SubscriptionService.instance.get(subscriptionId)) return false;
		const stripeCustomer = await stripe.customers.retrieve(paymentProviderId);
		if (stripeCustomer.deleted || !stripeCustomer.email) return false;
		const account = await CustomerService.instance.customerRepository.findOne({
			where: { email: stripeCustomer.email },
		});
		return !!account?.paymentProviderId?.trim();
	}

	private async updateSubscription(stripe: Stripe, stripeSubscription: Stripe.Subscription): Promise<void> {
		const data = buildSubscriptionData(stripeSubscription);
		const operation = OperationNameEnum.SUBSCRIPTION_UPDATE;

		await eventTracker.notify({
			message: EventTracker.compileBasicNotification(
				`Subscription status is ${stripeSubscription.status} for subscription with id: ${stripeSubscription.id}`,
				'Stripe Webhook: customer.subscription.updated'
			),
			severity: 'info',
		} satisfies INotifyMessage);

		const subscription = await SubscriptionService.instance.update(
			data.subscriptionId,
			data.status,
			data.currentPeriodStart,
			data.currentPeriodEnd,
			data.trialStart as Date,
			data.trialEnd as Date
		);
		if (!subscription) {
			const message = EventTracker.compileBasicNotification(
				`Failed to update subscription with id: ${data.subscriptionId}.`,
				operation
			);
			await eventTracker.notify({
				message,
				severity: 'error',
			});

			throw new Error(message);
		}

		const [customer, product] = await Promise.all([
			this.customerOf(operation, data.subscriptionId, data.paymentProviderId),
			stripe.products.retrieve(data.productId),
		]);
		await this.syncLogtoRoles(operation, customer.customerId, product);

		await eventTracker.notify({
			message: EventTracker.compileBasicNotification(
				`Subscription updated with id: ${data.subscriptionId}.`,
				operation
			),
			severity: 'info',
		});
	}

	private async cancelSubscription(stripeSubscription: Stripe.Subscription): Promise<void> {
		const data = buildSubscriptionData(stripeSubscription);
		const operation = OperationNameEnum.SUBSCRIPTION_CANCEL;

		await eventTracker.notify({
			message: EventTracker.compileBasicNotification(
				`Subscription status is ${stripeSubscription.status} for subscription with id: ${stripeSubscription.id}`,
				'Stripe Webhook: customer.subscription.deleted'
			),
			severity: 'info',
		} satisfies INotifyMessage);

		if (await this.wentWithItsAccount(data.subscriptionId, data.paymentProviderId)) {
			await eventTracker.notify({
				message: EventTracker.compileBasicNotification(
					`Subscription canceled with id: ${data.subscriptionId}. Nothing to change: its account was deleted.`,
					operation
				),
				severity: 'info',
			});
			return;
		}

		const subscription = await SubscriptionService.instance.update(data.subscriptionId, data.status);
		if (!subscription) {
			const message = EventTracker.compileBasicNotification(
				`Failed to cancel subscription with id: ${data.subscriptionId}.`,
				operation
			);
			await eventTracker.notify({
				message,
				severity: 'error',
			});

			throw new Error(message);
		}

		const customer = await this.customerOf(operation, data.subscriptionId, data.paymentProviderId);
		// The roles belong to the customer, not to the subscription: one that is still running keeps them
		const running = await SubscriptionService.instance.findCurrent(customer);
		if (!running) await this.syncLogtoRoles(operation, customer.customerId);

		await eventTracker.notify({
			message: EventTracker.compileBasicNotification(
				`Subscription canceled with id: ${data.subscriptionId}.${running ? ' Roles kept: another subscription is running.' : ''}`,
				operation
			),
			severity: 'info',
		});
	}

	/**
	 * Whether Studio has neither the subscription nor its Stripe customer because the account was deleted. Deleting an
	 * account cancels its subscription, and Stripe's event about that usually arrives once the records are gone. Absent
	 * records alone do not show this: they may not have been written yet, and then the event has to fail so that Stripe
	 * sends it again. The record that the deletion leaves tells the two apart.
	 */
	private async wentWithItsAccount(subscriptionId: string, paymentProviderId: string): Promise<boolean> {
		if (await SubscriptionService.instance.get(subscriptionId)) return false;
		if (await CustomerService.instance.findbyPaymentProviderId(paymentProviderId)) return false;
		return DeletedAccountRecordService.instance.hasStripeCustomer(paymentProviderId);
	}

	/**
	 * The Studio customer a subscription belongs to. An account that was matched to Stripe by email may have no Stripe
	 * customer id, so the subscription's own record is the fallback, and the id is saved for next time (#943). With no
	 * customer this throws: the webhook then answers 500 and Stripe sends the event again.
	 */
	private async customerOf(
		operation: OperationNameEnum,
		subscriptionId: string,
		paymentProviderId: string
	): Promise<CustomerEntity> {
		const linked = await CustomerService.instance.findbyPaymentProviderId(paymentProviderId);
		if (linked) return linked;

		const customer = (await SubscriptionService.instance.get(subscriptionId))?.customer;
		if (!customer) {
			const message = EventTracker.compileBasicNotification(
				`No customer found for subscription with id: ${subscriptionId}. Roles were not changed.`,
				operation
			);
			await eventTracker.notify({ message, severity: 'error' });
			throw new Error(message);
		}
		const link = await linkStripeCustomer(customer, paymentProviderId, (update) =>
			CustomerService.instance.update(update)
		);
		if (link.outcome === 'conflict') {
			await eventTracker.notify({
				message: EventTracker.compileBasicNotification(
					`Customer ${customer.customerId} is linked to another Stripe customer; the link was not changed. Stripe customer: ${paymentProviderId}`,
					operation
				),
				severity: 'error',
			});
		}
		return customer;
	}

	private async handleCustomerRoleAssignment(
		operation: OperationNameEnum,
		logToHelper: LogToHelper,
		userLogtoId: string,
		product: Stripe.Response<Stripe.Product>
	) {
		const roleAssignmentResponse = await logToHelper.assignCustomerPlanRoles(userLogtoId, product);
		if (roleAssignmentResponse.status !== 201 && roleAssignmentResponse.status !== 200) {
			const message = EventTracker.compileBasicNotification(
				`Failed to assign roles to user for planType ${product.name}: ${roleAssignmentResponse.error}`,
				operation
			);
			await eventTracker.notify({
				message,
				severity: 'error',
			});
			throw new Error(message);
		}

		await eventTracker.notify({
			message: EventTracker.compileBasicNotification(
				`${product.name} plan assigned to user with logtoId ${userLogtoId}`,
				operation
			),
			severity: 'info',
		});
	}

	private async handleCustomerRoleRemoval(operation: OperationNameEnum, logto: LogToHelper, userLogtoId: string) {
		const responses = await Promise.allSettled([
			logto.removeLogtoRoleFromUser(userLogtoId, process.env.LOGTO_TESTNET_ROLE_ID.trim()),
			logto.removeLogtoRoleFromUser(userLogtoId, process.env.LOGTO_MAINNET_ROLE_ID.trim()),
		]);

		const allRolesRemoved = responses.every((r) => r.status === 'fulfilled' && r.value.status === StatusCodes.OK);
		if (allRolesRemoved) {
			await eventTracker.notify({
				message: EventTracker.compileBasicNotification(
					`Roles have been removed successfully for user with id: ${userLogtoId}`,
					operation
				),
				severity: 'info',
			});
			return;
		}

		for (const resp of responses) {
			if (resp.status === 'rejected' || resp.value.status !== StatusCodes.OK) {
				const errMsg = resp.status === 'rejected' ? (resp.reason as Error).message : resp.value.error;
				await eventTracker.notify({
					message: EventTracker.compileBasicNotification(`Role removal error: ${errMsg}`, operation),
					severity: 'error',
				});
				throw new Error(errMsg);
			}
		}
	}

	private async syncLogtoRoles(
		operation: OperationNameEnum,
		customerId: string,
		product?: Stripe.Response<Stripe.Product>
	) {
		const logToHelper = new LogToHelper();
		const setupResp = await logToHelper.setup();
		if (setupResp.status !== StatusCodes.OK) {
			const message = EventTracker.compileBasicNotification(
				`Logto client initialisation failed: ${setupResp.error}`,
				operation
			);
			await eventTracker.notify({
				message,
				severity: 'error',
			});

			throw new Error(message);
		}

		const user = await UserService.instance.userRepository.findOne({ where: { customer: { customerId } } });

		if (user) {
			switch (operation) {
				case OperationNameEnum.SUBSCRIPTION_CREATE:
				case OperationNameEnum.SUBSCRIPTION_UPDATE:
					if (!product) throw new Error('A plan is needed to assign roles');
					return await this.handleCustomerRoleAssignment(operation, logToHelper, user.logToId, product);
				case OperationNameEnum.SUBSCRIPTION_CANCEL:
					return await this.handleCustomerRoleRemoval(operation, logToHelper, user.logToId);
			}
		}

		const message = EventTracker.compileBasicNotification(
			`Role assignment failed: No user found with customerId: ${customerId}`,
			operation
		);
		await eventTracker.notify({
			message,
			severity: 'error',
		});
		throw new Error(message);
	}
}
