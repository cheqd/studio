# Tenant isolation suite (gate T2, risk R-012)

Two accounts, A and B. Every tenant-scoped route is exercised, and account B must never read or change account A's
DIDs, keys, resources, status lists, credentials, API keys, payment accounts, provider configuration or operations.

## Tiers

**Hermetic** (runs in CI, no secrets). The real Express app runs in-process with its real route table, validators, auth
guard, auth rules, TypeORM entities and migrations, against a throwaway Postgres database. Only the outside world is
stubbed: LogTo and JOSE (stub tokens only), Stripe (a recording ledger), and Veramo and the ledger (every call is
recorded, so a test can see whether a request got far enough to sign or broadcast). New keys and DIDs go to the real
Credo engine and its real key store; only its ledger writes are stubbed.

```sh
docker run -d --rm --name studio-isolation-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=studio_test -p 54329:5432 postgres:17-alpine
ISOLATION_ENFORCE_KNOWN_BUGS=1 npm run test:isolation
```

Each jest worker makes its own databases on that server, named after the one in the URL (`studio_test_1` and
`studio_test_1_credo`), and each test file starts by dropping them, creating them again and running the migrations. Point
at another server with `EXTERNAL_DB_CONNECTION_URL` (default `postgres://postgres:test@localhost:54329/studio_test`). Use
a disposable one, and a user that may create databases.

**Staging** (optional, skipped when the environment is absent). The same assertions, black-box, against a real
deployment: `tests/tenant-isolation/staging/staging.test.ts`. It needs `STUDIO_STAGING_BASE_URL`,
`STUDIO_STAGING_API_KEY_A` and `STUDIO_STAGING_API_KEY_B`. It is read-only unless `STUDIO_STAGING_ALLOW_MUTATION=1`,
which also needs `STUDIO_STAGING_A_DISPOSABLE_DID` and `STUDIO_STAGING_A_CREDENTIAL` (disposable testnet data owned by
A). Never commit real values.

## How a case works

`cases.ts`, `cases-extra.ts` and `cases-agents.ts` describe requests that name one of A's resources. Each runs twice: as
the owner (the control, which must be authorised, so the payload is known to be valid) and as B (the attack, which must be
refused, leak nothing and change nothing; A's rows are compared before and after).

`route-inventory.json` lists every route in `src/app.ts` with its classification, the OpenAPI flag and the test files
that cover it. `inventory.test.ts` fails if the route table, the OpenAPI specs, the auth rules and the inventory drift
apart.

## Known bugs

There are none. A case that fails because of a real defect can be kept as `it.failing` and labelled `[KNOWN BUG <id>]`,
with its id and description in `helpers.ts` (`KNOWN_BUGS`). Such a case passes while the bug exists and fails the moment
it is fixed, which tells you to drop the marker. With `ISOLATION_ENFORCE_KNOWN_BUGS=1` those cases run as ordinary tests
and must pass. CI sets it, so a marker never turns CI green.
