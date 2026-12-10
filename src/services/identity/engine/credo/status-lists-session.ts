import {
	DidRepository,
	JwsService,
	TypedArrayEncoder,
	getKmsKeyIdForVerifiacationMethod,
	getPublicJwkFromVerificationMethod,
} from '@credo-ts/core';
import type { EngineDidDocument } from '../types.js';
import type { WrittenDidVersion } from './did-record.js';
import type { StatusListSession } from './status-list-types.js';

/** Where the tenant's record of a DID keeps its `WrittenDidVersion`. */
export const WRITTEN_DID_VERSION = 'studio/writtenVersion';

/** The pieces of a Credo tenant agent the status-list session uses. */
interface TenantAgentLike {
	context: never;
	dependencyManager: { resolve<T>(token: unknown): T };
	// biome-ignore lint/suspicious/noExplicitAny: the Credo API objects are generic over the module set
	modules: any;
	/** A default Credo module: its API is a property of the agent, not an entry of `modules`. */
	// biome-ignore lint/suspicious/noExplicitAny: ditto
	tokenStatusList: any;
}

/** The JWT payload of a Bitstring list's JwtProof2020. Like the plugin's, it leaves out `encodedList` (#657). */
export function bitstringProofPayload({
	did,
	statusPurpose,
	ttl,
	issuanceDate,
	expirationDate,
}: {
	did: string;
	statusPurpose: string | string[];
	ttl?: number;
	issuanceDate: string;
	expirationDate?: string;
}) {
	const nbf = Math.floor(new Date(issuanceDate).getTime() / 1000);
	return {
		vc: {
			'@context': ['https://www.w3.org/2018/credentials/v1'],
			type: ['VerifiableCredential', 'BitstringStatusListCredential'],
			credentialSubject: {
				type: 'BitstringStatusList',
				statusPurpose,
				...(ttl !== undefined ? { ttl } : {}),
			},
		},
		nbf,
		...(expirationDate ? { exp: Math.floor(new Date(expirationDate).getTime() / 1000) } : {}),
		iss: did,
	};
}

/**
 * The token with `didUrl` as its `kid`, in the relative form Credo writes on create. Credo's update copies the header of
 * the old token and signs with the key it is given, so without this the new token would name the old key. The
 * signature no longer matches; Credo's update does not read it.
 */
function withKeyId(token: string, didUrl: string): string {
	const [header, ...rest] = token.split('.');
	const parsed = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
	const renamed = JSON.stringify({ ...parsed, kid: didUrl.slice(didUrl.indexOf('#')) });
	return [Buffer.from(renamed).toString('base64url'), ...rest].join('.');
}

/** Signing for status lists inside one customer's tenant. Ledger writes stay with the engine, under the payer lock. */
export function createStatusListSession(tenantAgent: TenantAgentLike): StatusListSession {
	const context = tenantAgent.context as never;
	const findRecord = (did: string) =>
		tenantAgent.dependencyManager.resolve<DidRepository>(DidRepository).findCreatedDid(context, did);
	return {
		async recordedDid(did) {
			const record = await findRecord(did);
			if (!record?.didDocument) return null;
			const written = record.metadata?.get(WRITTEN_DID_VERSION) as WrittenDidVersion | null | undefined;
			return {
				didDocument: record.didDocument.toJSON() as EngineDidDocument,
				keys: record.keys ?? [],
				...(written ? { written } : {}),
				savedAt: (record.updatedAt ?? record.createdAt)?.getTime(),
			};
		},

		async signBitstringProof({ did, signerDidUrl, statusPurpose, ttl, issuanceDate, expirationDate }) {
			const record = await findRecord(did);
			if (!record?.didDocument) throw new Error(`${did} is not a DID created or imported by this tenant`);
			const method = record.didDocument.dereferenceKey(signerDidUrl, ['assertionMethod', 'authentication']);
			const publicJwk = getPublicJwkFromVerificationMethod(method);
			const keyId = getKmsKeyIdForVerifiacationMethod(method, record.keys) ?? publicJwk.legacyKeyId;
			return tenantAgent.dependencyManager.resolve<JwsService>(JwsService).createJwsCompact(context, {
				keyId,
				payload: TypedArrayEncoder.fromUtf8String(
					JSON.stringify(bitstringProofPayload({ did, statusPurpose, ttl, issuanceDate, expirationDate }))
				),
				protectedHeaderOptions: { alg: publicJwk.signatureAlgorithm, typ: 'JWT', kid: signerDidUrl },
			});
		},

		async createTokenStatusList({ didUrl, alg, uri, bits, size, ttlSeconds }) {
			const result = await tenantAgent.tokenStatusList.createTokenStatusList({
				format: 'jwt',
				statusList: { statusListLength: size, bitsPerStatus: bits },
				statusListUri: uri,
				signer: { method: 'did', didUrl },
				alg,
				timeToLive: ttlSeconds,
			});
			return result.statusList as string;
		},

		async updateTokenStatusList({ didUrl, alg, token, updates }) {
			const result = await tenantAgent.tokenStatusList.updateTokenStatusList({
				format: 'jwt',
				token: withKeyId(token, didUrl),
				status: updates,
				signer: { method: 'did', didUrl },
				alg,
			});
			return result.statusList as string;
		},
	};
}
