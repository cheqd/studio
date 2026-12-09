import { randomUUID } from 'node:crypto';
import type { LockHolder } from '../../lock-admission.js';
import {
	createBitstring,
	decodeBitstring,
	expandLegacyStatusIndices,
	getBitstringStatus,
	getTokenStatusListUri,
	parseLegacyStatusListData,
	parseLegacyStatusListUri,
	parseTokenStatusListUri,
	setBitstringStatus,
	tokenStatusListResourceType,
} from '@credo-ts/cheqd';
import type { CustomerEntity } from '../../../../database/entities/customer.entity.js';
import { unfundedPayerFailure } from '../../../../helpers/ledger-errors.js';
import type { SafeFetch } from '../../../../helpers/safe-fetch.js';
import { STATUS_LIST_MAX_LENGTH } from '../../../../types/constants.js';
import { LedgerUnavailableError } from '../../ledger-lock.js';
import { EngineGoneError, StatusListsNotSignedError } from '../errors.js';
import type {
	EngineBitstringRevocationList,
	EngineDidDocument,
	EngineDidUpdateRemainder,
	EngineResourcePayload,
	EngineSignedInput,
	EngineStatusListOptions,
	EngineStatusResult,
	EngineTokenStatusList,
	EngineTokenStatusListOptions,
	EngineTokenStatusReading,
	EngineTokenStatusUpdate,
	JsonObject,
} from '../types.js';
import { ed25519AssertionKeyIds } from '../assertion-key.js';
import {
	BITSTRING_LIST_MIN_ENTRIES,
	buildRevocationList,
	isSignedByCurrentKey,
	isSignedRevocationList,
	revocationListUri,
	SIGNED_BITSTRING_REGISTRY_TYPE,
	signRevocationList,
} from './bitstring-revocation-list.js';
import { listedMethods, publicKeyHexOf, sameKeys, CredoDidRecords, type SigningMethod } from './did-record.js';
import { encodeLegacyBitstring as encodeBitstring } from './status-list-codec.js';
import {
	CredoOwnershipError,
	DelegationKeyMissingError,
	ManagedStatusListError,
	NotImplementedByEngineError,
} from './errors.js';
import { LedgerWait } from './ledger-wait.js';
import type { CredoEngineStore, CredoRuntime } from './ports.js';
import type { LegacyStatusOutcome } from './credential-ports.js';
import type { LedgerResourceMetadata, TokenStatusListAlg } from './status-list-types.js';
import {
	decodeStatusListToken,
	findSigningMethod,
	publicKeyOf,
	readStatusList,
	statusAt,
	verifySignature,
} from './token-status-list.js';

const ENGINE = 'credo';
const NETWORKS = ['mainnet', 'testnet'];

// What the Veramo plugin writes and enforces. They differ from the fork's own defaults on purpose: existing
// customers' lists and credentials were made with these.
const STATUS_LIST_2021_MIN_LENGTH = 131072;
const BITSTRING_MIN_LENGTH = 131072;
const BITSTRING_DEFAULT_SIZE = 2;
const BITSTRING_CONTEXT_V1 = 'https://www.w3.org/2018/credentials/v1';
const VERAMO_BITSTRING_MESSAGES = [
	{ status: '0x0', message: 'issued' },
	{ status: '0x1', message: 'revoked' },
	{ status: '0x2', message: 'suspended' },
	{ status: '0x3', message: 'unknown' },
];
const SL2021_TYPES = { revocation: 'StatusList2021Revocation', suspension: 'StatusList2021Suspension' } as const;
const BITSTRING_TYPE = 'BitstringStatusListCredential';
const BITSTRING_PURPOSES = ['revocation', 'suspension', 'message', 'refresh'];
const DEFAULT_TSL_SIZE = 131072;
const DEFAULT_TSL_BITS = 2;
/** What the lists of one DID are signed again for, and the time they share for a node that is behind. */
interface Following {
	/** Just after Studio changed the document, so the tenant's record says what is on the ledger. */
	settled: boolean;
	wait: LedgerWait;
}
/** The keys a DID signs its lists with now, and the copies of its document (ledger, Studio's record) they are in. */
interface SigningState {
	documents: EngineDidDocument[];
	methods: SigningMethod[];
	/** `methods`, and those whose key the customer holds but Credo has no link for: enough for a raw signature. */
	held: SigningMethod[];
}
const curveOf = (method: SigningMethod): string | undefined =>
	method.type?.startsWith('Ed25519') ? 'Ed25519' : method.publicKeyJwk?.crv;

const TOKEN_STATUS_REVOKED = 1;
const GENERIC_TOKEN_ERROR = 'The status list is unavailable or could not be verified';

// Results carry per-index arrays and an Error, which the engine-neutral `EngineStatusResult` does not describe
type Loose = { [key: string]: any };
type Purpose = keyof typeof SL2021_TYPES;
type Action = 'revoke' | 'suspend' | 'reinstate';
const ACTION_VALUE: Record<Action, number> = { revoke: 1, suspend: 2, reinstate: 0 };

/** Existing encrypted lists are not read, checked or updated by this engine (decisions D2 and G6: no Lit). */
export class EncryptedStatusListNotSupportedError extends NotImplementedByEngineError {
	constructor(method: string) {
		super(ENGINE, method);
		this.message =
			`NotImplementedByEngine: the '${ENGINE}' engine does not support encrypted status lists ` +
			`(${method}). Existing encrypted lists are only readable and updatable on the Veramo engine until ` +
			'access-controlled lists are rebuilt without Lit.';
	}
}

/** A published version of a status list. `version` is the time Studio wrote it, by the clock of that instance. */
export interface StatusListVersion {
	resourceId: string;
	version: string;
	/** When the ledger recorded the version this one was built on, in milliseconds. Absent on rows from before it was kept. */
	builtOn?: number;
}

/** A version as read from the ledger. */
interface ReadVersion {
	resourceId: string;
	version: string;
	created?: LedgerResourceMetadata['created'];
}

/** The last version of each status list that Studio wrote, kept in the database. `type` is the list's `registryType`. */
export interface StatusListVersions {
	last(did: string, name: string, type: string): Promise<StatusListVersion | undefined>;
	/** Also settles the list. */
	record(did: string, name: string, type: string, written: StatusListVersion): Promise<void>;
	/** Notes that a version is about to be sent. The list is unsettled until a version is recorded. */
	sending(did: string, name: string, type: string): Promise<void>;
	/** Whether a version was sent that Studio did not hear of again, so it can be on the ledger or still reach it. */
	unsettled(did: string, name: string, type: string): Promise<boolean>;
}

/** Owner of status lists by registry row: counts, never the shape of a result. */
export interface StatusListOwnership {
	/** Number of `statusRegistry` rows for this issuer and list name that belong to a customer other than this one. */
	countClaimedByOthers(customerId: string, did: string, name: string): Promise<number>;
	/** True when Studio keeps this Bitstring list for delegations, so nothing else may write a version of it. */
	isDelegationList(did: string, name: string): Promise<boolean>;
	/** This customer's lists under the DID that carry a signature, by name and `registryType`. */
	signedLists(customerId: string, did: string): Promise<{ name: string; type: string }[]>;
}

export interface StatusListDependencies {
	store: Pick<
		CredoEngineStore,
		'isDidOwned' | 'findPayerAccount' | 'findOwnedKey' | 'getIdentifier' | 'saveIdentifier'
	>;
	runtime: CredoRuntime;
	ownership?: StatusListOwnership;
	versions?: StatusListVersions;
	/** Pause between reads of a list while the node is behind. Injected by tests. */
	sleep?: (ms: number) => Promise<void>;
	withPayerLock: <T>(payerAddress: string, work: () => Promise<T>, holder: LockHolder) => Promise<T>;
	ensureTenant: (customerId: string) => Promise<string>;
	safeFetch: SafeFetch;
	/** Base of the public resolver, ending in `/identifiers/`; builds the `uri` of a Token Status List. */
	resolverUrl: string;
	now?: () => Date;
}

interface ParsedList {
	format: 'StatusList2021' | 'BitstringStatusList';
	data: Record<string, any>;
	bits: Uint8Array;
	statusSize: number;
	purposes: string[];
	statusMessages?: { status: string; message: string }[];
	encoding: string;
}

const utf8 = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const ledgerDate = (created: LedgerResourceMetadata['created']): Date => {
	if (created instanceof Date) return created;
	if (typeof created === 'string') return new Date(created);
	if (created?.seconds === undefined) return new Date(0);
	return new Date(Number(created.seconds) * 1000 + Math.floor((created.nanos ?? 0) / 1e6));
};
const resolverTimestamp = (created: LedgerResourceMetadata['created']): string =>
	`${ledgerDate(created).toISOString().slice(0, 19)}Z`;

/**
 * Whether a copy read from the ledger has everything Studio last wrote: it is that version, or a later one. A later one
 * was recorded after the version Studio's was built on, and a stale copy is that version or an older one. Both times are
 * the ledger's, so the clocks of Studio's instances play no part.
 */
function includesLastWrite(current: ReadVersion, last: StatusListVersion): boolean {
	if (current.resourceId === last.resourceId) return true;
	if (last.builtOn === undefined) return current.version > last.version;
	return ledgerDate(current.created).getTime() > last.builtOn;
}

/** The resolver's `linkedResourceMetadata` shape, which is what `resourceMetadata` has always been on these routes. */
export function toResolverMetadata(did: string, meta: LedgerResourceMetadata): JsonObject {
	// The ledger adds the resource's own DID URL as an alternative; the resolver (and so the recorded responses) leave it out
	const extraAlternatives = (meta.alsoKnownAs ?? []).filter(
		(a) => a.description !== 'did-url' || a.uri !== `${did}/resources/${meta.id}`
	);
	return {
		resourceURI: `${did}/resources/${meta.id}`,
		resourceCollectionId: meta.collectionId,
		resourceId: meta.id,
		resourceName: meta.name,
		resourceType: meta.resourceType,
		mediaType: meta.mediaType,
		resourceVersion: meta.version,
		created: resolverTimestamp(meta.created),
		checksum: meta.checksum ?? null,
		previousVersionId: meta.previousVersionId || null,
		nextVersionId: meta.nextVersionId || null,
		...(extraAlternatives.length ? { alsoKnownAs: extraAlternatives as unknown as JsonObject[] } : {}),
	};
}

function toBase64Url(hexOrB64u: string, from: string): string {
	if (from === 'hex') return Buffer.from(hexOrB64u, 'hex').toString('base64url');
	return hexOrB64u;
}

/** Whether the key a JWT names is one the DID document lists for signing, and did sign it. */
function signedByKeyOf(jwt: string, document: EngineDidDocument): boolean {
	const token = decodeStatusListToken(jwt);
	const method = findSigningMethod(document as never, document.id, token.header.kid);
	const key = method ? publicKeyOf(method) : null;
	return !!key && verifySignature(token, key);
}

/** The key for a list of delegations: Ed25519 and listed for assertion, the only kind KYA-OS accepts. */
const delegationMethod = ({ documents, held }: SigningState): SigningMethod | undefined =>
	held.find(({ id }) => documents.every((document) => ed25519AssertionKeyIds(document).includes(id)));

/** Refuses an oversize list before anything is allocated. */
function assertListLengthWithinLimit(length: number, label = 'statusListLength'): void {
	if (!Number.isInteger(length) || length <= 0 || length > STATUS_LIST_MAX_LENGTH) {
		throw new Error(`[credo]: ${label} must be an integer between 1 and ${STATUS_LIST_MAX_LENGTH}`);
	}
}

function encodeList(bits: Uint8Array, encoding: string): string {
	const b64u = encodeBitstring(bits);
	return encoding === 'hex' ? Buffer.from(b64u, 'base64url').toString('hex') : b64u;
}

export class CredoStatusLists {
	private readonly now: () => Date;
	private readonly didRecords: CredoDidRecords;

	constructor(private readonly deps: StatusListDependencies) {
		this.now = deps.now ?? (() => new Date());
		this.didRecords = new CredoDidRecords(deps.store, deps.runtime);
	}

	// ----------------------------------------------------------------------------------- guards

	private customerId(customer: CustomerEntity | undefined): string {
		if (!customer?.customerId) throw new Error('Customer not found');
		return customer.customerId;
	}

	private network(did: string): string {
		const parts = did.split(':');
		if (parts.length !== 4 || parts[0] !== 'did' || parts[1] !== 'cheqd' || !NETWORKS.includes(parts[2])) {
			throw new Error(`'${did}' is not a did:cheqd identifier on mainnet or testnet`);
		}
		return parts[2];
	}

	/** The customer owns the issuer DID, and no other customer has registered a list of that name under it. */
	private async assertOwnsList(customerId: string, did: string, name: string): Promise<void> {
		if (!(await this.deps.store.isDidOwned(customerId, did))) throw new CredoOwnershipError(did);
		if (this.deps.ownership && (await this.deps.ownership.countClaimedByOthers(customerId, did, name)) > 0) {
			throw new CredoOwnershipError(`Status list ${name}`);
		}
	}

	/** Refuses a write that would become the next version of a list Studio keeps for delegations. */
	async assertNotManaged(did: string, name: string | undefined, resourceType: string | undefined): Promise<void> {
		if (name && resourceType === BITSTRING_TYPE && (await this.deps.ownership?.isDelegationList(did, name)))
			throw new ManagedStatusListError(name);
	}

	private async payerFor(customerId: string, network: string): Promise<string> {
		const account = await this.deps.store.findPayerAccount(customerId, network);
		if (!account) throw new Error(`No ${network} payment account for this customer, so there is no fee payer`);
		return account.address;
	}

	// ----------------------------------------------------------------------------- ledger reads

	private async readLatest(did: string, name: string, resourceType: string) {
		return this.readByUrl(did, `${did}?resourceName=${encodeURIComponent(name)}&resourceType=${resourceType}`);
	}

	/** `readLatest` for building the next version on (see `readUpToDate`). */
	private async readLatestWritten(
		did: string,
		name: string,
		resourceType: string,
		{ wait } = this.following(),
		registryType = resourceType
	) {
		return this.readUpToDate(
			did,
			name,
			registryType,
			() => this.readLatest(did, name, resourceType),
			(read) => (read.found ? { ...read.meta, resourceId: read.meta.id } : null),
			wait
		);
	}

	private async readByUrl(did: string, didUrl: string) {
		if (!this.deps.runtime.readResource) throw new NotImplementedByEngineError(ENGINE, 'readResource');
		const result = await this.deps.runtime.readResource(didUrl);
		if (result.error !== undefined) return { found: false as const, error: result.error, message: result.message };
		return {
			found: true as const,
			resource: result.resource,
			meta: result.resourceMetadata,
			metadata: toResolverMetadata(did, result.resourceMetadata),
		};
	}

	/** Parses a stored list. Encrypted lists are refused; a `hex` list is transcoded for the fork's reader. */
	private parse(data: unknown, method: string): ParsedList {
		const record = JSON.parse(JSON.stringify(data)) as Record<string, any>;
		if (record?.metadata?.encrypted === true) throw new EncryptedStatusListNotSupportedError(method);
		const encoding: string = record?.metadata?.encoding ?? 'base64url';
		if (encoding === 'hex' && record.StatusList2021?.encodedList) {
			record.StatusList2021.encodedList = toBase64Url(record.StatusList2021.encodedList, 'hex');
		}
		const parsed = parseLegacyStatusListData(record);
		return {
			format: parsed.format,
			data: JSON.parse(JSON.stringify(data)),
			bits: parsed.bits,
			statusSize: parsed.statusSize,
			purposes: parsed.purposes,
			statusMessages: parsed.statusMessages,
			encoding,
		};
	}

	// ----------------------------------------------------------------------------------- create

	async createUnencryptedStatusList2021(
		did: string,
		resource: EngineResourcePayload,
		options: EngineStatusListOptions,
		customer: CustomerEntity
	): Promise<EngineStatusResult> {
		const customerId = this.customerId(customer);
		const network = this.network(did);
		if (!resource.name) throw new Error('[credo]: status list name is required');
		const purpose = (options.statusPurpose as Purpose | undefined) ?? 'revocation';
		if (!(purpose in SL2021_TYPES)) throw new Error('[credo]: statusPurpose must be one of revocation, suspension');
		const length = options.length as number | undefined;
		if (length !== undefined) {
			if (typeof length !== 'number') throw new Error('[credo]: statusListLength must be number');
			assertListLengthWithinLimit(length);
			if (length < STATUS_LIST_2021_MIN_LENGTH) {
				throw new Error(
					`[credo]: statusListLength must be greater than or equal to ${STATUS_LIST_2021_MIN_LENGTH} number of entries`
				);
			}
		}
		const encoding = (options.encoding as string | undefined) ?? 'base64url';
		if (encoding !== 'base64url' && encoding !== 'hex') {
			throw new Error('[credo]: statusListEncoding must be base64url or hex');
		}
		await this.assertOwnsList(customerId, did, resource.name);

		const resourceType = SL2021_TYPES[purpose];
		const content = {
			StatusList2021: {
				statusPurpose: purpose,
				encodedList: encodeList(createBitstring(length ?? STATUS_LIST_2021_MIN_LENGTH, 1), encoding),
				validFrom: this.now().toISOString(),
			},
			metadata: { type: resourceType, encrypted: false, encoding },
		};
		const written = await this.write(customerId, did, network, resource, resourceType, content);
		return { created: true, resource: content, resourceMetadata: written, encrypted: false };
	}

	async createUnencryptedBitstringStatusList(
		did: string,
		resource: EngineResourcePayload,
		options: EngineStatusListOptions,
		customer: CustomerEntity
	): Promise<EngineStatusResult> {
		const customerId = this.customerId(customer);
		const network = this.network(did);
		if (!resource.name) throw new Error('[credo]: status list name is required');
		const rawPurpose = (options.statusPurpose as string | string[] | undefined) ?? 'message';
		const purposes = Array.isArray(rawPurpose) ? rawPurpose : [rawPurpose];
		if (purposes.length === 0 || !purposes.every((p) => BITSTRING_PURPOSES.includes(p))) {
			throw new Error(`[credo]: statusPurpose must be in ${BITSTRING_PURPOSES.join(', ')}`);
		}
		const length = options.length as number | undefined;
		if (length !== undefined && (typeof length !== 'number' || length < BITSTRING_MIN_LENGTH)) {
			throw new Error(
				`[credo]: statusListLength must be greater than or equal to ${BITSTRING_MIN_LENGTH} number of entries`
			);
		}
		if (options.encoding !== undefined && options.encoding !== 'base64url') {
			throw new Error('[credo]: statusListEncoding must be base64url');
		}
		const statusSize = (options.size as number | undefined) || 1;
		if (!Number.isInteger(statusSize) || statusSize < 1 || statusSize > 8) {
			throw new Error('[credo]: statusListSize must be an integer between 1 and 8');
		}
		const entries = length ?? BITSTRING_MIN_LENGTH;
		assertListLengthWithinLimit(entries);
		await this.assertOwnsList(customerId, did, resource.name);
		await this.assertNotManaged(did, resource.name, BITSTRING_TYPE);

		const tenantId = await this.deps.ensureTenant(customerId);
		const create = async () => {
			// The key is chosen under the lock a key change also takes, so it cannot be replaced before the list is written
			const signerDidUrl = this.bitstringSigner(did, await this.signingState(customerId, did));
			// Whole seconds: the JWT carries the date as `nbf`, and a verifier rebuilds the credential from the JWT and
			// requires it to equal the published one, so a fractional second here fails that check (U-53).
			const issuanceDate = new Date(Math.floor(this.now().getTime() / 1000) * 1000).toISOString();
			const ttl = options.ttl as number | undefined;
			const jwt = await this.deps.runtime.withTenant(tenantId, (session) => {
				if (!session.statusLists) throw new NotImplementedByEngineError(ENGINE, 'signBitstringProof');
				return session.statusLists.signBitstringProof({
					did,
					signerDidUrl,
					// as published below: a verifier compares the list with the JWT field by field (U-53)
					statusPurpose: rawPurpose,
					ttl,
					issuanceDate,
				});
			});
			const content = {
				bitstringStatusListCredential: {
					'@context': [BITSTRING_CONTEXT_V1],
					type: ['VerifiableCredential', BITSTRING_TYPE],
					issuer: { id: did },
					issuanceDate,
					credentialSubject: {
						type: 'BitstringStatusList',
						statusPurpose: rawPurpose,
						encodedList: encodeBitstring(createBitstring(entries, statusSize)),
						...(ttl !== undefined ? { ttl } : {}),
					},
					proof: { type: 'JwtProof2020', jwt },
				},
				metadata: {
					encrypted: false,
					encoding: 'base64url',
					length: entries,
					statusSize,
					statusMessages:
						(options.statusMessages as typeof VERAMO_BITSTRING_MESSAGES | undefined) ??
						VERAMO_BITSTRING_MESSAGES,
				},
			};
			const written = await this.write(customerId, did, network, resource, BITSTRING_TYPE, content, 'locked');
			return { created: true, resource: content, resourceMetadata: written, encrypted: false };
		};
		return this.deps.withPayerLock(await this.payerFor(customerId, network), create, { customerId, network });
	}

	/** Veramo-compatible and Ed25519 first (the plugin's own validator reads those), else the first usable key. */
	private bitstringSigner(did: string, { methods: usable }: SigningState): string {
		const choice = usable.find((m) => curveOf(m) === 'Ed25519') ?? usable[0];
		if (!choice) throw new Error(`${did} has no authentication or assertion key to sign the status list with`);
		return choice.id;
	}

	/**
	 * The keys that can sign for the DID now: listed for assertion or authentication, and held by the customer in Studio.
	 * A DID can list a key of the customer's own ahead of Studio's, and Studio cannot sign with that one. Nor can Credo sign
	 * with a held key that the record does not link to its method, such as one added for assertion only.
	 *
	 * A key must be listed both on the ledger and in Studio's own record of the DID. Just after a key change the node that
	 * answers can still serve the old document, and the record alone does not show a change made outside Studio. The
	 * ledger is read again while the two have no key in common that `canSign` or, with `settled`, while they differ at all. When the
	 * ledger is the later of the two, the record is brought up to date first (`CredoDidRecords.catchUp`), so this is called
	 * while holding the payer lock.
	 */
	private async signingState(
		customerId: string,
		did: string,
		{ settled, wait } = this.following(),
		canSign: (state: SigningState) => boolean = ({ methods }) => methods.length > 0
	): Promise<SigningState> {
		const tenantId = await this.deps.ensureTenant(customerId);
		let recorded = await this.didRecords.recorded(tenantId, did);
		for (;;) {
			if (!recorded) throw new CredoOwnershipError(did);
			const ledger = await this.didRecords.ledger(did);
			const didDocument = ledger.document;
			if (!didDocument) throw new Error(`${did} could not be resolved`);
			if (await this.didRecords.catchUp(customerId, tenantId, did, { ledger, recorded })) {
				recorded = await this.didRecords.recorded(tenantId, did);
				if (!recorded) throw new CredoOwnershipError(did);
			}
			const inRecord = new Map(listedMethods(recorded.didDocument).map((m) => [m.id, publicKeyHexOf(m)]));
			const linked = new Map(
				recorded.keys.map(({ didDocumentRelativeKeyId: id, kmsKeyId }) => [
					id.startsWith('#') ? `${did}${id}` : id,
					kmsKeyId,
				])
			);
			const methods: SigningMethod[] = [];
			const held: SigningMethod[] = [];
			for (const method of listedMethods(didDocument)) {
				const publicKeyHex = publicKeyHexOf(method);
				if (!publicKeyHex || inRecord.get(method.id) !== publicKeyHex) continue;
				const key = await this.deps.store.findOwnedKey(customerId, { publicKeyHex });
				if (key) held.push(method);
				if (key && linked.get(method.id) === key.kid) methods.push(method);
			}
			const state = { documents: [didDocument, recorded.didDocument], methods, held };
			if (sameKeys(didDocument, recorded.didDocument) || (canSign(state) && !settled)) return state;
			if (!(await wait.again())) {
				throw new LedgerUnavailableError(
					`The DID document of ${did} on the ledger does not have the keys Studio last wrote. Nothing was changed`
				);
			}
		}
	}

	private following(settled = false): Following {
		return { settled, wait: new LedgerWait(this.deps.sleep) };
	}

	/** Just after Studio changed the document, whether the list is signed by a key of the new one. No ledger read is needed. */
	private async followsRecord(
		customerId: string,
		did: string,
		signedBy: (document: EngineDidDocument) => boolean,
		{ settled }: Following
	) {
		if (!settled) return false;
		const recorded = await this.didRecords.recorded(await this.deps.ensureTenant(customerId), did);
		return !!recorded && signedBy(recorded.didDocument);
	}

	/** Does what is left of a DID update that reached the ledger but was not finished here: the tenant's record, the lists. */
	async finishDidUpdate(did: string, customer: CustomerEntity): Promise<EngineDidUpdateRemainder> {
		const customerId = this.customerId(customer);
		const network = this.network(did);
		if (!(await this.deps.store.isDidOwned(customerId, did))) throw new CredoOwnershipError(did);
		const tenantId = await this.deps.ensureTenant(customerId);
		const found = await this.deps.withPayerLock(
			await this.payerFor(customerId, network),
			async () => {
				const ledger = await this.didRecords.current(tenantId, did, new LedgerWait(this.deps.sleep));
				const document = ledger.document;
				if (!document) throw new LedgerUnavailableError(`${did} could not be read from the ledger`);
				const recorded = await this.didRecords.recorded(tenantId, did);
				const recoveredKeys =
					recorded && (await this.didRecords.catchUp(customerId, tenantId, did, { ledger, recorded }));
				const heldKeys = await this.didRecords.heldKeys(customerId, document);
				return { document, heldKeys, recoveredKeys: recoveredKeys ?? [] };
			},
			{ customerId, network }
		);
		try {
			return { ...found, signedLists: await this.signLists(did, customer) };
		} catch (error) {
			// The keys are taken in whatever becomes of the lists, so the caller is told of both
			if (error instanceof StatusListsNotSignedError) return { ...found, signedLists: 0, unfinished: error };
			console.error(`Could not look up the status lists of ${did}:`, error);
			return { ...found, signedLists: 0, unfinished: new StatusListsNotSignedError(did) };
		}
	}

	/**
	 * Signs again each of the customer's lists under the DID that no longer verifies with its keys, and returns how many.
	 * `settled` is for just after Studio changed the document: before a list is signed it waits for the ledger to show that
	 * change. Lists are done one at a time, each under the payer lock, and share one wait; those already signed are left
	 * alone, so this can be repeated after a failure.
	 */
	async signLists(did: string, customer: CustomerEntity, settled = false): Promise<number> {
		const customerId = this.customerId(customer);
		this.network(did);
		if (!(await this.deps.store.isDidOwned(customerId, did))) throw new CredoOwnershipError(did);
		const following = this.following(settled);
		const left: string[] = [];
		let signed = 0;
		let reason: string | undefined;
		for (const { name, type } of (await this.deps.ownership?.signedLists(customerId, did)) ?? []) {
			try {
				if (type === BITSTRING_TYPE) {
					const result = await this.updateBitstring(did, name, [], true, customer, following);
					if (result.error) throw result.error;
					if (result.published) signed++;
				} else if (type === SIGNED_BITSTRING_REGISTRY_TYPE) {
					if (await this.updateRevocationList(did, name, [], customer, following)) signed++;
				} else if (await this.updateTokenList(did, name, [], customer, following)) signed++;
			} catch (error) {
				console.error(`Could not sign status list '${name}' of ${did} again:`, error);
				left.push(name);
				reason ??= unfundedPayerFailure(error)?.error;
			}
		}
		if (left.length > 0) throw new StatusListsNotSignedError(did, { lists: left, reason });
		return signed;
	}

	/**
	 * Publishes one version under the payer lock and returns the resolver-shaped metadata of what was written. `under` is
	 * for a caller that already holds the lock: an update gives the version it was built on.
	 */
	private async write(
		customerId: string,
		did: string,
		network: string,
		resource: Pick<EngineResourcePayload, 'name' | 'version' | 'alsoKnownAs'>,
		resourceType: string,
		content: unknown,
		under?: 'locked' | LedgerResourceMetadata,
		registryType = resourceType
	): Promise<JsonObject> {
		const builtOn = under === 'locked' ? undefined : under;
		const id = randomUUID();
		const version = (resource.version as string | undefined) ?? this.now().toISOString();
		const tenantId = await this.deps.ensureTenant(customerId);
		const publish = () =>
			this.didRecords.signedWrite(customerId, tenantId, did, () =>
				this.deps.runtime.withTenant(tenantId, (session) =>
					session.createResource(did, {
						id,
						name: resource.name as string,
						resourceType,
						version,
						alsoKnownAs: resource.alsoKnownAs as { uri: string; description: string }[] | undefined,
						data: utf8(content),
					})
				)
			);
		const result = under
			? await publish()
			: await this.deps.withPayerLock(await this.payerFor(customerId, network), publish, { customerId, network });
		if (result.state !== 'finished') {
			throw new Error(`Failed to publish the status list on ${did}: ${result.reason ?? result.state}`);
		}
		if (builtOn) {
			// The status change is on the ledger, so a failure to note its version does not fail it
			const written = { resourceId: id, version, builtOn: ledgerDate(builtOn.created).getTime() };
			await this.deps.versions
				?.record(did, resource.name as string, registryType, written)
				.catch((error) => console.error(`Could not note the last version of '${resource.name}':`, error));
		}
		const back = await this.readByUrl(did, `${did}/resources/${id}`).catch(() => undefined);
		if (back?.found) return back.metadata;
		return toResolverMetadata(did, {
			id,
			collectionId: did.split(':')[3],
			name: resource.name as string,
			version,
			resourceType,
			mediaType: 'application/json',
			created: this.now(),
		});
	}

	// ----------------------------------------------------------------------------------- encrypted

	async createEncryptedStatusList2021(): Promise<never> {
		throw new EngineGoneError('Encrypted status lists are no longer available (decision D2/G6)');
	}
	async createEncryptedBitstringStatusList(): Promise<never> {
		throw new EngineGoneError('Encrypted status lists are no longer available (decision D2/G6)');
	}
	async updateEncryptedStatusList(): Promise<never> {
		throw new EncryptedStatusListNotSupportedError('updateEncryptedStatusList');
	}

	// ------------------------------------------------------------------------------------ search

	async searchStatusList(
		did: string,
		name: string,
		listType: string,
		purpose?: 'revocation' | 'suspension'
	): Promise<EngineStatusResult> {
		let resourceType: string;
		if (listType === 'BitstringStatusList') resourceType = BITSTRING_TYPE;
		else {
			if (!purpose) throw new Error('Status Purpose is required');
			resourceType = SL2021_TYPES[purpose];
		}
		try {
			const found = await this.readLatest(did, name, resourceType);
			if (!found.found) return { found: false, error: 'notFound' };
			// The stored list as is. An encrypted list is returned as ciphertext so callers can say it is encrypted.
			return { found: true, resource: found.resource as JsonObject, resourceMetadata: found.metadata };
		} catch (error) {
			if (error instanceof NotImplementedByEngineError) throw error;
			return { found: false, error: String(error) };
		}
	}

	// ------------------------------------------------------------------------------------ update

	async updateUnencryptedStatusList(
		did: string,
		listType: string,
		options: EngineStatusListOptions,
		customer: CustomerEntity
	): Promise<EngineStatusResult> {
		const action = (['reinstate', 'revoke', 'suspend'] as const).find(
			(a) => ACTION_VALUE[a] === options.statusAction
		);
		const name = options.statusListName as string;
		const indices = options.indices as number[];
		if (!name) throw new Error('[credo]: updateOptions.statusListName is required');
		if (!Array.isArray(indices)) throw new Error('[credo]: statusListIndices is required and must be an array');

		if (listType === 'BitstringStatusList') {
			const value = options.statusAction as number;
			return this.updateBitstring(
				did,
				name,
				indices.map((index) => ({ index, value })),
				true,
				customer
			);
		}
		if (!action) throw new Error('Status Action not supported');
		const purpose: Purpose = action === 'revoke' ? 'revocation' : 'suspension';
		return this.updateStatusList2021(did, name, purpose, action, indices, true, customer);
	}

	private async updateStatusList2021(
		did: string,
		name: string,
		purpose: Purpose,
		action: Action,
		indices: number[],
		publish: boolean,
		customer: CustomerEntity
	): Promise<Loose> {
		const customerId = this.customerId(customer);
		const network = this.network(did);
		await this.assertOwnsList(customerId, did, name);
		const resourceType = SL2021_TYPES[purpose];
		const key = { revoke: 'revoked', suspend: 'suspended', reinstate: 'unsuspended' }[action];

		const run = async (): Promise<Loose> => {
			const found = await this.readLatestWritten(did, name, resourceType);
			if (!found.found) return { [key]: [], error: new Error(`status list '${name}' not found`) };
			const list = this.parse(found.resource, 'updateUnencryptedStatusList');
			if (list.format !== 'StatusList2021') {
				return { [key]: [], error: new Error(`'${name}' is not a StatusList2021 list`) };
			}
			try {
				for (const index of indices) setBitstringStatus(list.bits, index, 1, action === 'reinstate' ? 0 : 1);
			} catch (error) {
				return { [key]: [], error: error as Error };
			}
			// Rebuilt in the order and with the fields the plugin writes on every update, so the bytes match its own
			const sl = list.data.StatusList2021;
			const content = {
				StatusList2021: {
					statusPurpose: sl.statusPurpose,
					encodedList: encodeList(list.bits, list.encoding),
					validFrom: sl.validFrom,
					validUntil: sl.validUntil,
				},
				metadata: { type: list.data.metadata?.type ?? resourceType, encoding: list.encoding, encrypted: false },
			};
			const result: Loose = { [key]: indices.map(() => true) };
			if (publish) {
				result.resourceMetadata = await this.write(
					customerId,
					did,
					network,
					{ name },
					resourceType,
					content,
					found.meta
				);
				result.published = true;
			}
			result.statusList = JSON.parse(JSON.stringify(content));
			return result;
		};
		return publish
			? this.deps.withPayerLock(await this.payerFor(customerId, network), run, { customerId, network })
			: run();
	}

	private async updateBitstring(
		did: string,
		name: string,
		updates: { index: number; value: number }[],
		publish: boolean,
		customer: CustomerEntity,
		following = this.following()
	): Promise<Loose> {
		const customerId = this.customerId(customer);
		const network = this.network(did);
		await this.assertOwnsList(customerId, did, name);
		await this.assertNotManaged(did, name, BITSTRING_TYPE);

		const run = async (): Promise<Loose> => {
			const failed = (message: string, error?: Error) => ({
				updated: updates.map(() => false),
				statusValues: updates.map(() => 3),
				statusMessages: updates.map(() => message),
				error: error ?? new Error(message),
			});
			const found = await this.readLatestWritten(did, name, BITSTRING_TYPE, following);
			if (!found.found) return failed('update failed', new Error(`status list '${name}' not found`));
			const list = this.parse(found.resource, 'updateUnencryptedStatusList');
			if (list.format !== 'BitstringStatusList') return failed('update failed');
			const meta = list.data.metadata ?? {};
			const statusSize: number = meta.statusSize || BITSTRING_DEFAULT_SIZE;
			const max = 2 ** statusSize - 1;
			for (const { value } of updates) {
				if (typeof value !== 'number' || value < 0 || value > max) {
					throw new Error(`[credo]: newStatus must be 0-${max} (valid/revoked/suspended/unknown)`);
				}
			}
			const messageOf = (value: number) =>
				meta.statusMessages?.find((m: { status: string }) => Number.parseInt(m.status, 16) === value)
					?.message ?? 'unknown';

			const results: {
				updated: boolean;
				statusValue: number;
				previousStatusValue?: number;
				statusMessage: string;
			}[] = [];
			try {
				for (const { index, value } of updates) {
					const current = getBitstringStatus(list.bits, index, statusSize);
					if (current === value) {
						results.push({ updated: false, statusValue: current, statusMessage: messageOf(current) });
					} else {
						setBitstringStatus(list.bits, index, statusSize, value);
						results.push({
							updated: true,
							statusValue: value,
							previousStatusValue: current,
							statusMessage: messageOf(value),
						});
					}
				}
			} catch (error) {
				return failed('update failed', error as Error);
			}
			const summary: Loose = {
				updated: results.map((r) => r.updated),
				statusValues: results.map((r) => r.statusValue),
				previousStatusValues: results.map((r) => r.previousStatusValue).filter((v) => v !== undefined),
				statusMessages: results.map((r) => r.statusMessage),
			};
			// Nothing changed: nothing is written, as the plugin does
			if (updates.length > 0 && !results.some((r) => r.updated)) return summary;

			const subject = list.data.bitstringStatusListCredential;
			const proof = await this.currentProof(customerId, did, subject, following).catch((error) => {
				// A status change matters more than the proof, which does not cover the statuses: it keeps the old one
				if (updates.length === 0) throw error;
				return subject.proof;
			});
			if (updates.length === 0 && proof === subject.proof) return summary;
			const content = {
				bitstringStatusListCredential: {
					...subject,
					credentialSubject: { ...subject.credentialSubject, encodedList: encodeBitstring(list.bits) },
					...(proof ? { proof } : {}),
				},
				metadata: list.data.metadata,
			};
			if (publish) {
				summary.resourceMetadata = await this.write(
					customerId,
					did,
					network,
					{ name },
					BITSTRING_TYPE,
					content,
					found.meta
				);
				summary.published = true;
			}
			summary.statusList = JSON.parse(JSON.stringify(content));
			return summary;
		};
		return publish
			? this.deps.withPayerLock(await this.payerFor(customerId, network), run, { customerId, network })
			: run();
	}

	/** The list's own proof while its key is one the DID still signs with, otherwise the same proof by a current key. */
	private async currentProof(customerId: string, did: string, list: Loose, following: Following): Promise<Loose> {
		const jwt = list.proof?.jwt;
		if (typeof jwt !== 'string') return list.proof;
		const signedBy = (document: EngineDidDocument) => signedByKeyOf(jwt, document);
		if (await this.followsRecord(customerId, did, signedBy, following)) return list.proof;
		const state = await this.signingState(customerId, did, following);
		if (state.documents.every(signedBy)) return list.proof;
		const tenantId = await this.deps.ensureTenant(customerId);
		const signed = await this.deps.runtime.withTenant(tenantId, (session) => {
			if (!session.statusLists) throw new NotImplementedByEngineError(ENGINE, 'signBitstringProof');
			return session.statusLists.signBitstringProof({
				did,
				signerDidUrl: this.bitstringSigner(did, state),
				statusPurpose: list.credentialSubject.statusPurpose,
				ttl: list.credentialSubject.ttl,
				issuanceDate: list.issuanceDate,
				expirationDate: list.expirationDate,
			});
		});
		return { ...list.proof, jwt: signed };
	}

	// -------------------------------------------------------------------------------------- check

	async checkStatusList2021(
		did: string,
		options: EngineStatusListOptions,
		customer: CustomerEntity
	): Promise<EngineStatusResult> {
		const customerId = this.customerId(customer);
		// As on the Veramo path: the DID must be the caller's
		if (!(await this.deps.store.isDidOwned(customerId, did))) throw new CredoOwnershipError(did);
		const purpose = options.statusPurpose as Purpose | undefined;
		if (!options.statusListName) throw new Error('[credo]: check status: statusListName is required');
		if (!purpose || !(purpose in SL2021_TYPES)) throw new Error('[credo]: check status: statusPurpose is required');
		if (
			options.statusListIndex === undefined ||
			options.statusListIndex === null ||
			options.statusListIndex === ''
		) {
			throw new Error('[credo]: check status: statusListIndex is required');
		}
		const found = await this.readLatest(did, options.statusListName as string, SL2021_TYPES[purpose]);
		if (!found.found) throw new Error(`[credo]: status list '${options.statusListName}' not found`);
		const list = this.parse(found.resource, 'checkStatusList2021');
		const set = getBitstringStatus(list.bits, Number(options.statusListIndex), 1) === 1;
		return purpose === 'revocation' ? { revoked: set } : { suspended: set };
	}

	async checkBitstringStatusList(
		_did: string,
		entry: EngineStatusListOptions,
		customer: CustomerEntity
	): Promise<EngineStatusResult | EngineStatusResult[]> {
		this.customerId(customer);
		const url = entry.statusListCredential as string | undefined;
		if (!url) throw new Error('[credo]: STATUS_RETRIEVAL_ERROR');
		const list = await this.fetchBitstringList(url);

		const purpose = entry.statusPurpose as string;
		if (!list.purposes.includes(purpose)) {
			throw new Error(
				"[credo]: STATUS_VERIFICATION_ERROR 'statusPurpose' does not match Bitstring Status List 'statusPurpose'"
			);
		}
		const statusSize = (entry.statusSize as number | undefined) ?? list.statusSize;
		if (Math.floor((list.bits.length * 8) / statusSize) < BITSTRING_MIN_LENGTH) {
			throw new Error('[credo]: STATUS_LIST_LENGTH_ERROR');
		}
		const messages = entry.statusMessage as { status: string; message: string }[] | undefined;
		const read = (index: number) => {
			const status = getBitstringStatus(list.bits, index, statusSize);
			const result: Loose = { status, purpose, valid: status === 0 };
			if (purpose === 'message' && Array.isArray(messages)) {
				const found = messages.find((m) => m.status === `0x${status.toString(16)}`);
				if (found) result.message = found.message;
			}
			return result;
		};

		const indices = entry.statusListIndices as (string | number)[] | undefined;
		const hasMany =
			(Array.isArray(indices) && indices.length > 0) ||
			typeof entry.statusListRangeStart === 'number' ||
			typeof entry.statusListRangeEnd === 'number';
		if (hasMany) {
			const wanted = expandLegacyStatusIndices({
				statusListIndices: indices,
				statusListRangeStart: entry.statusListRangeStart as number | undefined,
				statusListRangeEnd: entry.statusListRangeEnd as number | undefined,
			}).sort((a, b) => a - b);
			return wanted.map((index) => {
				try {
					return { ...read(index), index };
				} catch {
					return {
						status: -1,
						purpose,
						valid: false,
						index,
						error: '[credo]: RANGE_ERROR - Index out of bounds',
					};
				}
			});
		}
		try {
			return read(Number.parseInt(String(entry.statusListIndex), 10));
		} catch {
			throw new Error('[credo]: RANGE_ERROR');
		}
	}

	/**
	 * A Bitstring list named by a credential: a did:cheqd list is read from the ledger, anything else is fetched through
	 * the shared internal-destination block (decision D20). Accepts Studio's envelope and a bare W3C list credential.
	 */
	private async fetchBitstringList(url: string): Promise<ParsedList> {
		const parsed = parseLegacyStatusListUri(url);
		if (parsed) {
			const found =
				'resourceId' in parsed
					? await this.readByUrl(parsed.did, `${parsed.did}/resources/${parsed.resourceId}`)
					: await this.readLatest(parsed.did, parsed.name, parsed.resourceType);
			if (!found.found) throw new Error('[credo]: STATUS_RETRIEVAL_ERROR');
			if (isSignedRevocationList(found.resource)) {
				const list = found.resource;
				return {
					format: 'BitstringStatusList',
					data: list as unknown as Record<string, any>,
					bits: decodeBitstring(list.credentialSubject.encodedList),
					statusSize: 1,
					purposes: ['revocation'],
					encoding: 'base64url',
				};
			}
			return this.parse(found.resource, 'checkBitstringStatusList');
		}
		let body: unknown;
		try {
			const response = await this.deps.safeFetch(url, { headers: { accept: 'application/json' } });
			body = JSON.parse(new TextDecoder().decode(response.body));
		} catch {
			throw new Error('[credo]: STATUS_RETRIEVAL_ERROR');
		}
		const record = body as Record<string, any>;
		if (record?.bitstringStatusListCredential) return this.parse(record, 'checkBitstringStatusList');
		const subject = record?.credentialSubject;
		if (subject?.encodedList) {
			const purposes = Array.isArray(subject.statusPurpose) ? subject.statusPurpose : [subject.statusPurpose];
			try {
				return {
					format: 'BitstringStatusList',
					data: record,
					bits: decodeBitstring(subject.encodedList),
					statusSize: 1,
					purposes,
					encoding: 'base64url',
				};
			} catch {
				throw new Error('[credo]: STATUS_RETRIEVAL_ERROR');
			}
		}
		throw new Error('[credo]: STATUS_RETRIEVAL_ERROR');
	}

	// ------------------------------------------------------------- revoke, suspend, reinstate

	revokeCredentials(
		credential: EngineSignedInput | EngineSignedInput[],
		listType: string,
		publish: boolean,
		customer: CustomerEntity,
		symmetricKey: string
	) {
		return this.byCredential('revoke', credential, listType, publish, customer, symmetricKey);
	}
	suspendCredentials(
		credential: EngineSignedInput | EngineSignedInput[],
		listType: string,
		publish: boolean,
		customer: CustomerEntity,
		symmetricKey: string
	) {
		return this.byCredential('suspend', credential, listType, publish, customer, symmetricKey);
	}
	reinstateCredentials(
		credential: EngineSignedInput | EngineSignedInput[],
		listType: string,
		publish: boolean,
		customer: CustomerEntity,
		symmetricKey: string
	) {
		return this.byCredential('reinstate', credential, listType, publish, customer, symmetricKey);
	}

	private decode(credential: EngineSignedInput): { issuer: string; entries: Record<string, any>[] } {
		let body: Record<string, any>;
		if (typeof credential === 'string') {
			const payload = decodeStatusListToken(credential).payload as Record<string, any>;
			if (!payload.vc) throw new Error('[credo]: decode jwt: payload.vc is required');
			body = { ...payload.vc, issuer: payload.iss };
		} else body = credential as Record<string, any>;
		const issuer = typeof body.issuer === 'string' ? body.issuer : body.issuer?.id;
		const status = body.credentialStatus;
		const entries = (Array.isArray(status) ? status : status ? [status] : []) as Record<string, any>[];
		return { issuer, entries };
	}

	private async byCredential(
		action: Action,
		input: EngineSignedInput | EngineSignedInput[],
		listType: string,
		publish: boolean,
		customer: CustomerEntity,
		symmetricKey: string
	): Promise<Loose> {
		const customerId = this.customerId(customer);
		if (symmetricKey) throw new EncryptedStatusListNotSupportedError(`${action}Credentials`);
		const many = Array.isArray(input);
		const credentials = (many ? input : [input]).map((c) => this.decode(c));
		if (credentials.length === 0) throw new Error('[credo]: No credentials provided');
		const issuer = credentials[0].issuer;
		if (!credentials.every((c) => c.issuer === issuer))
			throw new Error('[credo]: Credentials must be issued by the same issuer');
		// As on the Veramo path: the issuer DID must be the caller's, whatever the credential claims
		if (!(await this.deps.store.isDidOwned(customerId, issuer))) throw new CredoOwnershipError(issuer);

		const bitstring = listType === 'BitstringStatusList';
		const wantedType = bitstring ? 'BitstringStatusListEntry' : 'StatusList2021Entry';
		const wantedPurpose = action === 'revoke' ? 'revocation' : 'suspension';
		const picked = credentials.map(({ entries }) => {
			const entry = entries.find(
				(e) => e.type === wantedType && (bitstring || e.statusPurpose === wantedPurpose)
			);
			if (!entry)
				throw new Error(
					`[credo]: the credential has no ${wantedType}${bitstring ? '' : ` for ${wantedPurpose}`}`
				);
			return entry;
		});
		const urls = new Set(picked.map((e) => (e.statusListCredential ?? String(e.id).split('#')[0]) as string));
		if (urls.size !== 1) throw new Error('[credo]: Credentials must belong to the same status list');
		const target = parseLegacyStatusListUri([...urls][0]);
		if (!target) throw new Error('[credo]: only did:cheqd status lists can be updated');
		// Only the issuer can write to a list under its own DID; a list elsewhere is refused outright
		if (target.did !== issuer) throw new CredoOwnershipError(target.did);
		let name: string;
		let resourceType: string;
		if ('resourceId' in target) {
			const byId = await this.readByUrl(target.did, `${target.did}/resources/${target.resourceId}`);
			if (!byId.found) throw new Error('[credo]: status list not found');
			name = byId.meta.name;
			resourceType = byId.meta.resourceType;
		} else ({ name, resourceType } = target);

		const expectedType = bitstring ? BITSTRING_TYPE : SL2021_TYPES[wantedPurpose];
		if (resourceType !== expectedType)
			throw new Error('[credo]: the credential names a list of the wrong type for this action');

		const indices = picked.map((e) => Number.parseInt(String(e.statusListIndex), 10));
		if (new Set(indices).size !== indices.length)
			throw new Error('[credo]: Credentials must have unique status list index');

		if (bitstring) {
			const value = ACTION_VALUE[action];
			const result = await this.updateBitstring(
				issuer,
				name,
				indices.map((index) => ({ index, value })),
				publish,
				customer
			);
			if (many || result.error) return result;
			return {
				...result,
				updated: (result.updated as boolean[])[0],
				statusValue: (result.statusValues as number[])[0],
				previousStatusValue: (result.previousStatusValues as number[])[0],
				statusMessage: (result.statusMessages as string[])[0],
				statusValues: undefined,
				previousStatusValues: undefined,
				statusMessages: undefined,
			};
		}
		const purpose: Purpose = wantedPurpose;
		// The plugin publishes a bulk StatusList2021 revocation whatever `publish` says; kept for compatibility
		const result = await this.updateStatusList2021(
			issuer,
			name,
			purpose,
			action,
			indices,
			action === 'revoke' && many ? true : publish,
			customer
		);
		const key = { revoke: 'revoked', suspend: 'suspended', reinstate: 'unsuspended' }[action];
		return many || result.error ? result : { ...result, [key]: (result[key] as boolean[])[0] };
	}

	// ------------------------------------------------------------------- signed Bitstring revocation list

	async createBitstringRevocationList(
		did: string,
		options: { name: string; size?: number },
		customer: CustomerEntity
	): Promise<EngineBitstringRevocationList> {
		const customerId = this.customerId(customer);
		const network = this.network(did);
		if (!options.name) throw new Error('A Bitstring revocation list needs a name');
		const size = options.size ?? BITSTRING_LIST_MIN_ENTRIES;
		assertListLengthWithinLimit(size, 'size');
		if (size < BITSTRING_LIST_MIN_ENTRIES)
			throw new Error(`size must be at least ${BITSTRING_LIST_MIN_ENTRIES} entries`);
		await this.assertOwnsList(customerId, did, options.name);
		// A second list of the same name would be a new version of the first and clear its revocations
		if ((await this.readLatest(did, options.name, BITSTRING_TYPE)).found)
			throw new Error(`A Bitstring list named '${options.name}' already exists under ${did}`);

		const uri = revocationListUri(this.deps.resolverUrl, did, options.name);
		await this.deps.withPayerLock(
			await this.payerFor(customerId, network),
			async () => {
				// The key is chosen under the lock a key change also takes, so it cannot be replaced before the list is written
				const state = await this.signingState(
					customerId,
					did,
					this.following(),
					(found) => !!delegationMethod(found)
				);
				const list = await this.signRevocations(customerId, did, uri, createBitstring(size, 1), state);
				await this.write(customerId, did, network, { name: options.name }, BITSTRING_TYPE, list, 'locked');
			},
			{ customerId, network }
		);
		return { uri, name: options.name, size };
	}

	async revokeOnBitstringList(
		did: string,
		listUri: string,
		indexes: number[],
		customer: CustomerEntity
	): Promise<void> {
		await this.updateRevocationList(did, this.revocationListName(did, listUri), indexes, customer);
	}

	/**
	 * Signs the list again if its proof is not by a key the DID lists today. `signLists` does that after a key change made
	 * in Studio. This catches a change made elsewhere, or a list that could not be signed then, before a new credential
	 * goes on it: verifiers refuse such a list, and with it every credential on it.
	 */
	async refreshBitstringList(did: string, listUri: string, customer: CustomerEntity): Promise<void> {
		await this.updateRevocationList(did, this.revocationListName(did, listUri), [], customer);
	}

	private revocationListName(did: string, listUri: string): string {
		const parsed = parseLegacyStatusListUri(listUri);
		if (!parsed || !('name' in parsed) || parsed.did !== did || parsed.resourceType !== BITSTRING_TYPE)
			throw new CredoOwnershipError(`Status list ${listUri}`);
		return parsed.name;
	}

	/**
	 * Revokes entries on the latest version of a list and publishes it, signed by a current key of the DID. Returns false,
	 * and writes nothing, when they are all revoked and the list already verifies with the DID's keys.
	 */
	private async updateRevocationList(
		did: string,
		name: string,
		indexes: number[],
		customer: CustomerEntity,
		following = this.following()
	): Promise<boolean> {
		const customerId = this.customerId(customer);
		const network = this.network(did);
		await this.assertOwnsList(customerId, did, name);

		// Read, change and write inside the payer lock, as for a Token Status List
		return this.deps.withPayerLock(
			await this.payerFor(customerId, network),
			async () => {
				const registryType = SIGNED_BITSTRING_REGISTRY_TYPE;
				const found = await this.readLatestWritten(did, name, BITSTRING_TYPE, following, registryType);
				if (!found.found || !isSignedRevocationList(found.resource))
					throw new Error(`Bitstring revocation list '${name}' of ${did} not found`);
				const current = found.resource;
				const bits = decodeBitstring(current.credentialSubject.encodedList);
				const added = indexes.filter((index) => getBitstringStatus(bits, index, 1) === 0);
				for (const index of added) setBitstringStatus(bits, index, 1, 1);
				const signedBy = (document: EngineDidDocument) => isSignedByCurrentKey(current, document);
				// A bit is only ever set, so a version still on its way cannot undo one that is
				const unchanged = added.length === 0;
				if (unchanged && (await this.followsRecord(customerId, did, signedBy, following))) return false;
				const state = await this.signingState(customerId, did, following, (found) => !!delegationMethod(found));
				if (unchanged && state.documents.every(signedBy)) return false;
				// The `id` the list was published with, which is what the credentials on it name
				const list = await this.signRevocations(customerId, did, current.id, bits, state);
				await this.write(customerId, did, network, { name }, BITSTRING_TYPE, list, found.meta, registryType);
				return true;
			},
			{ customerId, network }
		);
	}

	/** The list signed whole, over its statuses too, unlike Studio's enveloped lists. */
	private async signRevocations(customerId: string, did: string, uri: string, bits: Uint8Array, state: SigningState) {
		const method = delegationMethod(state);
		const publicKeyHex = method && publicKeyHexOf(method);
		const held = publicKeyHex ? await this.deps.store.findOwnedKey(customerId, { publicKeyHex }) : null;
		if (!method || !held) throw new DelegationKeyMissingError(did);
		const tenantId = await this.deps.ensureTenant(customerId);
		const now = this.now();
		return signRevocationList(buildRevocationList(uri, did, bits, now), method.id, now, (data) =>
			this.deps.runtime.withTenant(tenantId, (session) => session.sign({ keyId: held.kid, alg: 'EdDSA', data }))
		);
	}

	/**
	 * The outcome of an entry on one of these lists, for verifying a credential in Studio, or null when the entry names a
	 * list of another kind. Throws when the list is not the credential issuer's, or its proof does not hold.
	 */
	async checkRevocationList(issuer: string, entry: JsonObject): Promise<LegacyStatusOutcome | null> {
		const url = String(entry.statusListCredential);
		const parsed = parseLegacyStatusListUri(url);
		if (!parsed || !('name' in parsed) || parsed.resourceType !== BITSTRING_TYPE) return null;
		if (!this.deps.runtime.readResource) return null;
		const found = await this.readLatest(parsed.did, parsed.name, BITSTRING_TYPE);
		if (!found.found || !isSignedRevocationList(found.resource)) return null;
		const list = found.resource;
		// As for Token Status Lists, the kept copy of the DID document can be from before a key change
		const signed = async (fresh: boolean) => {
			const { didDocument, didDocumentMetadata } = await this.deps.runtime.resolveDid(issuer, { fresh });
			return !!didDocument && !didDocumentMetadata?.deactivated && isSignedByCurrentKey(list, didDocument);
		};
		if (list.id !== url || (!(await signed(false)) && !(await signed(true))))
			throw new Error('the status list could not be verified');
		if (entry.statusPurpose !== 'revocation' || !/^\d+$/.test(String(entry.statusListIndex)))
			throw new Error('the status entry does not match the list');
		const statusListIndex = Number(entry.statusListIndex);
		const status = getBitstringStatus(decodeBitstring(list.credentialSubject.encodedList), statusListIndex, 1);
		return {
			type: String(entry.type),
			statusPurpose: 'revocation',
			statusListIndex,
			status,
			valid: status === 0,
			revoked: status === 1,
			suspended: false,
			statusListCredential: url,
		};
	}

	// ----------------------------------------------------------------------------- token status list

	async createTokenStatusList(
		did: string,
		options: EngineTokenStatusListOptions,
		customer: CustomerEntity
	): Promise<EngineTokenStatusList> {
		const customerId = this.customerId(customer);
		const network = this.network(did);
		if (!options.name) throw new Error('A Token Status List needs a name');
		const bits = options.bits ?? DEFAULT_TSL_BITS;
		const size = options.size ?? DEFAULT_TSL_SIZE;
		if (![1, 2, 4, 8].includes(bits)) throw new Error('bits must be 1, 2, 4 or 8');
		if (!Number.isInteger(size) || size <= 0) throw new Error('size must be a positive integer');
		assertListLengthWithinLimit(size, 'size');
		await this.assertOwnsList(customerId, did, options.name);
		if (!this.deps.runtime.readTokenStatusList)
			throw new NotImplementedByEngineError(ENGINE, 'readTokenStatusList');
		// A second list of the same name would be a new version of the first and wipe its statuses
		if (await this.deps.runtime.readTokenStatusList(did, options.name).catch(() => null)) {
			throw new Error(`A Token Status List named '${options.name}' already exists under ${did}`);
		}

		const uri = getTokenStatusListUri({ did, name: options.name, resolverUrl: this.deps.resolverUrl });
		const tenantId = await this.deps.ensureTenant(customerId);
		const payer = await this.payerFor(customerId, network);
		const resourceId = randomUUID();
		await this.deps.withPayerLock(
			payer,
			async () => {
				// The key is chosen under the lock a key change also takes, so it cannot be replaced before the list is written
				const { didUrl, alg } = this.tokenSigner(did, await this.signingState(customerId, did));
				await this.deps.runtime.withTenant(tenantId, async (session) => {
					if (!session.statusLists) throw new NotImplementedByEngineError(ENGINE, 'createTokenStatusList');
					const jwt = await session.statusLists.createTokenStatusList({
						didUrl,
						alg,
						uri,
						bits,
						size,
						ttlSeconds: options.ttlSeconds,
					});
					// Bytes, not a string: a string is read as base64 by the resource registrar (spike finding 1)
					const result = await session.createResource(did, {
						id: resourceId,
						name: options.name,
						resourceType: tokenStatusListResourceType,
						version: this.now().toISOString(),
						data: new TextEncoder().encode(jwt),
					});
					if (result.state !== 'finished')
						throw new Error(`Failed to publish the Token Status List: ${result.reason ?? result.state}`);
				});
			},
			{ customerId, network }
		);
		return { uri, name: options.name, bits, size, resourceId };
	}

	async setTokenStatus(
		did: string,
		listUri: string,
		updates: EngineTokenStatusUpdate[],
		customer: CustomerEntity
	): Promise<void> {
		const parsed = parseTokenStatusListUri(listUri);
		if (!parsed || parsed.did !== did) throw new CredoOwnershipError(`Status list ${listUri}`);
		await this.updateTokenList(did, parsed.name, updates, customer);
	}

	/**
	 * Applies `updates` to the latest version of a list and publishes it, signed by a current key of the DID. Returns false,
	 * and writes nothing, when there is nothing to apply and the list already verifies with the DID's keys.
	 */
	private async updateTokenList(
		did: string,
		name: string,
		updates: EngineTokenStatusUpdate[],
		customer: CustomerEntity,
		following = this.following()
	): Promise<boolean> {
		const customerId = this.customerId(customer);
		const network = this.network(did);
		await this.assertOwnsList(customerId, did, name);
		if (!this.deps.runtime.readTokenStatusList)
			throw new NotImplementedByEngineError(ENGINE, 'readTokenStatusList');
		const tenantId = await this.deps.ensureTenant(customerId);
		const payer = await this.payerFor(customerId, network);
		const read = this.deps.runtime.readTokenStatusList.bind(this.deps.runtime);

		// Read, change and write inside the payer lock, so two updates to one list cannot overwrite each other, and the
		// DID's keys (changed under the same lock) stay as they are until the list is written
		return this.deps.withPayerLock(
			payer,
			async () => {
				const current = await this.readUpToDate(
					did,
					name,
					tokenStatusListResourceType,
					() => read(did, name),
					(list) => list,
					following.wait
				);
				if (!current || current.format !== 'jwt')
					throw new Error(`Token Status List '${name}' of ${did} not found`);
				const token = current.statusList as string;
				const entries = readStatusList(decodeStatusListToken(token).payload);
				const { bits } = entries;
				for (const { index, status } of updates) {
					if (!Number.isInteger(status) || status < 0 || status >= 2 ** bits)
						throw new Error(`Status ${status} does not fit in ${bits} bit(s)`);
					if (!Number.isInteger(index) || index < 0) throw new Error(`Invalid index ${index}`);
				}
				// Revocation is final: a suspension or reactivation decided before it must not undo it. An entry that has the
				// status already needs no write.
				const applied = updates.filter(({ index, status }) => {
					const now = statusAt(entries, index);
					return now !== status && now !== TOKEN_STATUS_REVOKED;
				});
				// The list can still change behind what was just read, so the statuses asked for are written even if it has
				// them. Once that write is on the ledger the earlier one cannot follow it: both have the payer's next sequence.
				const unchanged =
					applied.length === 0 &&
					(updates.length === 0 ||
						!(await this.deps.versions?.unsettled(did, name, tokenStatusListResourceType)));
				const signedBy = (document: EngineDidDocument) => signedByKeyOf(token, document);
				if (unchanged && (await this.followsRecord(customerId, did, signedBy, following))) return false;
				const state = await this.signingState(customerId, did, following);
				if (unchanged && state.documents.every(signedBy)) return false;
				const { didUrl, alg } = this.tokenSigner(did, state);
				const written = {
					resourceId: randomUUID(),
					version: this.now().toISOString(),
					builtOn: ledgerDate(current.created).getTime(),
				};
				await this.deps.runtime.withTenant(tenantId, async (session) => {
					if (!session.statusLists) throw new NotImplementedByEngineError(ENGINE, 'updateTokenStatusList');
					const jwt = await session.statusLists.updateTokenStatusList({
						didUrl,
						alg,
						token,
						updates: applied,
					});
					await this.deps.versions?.sending(did, name, tokenStatusListResourceType);
					const result = await session.createResource(did, {
						id: written.resourceId,
						name,
						resourceType: tokenStatusListResourceType,
						version: written.version,
						data: new TextEncoder().encode(jwt),
					});
					if (result.state !== 'finished')
						throw new Error(`Failed to publish the Token Status List: ${result.reason ?? result.state}`);
				});
				// Before the lock is released, so the next writer knows which version it must build on
				await this.deps.versions?.record(did, name, tokenStatusListResourceType, written);
				return true;
			},
			{ customerId, network }
		);
	}

	/**
	 * The latest version of a list, for building the next one on. The node that answers can be a block behind the one
	 * the last write went to, and a version built on an old copy would drop the statuses set since. So a copy older than
	 * the last version Studio wrote is read again, and the write is refused if the node does not catch up.
	 */
	private async readUpToDate<T>(
		did: string,
		name: string,
		type: string,
		read: () => Promise<T>,
		versionOf: (read: T) => ReadVersion | null,
		wait: LedgerWait
	): Promise<T> {
		const last = await this.deps.versions?.last(did, name, type);
		for (;;) {
			const current = await read();
			const version = versionOf(current);
			if (!last || (version && includesLastWrite(version, last))) return current;
			if (!(await wait.again())) {
				throw new LedgerUnavailableError(
					`The ledger node has not yet caught up with the last update of status list '${name}'. Nothing was changed`
				);
			}
		}
	}

	/** Never throws: a list that cannot be fetched or verified is `verified: false` and the verifier must fail closed. */
	async getTokenStatus(listUri: string, index: number): Promise<EngineTokenStatusReading> {
		const unverified: EngineTokenStatusReading = { status: -1, verified: false, error: GENERIC_TOKEN_ERROR };
		try {
			const cheqd = parseTokenStatusListUri(listUri);
			let jwt: string;
			if (cheqd) {
				const raw = await this.deps.runtime.readTokenStatusList?.(cheqd.did, cheqd.name);
				if (!raw || raw.format !== 'jwt') return unverified;
				jwt = raw.statusList as string;
			} else {
				const response = await this.deps.safeFetch(listUri, {
					headers: { accept: 'application/statuslist+jwt' },
				});
				jwt = new TextDecoder().decode(response.body).trim();
			}

			const token = decodeStatusListToken(jwt);
			if (token.header.typ !== 'statuslist+jwt') return unverified;
			const issuer = token.payload.iss;
			// Only did:cheqd issuers can be checked here; other signers (x5c, did:web, jwk) fail closed
			if (!issuer?.startsWith('did:cheqd:')) return unverified;
			if (cheqd && issuer !== cheqd.did) return unverified;
			const subject = token.payload.sub;
			const subjectParsed = subject ? parseTokenStatusListUri(subject) : null;
			if (
				cheqd
					? !(subjectParsed && subjectParsed.did === cheqd.did && subjectParsed.name === cheqd.name)
					: subject !== listUri
			) {
				return unverified;
			}
			if (typeof token.payload.exp === 'number' && token.payload.exp * 1000 < this.now().getTime())
				return unverified;

			// The kept copy of the DID document can be from before a key change that the list already follows
			const signed = async (fresh: boolean) => {
				const { didDocument, didDocumentMetadata } = await this.deps.runtime.resolveDid(issuer, { fresh });
				return (
					didDocument?.id === issuer && !didDocumentMetadata?.deactivated && signedByKeyOf(jwt, didDocument)
				);
			};
			if (!(await signed(false)) && !(await signed(true))) return unverified;

			return { status: statusAt(readStatusList(token.payload), index), verified: true };
		} catch {
			return unverified;
		}
	}

	/** The signing key of a DID for Token Status Lists: its first assertion or authentication key. */
	private tokenSigner(did: string, { methods }: SigningState): { didUrl: string; alg: TokenStatusListAlg } {
		for (const method of methods) {
			const curve = curveOf(method);
			if (curve === 'P-256') return { didUrl: method.id, alg: 'ES256' };
			if (curve === 'Ed25519') return { didUrl: method.id, alg: 'EdDSA' };
		}
		throw new Error(`${did} has no P-256 or Ed25519 key to sign a Token Status List with`);
	}
}
