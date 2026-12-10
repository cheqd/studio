import { StatusCodes } from 'http-status-codes';

/** An error the controller turns into an HTTP response as it is. Nothing else leaks to the caller. */
export class AgentServiceError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string
	) {
		super(message);
		this.name = 'AgentServiceError';
	}
}

export const notFound = (what = 'Agent') =>
	new AgentServiceError(StatusCodes.NOT_FOUND, 'not_found', `${what} not found`);
/** The grant or binding exists, but Studio holds no copy of its credential (issued before credentials were kept). */
export const credentialNotStored = () =>
	new AgentServiceError(
		StatusCodes.NOT_FOUND,
		'credential_not_stored',
		'Studio has no stored copy of this credential. It was issued before Studio kept authority credentials, so only the copy returned when it was issued exists'
	);
export const badRequest = (message: string) =>
	new AgentServiceError(StatusCodes.BAD_REQUEST, 'invalid_request', message);
export const conflict = (message: string) => new AgentServiceError(StatusCodes.CONFLICT, 'conflict', message);
/** U-86: revoking a revoked grant changes nothing, so it is refused like a credential revoked twice (U-58). */
export const grantAlreadyRevoked = () =>
	new AgentServiceError(
		StatusCodes.CONFLICT,
		'already_revoked',
		'Nothing was changed: the authority grant is already revoked'
	);
/** U-86: the same rule for a payment address binding revoked twice. */
export const bindingAlreadyRevoked = () =>
	new AgentServiceError(
		StatusCodes.CONFLICT,
		'already_revoked',
		'Nothing was changed: the payment address binding is already revoked'
	);
/**
 * U-82: an identifier created before the switch to Credo keeps its keys in the Veramo store, so the agent engine
 * (Credo) cannot sign with it. Refused before any key or status-list index is used, instead of failing with a 500.
 */
export const issuerNotOnAgentEngine = (did: string) =>
	new AgentServiceError(
		StatusCodes.CONFLICT,
		'issuer_engine_unsupported',
		`The identifier ${did} was created before Studio moved to Credo, so it cannot sign agent credentials. Use an organisation identifier created since then, or create a new one.`
	);
/** KYA-OS verifies EdDSA only, and only with a key the issuer lists for assertions. */
export const issuerKeyUnsupported = (did: string) =>
	new AgentServiceError(
		StatusCodes.CONFLICT,
		'issuer_key_unsupported',
		`A KYA-OS delegation must be signed with an Ed25519 key listed under assertionMethod, and ${did} has none. Add one to its DID document, or use another organisation identifier.`
	);
/** A KYA-OS delegation names a key the agent holds itself, because KYA-OS checks who presents it for a did:key only. */
export const agentKeyRequired = () =>
	new AgentServiceError(
		StatusCodes.CONFLICT,
		'agent_key_required',
		'A KYA-OS delegation names an Ed25519 key the agent holds itself. Register one with POST /agents/{agentId}/own-keys, then grant again.'
	);
/** The delegation names an agent key that has since been replaced. */
export const agentKeyReplaced = () =>
	new AgentServiceError(
		StatusCodes.CONFLICT,
		'agent_key_replaced',
		'This delegation names a key the agent no longer uses, so its expiry cannot be changed. Revoke it and grant again.'
	);
/** A key the agent holds itself is registered once, for one agent. */
export const keyInUse = () =>
	new AgentServiceError(
		StatusCodes.CONFLICT,
		'key_in_use',
		'This key has been registered before, for this agent or another. Make a new key for each agent, and a new one to replace it'
	);
export const ownKeyExists = (type: string) =>
	conflict(`The agent already has a ${type} key of its own. Ask for a challenge to replace it`);
export const noOwnKey = (type: string) =>
	conflict(`The agent has no ${type} key of its own to replace. Ask for a challenge to register one`);

/** U-101: a card asked to show who the agent acts for, while the agent has no live acts-for credential. */
export const actsForMissing = () =>
	new AgentServiceError(
		StatusCodes.CONFLICT,
		'acts_for_missing',
		'The agent has no live acts-for credential to show. Issue one, then create the card again.'
	);
export const actsForExists = () =>
	new AgentServiceError(
		StatusCodes.CONFLICT,
		'acts_for_exists',
		'The agent already has an active or suspended acts-for grant. Revoke it before granting another'
	);
export const actsForIsAgent = (did: string) =>
	new AgentServiceError(
		StatusCodes.BAD_REQUEST,
		'acts_for_is_agent',
		`${did} is the DID of an agent (or of a deleted agent), so no agent can act for it. Choose one of your own DIDs that is not an agent's`
	);
/** A reactivation that failed after its ledger write was sent, and was taken back. */
export const statusNotChanged = () =>
	new AgentServiceError(
		StatusCodes.BAD_GATEWAY,
		'status_not_changed',
		'The change of status could not be finished. The agent is still suspended, and so are its payment addresses on the ledger. Send the request again to reactivate it'
	);
export const statusUnknown = () =>
	new AgentServiceError(
		StatusCodes.BAD_GATEWAY,
		'status_unknown',
		"It is not known whether the change of status reached the ledger, so the agent's payment addresses there may not have the status that Studio shows. Send the status you want again, even if Studio already shows it"
	);
export const unauthorised = () =>
	new AgentServiceError(StatusCodes.UNAUTHORIZED, 'unauthorised', 'A customer account is required');
export const featureDisabled = (message: string) =>
	new AgentServiceError(StatusCodes.FORBIDDEN, 'feature_disabled', message);
export const upstreamFailure = (message: string) =>
	new AgentServiceError(StatusCodes.BAD_GATEWAY, 'upstream_failure', message);

/** The customer's engine cannot do what the route needs (the Veramo engine, or a Credo engine without the method). */
export class EngineCapabilityError extends AgentServiceError {
	constructor(readonly missing: string[]) {
		super(
			StatusCodes.NOT_IMPLEMENTED,
			'engine_capability_missing',
			`The identity engine for this account cannot serve the agent endpoints yet (missing: ${missing.join(', ')}). They need the Credo engine.`
		);
		this.name = 'EngineCapabilityError';
	}
}
