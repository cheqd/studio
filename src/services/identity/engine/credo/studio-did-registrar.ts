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

type CreateOptions = Parameters<CheqdDidRegistrar['create']>[1];
type UpdateOptions = Parameters<CheqdDidRegistrar['update']>[1];

/**
 * The ledger write running in this async context: whether it was handed to the ledger service, and its transaction.
 * Credo's registrar reports neither; the ledger service is shared by every tenant, so they are kept per call.
 */
interface LedgerWrite {
	sent?: boolean;
	txHash?: string;
}
const ledgerWrite = new AsyncLocalStorage<LedgerWrite>();
const WATCHED = Symbol('studio.watchesDidWrites');

/** Wraps the ledger service's `create` and `update` once, so each call is noted in its own context. */
function watchDidWrites(ledger: CheqdLedgerService) {
	const target = ledger as unknown as Record<PropertyKey, unknown> &
		Record<'create' | 'update', (...args: unknown[]) => unknown>;
	if (target[WATCHED]) return;
	for (const name of ['create', 'update'] as const) {
		const write = target[name];
		target[name] = async (...args: unknown[]) => {
			const current = ledgerWrite.getStore();
			if (current) current.sent = true;
			const response = (await write.apply(ledger, args)) as { transactionHash?: unknown } | undefined;
			if (current && typeof response?.transactionHash === 'string' && response.transactionHash) {
				current.txHash = response.transactionHash;
			}
			return response;
		};
	}
	target[WATCHED] = true;
}

/**
 * Whether a failed write certainly changed nothing on the ledger: it was never handed to the ledger service, had no fee
 * payer, or was included in a block and refused there (the prefixes are Credo's `registrarFailureReason`). Every other
 * failure can follow a broadcast. That includes a node refusing the transaction, because the SDK sends a transaction
 * again when it waited too long for the first, and the first can have landed.
 */
const certainlyNotWritten = (write: LedgerWrite, reason: string | undefined): boolean =>
	!write.sent || /^(payerError|ledgerError): /.test(reason ?? '');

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

	/** Credo's create, plus `didRegistrationMetadata.nothingWritten` as for `update`. */
	async create(agentContext: AgentContext, options: CreateOptions) {
		return this.watched(agentContext, () => super.create(agentContext, options));
	}

	/**
	 * Credo's update, plus in `didRegistrationMetadata` the ledger transaction hash (`txHash`) when it finished (U-86), and
	 * `nothingWritten` when it failed and certainly did not reach the ledger.
	 */
	async update(agentContext: AgentContext, options: UpdateOptions) {
		return this.watched(agentContext, () => this.updateWithSigners(agentContext, options));
	}

	private async watched<T extends Awaited<ReturnType<CheqdDidRegistrar['create' | 'update']>>>(
		agentContext: AgentContext,
		run: () => Promise<T>
	): Promise<T> {
		watchDidWrites(agentContext.dependencyManager.resolve(CheqdLedgerService));
		const write: LedgerWrite = {};
		const result = await ledgerWrite.run(write, run);
		const state = result.didState as { state: string; reason?: string };
		const { txHash } = write;
		const detail = {
			...(state.state === 'finished' && txHash ? { txHash } : {}),
			...(state.state === 'failed' && certainlyNotWritten(write, state.reason) ? { nothingWritten: true } : {}),
		};
		return { ...result, didRegistrationMetadata: { ...result.didRegistrationMetadata, ...detail } };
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
