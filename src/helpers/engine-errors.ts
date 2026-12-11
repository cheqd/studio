import type { Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import {
	StatusListIndexError,
	StatusListNotFoundError,
	StatusListNotIssuableError,
	UnusableStatusListError,
} from './issuance-status.js';
import { LedgerUnavailableError } from '../services/identity/ledger-lock.js';
import { EngineNotImplementedError } from '../services/identity/engine/credo-engine.js';
import {
	DidChangedError,
	EngineGoneError,
	EngineRoutingUnavailableError,
	StatusListsNotSignedError,
} from '../services/identity/engine/errors.js';
import { NOT_FOUND_MESSAGE } from '../services/identity/ownership-error.js';
import {
	CredoConfigurationError,
	CredoExtraSignersNotSupportedError,
	CredoNotSupportedError,
	CredoOwnershipError,
	CredoTenantMissingError,
	CredoUndefinedTermsError,
	DelegationKeyMissingError,
	ManagedStatusListError,
	NotImplementedByEngineError,
} from '../services/identity/engine/credo/errors.js';

/**
 * The answer when a JSON-LD `@context` could not be loaded, for both engines: each wraps the JSON-LD library's error in
 * its own, so the text is what they share (#944). Says nothing about why, which could describe an internal address.
 */
function unloadableContext(error: unknown): string | undefined {
	const message = error instanceof Error ? error.message : '';
	if (!message.includes('Dereferencing a URL did not result in a valid JSON-LD object')) return undefined;
	const url = /URL: \\?"(https?:\/\/[^"\\\s]+)/.exec(message)?.[1];
	return `A JSON-LD @context could not be loaded${url ? `: ${url}` : ''}. Check that every address in '@context' exists and returns JSON-LD (for example "https://schema.org"), or issue the credential in the 'jwt' format. Nothing was issued.`;
}

/** What a typed engine failure becomes on the wire. `error` is safe to show: no stack, no internal text. */
export interface MappedEngineError {
	status: number;
	error: string;
	/** Machine-readable code; absent only where an older route never had one. */
	code?: string;
	/** Seconds, for a retryable 503 (sent as `Retry-After`). */
	retryAfterSeconds?: number;
}

/**
 * Maps the typed errors the identity engines and the router raise to their HTTP answer, in one place for every
 * controller (engine spec 3.3). Returns undefined for anything else, so the caller keeps its own handling (usually
 * a 500). Only failures that are really the caller's or a retryable condition change status; the body keeps the
 * `{ error }` envelope the legacy routes use and adds `code`.
 *
 *   LedgerUnavailable / EngineRoutingUnavailable -> 503 + Retry-After (nothing was written)
 *   StatusListsNotSigned                          -> 502 (the DID was updated, its status lists are not finished)
 *   DidChanged                                    -> 409 (nothing was written)
 *   Gone                                          -> 410
 *   NotSupported                                  -> 501
 *   NotImplementedByEngine                        -> 501, without naming the method
 *   CredoOwnershipError                           -> 404 (the same answer for "not yours" and "does not exist")
 *   CredoExtraSignersNotSupported                 -> 400 (publicKeyHexs on a Credo DID)
 *   CredoUndefinedTerms                           -> 400 (JSON-LD attributes no @context defines)
 *   UnusableStatusList                            -> 400 (a list that cannot be issued against)
 *   ManagedStatusList                             -> 409 (the name of a list kept for delegations)
 *   DelegationKeyMissing                          -> 409 (no key to sign the list of delegations with)
 *   StatusListIndex                               -> 400 (a position other than the next one)
 *   StatusListNotFound                            -> 404 (no list of that name, type and purpose for the issuer)
 *   StatusListNotIssuable                         -> 409 (the list is full or not active)
 *   JSON-LD context that cannot be loaded         -> 400, naming it when the library does
 *   CredoConfigurationError                       -> 503, without the variable names (they are logged)
 *   CredoTenantMissing                            -> 500, as before
 */
export function mapEngineError(error: unknown, options: { log?: boolean } = {}): MappedEngineError | undefined {
	const log = options.log ?? true;
	if (error instanceof LedgerUnavailableError) {
		return {
			status: StatusCodes.SERVICE_UNAVAILABLE,
			code: error.code,
			// The message of an idempotent write names the key to retry with; the plain one names the payer account
			error: error.idempotencyKey
				? error.message
				: 'The ledger is busy for this account. Nothing was written; retry shortly.',
			retryAfterSeconds: error.retryAfterSeconds,
		};
	}
	if (error instanceof EngineRoutingUnavailableError) {
		return {
			status: StatusCodes.SERVICE_UNAVAILABLE,
			code: error.code,
			error: error.message,
			retryAfterSeconds: error.retryAfterSeconds,
		};
	}
	if (error instanceof StatusListsNotSignedError) {
		return { status: error.status, code: error.code, error: error.message };
	}
	if (error instanceof DidChangedError) {
		return { status: error.status, code: error.code, error: error.message };
	}
	if (error instanceof EngineGoneError) return { status: StatusCodes.GONE, code: error.code, error: error.message };
	if (error instanceof CredoNotSupportedError) {
		return { status: StatusCodes.NOT_IMPLEMENTED, code: error.code, error: error.message };
	}
	if (error instanceof NotImplementedByEngineError || error instanceof EngineNotImplementedError) {
		return {
			status: StatusCodes.NOT_IMPLEMENTED,
			code: 'NotImplemented',
			error: 'This operation is not available yet for the identity engine of this account.',
		};
	}
	if (error instanceof CredoExtraSignersNotSupportedError) {
		return { status: StatusCodes.BAD_REQUEST, code: error.code, error: error.message };
	}
	if (error instanceof CredoUndefinedTermsError) {
		return { status: StatusCodes.BAD_REQUEST, code: error.code, error: error.message };
	}
	if (error instanceof UnusableStatusListError || error instanceof StatusListIndexError) {
		return { status: StatusCodes.BAD_REQUEST, code: error.code, error: error.message };
	}
	if (error instanceof StatusListNotFoundError) {
		return { status: StatusCodes.NOT_FOUND, code: error.code, error: error.message };
	}
	if (error instanceof StatusListNotIssuableError) {
		return { status: StatusCodes.CONFLICT, code: error.code, error: error.message };
	}
	if (error instanceof ManagedStatusListError || error instanceof DelegationKeyMissingError) {
		return { status: StatusCodes.CONFLICT, code: error.code, error: error.message };
	}
	const context = unloadableContext(error);
	if (context) return { status: StatusCodes.BAD_REQUEST, code: 'context_unavailable', error: context };
	if (error instanceof CredoOwnershipError) {
		// The body every other "not yours" gets, with no code: an unknown identifier and another account's can be looked
		// for by different engines, and a body per engine would tell the two apart
		return { status: StatusCodes.NOT_FOUND, error: NOT_FOUND_MESSAGE };
	}
	if (error instanceof CredoConfigurationError) {
		if (log) console.error(`Identity engine is not configured: ${error.problems.join('; ')}`);
		return {
			status: StatusCodes.SERVICE_UNAVAILABLE,
			code: 'engine_unavailable',
			error: 'The identity engine for this account is not available. Contact support.',
		};
	}
	if (error instanceof CredoTenantMissingError) {
		if (log)
			console.error(
				`Request failed: customer.credoTenantId points at Credo tenant ${error.tenantId}, which is missing from the Askar store. It was not recreated.`
			);
		return { status: error.status, code: error.code, error: error.message };
	}
	return undefined;
}

/**
 * Whether `mapEngineError` has an answer for this error, without logging. A service that turns its failures into a
 * result rethrows these, so the controller's `engineErrorResponse` sends the mapped status, code and `Retry-After`.
 */
export function isEngineError(error: unknown): boolean {
	return mapEngineError(error, { log: false }) !== undefined;
}

/**
 * Sends the mapped answer for a typed engine error and returns the response, or returns undefined for any other
 * error. Call it first in a controller's `catch`; it also covers the Credo "tenant missing" answer.
 */
export function engineErrorResponse(response: Response, error: unknown): Response | undefined {
	const mapped = mapEngineError(error);
	if (!mapped) return undefined;
	if (mapped.retryAfterSeconds !== undefined) response.setHeader?.('Retry-After', String(mapped.retryAfterSeconds));
	return response.status(mapped.status).json({ error: mapped.error, ...(mapped.code ? { code: mapped.code } : {}) });
}
