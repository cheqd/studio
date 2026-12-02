import { EnvironmentType } from '@verida/types';

declare global {
	namespace NodeJS {
		interface ProcessEnv {
			// Base
			NODE_ENV: EnvironmentType;
			PORT: string;
			NPM_CONFIG_LOGLEVEL: string;
			LOG_LEVEL: string | 'info';
			LOCAL_STORE_TTL: string | undefined;

			// Network API endpoints
			MAINNET_RPC_URL: string;
			TESTNET_RPC_URL: string;
			RESOLVER_URL: string;
			APPLICATION_BASE_URL: string | 'http://localhost:3000';
			CORS_ALLOWED_ORIGINS: string | APPLICATION_BASE_URL;
			PROVIDER_ENDPOINT_ALLOWED_HOSTS?: string;
			ENABLE_EXTERNAL_DB: string | 'false';
			EXTERNAL_DB_CONNECTION_URL: string;
			EXTERNAL_DB_ENCRYPTION_KEY: string;
			EXTERNAL_DB_CERT: string | undefined;
			API_KEY_EXPIRATION: number;
			API_KEY_MAX_ACTIVE_PER_CUSTOMER?: string;

			// LogTo
			LOGTO_ENDPOINT: string;
			LOGTO_APP_ID: string;
			LOGTO_APP_SECRET: string;
			LOGTO_CLI_APP_IDS?: string;
			PORTAL_APP_IDS?: string;
			PORTAL_M2M_APP_IDS?: string;
			SHUTDOWN_GRACE_SECONDS?: string;
			LOGTO_DEFAULT_RESOURCE_URL: string;
			M2M_CLIENT_CUSTOMER_MAP?: string;
			LOGTO_M2M_APP_ID: string;
			LOGTO_M2M_APP_SECRET: string;
			LOGTO_MANAGEMENT_API: string;
			LOGTO_TESTNET_ROLE_ID: string;
			LOGTO_DEFAULT_ROLE_ID: string;
			LOGTO_MAINNET_ROLE_ID: string;
			LOGTO_WEBHOOK_SECRET: string;

			// Authentication
			ENABLE_AUTHENTICATION: string | 'false';
			COOKIE_SECRET: string;
			ENABLE_M2M_CUSTOMER_PATH?: string;

			// Portal credential screens: history counts only before this ISO date (the release date)
			CREDENTIAL_SCREENS_HISTORY_CUTOFF?: string;

			// Verida
			ENABLE_VERIDA_CONNECTOR: string | 'false';
			POLYGON_RPC_URL_MAINNET: string;
			POLYGON_RPC_URL_TESTNET: string;
			VERIDA_PRIVATE_KEY: string;
			POLYGON_PRIVATE_KEY: string;

			// Without external db
			ISSUER_PRIVATE_KEY_HEX: string;
			ISSUER_PUBLIC_KEY_HEX: string;
			DEFAULT_FEE_PAYER_MNEMONIC: string;
			ISSUER_DID: string;

			// Faucet
			FAUCET_URI: string;
			FAUCET_API_KEY: string;
			FAUCET_AMOUNT: string;
			FAUCET_ACCESS_CLIENT_ID: string;
			FAUCET_ACCESS_CLIENT_SECRET: string;
			FAUCET_MONTHLY_LIMIT_CHEQ: string;
			FAUCET_ADDRESS_CAP_CHEQ: string;
			FAUCET_DEFAULT_REQUEST_CHEQ: string;
			FAUCET_SUBSCRIPTION_CACHE_SECONDS: string;
			FAUCET_MIN_INTERVAL_SECONDS: string;
			FAUCET_PENDING_TIMEOUT_SECONDS: string;
			FAUCET_BALANCE_SETTLE_SECONDS: string;
			FAUCET_REQUEST_RETENTION_MONTHS: string;
			FAUCET_REQUEST_TIMEOUT_SECONDS: string;

			// CHEQ market data (CoinGecko)
			COINGECKO_API_URL: string;
			COINGECKO_TOKEN_ID: string;
			COINGECKO_API_KEY: string | undefined;
			CHEQ_USD_RATE_CACHE_TTL: string | undefined;

			// Creds
			CREDS_DECRYPTION_SECRET: string;

			// Providers
			PROVIDER_ENCRYPTION_KEY: string;
			PROVIDER_EXPORT_PASSWORD: string;

			// Stripe
			STRIPE_ENABLED: string | 'false';
			STRIPE_SECRET_KEY: string;
			STRIPE_PUBLISHABLE_KEY: string;
			STRIPE_WEBHOOK_SECRET: string;
			STRIPE_BUILD_PLAN_ID: string;
			STRIPE_BASIC_PLAN_ID: string | undefined;
			STRIPE_EXPLORER_PLAN_ID: string | undefined;
			STRIPE_TEST_PLAN_ID: string;
			STRIPE_MIGRATION_EXPECTED_ACCOUNT_ID: string | undefined;

			// Mailchimp
			MAILCHIMP_ENABLED: string | 'false';
			MAILCHIMP_API_KEY: string | undefined;
			MAILCHIMP_LIST_ID: string | undefined;
			MAILCHIMP_SERVER_PREFIX: string | undefined;
		}
	}

	namespace Express {
		interface Request {
			rawBody: Buffer;
		}
	}
}

export {};
