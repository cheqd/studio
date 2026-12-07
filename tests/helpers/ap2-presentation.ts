import { sign as cryptoSign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { SDJwtInstance } from '@sd-jwt/core';
import { sha256Hasher, transactionDataHash } from '@cheqd/agent-identity-ap2';

export const AUDIENCE = 'did:web:merchant.example';

export interface PresentationOptions {
	nonce: string;
	/** The closed mandate the Key Binding JWT covers. `null` leaves `transaction_data` out. */
	bind: unknown;
	aud?: string;
	/** Epoch seconds. */
	iat?: number;
}

/** The agent presents an open mandate: the SD-JWT VC with a Key Binding JWT signed by the agent's P-256 key. */
export async function presentMandate(token: string, agentKey: KeyObject, options: PresentationOptions) {
	const presenter = new SDJwtInstance<Record<string, unknown>>({
		hasher: sha256Hasher,
		saltGenerator: () => 'salt',
		kbSigner: (data: string) =>
			cryptoSign('sha256', Buffer.from(data) as never, { key: agentKey, dsaEncoding: 'ieee-p1363' }).toString(
				'base64url'
			),
		kbSignAlg: 'ES256',
	});
	return presenter.present(token, undefined, {
		kb: {
			payload: {
				iat: options.iat ?? Math.floor(Date.now() / 1000),
				aud: options.aud ?? AUDIENCE,
				nonce: options.nonce,
				...(options.bind === null ? {} : { transaction_data: [transactionDataHash(options.bind)] }),
			} as never,
		},
	});
}
