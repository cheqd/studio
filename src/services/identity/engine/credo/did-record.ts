import { canonicalJson } from '../../../idempotency/idempotency.js';
import { LedgerUnavailableError } from '../../ledger-lock.js';
import type { EngineDidDocument, EngineDidResolution } from '../types.js';
import { CredoOwnershipError } from './errors.js';
import { authenticationMethods, publicKeyHexFromVerificationMethod } from './key-material.js';
import type { LedgerWait } from './ledger-wait.js';
import type { CredoEngineStore, CredoRuntime, DidKeyLink } from './ports.js';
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

export interface SigningMethod {
	id: string;
	type?: string;
	publicKeyJwk?: { crv?: string };
}

/** The methods a DID document lists for assertion, then those for authentication, in document order. */
export function listedMethods(document: EngineDidDocument): SigningMethod[] {
	const doc = document as unknown as Record<string, any>;
	const absolute = (id: string) => (id.startsWith('#') ? `${doc.id}${id}` : id);
	const methods: SigningMethod[] = doc.verificationMethod ?? [];
	return [...(doc.assertionMethod ?? []), ...(doc.authentication ?? [])].flatMap((entry: string | SigningMethod) => {
		const id = absolute(typeof entry === 'string' ? entry : entry.id);
		const method = typeof entry === 'string' ? methods.find((m) => absolute(m.id) === id) : entry;
		return method ? [{ ...method, id }] : [];
	});
}

export const publicKeyHexOf = (method: SigningMethod) =>
	publicKeyHexFromVerificationMethod(method as unknown as Record<string, unknown>);

export const sameKeys = (a: EngineDidDocument, b: EngineDidDocument): boolean => {
	const keys = (document: EngineDidDocument) =>
		[...new Set(listedMethods(document).map((method) => `${method.id} ${publicKeyHexOf(method)}`))].sort().join();
	return keys(a) === keys(b);
};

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

/**
 * Whether the ledger has a later version than the one the tenant recorded. A record from before Studio kept the version is
 * compared by when it was saved, which was just after its version reached the ledger.
 */
function isLaterThan({ versionId, recordedAt }: LedgerDid, { written, savedAt }: RecordedDid): boolean {
	const since = written ? written.builtOn : savedAt;
	return versionId !== written?.versionId && recordedAt !== undefined && since !== undefined && recordedAt > since;
}

export function toLedgerDid({ didDocument, didDocumentMetadata: meta }: EngineDidResolution): LedgerDid {
	const recordedAt = Date.parse(String(meta?.updated || meta?.created));
	return {
		document: didDocument,
		deactivated: meta?.deactivated === true,
		versionId: typeof meta?.versionId === 'string' && meta.versionId ? meta.versionId : undefined,
		recordedAt: Number.isNaN(recordedAt) ? undefined : recordedAt,
	};
}

/** The note for a version that was read, not written: every older copy is from before it. */
export const versionRead = ({ versionId, recordedAt }: LedgerDid): WrittenDidVersion | undefined =>
	versionId !== undefined && recordedAt !== undefined ? { versionId, builtOn: recordedAt - 1 } : undefined;

/** A customer's DID documents, on the ledger and in the tenant's own record of them, and the keys Studio holds for them. */
export class CredoDidRecords {
	constructor(
		private readonly store: Pick<CredoEngineStore, 'findOwnedKey' | 'getIdentifier' | 'saveIdentifier'>,
		private readonly runtime: CredoRuntime
	) {}

	async ledger(did: string): Promise<LedgerDid> {
		return toLedgerDid(await this.runtime.resolveDid(did, { fresh: true }));
	}

	/** Maps each `authentication` entry of the document to a key this customer owns, or refuses. */
	async linkSigningKeys(customerId: string, didDocument: EngineDidDocument): Promise<DidKeyLink[]> {
		const methods = authenticationMethods(didDocument);
		if (methods.length === 0)
			throw new Error('The DID document has no authentication verification method to sign with');

		const links: DidKeyLink[] = [];
		for (const method of methods) {
			if (!method.publicKeyHex) throw new Error(`Verification method ${method.id} has no usable public key`);
			const key = await this.store.findOwnedKey(customerId, { publicKeyHex: method.publicKeyHex });
			if (!key) throw new CredoOwnershipError(`Key ${method.publicKeyHex}`);
			links.push({ didDocumentRelativeKeyId: method.relativeId, kmsKeyId: key.kid });
		}
		return links;
	}

	/** `linkSigningKeys`, then every other method whose key this customer holds (issuing signs with those). */
	async linkAllKeys(customerId: string, didDocument: EngineDidDocument): Promise<DidKeyLink[]> {
		const links = await this.linkSigningKeys(customerId, didDocument);
		for (const method of (didDocument.verificationMethod as Record<string, unknown>[] | undefined) ?? []) {
			const id = String(method.id);
			const relativeId = id.startsWith(didDocument.id) ? id.slice(didDocument.id.length) : id;
			const publicKeyHex = publicKeyHexFromVerificationMethod(method);
			if (!publicKeyHex || links.some((l) => l.didDocumentRelativeKeyId === relativeId)) continue;
			const key = await this.store.findOwnedKey(customerId, { publicKeyHex });
			if (key) links.push({ didDocumentRelativeKeyId: relativeId, kmsKeyId: key.kid });
		}
		return links;
	}

	/**
	 * Takes a later version of the document from the ledger into the tenant's record. An update can reach the ledger without
	 * being recorded: the wait for it timed out, or the instance stopped. Credo then signs with keys that are no longer the
	 * DID's. Only done when the customer holds every key the DID now authenticates with, so never for a DID that somebody
	 * else has a say in. Call it while holding the payer lock. Returns the ids of the customer's keys that were taken in, or
	 * null when the record was left as it was.
	 */
	async catchUp(
		customerId: string,
		tenantId: string,
		did: string,
		read?: { ledger: LedgerDid; recorded: RecordedDid }
	): Promise<string[] | null> {
		const recorded = read?.recorded ?? (await this.recorded(tenantId, did));
		if (!recorded) return null;
		const ledger = read?.ledger ?? (await this.ledger(did));
		const didDocument = ledger.document;
		if (!didDocument || ledger.deactivated || sameKeys(didDocument, recorded.didDocument)) return null;
		if (!isLaterThan(ledger, recorded)) return null;

		const signing = authenticationMethods(didDocument);
		if (signing.length === 0) return null;
		for (const { publicKeyHex } of signing) {
			if (!publicKeyHex || !(await this.store.findOwnedKey(customerId, { publicKeyHex }))) return null;
		}
		const keys = await this.linkAllKeys(customerId, didDocument);
		await this.runtime.withTenant(tenantId, (session) =>
			session.importDid({ did, didDocument, keys, version: versionRead(ledger) })
		);
		const current = await this.store.getIdentifier(customerId, did);
		await this.store.saveIdentifier(customerId, {
			did,
			provider: did.split(':').slice(0, 3).join(':'),
			controllerKeyId: current?.controllerKeyId,
			keyIds: [
				...new Set([...(current?.keys ?? []), ...keys.map(({ kmsKeyId: kid }) => ({ kid }))].map((k) => k.kid)),
			],
			services: (didDocument.service as Record<string, unknown>[]) ?? [],
		});
		const before = new Set(listedMethods(recorded.didDocument).map((method) => method.id));
		const held = await this.heldKeys(customerId, didDocument);
		return [...new Set(listedMethods(didDocument).map((method) => method.id))].filter(
			(id) => !before.has(id) && held.includes(id)
		);
	}

	/** The verification methods of the document (full DID URLs) whose key this customer holds in Studio. */
	async heldKeys(customerId: string, didDocument: EngineDidDocument): Promise<string[]> {
		const held: string[] = [];
		for (const method of (didDocument.verificationMethod as Record<string, unknown>[] | undefined) ?? []) {
			const publicKeyHex = publicKeyHexFromVerificationMethod(method);
			if (!publicKeyHex || !(await this.store.findOwnedKey(customerId, { publicKeyHex }))) continue;
			const id = String(method.id);
			held.push(id.startsWith('#') ? `${didDocument.id}${id}` : id);
		}
		return held;
	}

	/**
	 * Runs a ledger write that the DID's keys sign, under the payer lock. If it fails and the tenant's record of the DID
	 * turns out to be behind the ledger, the record is brought up to date and the write is made once more.
	 */
	async signedWrite<T extends { state: string }>(
		customerId: string,
		tenantId: string,
		did: string,
		write: () => Promise<T>
	): Promise<T> {
		const result = await write();
		if (result.state === 'finished') return result;
		const caughtUp = await this.catchUp(customerId, tenantId, did).catch((error: unknown) => {
			console.error(`Could not compare the record of ${did} with the ledger:`, error);
			return null;
		});
		return caughtUp ? write() : result;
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
