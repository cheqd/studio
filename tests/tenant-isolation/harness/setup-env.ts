/**
 * Environment for the hermetic tier. Runs before any application module is imported, because several modules read
 * `process.env` at import time. Values already present in the environment win, so CI can point at its own database.
 * Nothing here is a real credential.
 */
const defaults: Record<string, string> = {
	ENABLE_EXTERNAL_DB: 'true',
	EXTERNAL_DB_CONNECTION_URL: 'postgres://postgres:test@localhost:54329/studio_test',
	// 32-byte hex key for the SecretBox. Test-only value.
	EXTERNAL_DB_ENCRYPTION_KEY: '0f'.repeat(32),
	ENABLE_AUTHENTICATION: 'true',
	LOGTO_ENDPOINT: 'http://logto.invalid',
	LOGTO_APP_ID: 'test-app-id',
	LOGTO_APP_SECRET: 'test-app-secret',
	LOGTO_M2M_APP_ID: 'test-m2m-id',
	LOGTO_M2M_APP_SECRET: 'test-m2m-secret',
	LOGTO_DEFAULT_RESOURCE_URL: 'http://studio.invalid/api',
	LOGTO_CLI_APP_IDS: '',
	PORTAL_APP_IDS: 'test-app-id',
	LOGTO_DEFAULT_ROLE_ID: 'test-default-role',
	LOGTO_TESTNET_ROLE_ID: 'test-testnet-role',
	LOGTO_MAINNET_ROLE_ID: 'test-mainnet-role',
	LOGTO_WEBHOOK_SECRET: 'test-webhook-secret',
	COOKIE_SECRET: 'test-cookie-secret',
	APPLICATION_BASE_URL: 'http://localhost:3000',
	STRIPE_ENABLED: 'true',
	STRIPE_SECRET_KEY: 'sk_test_isolation_suite',
	PROVIDER_ENCRYPTION_KEY: 'ab'.repeat(16),
	ENABLE_VERIDA_CONNECTOR: 'false',
	LOG_LEVEL: 'error',
	CREDO_STORE_KEY: '1c'.repeat(32),
	// Nothing in this tier may reach a ledger or a resolver
	MAINNET_RPC_URL: 'http://rpc.invalid',
	TESTNET_RPC_URL: 'http://rpc.invalid',
	RESOLVER_URL: 'http://resolver.invalid/1.0/identifiers/',
};

for (const [key, value] of Object.entries(defaults)) {
	if (process.env[key] === undefined) process.env[key] = value;
}

/**
 * Each jest worker gets databases of its own on the server the URL names, so test files can run side by side: one for
 * Studio, and one for Credo, whose store holds the keys and DIDs made during the test. The harness creates both.
 */
const server = new URL(process.env.EXTERNAL_DB_CONNECTION_URL as string);
process.env.HARNESS_SERVER_URL = server.href;
const studio = new URL(server);
studio.pathname = `${server.pathname}_${process.env.JEST_WORKER_ID ?? '1'}`;
process.env.EXTERNAL_DB_CONNECTION_URL = studio.href;
process.env.CREDO_DB_NAME = `${studio.pathname.slice(1)}_credo`;
process.env.CREDO_DB_USER = decodeURIComponent(server.username);
process.env.CREDO_DB_PASSWORD = decodeURIComponent(server.password);
