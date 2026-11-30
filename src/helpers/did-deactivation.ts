/**
 * U-72: deactivating a DID that is already deactivated. Veramo answered 500 and Credo 200 (writing nothing), so a
 * client could not tell "done now" from "was already done". The deactivate route now answers 409 with a stable code
 * when the caller's own DID is already deactivated. A DID that is not the caller's is left to the usual ownership
 * check, so the answer for someone else's DID stays the same 404.
 */
export const ALREADY_DEACTIVATED = {
	code: 'already_deactivated',
	error: (did: string) => `Nothing was changed: ${did} is already deactivated.`,
} as const;

export interface DeactivationCheckDeps {
	/** True when the DID is in the caller's account. */
	isOwned: () => Promise<boolean>;
	/** The DID's current resolution metadata. */
	resolve: () => Promise<{ didDocumentMetadata?: { deactivated?: boolean } } | null | undefined>;
}

/**
 * True when the caller's own DID is already deactivated. Any failure of the lookups is read as "not known", so the
 * request goes on to the engine exactly as before.
 */
export async function isOwnDidAlreadyDeactivated(deps: DeactivationCheckDeps): Promise<boolean> {
	try {
		if (!(await deps.isOwned())) return false;
		const resolution = await deps.resolve();
		return resolution?.didDocumentMetadata?.deactivated === true;
	} catch {
		return false;
	}
}
