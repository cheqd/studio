import type { DocumentLoader } from './copies.js';

/**
 * Whether every claim of a credential, or of a presentation and its credentials, is part of what its signature covers,
 * as JSON-LD's safe mode checks. Proofs are signed separately, so they are left out here.
 */
export async function everyClaimIsCovered(document: object, documentLoader: DocumentLoader): Promise<boolean> {
	const { vcLibraries } = await import('@credo-ts/core');
	try {
		await vcLibraries.jsonld.canonize(withoutProofs(document), { documentLoader, safe: true, base: null });
		return true;
	} catch {
		return false;
	}
}

function withoutProofs(document: object): object {
	const { proof: _proof, verifiableCredential, ...claims } = document as Record<string, unknown>;
	if (verifiableCredential === undefined) return claims;
	const credentials = [verifiableCredential].flat().map((credential) => withoutProofs(credential as object));
	return { ...claims, verifiableCredential: credentials };
}
