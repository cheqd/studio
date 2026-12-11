import type { Response } from 'express';
import { StatusCodes } from 'http-status-codes';

// CosmJS, when the payer account has never received tokens
const ACCOUNT_NOT_ON_CHAIN = /Account '(cheqd1[0-9a-z]+)' does not exist on chain/;
// The chain, when the payer cannot cover the fee
const INSUFFICIENT_FUNDS = /insufficient funds/i;

const FUNDING_HINT =
	'On testnet, request tokens with POST /account/faucet or in cheqd Studio under Account > Balances & Faucet; on mainnet, send CHEQ to the account.';

/** The payer account has never received tokens. CosmJS finds that out before it signs, so nothing was broadcast. */
export const payerNotOnChain = (error: unknown): boolean =>
	ACCOUNT_NOT_ON_CHAIN.test((error as Error)?.message || String(error));

/**
 * Recognises a ledger write that failed because the payer account has no CHEQ, or too little to pay the fee, and
 * turns it into a 402 that tells the caller what to do, with the stable code `insufficient_funds`. Returns undefined for any other error, so the caller keeps
 * its own handling.
 */
export function unfundedPayerFailure(
	error: unknown
): { status: number; error: string; code: 'insufficient_funds' } | undefined {
	const message = (error as Error)?.message || String(error);
	const notOnChain = message.match(ACCOUNT_NOT_ON_CHAIN);
	if (notOnChain) {
		return {
			status: StatusCodes.PAYMENT_REQUIRED,
			error: `Payment required: the payer account ${notOnChain[1]} has no CHEQ yet. ${FUNDING_HINT}`,
			code: 'insufficient_funds',
		};
	}
	if (INSUFFICIENT_FUNDS.test(message)) {
		return {
			status: StatusCodes.PAYMENT_REQUIRED,
			error: `Payment required: the payer account does not have enough CHEQ to pay the fee. ${FUNDING_HINT}`,
			code: 'insufficient_funds',
		};
	}
	return undefined;
}

// The chain, when a transaction was signed with an out-of-date sequence (for example right after a refused one)
const STALE_SEQUENCE = /account sequence mismatch|incorrect account sequence/i;

/** Seconds a caller should wait before sending a write again after a stale sequence. */
export const STALE_SEQUENCE_RETRY_SECONDS = 3;

export interface LedgerFailureAnswer {
	status: number;
	error: string;
	code: 'insufficient_funds' | 'ledger_unavailable';
	/** Sent as `Retry-After` when present. */
	retryAfterSeconds?: number;
}

/**
 * The answer for a ledger write that failed for a reason the caller can act on, or undefined for anything else (the
 * caller keeps its 500):
 * - the payer account has no CHEQ, or too little for the fee: 402 `insufficient_funds`;
 * - the transaction carried an out-of-date account sequence: 503 `ledger_unavailable` with `Retry-After`. The chain
 *   refuses such a transaction before running it, so nothing was written and sending it again is safe.
 */
export function ledgerFailureAnswer(error: unknown): LedgerFailureAnswer | undefined {
	const unfunded = unfundedPayerFailure(error);
	if (unfunded) return unfunded;
	const message = (error as Error)?.message || String(error);
	if (STALE_SEQUENCE.test(message)) {
		return {
			status: StatusCodes.SERVICE_UNAVAILABLE,
			error: 'The ledger refused the write because the payer account sequence was out of date. Nothing was written; send the request again shortly.',
			code: 'ledger_unavailable',
			retryAfterSeconds: STALE_SEQUENCE_RETRY_SECONDS,
		};
	}
	return undefined;
}

/** Sends `ledgerFailureAnswer` for the error and returns the response, or returns undefined when it has none. */
export function ledgerFailureResponse(response: Response, error: unknown): Response | undefined {
	const answer = ledgerFailureAnswer(error);
	if (!answer) return undefined;
	if (answer.retryAfterSeconds !== undefined) response.setHeader?.('Retry-After', String(answer.retryAfterSeconds));
	return response.status(answer.status).json({ error: answer.error, code: answer.code });
}
