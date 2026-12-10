import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import type { PublicJwk } from '../../src/services/agent/agent-keys.js';
import { signKeyProof, type KeyProofClaims } from '../../src/services/agent/agent-own-keys.js';

/** A key the agent makes and keeps itself. */
export interface AgentHeldKey {
	type: 'Ed25519' | 'P-256';
	privateKey: KeyObject;
	jwk: PublicJwk;
	/** Signs as the key's JWS algorithm does: Ed25519, or ES256 as `r || s`. */
	sign: (data: Uint8Array) => Promise<Uint8Array>;
	/** For `@kya-os/mcp`'s `generateRequestProof`: the base64 private and public key of an Ed25519 key. */
	identity: (did: string) => { did: string; kid: string; privateKey: string; publicKey: string };
}

export function makeAgentKey(type: 'Ed25519' | 'P-256'): AgentHeldKey {
	const pair =
		type === 'Ed25519' ? generateKeyPairSync('ed25519') : generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const jwk = pair.publicKey.export({ format: 'jwk' }) as PublicJwk;
	const signer = async (data: Uint8Array) =>
		new Uint8Array(
			type === 'Ed25519'
				? sign(null, data, pair.privateKey)
				: sign('sha256', data, { key: pair.privateKey, dsaEncoding: 'ieee-p1363' })
		);
	return {
		type,
		privateKey: pair.privateKey,
		jwk,
		sign: signer,
		identity: (did) => {
			const d = (pair.privateKey.export({ format: 'jwk' }) as { d: string }).d;
			const base64 = (value: string) => Buffer.from(value, 'base64url').toString('base64');
			return {
				did,
				kid: `${did}#${did.slice('did:key:'.length)}`,
				privateKey: base64(d),
				publicKey: base64(String(jwk.x)),
			};
		},
	};
}

interface OwnKeyService {
	ownKeyChallenge(
		customer: never,
		agentId: string,
		input: { type: string; purpose: string }
	): Promise<{ claims: KeyProofClaims }>;
	registerOwnKey(customer: never, agentId: string, input: { proof: string }): Promise<{ didKey?: string }>;
}

/** Has the agent make a key, prove it for a challenge, and register it, as its own tooling would. */
export async function giveAgentOwnKey(
	service: unknown,
	customer: unknown,
	agentId: string,
	type: 'Ed25519' | 'P-256' = 'Ed25519',
	purpose: 'register' | 'replace' = 'register'
) {
	const agents = service as OwnKeyService;
	const key = makeAgentKey(type);
	const { claims } = await agents.ownKeyChallenge(customer as never, agentId, { type, purpose });
	const proof = await signKeyProof(key.jwk, claims, key.sign);
	const registered = await agents.registerOwnKey(customer as never, agentId, { proof });
	return { ...key, didKey: registered.didKey as string };
}
