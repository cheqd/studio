import { base58btc } from 'multiformats/bases/base58';
import type { EngineDidDocument } from './types.js';

interface Method {
	id?: unknown;
	controller?: unknown;
	publicKeyJwk?: { kty?: string; crv?: string };
	publicKeyMultibase?: unknown;
}

function isEd25519(method: Method): boolean {
	if (method.publicKeyJwk) return method.publicKeyJwk.kty === 'OKP' && method.publicKeyJwk.crv === 'Ed25519';
	if (typeof method.publicKeyMultibase !== 'string') return false;
	try {
		const bytes = base58btc.decode(method.publicKeyMultibase);
		return bytes.length === 34 && bytes[0] === 0xed && bytes[1] === 0x01;
	} catch {
		return false;
	}
}

/**
 * The first Ed25519 key a DID lists under `assertionMethod` and controls itself, as a full DID URL.
 *
 * Stricter than the agent service's `assertionKeys`, which falls back to other keys when there is no such list: a
 * KYA-OS verifier refuses a credential or status list signed by a key the issuer lists only for authentication.
 */
export function ed25519AssertionKeyId(document: EngineDidDocument): string | undefined {
	const did = document.id;
	const absolute = (id: unknown) => (typeof id === 'string' && id.startsWith('#') ? `${did}${id}` : id);
	const methods = (document.verificationMethod as Method[] | undefined) ?? [];
	const listed = Array.isArray(document.assertionMethod) ? (document.assertionMethod as (string | Method)[]) : [];
	for (const entry of listed) {
		const method = typeof entry === 'string' ? methods.find((m) => absolute(m.id) === absolute(entry)) : entry;
		if (method && method.controller === did && isEd25519(method)) return absolute(method.id) as string;
	}
	return undefined;
}
