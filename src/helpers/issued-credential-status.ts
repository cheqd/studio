/** The statuses an issued-credential row can hold. */
export type IssuedCredentialStatus = 'issued' | 'revoked' | 'suspended';

/**
 * The row status for a Bitstring Status List entry read from its list. The entry's `message` names the state in the
 * list's own words ("valid", "revoked", "suspended" by default), so it is mapped, not stored: storing "valid" left
 * the credential out of `status=issued` (U-74). A message that names none of these falls back to `valid`.
 */
export function issuedStatusFromBitstring(result: { valid?: boolean; message?: string }): IssuedCredentialStatus {
	const message = typeof result.message === 'string' ? result.message.trim().toLowerCase() : '';
	if (message === 'revoked' || message === 'suspended') return message;
	if (message === 'valid' || message === 'issued') return 'issued';
	return result.valid === false ? 'revoked' : 'issued';
}

/** The stored statuses a `status` filter matches. Rows synced before U-74 was fixed may still read "valid". */
export function statusFilterValues(status: string): string[] {
	return status === 'issued' ? ['issued', 'valid'] : [status];
}
