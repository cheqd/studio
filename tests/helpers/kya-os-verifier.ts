import { DelegationCredentialVerifier } from '@kya-os/mcp';
import { createRevocationChecker, createStatusListProofVerifier } from '@kya-os/mcp/card';
import { createDidCheqdResolver } from '@kya-os/mcp/cheqd';
import { createKyaOsMiddleware, createKyaOsTransport, generateIdentity } from '@kya-os/mcp/middleware';
import type { KyaOsDelegationConfig } from '@kya-os/mcp/middleware';
import { NodeCryptoProvider } from '@kya-os/mcp/providers';

/**
 * A KYA-OS relying party, built only from what `@kya-os/mcp` exports: its did:cheqd resolver, its delegation verifier,
 * and its Bitstring status checker with the list's `eddsa-jcs-2022` proof required. `fetch` is the only thing the
 * caller supplies, so the unit tests (a fake resolver) and the live test (the public one) verify the same way.
 *
 * The library's own `CheqdStatusListResolver` is not used: it reads StatusList2021 lists only.
 */
export function kyaOsRelyingParty(fetchUrl: typeof fetch, resolverUrl: string) {
	const didResolver = createDidCheqdResolver({ fetch: fetchUrl } as never, { resolverUrl, cacheTtl: 0 });
	const check = createRevocationChecker({
		fetch: (url: string) => fetchUrl(url) as never,
		verifyStatusList: createStatusListProofVerifier({ didResolver }),
	});
	const statusListResolver = {
		// The checker also answers `revoked` for a list it could not read or trust. Only a set bit is a revocation;
		// anything else throws, which the verifier refuses as `status_unresolvable`.
		checkStatus: async (status: never, context: never) => {
			const answer = await check(status, context);
			if (!answer.revoked) return false;
			if (answer.code === 'delegation_revoked') return true;
			throw new Error(`status list not usable: ${answer.reason}`);
		},
	};
	return {
		didResolver,
		statusListResolver,
		verifier: new DelegationCredentialVerifier({ didResolver, statusListResolver: statusListResolver as never }),
	};
}

/**
 * An MCP tool behind the library's own delegation gate. Answers `allowed`, or the gate's error and reason. The gate
 * checks what the verifier does and also the trusted issuer, the scope and any delegation chain.
 */
export async function kyaOsTool(
	party: ReturnType<typeof kyaOsRelyingParty>,
	scopeId: string,
	options: Partial<KyaOsDelegationConfig> & { trustedRootIssuers: string[] }
) {
	const crypto = new NodeCryptoProvider();
	const identity = await generateIdentity(crypto);
	const middleware = createKyaOsMiddleware(
		{
			identity,
			session: {},
			delegation: {
				didResolver: party.didResolver,
				statusListResolver: party.statusListResolver as never,
				...options,
			} as KyaOsDelegationConfig,
		} as never,
		crypto
	);
	// The gate runs only while a KYA-OS transport is open; nothing is sent over this one
	const nothing = async () => undefined;
	await createKyaOsTransport({ start: nothing, send: nothing, close: nothing }, middleware).start();
	const tool = middleware.wrapWithDelegation(
		'tool',
		{ scopeId, consentUrl: 'https://consent.example' },
		async () => ({ content: [{ type: 'text', text: '"allowed"' }] })
	);
	// `args` are the call's own arguments, and `_kyaos_proof` when the agent sends one
	const call = async (
		delegation: unknown,
		args: object = {}
	): Promise<string | { error: string; reason: string }> => {
		const result = await tool({ ...args, _kyaos_delegation: delegation } as never);
		return JSON.parse((result.content[0] as { text: string }).text);
	};
	/** The server's DID: the audience of a request proof. */
	return Object.assign(call, { audience: identity.did });
}

/** The JWT with its payload changed and its signature kept. */
export function tamperJwt(jwt: string, change: (payload: never) => void): string {
	const [header, body, signature] = jwt.split('.') as [string, string, string];
	const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
	change(payload as never);
	return [header, Buffer.from(JSON.stringify(payload)).toString('base64url'), signature].join('.');
}

export const jwtPart = (jwt: string, part: 0 | 1) =>
	JSON.parse(Buffer.from(jwt.split('.')[part] as string, 'base64url').toString('utf8'));
