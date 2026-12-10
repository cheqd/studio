/**
 * Thrown for every `IdentityEngine` method the Credo engine does not implement yet. It names the method, so a
 * caller (or a log line) says exactly what is missing. The router must not send such a call to the Credo engine.
 */
export class NotImplementedByEngineError extends Error {
	readonly engine: string;
	readonly method: string;

	constructor(engine: string, method: string) {
		super(`NotImplementedByEngine: the '${engine}' engine does not implement ${method}() yet`);
		this.name = 'NotImplementedByEngine';
		this.engine = engine;
		this.method = method;
	}
}

/** The name belongs to a status list Studio keeps for delegations: another write would clear its revocations. */
export class ManagedStatusListError extends Error {
	readonly code = 'status_list_managed';

	constructor(name: string) {
		super(`'${name}' is a status list Studio keeps for agent delegations. Nothing was written; use another name.`);
		this.name = 'ManagedStatusList';
	}
}

/** The list of a DID's delegations cannot be signed: KYA-OS accepts only an Ed25519 key listed for assertion. */
export class DelegationKeyMissingError extends Error {
	readonly code = 'issuer_key_unsupported';

	constructor(did: string) {
		super(
			`The status list of agent delegations must be signed with an Ed25519 key that ${did} lists under assertionMethod and this account holds. There is none, so nothing was written. Add one to the DID document and try again.`
		);
		this.name = 'DelegationKeyMissing';
	}
}

/**
 * The engine does not support what was asked for, and says exactly what. Unlike `NotImplementedByEngine` (not built
 * yet), this is a decision: the answer is `NotSupported` (HTTP 501, engine spec 3.3) until the decision changes.
 */
export class CredoNotSupportedError extends Error {
	readonly code = 'NotSupported';
	readonly status = 501;

	constructor(what: string) {
		super(`NotSupported: the 'credo' engine does not support ${what}`);
		this.name = 'NotSupported';
	}
}

/**
 * Extra signers (`publicKeyHexs` on DID update, DID deactivate and resource create) are not passed through the Credo
 * registrar yet, so a Credo DID refuses them instead of ignoring them: ignored, a multi-controller update would be
 * sent with too few signatures and fail at the ledger, or succeed without the signer the caller asked for.
 */
export class CredoExtraSignersNotSupportedError extends Error {
	readonly code = 'extra_signers_not_supported';
	readonly status = 400;

	constructor() {
		super(
			'Extra signers (publicKeyHexs) are not supported for this identifier yet: every key in publicKeyHexs must be an authentication key of the DID itself. Send the request without the other keys.'
		);
		this.name = 'CredoExtraSignersNotSupported';
	}
}

/**
 * A JSON-LD credential could not be signed because some of its attributes are not defined by any of its `@context`
 * entries. JSON-LD signing refuses such a document: the values of undefined terms would not be covered by the
 * signature. The caller can fix it, so it answers 400 and names the attributes. Nothing was signed.
 */
export class CredoUndefinedTermsError extends Error {
	readonly code = 'undefined_terms';
	readonly status = 400;

	constructor(readonly terms: string[]) {
		const named = terms.length > 0 ? `: ${terms.join(', ')}` : '';
		super(
			`The credential has attributes that no @context defines${named}. A JSON-LD credential can only be signed when every attribute is defined by one of its contexts. Add a context that defines them to '@context' (for example "https://schema.org" defines name, email and jobTitle), rename the attributes to terms an existing context defines, or issue the credential in the 'jwt' format. Nothing was issued.`
		);
		this.name = 'CredoUndefinedTerms';
	}
}

/** The caller asked for something that is not theirs, or that does not exist. Deliberately the same message for both. */
export class CredoOwnershipError extends Error {
	constructor(what: string) {
		super(`${what} not found in wallet`);
		this.name = 'CredoOwnershipError';
	}
}

/**
 * The key store already holds private material under this key id. The runtime raises it in place of Credo's own
 * "key exists" error so the engine can tell it apart from a storage failure. Never sent as is: the engine decides
 * what the caller is told.
 */
export class CredoKeyExistsError extends Error {
	constructor(readonly keyId: string) {
		super(`The key store already holds key ${keyId}`);
		this.name = 'CredoKeyExistsError';
	}
}

/**
 * Credo's storage is not configured, or is configured wrongly. The message names every variable that is missing or
 * invalid and says what to do, so an operator can fix it from the log line alone. The router treats it like any
 * other engine failure; it never stops Studio from starting while the Credo engine is not selected.
 */
export class CredoConfigurationError extends Error {
	readonly problems: string[];

	constructor(problems: string[]) {
		super(
			`Credo storage is not configured: ${problems.join('; ')}. ` +
				'See docs/credo-database-provisioning.md and example.env.'
		);
		this.name = 'CredoConfigurationError';
		this.problems = problems;
		// A configuration problem is reported by its message, not by where in the code it was noticed
		this.stack = `${this.name}: ${this.message}`;
	}
}

/**
 * The customer row points at a Credo tenant (`customer.credoTenantId`) that is not in Credo's Askar store. The
 * engine does not create a replacement: a new tenant would be empty, so every DID and key the customer made in the
 * old one would silently stop working. An operator has to restore the tenant or decide to reset it. Raised before
 * anything is written, so an idempotent request is not kept (`nothingWritten`).
 */
export class CredoTenantMissingError extends Error {
	readonly status = 500;
	readonly code = 'credo_tenant_missing';
	readonly nothingWritten = true;

	constructor(readonly tenantId: string) {
		super('The identity engine record for this account is missing. Contact support; nothing was changed.');
		this.name = 'CredoTenantMissingError';
	}
}

/** Turns Credo's "TenantRecord: record with id <id> not found" for this tenant into `CredoTenantMissingError`. */
export function asTenantMissing(tenantId: string, error: unknown): unknown {
	const message = error instanceof Error ? error.message : '';
	return message.startsWith(`TenantRecord: record with id ${tenantId} not found`)
		? new CredoTenantMissingError(tenantId)
		: error;
}

/**
 * A presentation was submitted for verification without the verifier's own challenge (or, unless the audience check
 * is switched off by policy, without the domain it is meant for). The presentation's own nonce is never used in its
 * place: that would make the check succeed for any presentation and give no replay or audience protection.
 */
export class PresentationBindingRequiredError extends Error {
	readonly status = 400;
	readonly code = 'invalid_request';

	constructor(readonly missing: 'challenge' | 'domain') {
		super(
			missing === 'challenge'
				? 'challenge is required: pass the challenge you issued to the holder'
				: 'verifierDid is required as the domain the presentation was made for, unless policies.audience is false'
		);
		this.name = 'PresentationBindingRequiredError';
	}
}
