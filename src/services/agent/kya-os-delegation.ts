import { fromString, toString } from 'uint8arrays';
import type { DidSigner } from './sd-jwt.js';

/** The KYA-OS delegation context. `@kya-os/mcp` exports the same value as `DELEGATION_CREDENTIAL_CONTEXT`. */
const DELEGATION_CONTEXT = 'https://schema.kya-os.org/v1/protocol/delegation/context/v1.0.0';

export interface DelegationInput {
	/** Identifies both the credential (`urn:uuid:<id>`) and the delegation inside it. */
	id: string;
	issuerDid: string;
	/** The key the agent holds itself, as an Ed25519 did:key: the subject KYA-OS binds to whoever presents it. */
	subjectDid: string;
	/** The agent registered in Studio, so a relying party can find its card. Not checked by KYA-OS. */
	agentDid: string;
	scopes: string[];
	issuedAt: Date;
	/** Always set: whoever holds a delegation may be able to use it, so it must not last for ever. */
	expiresAt: Date;
	status: { uri: string; index: number };
}

/** A single-bit entry. `statusSize` is left out: absent means 1, and KYA-OS readers refuse any other size. */
export function bitstringStatusEntry({ uri, index }: DelegationInput['status']) {
	return {
		id: `${uri}#${index}`,
		type: 'BitstringStatusListEntry',
		statusPurpose: 'revocation',
		statusListIndex: String(index),
		statusListCredential: uri,
	};
}

/**
 * A KYA-OS `DelegationCredential` (SPEC 6.2) as a compact VC-JWT, the form KYA-OS carries in its
 * `KYA-OS-Delegation-Credential` header.
 *
 * Signed here and not through `createCredential`: that moves `issuer`, `issuanceDate` and the subject's `id` out of
 * `vc` into the JWT claims, and signs with P-256 when the DID has such a key. KYA-OS reads the whole credential from
 * `vc` and accepts only EdDSA. `credentialSubject` may hold `id` and `delegation` and nothing else. There is no
 * `parentId`: Studio issues the root of a chain, never a re-delegation.
 */
export async function issueDelegationJwt(signer: DidSigner, input: DelegationInput): Promise<string> {
	if (signer.alg !== 'EdDSA') throw new Error('A KYA-OS delegation is signed with an Ed25519 key');
	const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
	const nbf = seconds(input.issuedAt);
	const exp = seconds(input.expiresAt);
	const iso = (epochSeconds: number) => new Date(epochSeconds * 1000).toISOString();
	const credentialId = `urn:uuid:${input.id}`;
	const vc = {
		'@context': ['https://www.w3.org/2018/credentials/v1', DELEGATION_CONTEXT],
		id: credentialId,
		type: ['VerifiableCredential', 'DelegationCredential'],
		issuer: input.issuerDid,
		issuanceDate: iso(nbf),
		expirationDate: iso(exp),
		credentialSubject: {
			id: input.subjectDid,
			delegation: {
				id: input.id,
				issuerDid: input.issuerDid,
				subjectDid: input.subjectDid,
				constraints: { scopes: input.scopes, notAfter: exp },
				status: 'active',
				metadata: { agentDid: input.agentDid },
			},
		},
		credentialStatus: bitstringStatusEntry(input.status),
	};
	const payload = {
		iss: input.issuerDid,
		sub: input.subjectDid,
		jti: credentialId,
		nbf,
		exp,
		vc,
	};
	const encode = (value: unknown) => toString(fromString(JSON.stringify(value)), 'base64url');
	const signingInput = `${encode({ alg: 'EdDSA', typ: 'JWT', kid: signer.kid })}.${encode(payload)}`;
	return `${signingInput}.${toString(await signer.sign(fromString(signingInput)), 'base64url')}`;
}
