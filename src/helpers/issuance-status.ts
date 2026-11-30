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
