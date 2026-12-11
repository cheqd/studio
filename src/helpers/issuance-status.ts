import { StatusListType } from '../types/credential-status.js';

/**
 * The status list type and purpose combinations a credential can be issued with. A Bitstring Status List is issued
 * against with the `refresh` or `message` purposes (as the Veramo plugin and the Credo engine build the entry);
 * `revocation` and `suspension` are StatusList2021 purposes.
 */
const ISSUABLE_PURPOSES: Record<string, readonly string[]> = {
	[StatusListType.Bitstring]: ['refresh', 'message'],
	[StatusListType.StatusList2021]: ['revocation', 'suspension'],
};

/** A message naming why the requested `credentialStatus` cannot be issued with, or undefined when it can. */
export function unsupportedIssuanceStatus(credentialStatus: unknown): string | undefined {
	if (credentialStatus === undefined || credentialStatus === null) return undefined;
	if (typeof credentialStatus !== 'object') return 'credentialStatus must be an object';
	const { statusListType, statusPurpose, statusListName } = credentialStatus as {
		statusListType?: unknown;
		statusPurpose?: unknown;
		statusListName?: unknown;
	};
	// Without both, the list cannot be found and issuing failed later with a 500 ("Status Registry Not Found", U-50)
	if (typeof statusListName !== 'string' || !statusListName.trim()) {
		return 'credentialStatus.statusListName is required: the name of a status list the issuer DID already has';
	}
	if (typeof statusListType !== 'string' || !(statusListType in ISSUABLE_PURPOSES)) {
		return `credentialStatus.statusListType is required: use one of ${Object.keys(ISSUABLE_PURPOSES).join(', ')}, the type the list was created with`;
	}
	const allowed = ISSUABLE_PURPOSES[statusListType];
	if (typeof statusPurpose === 'string' && allowed.includes(statusPurpose)) return undefined;
	return `credentialStatus: statusPurpose '${String(statusPurpose)}' is not supported for statusListType ${statusListType} at issuance; use one of ${allowed.join(', ')}`;
}

/**
 * The `credentialStatus` to issue with. A Bitstring Status List is issued against with the `message` purpose: the
 * list's messages (valid, revoked, suspended) say what each value means. `revocation` and `suspension` are what
 * callers, and the API docs, name for a list they will revoke or suspend on, so they are taken as `message` (U-93).
 * Anything else is returned unchanged, for `unsupportedIssuanceStatus` to judge.
 */
export function issuanceStatus<T>(credentialStatus: T): T {
	if (!credentialStatus || typeof credentialStatus !== 'object') return credentialStatus;
	const { statusListType, statusPurpose } = credentialStatus as { statusListType?: unknown; statusPurpose?: unknown };
	if (
		statusListType === StatusListType.Bitstring &&
		(statusPurpose === 'revocation' || statusPurpose === 'suspension')
	) {
		return { ...credentialStatus, statusPurpose: 'message' };
	}
	return credentialStatus;
}

const DEFAULT_BITSTRING_MESSAGES = [
	{ status: '0x0', message: 'valid' },
	{ status: '0x1', message: 'revoked' },
	{ status: '0x2', message: 'suspended' },
	{ status: '0x3', message: 'unknown' },
];
/** Bits per entry for a number of messages (2^bits), for the sizes a Bitstring list can have. */
const SIZE_FOR_MESSAGES: Record<number, number> = { 2: 1, 4: 2, 16: 4, 256: 8 };

export interface BitstringListRequest {
	statusPurpose?: string | string[];
	statusSize?: number;
	statusMessages?: { status: string; message: string }[];
}

const purposesOf = (value: unknown): string[] =>
	(Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [])
		.map((purpose) => String(purpose).trim())
		.filter((purpose) => purpose !== '');

/**
 * What to create a Bitstring Status List with, so that credentials can be issued against it. Issuing uses the `message`
 * purpose, so a list asked for with only `revocation` or `suspension` could be created and then never used (#945).
 * `message` is added to what the caller asked for, with two bits an entry (valid, revoked, suspended, unknown) unless
 * the caller chose. Lists that already name `message`, and `refresh` lists, are left as asked.
 */
export function usableBitstringList(request: BitstringListRequest): BitstringListRequest {
	const purposes = purposesOf(request.statusPurpose);
	const revocable = purposes.includes('revocation') || purposes.includes('suspension');
	if (!revocable || purposes.includes('message')) {
		// One purpose stays a string, as it is published today; `a,b` becomes the array the engines read
		return purposes.length > 1 ? { ...request, statusPurpose: purposes } : request;
	}
	const { statusMessages } = request;
	const statusSize = request.statusSize ?? (statusMessages ? SIZE_FOR_MESSAGES[statusMessages.length] : 2);
	return {
		statusPurpose: ['message', ...purposes],
		statusSize,
		statusMessages: statusMessages ?? (Number(statusSize) === 2 ? DEFAULT_BITSTRING_MESSAGES : undefined),
	};
}

/** Why a new Bitstring list could not hold the statuses it is for, or undefined when it can. */
export function unusableBitstringList(request: BitstringListRequest): string | undefined {
	if (!purposesOf(request.statusPurpose).includes('suspension') || Number(request.statusSize) !== 1) return undefined;
	return 'statusSize: a list for suspension needs 2 or more, because 1 bit can only say valid or revoked. Leave statusSize out to use 2';
}

/** A credential was asked for against a status list that cannot be issued against. The caller's to fix: 400. */
export class UnusableStatusListError extends Error {
	readonly code = 'unusable_status_list';
	constructor(listName: string, listPurposes: string[]) {
		super(
			`Status list '${listName}' was created for ${listPurposes.join(', ')} only, and credentials are issued against a Bitstring list with the message purpose. Nothing was issued. Create a new list (statusPurpose=revocation or suspension now includes message) and issue with that`
		);
		this.name = 'UnusableStatusListError';
	}
}

/** A credential was asked for against a status list the issuer DID does not have. The caller's to fix: 404. */
export class StatusListNotFoundError extends Error {
	readonly code = 'status_list_not_found';
	constructor(listName: string, listType: string, issuerDid: string) {
		super(
			`No ${listType} status list named '${listName}' exists for ${issuerDid}. Nothing was issued. Create it with POST /credential-status/create/unencrypted, or check statusListName, statusListType and statusPurpose`
		);
		this.name = 'StatusListNotFoundError';
	}
}

/** The status list exists but cannot take another credential: full, or not active. Nothing was issued: 409. */
export class StatusListNotIssuableError extends Error {
	readonly code: 'status_list_full' | 'status_list_not_active';
	constructor(listName: string, reason: 'full' | 'not_active', state?: string) {
		super(
			reason === 'full'
				? `Status list '${listName}' has no free positions. Nothing was issued. Create a new list and issue against it`
				: `Status list '${listName}' is not active (state: ${state}). Nothing was issued`
		);
		this.code = reason === 'full' ? 'status_list_full' : 'status_list_not_active';
		this.name = 'StatusListNotIssuableError';
	}
}

/** Studio gives out status list positions in order, so a caller can name only the next one. The caller's to fix: 400. */
export class StatusListIndexError extends Error {
	readonly code = 'status_list_index_not_available';
	constructor(requested: unknown, next: number) {
		super(
			`credentialStatus.statusListIndex ${requested} cannot be used: the next position in this list is ${next}. Nothing was issued. Leave statusListIndex out and Studio chooses it`
		);
		this.name = 'StatusListIndexError';
	}
}

/** Throws when a stored Bitstring list does not have the purpose being issued with. Unknown purposes are let through. */
export function assertIssuableList(
	listName: string,
	listPurpose: unknown,
	issuing: { statusListType?: string; statusPurpose?: string }
): void {
	if (issuing.statusListType !== StatusListType.Bitstring) return;
	const purposes = purposesOf(listPurpose);
	if (purposes.length === 0 || purposes.includes(issuing.statusPurpose ?? 'message')) return;
	throw new UnusableStatusListError(listName, purposes);
}
