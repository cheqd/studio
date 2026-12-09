import type { Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { sha256 } from '../../utils/index.js';
import type { UnsuccessfulResponseBody } from '../../types/shared.js';

/**
 * What a caller that authenticated with an API key may do to API keys: read and revoke the key it presented, nothing
 * else. A key that could list, create or extend keys would let whoever holds a leaked one keep access after it is
 * revoked. Managing keys needs the account's owner, signed in.
 */
export const API_KEY_NOT_ALLOWED_CODE = 'api_key_not_allowed';

/** `authMethod` and `apiKeyFingerprint` are set by the API key fetcher once the key has been verified. */
export const isApiKeyCaller = (response: Response): boolean => response.locals?.authMethod === 'api-key';

/** True when `apiKey` is the key this request was authenticated with. */
export const isPresentedKey = (response: Response, apiKey: string): boolean =>
	isApiKeyCaller(response) && response.locals.apiKeyFingerprint === sha256(apiKey);

/** True when `apiKeyId` identifies the key this request was authenticated with. */
export const isPresentedKeyId = (response: Response, apiKeyId: string): boolean =>
	isApiKeyCaller(response) && !!apiKeyId && response.locals.apiKeyFingerprint === apiKeyId;

export function refuseApiKeyCaller(response: Response): Response {
	return response.status(StatusCodes.FORBIDDEN).json({
		error: 'An API key can only read or revoke itself. Sign in to the cheqd Studio portal to manage API keys.',
		code: API_KEY_NOT_ALLOWED_CODE,
	} satisfies UnsuccessfulResponseBody);
}
