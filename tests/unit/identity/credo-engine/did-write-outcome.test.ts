import { describe, expect, it, jest } from '@jest/globals';
import { CheqdDidRegistrar, CheqdLedgerService } from '@credo-ts/cheqd';
import { StudioCheqdDidRegistrar } from '../../../../src/services/identity/engine/credo/studio-did-registrar.js';

/**
 * Which failed DID writes certainly changed nothing on the ledger. Keys made for a write are deleted on this answer, so
 * every case that can follow a broadcast must leave it out.
 */
type Run = (ledger: { create: () => Promise<unknown>; update: () => Promise<unknown> }) => Promise<string | null>;

async function outcome(method: 'create' | 'update', respond: () => Promise<unknown>, run: Run) {
	const ledger = { create: respond, update: respond, resolve: async () => ({}) };
	const context = {
		dependencyManager: { resolve: (token: unknown) => (token === CheqdLedgerService ? ledger : undefined) },
	};
	const spy = jest.spyOn(CheqdDidRegistrar.prototype, method).mockImplementation((async () => {
		const reason = await run(ledger);
		return {
			didDocumentMetadata: {},
			didRegistrationMetadata: {},
			didState: reason === null ? { state: 'finished' } : { state: 'failed', reason },
		};
	}) as never);
	const result = await new StudioCheqdDidRegistrar()[method](context as never, {} as never);
	spy.mockRestore();
	return result.didRegistrationMetadata;
}

describe.each(['create', 'update'] as const)('a DID %s', (method) => {
	const sent =
		(reason: string | null): Run =>
		async (ledger) => {
			await ledger[method]().catch(() => undefined);
			return reason;
		};
	const ok = async () => ({ code: 0, transactionHash: 'TX' });

	it.each([
		['was refused before it was sent', async () => 'Did not found'],
		['had no fee payer', sent('payerError: no payer')],
		['was included in a block and refused there', sent('ledgerError: ledger rejected the transaction (code 5)')],
	])('changed nothing when it %s', async (_how, run) => {
		expect(await outcome(method, ok, run as Run)).toEqual({ nothingWritten: true });
	});

	it.each([
		['was written, but the record of it was not saved', ok],
		['was sent and not heard of again', async () => Promise.reject(new Error('fetch failed'))],
	])('may have been written when it %s', async (_how, respond) => {
		expect(await outcome(method, respond, sent('unknownError: something else'))).toEqual({});
	});

	it('reports its transaction when it finished', async () => {
		expect(await outcome(method, ok, sent(null))).toEqual({ txHash: 'TX' });
	});
});
