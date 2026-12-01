import { AsyncLocalStorage } from 'node:async_hooks';
import type { AgentContext } from '@credo-ts/core';
import { CheqdDidRegistrar, CheqdLedgerService } from '@credo-ts/cheqd';
import { requiredUpdateSigners } from './did-update-signers.js';

type SignPayload = (
	agentContext: AgentContext,
	payload: Uint8Array,
	verificationMethod?: { id: string }[],
	keys?: unknown
) => Promise<unknown[]>;

type UpdateOptions = Parameters<CheqdDidRegistrar['update']>[1];

/**
 * The ledger transaction of the update running in this async context. Credo's registrar checks the ledger's answer
 * but drops its transaction hash; the ledger service is shared by every tenant, so the hash is kept per call.
 */
const updateTransaction = new AsyncLocalStorage<{ txHash?: string }>();
const CAPTURES_TX_HASH = Symbol('studio.capturesUpdateTxHash');

/** Wraps the ledger service's `update` once, so each update call records its transaction hash in its own context. */
function captureUpdateTxHash(ledger: CheqdLedgerService) {
	const target = ledger as unknown as Record<PropertyKey, unknown> & { update: (...args: unknown[]) => unknown };
	if (target[CAPTURES_TX_HASH]) return;
	const update = target.update;
	target.update = async (...args: unknown[]) => {
		const response = (await update.apply(ledger, args)) as { transactionHash?: unknown } | undefined;
		const current = updateTransaction.getStore();
		if (current && typeof response?.transactionHash === 'string' && response.transactionHash) {
			current.txHash = response.transactionHash;
		}
		return response;
	};
	target[CAPTURES_TX_HASH] = true;
}

/**
 * Credo's did:cheqd registrar, signing a key replacement with the keys the ledger SDK accepts (see
 * `did-update-signers.ts`). Without this, an update that swaps one `authentication` key for another (an agent key
 * rotation) is refused by `@cheqd/sdk` before broadcast because the keys that stay also signed. Everything else is
 * Credo's own behaviour.
 */
export class StudioCheqdDidRegistrar extends CheqdDidRegistrar {
	/** The signer set for an update in progress, by agent context (a tenant's writes are serialised by the payer lock). */
	private readonly updateSigners = new WeakMap<AgentContext, Set<string>>();

	constructor() {
		super();
		const self = this as unknown as { signPayload: SignPayload };
		const original = self.signPayload.bind(this);
		self.signPayload = (agentContext, payload, verificationMethod = [], keys) => {
			const required = this.updateSigners.get(agentContext);
			const signers = required
				? verificationMethod.filter((method) => required.has(method.id))
				: verificationMethod;
			return original(agentContext, payload, signers, keys);
		};
	}

	/** Credo's update, plus the ledger transaction hash in `didRegistrationMetadata.txHash` when it finished (U-86). */
	async update(agentContext: AgentContext, options: UpdateOptions) {
		captureUpdateTxHash(agentContext.dependencyManager.resolve(CheqdLedgerService));
		const transaction: { txHash?: string } = {};
		const result = await updateTransaction.run(transaction, () => this.updateWithSigners(agentContext, options));
		if (result.didState.state !== 'finished' || !transaction.txHash) return result;
		return {
			...result,
			didRegistrationMetadata: { ...result.didRegistrationMetadata, txHash: transaction.txHash },
		};
	}

	private async updateWithSigners(agentContext: AgentContext, options: UpdateOptions) {
		const required = await this.signersFor(agentContext, options);
		if (!required) return super.update(agentContext, options);
		this.updateSigners.set(agentContext, required);
		try {
			return await super.update(agentContext, options);
		} finally {
			this.updateSigners.delete(agentContext);
		}
	}

	private async signersFor(agentContext: AgentContext, options: UpdateOptions): Promise<Set<string> | null> {
		const document = options.didDocument;
		if (!document) return null;
		try {
			const ledger = agentContext.dependencyManager.resolve(CheqdLedgerService);
			const previous = await ledger.resolve(document.id);
			if (!previous?.didDocument || previous.didDocumentMetadata?.deactivated) return null;
			return requiredUpdateSigners(document.toJSON() as never, previous.didDocument as never);
		} catch {
			// The registrar resolves the DID itself and reports a failure in its own words
			return null;
		}
	}
}
