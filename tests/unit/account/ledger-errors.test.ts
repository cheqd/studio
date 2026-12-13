import { describe, expect, it } from '@jest/globals';
import { StatusCodes } from 'http-status-codes';
import { ledgerFailureAnswer, unfundedPayerFailure } from '../../../src/helpers/ledger-errors.js';
import { ledgerErrorCategory } from '../../../src/helpers/ledger-write-failure.js';

describe('unfundedPayerFailure', () => {
	it('returns 402 with the address when the payer account does not exist on chain', () => {
		const error = new Error(
			"Error: Account 'cheqd1957wmkx3cgvjpz0yhwlh6ln7c0f4v4ga7u0f2c' does not exist on chain. Send some tokens there before trying to query sequence."
		);
		const failure = unfundedPayerFailure(error);
		expect(failure?.status).toBe(StatusCodes.PAYMENT_REQUIRED);
		expect(failure?.error).toContain('cheqd1957wmkx3cgvjpz0yhwlh6ln7c0f4v4ga7u0f2c');
		expect(failure?.error).toContain('POST /account/faucet');
	});

	it('returns 402 when the chain rejects the fee for insufficient funds', () => {
		const error = new Error('spendable balance 10ncheq is smaller than 50000000000ncheq: insufficient funds');
		expect(unfundedPayerFailure(error)?.status).toBe(StatusCodes.PAYMENT_REQUIRED);
		expect(unfundedPayerFailure(error)?.code).toBe('insufficient_funds');
	});

	it('leaves other errors to the caller', () => {
		expect(unfundedPayerFailure(new Error('DID document is invalid'))).toBeUndefined();
		expect(unfundedPayerFailure('something else')).toBeUndefined();
	});
});

describe('ledgerFailureAnswer', () => {
	const stale = new Error(
		'Broadcasting transaction failed with code 32 (codespace: sdk). Log: account sequence mismatch, expected 45, got 44: incorrect account sequence'
	);

	it('answers an out-of-date sequence with 503 and a retry, and counts it as the ledger being busy', () => {
		expect(ledgerFailureAnswer(stale)).toMatchObject({
			status: StatusCodes.SERVICE_UNAVAILABLE,
			code: 'ledger_unavailable',
			retryAfterSeconds: 3,
		});
		expect(ledgerErrorCategory(stale)).toBe('ledger_unavailable');
	});

	it('keeps the 402 for a payer without enough CHEQ', () => {
		expect(
			ledgerFailureAnswer(new Error('spendable balance 1ncheq is smaller than 2ncheq: insufficient funds'))
		).toMatchObject({
			status: StatusCodes.PAYMENT_REQUIRED,
			code: 'insufficient_funds',
		});
	});

	it('leaves other errors to the caller', () => {
		expect(ledgerFailureAnswer(new Error('DID document is invalid'))).toBeUndefined();
	});
});
