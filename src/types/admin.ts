import type Stripe from 'stripe';
import type { UnsuccessfulResponseBody } from './shared.js';
import { CheqdNetwork } from '@cheqd/sdk';
import { config } from 'dotenv';

config();

export type ProductWithPrices = Stripe.Product & {
	prices?: Stripe.Price[];
};

export type APIServiceOptions = {
	decryptionNeeded: boolean;
};

export type ProductListUnsuccessfulResponseBody = UnsuccessfulResponseBody;
export type ProductGetUnsuccessfulResponseBody = UnsuccessfulResponseBody;

export type ProductListResponseBody = {
	products: Stripe.ApiList<ProductWithPrices>;
};

export type ProductGetResponseBody = {
	product: ProductWithPrices;
};

// Prices
// List
export type PriceListResponseBody = {
	prices: Stripe.ApiList<Stripe.Price>;
};
export type PriceListUnsuccessfulResponseBody = UnsuccessfulResponseBody;

// Subscription
// Create
export type SubscriptionCreateRequestBody = {
	price: string;
	successURL: string;
	cancelURL: string;
	quantity?: number;
	trialPeriodDays?: number;
	idempotencyKey?: string;
	trialMode?: boolean;
};

export type SubscriptionCreateResponseBody = {
	sessionURL?: Stripe.Checkout.Session['url'];
};

export type SubscriptionUpdateResponseBody = {
	sessionURL: string;
};

// Update
export type SubscriptionUpdateRequestBody = {
	returnURL: string;
	isManagePlan: boolean;
	priceId?: string;
};

// Get
export type SubscriptionGetRequestBody = {
	subscriptionId: string;
};

export type SubscriptionGetResponseBody = {
	subscription: Stripe.Response<Stripe.Subscription>;
};

// List
export type SubscriptionListResponseBody = {
	subscriptions: Stripe.Response<Stripe.ApiList<Stripe.Subscription>>;
};

// Delete
export type SubscriptionCancelRequestBody = {
	subscriptionId: string;
};

export type SubscriptionCancelResponseBody = {
	subscription: Stripe.Subscription;
	idempotencyKey?: string;
};

//Resume

export type SubscriptionResumeRequestBody = {
	subscriptionId: string;
	idempotencyKey?: string;
};

export type SubscriptionResumeResponseBody = {
	subscription: Stripe.Response<Stripe.Subscription>;
};

export type CheckoutSessionGetResponseBody = {
	session: Stripe.Response<Stripe.Checkout.Session>;
};

export type SubscriptionCreateUnsuccessfulResponseBody = UnsuccessfulResponseBody;
export type SubscriptionListUnsuccessfulResponseBody = UnsuccessfulResponseBody;
export type SubscriptionGetUnsuccessfulResponseBody = UnsuccessfulResponseBody;
export type SubscriptionUpdateUnsuccessfulResponseBody = UnsuccessfulResponseBody;
export type SubscriptionCancelUnsuccessfulResponseBody = UnsuccessfulResponseBody;
export type SubscriptionResumeUnsuccessfulResponseBody = UnsuccessfulResponseBody;
export type CheckoutSessionGetUnsuccessfulResponseBody = UnsuccessfulResponseBody;

// Customer
// Get

export type PortalCustomerGetUnsuccessfulResponseBody = UnsuccessfulResponseBody;

// API key
export type APIKeyResponseBody = {
	/** The full key in the create response only. Everywhere else it is masked, as from APIKeyService.maskAPIKey. */
	apiKey: string;
	/** A stable identifier that is not a secret (the key's SHA-256 fingerprint). Update, revoke and get accept it. */
	apiKeyId: string;
	name: string;
	createdAt: string;
	expiresAt: string;
	revoked: boolean;
	expired: boolean;
};
// Create
export type APIKeyCreateRequestBody = {
	name: string;
	expiresAt?: Date;
};

export type APIKeyCreateResponseBody = APIKeyResponseBody;
export type APIKeyCreateUnsuccessfulResponseBody = UnsuccessfulResponseBody;

// Update
export type APIKeyUpdateRequestBody = {
	/** Either the key itself or its identifier; `apiKeyId` wins when both are given. */
	apiKey?: string;
	apiKeyId?: string;
	name?: string;
	expiresAt?: Date;
	revoked?: boolean;
};
export type APIKeyUpdateResponseBody = APIKeyResponseBody;

export type APIKeyUpdateUnsuccessfulResponseBody = UnsuccessfulResponseBody;

// Revoke
export type APIKeyRevokeRequestBody = {
	/** Either the key itself or its identifier; `apiKeyId` wins when both are given. */
	apiKey?: string;
	apiKeyId?: string;
};
export type APIKeyRevokeResponseBody = {
	apiKey: string;
	apiKeyId: string;
	revoked: boolean;
};
export type APIKeyRevokeUnsuccessfulResponseBody = UnsuccessfulResponseBody;

// List
export type APIKeyListResponseBody = {
	apiKeys: APIKeyResponseBody[];
};
export type APIKeyListUnsuccessfulResponseBody = UnsuccessfulResponseBody;

// Get
export type APIKeyGetRequestBody = APIKeyResponseBody;
export type APIKeyGetResponseBody = APIKeyCreateResponseBody;
export type APIKeyGetUnsuccessfulResponseBody = UnsuccessfulResponseBody;

// Organisation
export type AdminOrganisationResponseBody = {
	name: string;
	email?: string;
	description?: string;
	cosmosAddress?: {
		[CheqdNetwork.Testnet]: string | null;
		[CheqdNetwork.Mainnet]: string | null;
	};
};

export type AdminOrganisationGetResponseBody = AdminOrganisationResponseBody;
export type AdminOrganisationGetUnsuccessfulResponseBody = UnsuccessfulResponseBody;

export type AdminOrganisationUpdateRequestBody = {
	name?: string;
	email?: string;
	description?: string;
};
export type AdminOrganisationUpdateResponseBody = AdminOrganisationGetResponseBody;
export type AdminOrganisationUpdateUnsuccessfulResponseBody = UnsuccessfulResponseBody;

// Utils

export type PaymentBehavior = Stripe.SubscriptionCreateParams.PaymentBehavior;
