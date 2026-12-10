# Agent UI endpoints

What the agents area of the portal needs from Studio, on top of the existing `/agents` routes. Every route is
customer-scoped: an agent (or grant) that is not yours answers 404 with exactly the body of an unknown one. Every
write honours `Idempotency-Key`. A write that failed because the payer account has no CHEQ answers 402 and does not
keep the key (nothing was written), so retrying with the same key after topping up runs fresh. Errors use the existing agent envelope (`{ error, code }`), including request validation failures: a 400 from the
validators is `{ error, code: 'invalid_request' }` (the OpenAPI schema is `AgentInvalidRequest`). Every 400 on the agent routes carries that same code, whether it came from a validator, the service (a bad expiry, a missing issuer DID, bad tool names) or the `Idempotency-Key` check; other codes (`not_found`, `conflict`, `acts_for_exists`, `credo_tenant_missing` and so on) are unchanged. The OpenAPI source is
`src/controllers/api/agent.ts` (built into `src/static/swagger-api.json`); the route inventory is
`tests/contract/inventory/routes.json`.

## Scopes

No new Logto scope is needed.

| Route | Scope |
|---|---|
| `GET /agents/{id}/keys`, `GET /agents/{id}/activity` | `read:agent` |
| `POST /agents/{id}/keys`, `POST /agents/{id}/keys/rotate` | `update:agent` |
| `PATCH /agents/{id}/authority/{grantId}` | `issue:agent-authority` (it issues a credential) |

## Changed responses

- `GET /agents`: optional `q` (at most 200 characters), a case-insensitive "contains" match on name, description or
  DID, applied in the database query so `total` is the filtered count and paging works on the filtered set. Each item
  gains `capabilities` and `authoritySummary`.
- `GET /agents/{id}`: gains `capabilities`, `authoritySummary` and `cardUrl` (the newest published card as a
  DID-Linked Resource URL on the configured resolver, or `null`).
- `authoritySummary` is `{ actsFor, grantCounts: { actsFor, mandate, delegation, toolScope } }`, over grants whose
  `status` is `active` only: not revoked, not expired, and the agent not suspended (a suspended agent's counts are all
  zero, as in the portal). `actsFor` is the DID the newest active acts-for grant was issued by, else `null`.
- `GET /agents/{id}/authority`: each grant gains `summary` (below) and `status` may now be `suspended`, which is
  shown while the agent is suspended (a Studio view; the credential and its status list entry are unchanged).
- `POST /agents` and `PATCH /agents/{id}` accept `capabilities`, an object with any of `a2a`, `ap2`, `kyaOs`, `mcp`
  as booleans. Unknown names and non-booleans are a 400. Missing flags keep their value (`false` on register).
  They are labels the owner chose; nothing enforces them.
- `POST /agents` accepts `useCase` (at most 64 characters). It is stored for analytics, never trusted and never
  returned.

## One grant shape

Every authority route returns the same grant object: `id`, `agentId`, `grantType`, `status`, `summary`,
`issuedCredentialId`, `statusListId`, `statusIndex`, `expiresAt`, `revokedAt`, `createdAt`. `POST /agents/{id}/authority`
answers `201 { grant, credential }`, `PATCH /agents/{id}/authority/{grantId}` answers `200 { grant, credential }`, and
`DELETE /agents/{id}/authority/{grantId}` answers `200` with the grant object itself (unwrapped, as before) now carrying
`status` (`revoked`) and `summary`. On these write routes `status` is `active`, `expired` or `revoked`: a suspended
agent cannot be granted to or changed, and a revoked grant is `revoked` whatever the agent's state. `suspended`
appears only on `GET /agents/{id}/authority`. `GET .../authority` rows carry `status` and `summary` and omit the
credential-handle fields, as before.

`GET .../authority` rows also carry `boundKey`, the key the grant's credential is bound to, as
`{ didKey: string | null, heldBy: 'agent' | 'studio' } | null`. Public identifiers only; it is read from what Studio
kept at grant time (`authorityGrant.claims`), so listing makes no ledger call.

| Grant | `boundKey` |
|---|---|
| `delegation` | `{ didKey: <subject>, heldBy: 'agent' }`, the Ed25519 key the agent holds itself. `null` for a delegation made before agents had keys of their own: its subject is the agent's DID, and KYA-OS holds a delegation to whoever presents it only when its subject is a did:key, so it is bound to no key. |
| `mandate` | `{ didKey: <cnf key>, heldBy: 'agent' }` when bound to the agent's own P-256 key, otherwise `{ didKey: null, heldBy: 'studio' }`: the P-256 key in the agent's DID, listed by `GET /agents/{id}/keys` with `usedBy` `ap2`. |
| `acts-for`, `tool-scope` | `null` |

`null` always means the credential is bound to no key, never that Studio does not know.

After the agent replaces a key, a grant keeps naming the old key (compare `didKey` with `GET .../own-keys`) until it is
granted again or, for a mandate, its expiry is changed. `GET .../own-keys?include=replaced` lists the replaced keys too,
so an old `didKey` can be matched to the key it was.

## Granting authority: limits

- One `acts-for` grant per agent. `POST /agents/{id}/authority` with `grantType: 'acts-for'` answers
  `409 { error, code: 'acts_for_exists' }` while the agent has an active or suspended one (not revoked, not expired;
  a suspended agent's grant still counts). Revoke it first. The check is repeated inside the grant's database
  transaction after taking a row lock on the agent (`SELECT ... FOR UPDATE`), so two concurrent requests take turns
  and only one succeeds. A unique partial index was not used because "not expired" depends on the current time and
  cannot be part of an index; so there is no migration, and agents that already have more than one live acts-for
  grant are untouched (nothing is deleted or revoked; they only cannot be given another until none is live).
  The losing request of a race may have signed a credential and taken a status list index before it was refused;
  neither is recorded as a grant.
- `expiresAt` on `POST` has the same platform maximum as `PATCH`: 365 days from now, or
  `AGENT_GRANT_MAX_LIFETIME_DAYS`. Later than that is a 400. Before this change `POST` had no upper bound.

## Grant summary

`summariseGrant` (`src/services/agent/grant-summary.ts`) is one pure function, so the portal never builds the text.
Examples: `Up to 50 USD per week, supplies`, `Acts for did:cheqd:testnet:...`, `Tools: search, fetch`,
`Delegation (KYA-OS), depth 1`. Mandate amounts are AP2 minor units shown as major units. Caller-supplied names have
control characters removed and are length-bounded. It reads the policy Studio keeps, never a credential. Older
grants made before Studio kept their claims get a plain label (`Tool scope`, `Payment mandate`).

## Keys

`GET /agents/{id}/keys` reads the agent's DID document, which is the source of truth. A key is `active` when it is
listed under `authentication` or `assertionMethod`, `rotated` when it is still in `verificationMethod` but no longer
listed, and `revoked` for every key of a deactivated DID. `keyId` is the full DID URL of the verification method.
`createdAt` and `rotatedAt` come from the agent's key events (the two keys made at registration use the agent's
creation time). `usedBy` is derived for active keys: `did` (in `authentication`), `a2a` (in `assertionMethod`),
`ap2` (the P-256 key; mandates are bound to it) and `kya-os` (the Ed25519 key). Public material only.

`POST /agents/{id}/keys/rotate` takes `{ keyId, confirm: true }` (`keyId` may be the full DID URL or `key-1` or
`#key-1`). It makes a new key of the same type through the engine, updates the DID document on the ledger with the
old key signing the update (the engine's per-customer payer, write queue and lock), and leaves the old verification
method in the document but out of `authentication` and `assertionMethod`, so earlier credentials still verify. It
answers `{ oldKeyId, newKeyId, didUpdate: { txHash } }`. 404 for an unknown key, 409 for a key that is not active, a
deactivated DID or a rotation already in progress. Signing from then on uses only keys that are in force.
Rotation does not reissue authority: a mandate stays bound to the key it was issued for. Grant it again, or change
its expiry (which rebinds it), to bind the new key.

`POST /agents/{id}/keys` takes `{ type: 'Ed25519' }` and adds that key, listed under `authentication` and
`assertionMethod`, with the same ledger rules. 409 when an active Ed25519 key exists. It answers 201 with the key
object. Only Ed25519 is offered (the reverse is not needed).

Key changes are allowed while the agent is suspended: neither route checks the agent's status (a suspended agent
cannot be granted authority or have its card changed, but its keys can be rotated, for example after a suspected
compromise). The agent stays suspended afterwards.

When the DID update fails, the key made for it is removed again (best effort, never replacing the original error), and
so are both keys of a failed `POST /agents`. A key is only removed when the write cannot have landed: the payer was
unfunded, the payer lock was busy, or the DID on the ledger shows the change is absent. After a timeout, or when the
ledger cannot be checked, the keys are kept, because the transaction may still land. A key that a DID uses is never
removed.

Both write routes record `key-rotated` or `key-added` in the agent's activity and an entry in the append-only
`adminAuditLog` (`agent.key.rotated`, `agent.key.added`; actor `owner` or `api-key` with the internal user id, never
an email). Those two writes are best effort: the ledger write has already happened, so a failed audit write is
logged, not surfaced.

## Activity

`GET /agents/{id}/activity?page&limit` answers `{ total, events: [{ id, type, at, actor, detail }] }`, newest
first (limit 1 to 100, default 50). Types: `registered`, `authority-granted`, `authority-revoked`,
`authority-expiry-changed`, `key-added`, `key-rotated`, `card-published`, `card-updated`. The first publication of a
card is `card-published`; every later card version, published or not, is `card-updated`. `actor` is `owner` (a
signed-in user), `api-key` or `system`, never an email. Events live in the new `agentEvent` table, written by the
agent service. `detail` is always an object and is an allowlist per type, applied on write and again on read
(`src/services/agent/agent-event-detail.ts`): `registered` none; `authority-granted` and `authority-revoked` `grantId`,
`grantType`; `authority-expiry-changed` also `from`, `to`; `key-added` `keyId`, `keyType`; `key-rotated` `oldKeyId`,
`newKeyId`, `keyType`; `card-published` and `card-updated` `version`, `published`. Values are short scalars; anything
that looks like an email address or a token is dropped, including short ones: vendor-prefixed tokens (`sk_`, `pk_`,
`rk_`, `ghp_`/`github_pat_`, `xox*-`), anything with `Bearer`, a value that starts with a word and then whitespace
(`Basic ...`, `Token ...`), a URL carrying credentials, hex of 32 or more characters and base64 of 40 or more
characters (a `did:` URL is held to the older 80-character limit, so `did:key:` ids survive). Nothing from `adminAuditLog` is read into it. An event that cannot be written is logged and does not
undo the change it describes.

The backfill (migration `1791701800000`) creates, for agents that already exist and with actor `system`:
`registered`, `authority-granted`, `authority-revoked` and the card events, from timestamps Studio already held.
Key events and expiry changes before the migration were never recorded and cannot be backfilled.

## Changing a grant's expiry

`PATCH /agents/{id}/authority/{grantId}` takes `{ expiresAt }` (ISO 8601) and answers
`{ grant, credential }`. The grant keeps its `id`. Studio signs a replacement credential with the new expiry and a
new status list entry, revokes the old entry on its status list, then switches its record over. The
replacement credential is returned once, like a new grant.

- 400: not a date, in the past, or later than the platform maximum (365 days from now; set
  `AGENT_GRANT_MAX_LIFETIME_DAYS` to change it).
- 409: the grant is revoked or expired; the agent is not active; a change to this grant is already in progress; or a
  tool-scope or mandate grant made before Studio kept its claims (revoke it and grant again).
- 403: the grant is a KYA-OS delegation and `ENABLE_KYA_OS_DELEGATIONS` is not `true`. Revoking one always works.
- 409 also when the grant is revoked or changed by another request while this one waits on the ledger. The replacement
  is then dropped. Revoking a grant, or deleting its agent, during an expiry change revokes the replacement as well.
- Order of operations is chosen to fail closed: if the ledger revocation of the old entry fails nothing changes in
  Studio; if the final database switch fails after the ledger write, neither credential is valid until the grant is
  made again.

Studio now keeps each new grant's non-secret claims (tool names, scopes, mandate constraints; never `cnf` or the
signed credential) in `authorityGrant.claims` so the replacement can be built.

## KYA-OS delegations

Off unless `ENABLE_KYA_OS_DELEGATIONS=true`: until then a new delegation, or a new expiry for one, is a 403
`feature_disabled`. A `delegation` grant is a KYA-OS `DelegationCredential` as a compact
VC-JWT, signed with an Ed25519 key the organisation DID lists under `assertionMethod` (409 `issuer_key_unsupported`
without one). Its `credentialStatus` is a `BitstringStatusListEntry` on a list of at least 131,072 one-bit entries,
which Studio publishes under the organisation DID as a plain `BitstringStatusListCredential` with an `eddsa-jcs-2022`
proof, and signs again on every revocation. These lists are separate from the ones `/credential-status` writes, and no
other route can write to them (409 `status_list_managed`).

The delegation's subject (`sub`, `credentialSubject.id`, `delegation.subjectDid`) is the agent's own Ed25519 key as a
did:key, registered as below; without one the grant is a 409 `agent_key_required`. `delegation.metadata.agentDid` names
the agent's did:cheqd, so a relying party can find its card; KYA-OS does not check it. Studio keeps the delegation with
the agent it registered, so revoking the grant or deleting the agent revokes it. An expiry change names the same key;
once the agent has replaced it, the change is a 409 `agent_key_replaced`: revoke the delegation and grant again.

`expiresAt` is required, and no later than the maximum for every grant (365 days from now, or
`AGENT_GRANT_MAX_LIFETIME_DAYS`). Give a delegation the shortest life that works: a server that does not enforce
holder binding accepts it from anyone who has a copy.

When the organisation changes its keys in Studio, its delegation lists are signed again like its other lists. The
delegations are not: KYA-OS refuses one signed by a key that is no longer under `assertionMethod`, so grant again after
replacing that key, or keep the old key listed until they expire. An organisation left with no Ed25519 key cannot
publish a revocation (409 `issuer_key_unsupported`); KYA-OS refuses all its delegations meanwhile.

What a relying party using `@kya-os/mcp` (checked with 1.23.0 and 1.28.0) has to configure:

- its did:cheqd resolver (`cheqdResolver` from `@kya-os/mcp/cheqd`) and the organisation DID in `trustedRootIssuers`;
- a `statusListResolver` built from `createRevocationChecker` and `createStatusListProofVerifier`
  (`@kya-os/mcp/card`). The library's `CheqdStatusListResolver` reads StatusList2021 lists only and refuses these
  (still so at 1.28.0; decentralized-identity/kya-os-mcp#385 asks for Bitstring Status List support);
- `holderBinding: 'enforce'`. The library's default is `off`, which accepts the delegation from anyone who has it. With
  `enforce` each call needs a request proof (`_kyaos_proof`) signed by the key the delegation names, for that call and
  that server; `tests/unit/agent/kya-os-delegation.test.ts` shows it.

With agent-toolkit's core package (`@cheqd/agent-toolkit`) there are two ways to check these lists:

- `createCheqdStatusChecker`, the proof-checked path above wired to the toolkit's did:cheqd resolver. It checks the
  list's `eddsa-jcs-2022` proof against the organisation's key before reading a bit. Use this one.
- `createLedgerAnchoredStatusListResolver`, which reads the latest version of the list from cheqd resolvers the relying
  party chooses and checks it against the ledger's checksum, without checking the list's own proof. It reads these lists
  from cheqd/agent-toolkit#69 on. Before that it read only the envelope `/credential-status` writes, and refused any list
  that had been updated once, so revoking a single delegation made every delegation on the list fail. Studio vendors
  f36862e, which has the fix. Use it as a second check beside the proof-checked path, with `minAgreement` of two or
  more so that one resolver is not trusted alone.

Studio never issues a re-delegation. Whether the agent may re-delegate is the relying party's decision
(`maxChainLength`).

## Keys the agent holds itself

An agent can register public keys it holds itself: one Ed25519 key, which its KYA-OS delegations name, and one P-256
key, which its AP2 mandates are bound to (`cnf`). Studio never holds or receives their private keys. There is no ledger
write: the keys are not in the agent's DID.

1. `POST /agents/{agentId}/own-keys/challenge` with `{ type: 'Ed25519' | 'P-256', purpose: 'register' | 'replace' }`
   answers `{ type, typ, alg, claims, expiresAt }`. The challenge is single-use and lasts 5 minutes. `claims` names
   Studio's address (`aud`), the account (`acct`), the agent (`sub`), the purpose and the challenge (`nonce`).
2. The agent signs a compact JWS: header `{ alg, typ: 'studio-agent-key-proof+jwt', jwk }` with the public key only, and
   `claims` as given. Ed25519 signs with EdDSA, P-256 with ES256.
3. `POST /agents/{agentId}/own-keys` with `{ proof }` registers the key (201). `GET /agents/{agentId}/own-keys` lists the
   keys in use, each with its did:key. With `?include=replaced` it lists every key the agent has registered, oldest
   first, a replaced one with `replacedAt`: the agent's key history.

Refused: a private key, a key that is not Ed25519 or P-256, a proof that is not signed by its key or names another
service, account, agent, purpose or type, and a challenge that is unknown, used or expired (400 `key_proof_invalid`); a
key registered before, by this agent or any other (409 `key_in_use`); `register` when the agent has a key of that type,
or `replace` when it has none (409). Registering is recorded as `key-added` with `heldBy: 'agent'`, and in the audit
log. The scopes are those of the agent's other keys: `read:agent` to list, `update:agent` to register, so an API key can
replace an agent's key.

Replacing a key moves nothing that names the old one. The answer to a `replace` lists what still names it:
`replaced: { didKey, liveGrants: [{ grantId, grantType: 'delegation' | 'mandate' }] }`, the grants not revoked or expired
whose delegation subject or mandate `cnf` is the old key. Nothing is revoked for you: revoke those delegations and grant
again. A grant or expiry change that would name a key replaced meanwhile is refused (409 `agent_key_replaced`).

Keys are read strictly: `x` and `y` are unpadded base64url of exactly 32 bytes, so one key has one spelling and is
registered once. Weak Ed25519 keys (the small-order points, the identity among them) and non-canonical encodings are
refused, as are P-256 points off the curve. A mandate is
bound to the agent's P-256 key when it is issued, and to the current one when its expiry changes; until the agent has a
P-256 key of its own, mandates are bound to the P-256 key in its DID, as before.

## A missing Credo tenant

If `customer.credoTenantId` is set but the tenant record is not in the Askar store, every route that needs the
tenant (the agent routes, and `/did/*`, `/key/*`, `/resource/*`, `/credential/*`, `/presentation/*`, and the accreditation
and received-credential routes that reach the Credo engine) answers `500 { error, code: 'credo_tenant_missing' }` with a fixed message that names no id, and logs the
tenant id server-side. Studio does not create a replacement: an empty tenant would orphan the customer's DIDs and keys
in the old one. An operator must restore the tenant record (or deliberately clear `credoTenantId`). The error is
raised before anything is written, so an `Idempotency-Key` used for the failed request is not kept.

## Migrations

| Timestamp | Change |
|---|---|
| `1791701700000` | `agent.capabilities` (jsonb, not null, default all false) and `agent.useCase` (varchar 64) |
| `1791701800000` | `agentEvent` table and backfill |
| `1791701900000` | `authorityGrant.claims` (jsonb, nullable) |
| `1791702800000` | `agentOwnKey` and `agentKeyChallenge` tables (keys the agent holds itself) |

All are expand-only with a `down` that reverses them (the second drops the table, and the backfill with it; the last
drops both tables).

## Known limits

- `didUpdate.txHash` is `null`: the Credo engine's `updateDid` does not report a transaction hash today. The field
  is passed through when an engine provides one.
- "A rotation is in flight" (and "a change to this grant is in progress") is detected within the process serving
  the request only. Two simultaneous requests landing on different instances are serialised by the payer lock for
  the ledger write but not rejected; `Idempotency-Key` protects retries of the same request.
- The per-agent and per-grant guards are in memory and are released in a `finally`.
- Nothing here was exercised against a real ledger. The tests use the in-memory fakes in `tests/unit/agent/fakes.ts`
  (real crypto, no ledger, no database): the SQL for `q`, the event queries and the grant swap is checked as
  query shape only, and the migrations are checked as text, not run against Postgres.

## Agent DIDs are not principals

Registering an agent creates its DID. Deleting the agent soft-deletes the agent row and revokes its grants and payment
addresses; the DID stays active on the ledger (Studio never deactivates it). That DID used to remain in `GET /did/list`
and in the register form's "acts for" choices, so a new agent could be registered to act for a deleted agent.

- `identifier.kind` is `agent` for a DID made for an agent, set on registration and never cleared;
  `identifier.agentDeletedAt` is when that agent was deleted. A migration (1791702100000, with `down`) adds both and fills
  them from the `agent` table, deleted rows included, which is provable from data.
- `POST /agents` and `PATCH /agents/:id` with an `actsForDid` that is an agent's DID, current or deleted, answer
  `400 acts_for_is_agent`. A DID that is not the caller's still answers 404.
- `GET /did/list` adds `agentDids` (the listed DIDs that belong to an agent) and, with `metadata=true`, `kind` and
  `agentDeletedAt` on each item. Item shape otherwise unchanged; the default list is still a list of strings.
- Portal: remove every DID in `agentDids` (or with `kind === 'agent'`) from the "acts for" selector, and do not default
  to one. The server now refuses them anyway.
