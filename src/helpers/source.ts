/**
 * The `source` field on accounts and faucet requests (cheqd/studio#868): where a sign-up or request came from,
 * for reporting only. Suggested values are `studio`, `sdk`, `agent-quickstart` and `agent`, but any short label
 * is accepted so that campaigns and partners can be told apart without a code change. It never carries free text:
 * lower-case letters, digits and hyphens, 1 to 32 characters, starting with a letter or digit. The same pattern
 * is enforced in the database by `CHK_customer_source` and `CHK_faucetRequest_source`.
 */
export const SOURCE_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const SOURCE_MAX_LENGTH = 32;

export function isValidSource(value: unknown): value is string {
	return typeof value === 'string' && SOURCE_PATTERN.test(value);
}

/** The source to store: the value when it is valid, otherwise `undefined` (stored as NULL). */
export function sourceOrUndefined(value: unknown): string | undefined {
	return isValidSource(value) ? value : undefined;
}

/**
 * How long after an account is created `POST /account/source` may still record where it came from. The portal reports
 * the landing link's source on the first page load after sign-up, which can run before the Logto webhook has created the
 * customer, so it retries; a day covers that with room to spare. After the window, or once a source is stored, the
 * account's source never changes: it is first-touch attribution of the sign-up, not of a later visit.
 */
export const SOURCE_RECORD_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The earliest creation time of an account whose source can still be recorded at `now`. */
export function sourceRecordableSince(now: Date): Date {
	return new Date(now.getTime() - SOURCE_RECORD_WINDOW_MS);
}
