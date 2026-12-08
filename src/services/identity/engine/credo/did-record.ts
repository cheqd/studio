import { canonicalJson } from '../../../idempotency/idempotency.js';
import { LedgerUnavailableError } from '../../ledger-lock.js';
import type { EngineDidDocument } from '../types.js';
import type { LedgerWait } from './ledger-wait.js';
import type { CredoRuntime } from './ports.js';
import type { RecordedDid } from './status-list-types.js';

/**
 * The version of a DID document that Studio last wrote, kept with the tenant's record of the DID and so shared by every
 * instance. Both times are the ledger's, so the clocks of Studio's instances play no part.
 */
export interface WrittenDidVersion {
	versionId: string;
	/** When the ledger recorded the version this one was built on, in milliseconds. A stale copy is that old or older. */
	builtOn?: number;
}

/** A DID document as read from the ledger. */
export interface LedgerDid {
	document: EngineDidDocument | null;
	deactivated: boolean;
	versionId?: string;
	/** When the ledger recorded this version, in milliseconds. */
	recordedAt?: number;
}

/** Whether a copy read from the ledger is the version Studio last wrote, or a later one. */
function includesLastWrite(ledger: LedgerDid, written: WrittenDidVersion | undefined): boolean {
	if (!written) return true;
	if (!ledger.document) return false;
	if (ledger.versionId === written.versionId) return true;
	if (written.builtOn === undefined || ledger.recordedAt === undefined) return true;
	return ledger.recordedAt > written.builtOn;
}

/** Whether two documents say the same, whatever their key order, empty sections and contexts (the ledger adds some). */
export function sameContent(a: EngineDidDocument, b: EngineDidDocument): boolean {
	const content = (document: EngineDidDocument) =>
		canonicalJson(
			Object.fromEntries(
				Object.entries(document).filter(
					([name, value]) =>
						name !== '@context' && value !== null && !(Array.isArray(value) && value.length === 0)
				)
			)
		);
	return content(a) === content(b);
}

/** Reads a customer's DID documents, from the ledger and from the tenant's own record of them. */
export class CredoDidRecords {
	constructor(private readonly runtime: CredoRuntime) {}

	async ledger(did: string): Promise<LedgerDid> {
		const { didDocument, didDocumentMetadata: meta } = await this.runtime.resolveDid(did, { fresh: true });
		const recordedAt = Date.parse(String(meta?.updated || meta?.created));
		return {
			document: didDocument,
			deactivated: meta?.deactivated === true,
			versionId: typeof meta?.versionId === 'string' && meta.versionId ? meta.versionId : undefined,
			recordedAt: Number.isNaN(recordedAt) ? undefined : recordedAt,
		};
	}

	/** Null when the tenant has no record of the DID, or the runtime cannot read it. */
	async recorded(tenantId: string, did: string): Promise<RecordedDid | null> {
		return this.runtime.withTenant(
			tenantId,
			async (session) => (await session.statusLists?.recordedDid(did)) ?? null
		);
	}

	/**
	 * The document to build a change on. Read while holding the payer lock, which every change by Studio also takes. The
	 * node that answers can be behind the one the last write went to, so an older copy than that write is read again, and
	 * the change is refused if the node does not catch up.
	 */
	async current(tenantId: string, did: string, wait: LedgerWait): Promise<LedgerDid> {
		const written = (await this.recorded(tenantId, did))?.written;
		for (;;) {
			const ledger = await this.ledger(did);
			if (includesLastWrite(ledger, written)) return ledger;
			if (!(await wait.again())) {
				throw new LedgerUnavailableError(
					`The ledger node has not yet caught up with the last update of ${did}. Nothing was changed`
				);
			}
		}
	}
}
