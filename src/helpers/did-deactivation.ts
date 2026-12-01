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

/**
 * Resolution options that make the cheqd resolver return the full resolution result. Without them it answers with the
 * bare DID document, and the Veramo resolver fills in empty metadata, so `deactivated` is never set: the check below
 * then never fired on either engine.
 */
export const RESOLUTION_WITH_METADATA = {
	accept: 'application/ld+json;profile=https://w3id.org/did-resolution',
} as const;

export interface DeactivationCheckDeps {
	/** True when the DID is in the caller's account. */
	isOwned: () => Promise<boolean>;
	/** The DID's current resolution, resolved with the options given (which ask for its metadata). */
	resolve: (
		options: typeof RESOLUTION_WITH_METADATA
	) => Promise<{ didDocumentMetadata?: { deactivated?: boolean } } | null | undefined>;
}

/**
 * True when the caller's own DID is already deactivated. Any failure of the lookups is read as "not known", so the
 * request goes on to the engine exactly as before.
 */
export async function isOwnDidAlreadyDeactivated(deps: DeactivationCheckDeps): Promise<boolean> {
	try {
		if (!(await deps.isOwned())) return false;
		const resolution = await deps.resolve(RESOLUTION_WITH_METADATA);
		return resolution?.didDocumentMetadata?.deactivated === true;
	} catch {
		return false;
	}
}
