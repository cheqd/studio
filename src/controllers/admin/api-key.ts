import type { Request, Response } from 'express';
import * as dotenv from 'dotenv';
import { StatusCodes } from 'http-status-codes';
import { check } from '../validator/index.js';
import { validate } from '../validator/decorator.js';
import { APIKeyService } from '../../services/admin/api-key.js';
import { InvalidAPIKeyError } from '../../services/admin/api-key-errors.js';
import type { APIKeyEntity } from '../../database/entities/api.key.entity.js';
import type { CustomerEntity } from '../../database/entities/customer.entity.js';
import { apiKeyExpiryProblem, isAPIKeyExpired } from '../../services/admin/api-key-expiry.js';
import type {
	APIKeyCreateRequestBody,
	APIKeyCreateResponseBody,
	APIKeyCreateUnsuccessfulResponseBody,
	APIKeyGetResponseBody,
	APIKeyGetUnsuccessfulResponseBody,
	APIKeyListResponseBody,
	APIKeyListUnsuccessfulResponseBody,
	APIKeyResponseBody,
	APIKeyRevokeRequestBody,
	APIKeyRevokeResponseBody,
	APIKeyRevokeUnsuccessfulResponseBody,
	APIKeyUpdateRequestBody,
	APIKeyUpdateResponseBody,
	APIKeyUpdateUnsuccessfulResponseBody,
	APIServiceOptions,
} from '../../types/admin.js';
import { EventTracker, eventTracker } from '../../services/track/tracker.js';
import { API_KEY_MAX_ACTIVE_PER_CUSTOMER, OperationNameEnum } from '../../types/constants.js';
import {
	isApiKeyCaller,
	isPresentedKey,
	isPresentedKeyId,
	refuseApiKeyCaller,
} from '../../middleware/auth/api-key-caller.js';
import { recordActivation } from '../../services/analytics/activation.js';

dotenv.config();

/** A request names a key by its identifier (`apiKeyId`) or, for older callers, by the key itself. */
type KeyReference = { apiKey?: string; apiKeyId?: string };

const keyReferenceGiven = check('apiKey').custom((value, { req }) => {
	if (!value && !req.body?.apiKeyId && !req.query?.apiKeyId) {
		throw new Error('API key is not specified');
	}
	return true;
});

/** True when an API key caller names the key it presented. The identifier wins when both are given. */
const namesPresentedKey = (response: Response, ref: KeyReference): boolean =>
	ref.apiKeyId ? isPresentedKeyId(response, ref.apiKeyId) : isPresentedKey(response, ref.apiKey ?? '');

/** The named key if it belongs to `customer` and is not revoked; otherwise null. */
async function findOwnedKey(ref: KeyReference, customer: CustomerEntity): Promise<APIKeyEntity | null> {
	if (ref.apiKeyId) return APIKeyService.instance.getOwnedById(ref.apiKeyId, customer);
	if (!ref.apiKey) return null;
	try {
		return await APIKeyService.instance.getOwned(ref.apiKey, customer);
	} catch (error) {
		// A revoked or mismatched key reads as not found, as an unknown one does
		if (error instanceof InvalidAPIKeyError) return null;
		throw error;
	}
}

/** A stored key as responses show it after creation: masked, with its identifier. Never the full key. */
async function maskedView(entity: APIKeyEntity): Promise<APIKeyResponseBody> {
	return {
		apiKey: await APIKeyService.instance.maskStoredAPIKey(entity.apiKey),
		apiKeyId: entity.fingerprint,
		name: entity.name,
		createdAt: entity.createdAt.toISOString(),
		expiresAt: entity.expiresAt.toISOString(),
		revoked: entity.revoked,
		expired: isAPIKeyExpired(entity.expiresAt),
	};
}

export class APIKeyController {
	static apiKeyCreateValidator = [
		check('expiresAt')
			.optional()
			.isISO8601()
			.toDate()
			.withMessage('Invalid date format')
			.custom((value) => {
				const problem = apiKeyExpiryProblem(value);
				if (problem) {
					throw new Error(problem);
				}
				return true;
			})
			.toDate()
			.bail(),
		check('name')
			.exists()
			.withMessage('Name is not specified')
			.bail()
			.isString()
			.withMessage('Invalid name')
			.bail(),
	];
	static apiKeyUpdateValidator = [
		check('apiKey').optional().isString().withMessage('Invalid API key').bail(),
		check('apiKeyId').optional().isString().withMessage('Invalid API key identifier').bail(),
		keyReferenceGiven,
		check('expiresAt')
			.optional()
			.isISO8601()
			.toDate()
			.withMessage('Invalid date format')
			.custom((value) => {
				const problem = apiKeyExpiryProblem(value);
				if (problem) {
					throw new Error(problem);
				}
				return true;
			})
			.toDate()
			.bail(),
		check('revoked').optional().isBoolean().withMessage('Invalid boolean value').bail(),
		check('name').optional().isString().withMessage('Invalid name').bail(),
	];
	static apiKeyRevokeValidator = [
		check('apiKey').optional().isString().withMessage('Invalid API key').bail(),
		check('apiKeyId').optional().isString().withMessage('Invalid API key identifier').bail(),
		keyReferenceGiven,
	];
	static apiKeyListValidator = [
		// No validation
	];
	static apiKeyGetValidator = [
		check('apiKey').optional().isString().withMessage('Invalid API key').bail(),
		check('apiKeyId').optional().isString().withMessage('Invalid API key identifier').bail(),
	];

	/**
	 * @openapi
	 *
	 * /admin/api-key/create:
	 *   post:
	 *     summary: Create a new API key
	 *     description: Create a new API key. Needs a signed-in user; an API key cannot create API keys. The response is the only one that carries the full key; store it now, as later responses show it masked.
	 *     tags: [API Key]
	 *     requestBody:
	 *       content:
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/APIKeyCreateRequestBody'
	 *     responses:
	 *       201:
	 *         description: A new API key has been created
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/APIKeyResponse'
	 *       400:
	 *         $ref: '#/components/schemas/APIKeyCreateUnsuccessfulResponseBody'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       403:
	 *         $ref: '#/components/responses/APIKeyNotAllowed'
	 *       409:
	 *         description: The account already holds the maximum number of active API keys (API_KEY_MAX_ACTIVE_PER_CUSTOMER, default 10). Revoke one first.
	 *       500:
	 *         $ref: '#/components/schemas/InternalError'
	 */
	@validate
	public async create(request: Request, response: Response) {
		if (isApiKeyCaller(response)) return refuseApiKeyCaller(response);
		const { name, expiresAt } = request.body satisfies APIKeyCreateRequestBody;
		const options = { decryptionNeeded: true } satisfies APIServiceOptions;

		try {
			// Cap how many live keys one customer can hold, so a retry loop or a misused token cannot pile them up
			const activeKeys = await APIKeyService.instance.countActive(response.locals.customer);
			if (activeKeys >= API_KEY_MAX_ACTIVE_PER_CUSTOMER) {
				return response.status(StatusCodes.CONFLICT).json({
					error: `API key limit reached: an account can hold at most ${API_KEY_MAX_ACTIVE_PER_CUSTOMER} active API keys. Revoke a key you no longer use, then try again.`,
				} satisfies APIKeyCreateUnsuccessfulResponseBody);
			}
			const apiKey = await APIKeyService.generateAPIKey(response.locals.user.logToId as string);
			const apiKeyEntity = await APIKeyService.instance.create(
				apiKey,
				name,
				response.locals.user,
				response.locals.customer,
				expiresAt,
				false,
				options
			);
			if (!apiKeyEntity) {
				return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
					message: 'Cannot create a new API key',
				});
			}
			// Activation milestone (U-35). Idempotent and never throws.
			await recordActivation(response.locals.customer?.customerId, 'first_api_key_created');
			await eventTracker.notify({
				message: EventTracker.compileBasicNotification(
					`API key for customer: ${response.locals.customer.customerId} has been created`,
					OperationNameEnum.API_KEY_CREATE
				),
				severity: 'info',
			});
			// The only response that carries the full key: it cannot be shown again
			return response.status(StatusCodes.CREATED).json({
				apiKey: apiKeyEntity.apiKey,
				apiKeyId: apiKeyEntity.fingerprint,
				name: apiKeyEntity.name,
				createdAt: apiKeyEntity.createdAt.toISOString(),
				expiresAt: apiKeyEntity.expiresAt.toISOString(),
				revoked: apiKeyEntity.revoked,
				expired: isAPIKeyExpired(apiKeyEntity.expiresAt),
			} satisfies APIKeyCreateResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies APIKeyCreateUnsuccessfulResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /admin/api-key/update:
	 *  post:
	 *   summary: Update an existing API key
	 *   description: Update an existing API key, named by `apiKeyId` or by the full key. Needs a signed-in user; an API key cannot update API keys, itself included. The response shows the key masked.
	 *   tags: [API Key]
	 *   requestBody:
	 *    content:
	 *     application/json:
	 *      schema:
	 *       $ref: '#/components/schemas/APIKeyUpdateRequestBody'
	 *   responses:
	 *    200:
	 *     description: The API key has been updated
	 *     content:
	 *      application/json:
	 *       schema:
	 *        $ref: '#/components/schemas/APIKeyUpdateResponseBody'
	 *    400:
	 *     $ref: '#/components/schemas/APIKeyUpdateUnsuccessfulResponseBody'
	 *    401:
	 *     $ref: '#/components/schemas/UnauthorizedError'
	 *    403:
	 *     $ref: '#/components/responses/APIKeyNotAllowed'
	 *    500:
	 *     $ref: '#/components/schemas/InternalError'
	 *
	 */
	@validate
	public async update(request: Request, response: Response) {
		if (isApiKeyCaller(response)) return refuseApiKeyCaller(response);
		const { apiKey, apiKeyId, name, expiresAt, revoked } = request.body satisfies APIKeyUpdateRequestBody;
		try {
			const existing = await findOwnedKey({ apiKey, apiKeyId }, response.locals.customer);
			if (!existing) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: 'Update failed: API key does not exist',
				} satisfies APIKeyUpdateUnsuccessfulResponseBody);
			}
			const apiKeyEntity = await APIKeyService.instance.updateEntity(existing, { name, expiresAt, revoked });
			if (!apiKeyEntity) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: 'Update failed: API key does not exist',
				} satisfies APIKeyUpdateUnsuccessfulResponseBody);
			}

			await eventTracker.notify({
				message: EventTracker.compileBasicNotification(
					`API key for customer: ${response.locals.customer.customerId} has been updated`,
					OperationNameEnum.API_KEY_UPDATE
				),
				severity: 'info',
			});
			return response
				.status(StatusCodes.OK)
				.json((await maskedView(apiKeyEntity)) satisfies APIKeyUpdateResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies APIKeyUpdateUnsuccessfulResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /admin/api-key/revoke:
	 *  delete:
	 *   summary: Revoke an existing API key
	 *   description: Revoke an existing API key, named by `apiKeyId` or by the full key. A caller that authenticates with an API key can revoke only that key. The response shows the key masked.
	 *   tags: [API Key]
	 *   requestBody:
	 *    content:
	 *     application/json:
	 *      schema:
	 *       $ref: '#/components/schemas/APIKeyRevokeRequestBody'
	 *   responses:
	 *    200:
	 *     description: The API key has been revoked
	 *     content:
	 *      application/json:
	 *       schema:
	 *        $ref: '#/components/schemas/APIKeyRevokeResponseBody'
	 *    400:
	 *     $ref: '#/components/schemas/APIKeyRevokeUnsuccessfulResponseBody'
	 *    401:
	 *     $ref: '#/components/schemas/UnauthorizedError'
	 *    403:
	 *     $ref: '#/components/responses/APIKeyNotAllowed'
	 *    500:
	 *     $ref: '#/components/schemas/InternalError'
	 *
	 */
	@validate
	public async revoke(request: Request, response: Response) {
		const { apiKey, apiKeyId } = request.body satisfies APIKeyRevokeRequestBody;
		if (isApiKeyCaller(response) && !namesPresentedKey(response, { apiKey, apiKeyId }))
			return refuseApiKeyCaller(response);
		try {
			const existing = await findOwnedKey({ apiKey, apiKeyId }, response.locals.customer);
			if (!existing) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: 'Cannot revoke API key',
				} satisfies APIKeyRevokeUnsuccessfulResponseBody);
			}
			const apiKeyEntity = await APIKeyService.instance.updateEntity(existing, { revoked: true });
			if (!apiKeyEntity) {
				return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
					error: 'Cannot revoke API key',
				} satisfies APIKeyRevokeUnsuccessfulResponseBody);
			}
			await eventTracker.notify({
				message: EventTracker.compileBasicNotification(
					`API key for customer: ${response.locals.customer.customerId} has been revoked`,
					OperationNameEnum.API_KEY_REVOKE
				),
				severity: 'info',
			});
			const { apiKey: masked, apiKeyId: id } = await maskedView(apiKeyEntity);
			return response.status(StatusCodes.OK).json({
				apiKey: masked,
				apiKeyId: id,
				revoked: apiKeyEntity.revoked,
			} satisfies APIKeyRevokeResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies APIKeyRevokeUnsuccessfulResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /admin/api-key/list:
	 *  get:
	 *   summary: List all API keys
	 *   description: List all API keys, each masked and with its `apiKeyId`. Needs a signed-in user; an API key cannot list API keys.
	 *   tags: [API Key]
	 *   responses:
	 *    200:
	 *     description: A list of API keys
	 *     content:
	 *      application/json:
	 *       schema:
	 *        $ref: '#/components/schemas/APIKeyListResponseBody'
	 *    400:
	 *      $ref: '#/components/schemas/InvalidRequest'
	 *    401:
	 *      $ref: '#/components/schemas/UnauthorizedError'
	 *    403:
	 *      $ref: '#/components/responses/APIKeyNotAllowed'
	 *    500:
	 *      $ref: '#/components/schemas/InternalError'
	 *    404:
	 *      $ref: '#/components/schemas/NotFoundError'
	 *
	 */
	@validate
	public async list(request: Request, response: Response) {
		if (isApiKeyCaller(response)) return refuseApiKeyCaller(response);
		try {
			// Masked keys only: the full key is shown once, at creation
			const apiKeyList = await APIKeyService.instance.find({
				customer: response.locals.customer,
			});
			const keys = await Promise.all(apiKeyList.map(maskedView));
			return response.status(StatusCodes.OK).json({
				apiKeys: keys,
			} satisfies APIKeyListResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies APIKeyListUnsuccessfulResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /admin/api-key/get:
	 *  get:
	 *   summary: Get an API key
	 *   description: Get an API key, masked, named by `apiKeyId` or by the full key. If neither is given, the latest not revoked API key is returned. A caller that authenticates with an API key can get only that key.
	 *   tags: [API Key]
	 *   parameters:
	 *    - name: apiKeyId
	 *      in: query
	 *      required: false
	 *      schema:
	 *       type: string
	 *    - name: apiKey
	 *      in: query
	 *      required: false
	 *      description: The full key. Still accepted for older clients; prefer `apiKeyId`.
	 *      schema:
	 *       type: string
	 *   responses:
	 *    200:
	 *     description: The API key
	 *     content:
	 *      application/json:
	 *       schema:
	 *        $ref: '#/components/schemas/APIKeyGetResponseBody'
	 *    400:
	 *      $ref: '#/components/schemas/InvalidRequest'
	 *    401:
	 *      $ref: '#/components/schemas/UnauthorizedError'
	 *    403:
	 *      $ref: '#/components/responses/APIKeyNotAllowed'
	 *    500:
	 *      $ref: '#/components/schemas/InternalError'
	 *    404:
	 *      $ref: '#/components/schemas/NotFoundError'
	 *
	 */
	@validate
	public async get(request: Request, response: Response) {
		const ref: KeyReference = {
			apiKey: (request.query.apiKey as string) || undefined,
			apiKeyId: (request.query.apiKeyId as string) || undefined,
		};
		const named = Boolean(ref.apiKey || ref.apiKeyId);
		if (named && isApiKeyCaller(response) && !namesPresentedKey(response, ref)) return refuseApiKeyCaller(response);

		try {
			if (named) {
				const apiKeyEntity = await findOwnedKey(ref, response.locals.customer);
				if (!apiKeyEntity) {
					return response.status(StatusCodes.NOT_FOUND).json({
						error: 'API key not found',
					});
				}
				return response
					.status(StatusCodes.OK)
					.json((await maskedView(apiKeyEntity)) satisfies APIKeyGetResponseBody);
			}
			// Otherwise the latest not revoked API key, or for an API key caller the key it presented
			const key = await APIKeyService.instance.findOne(
				{
					customer: response.locals.customer,
					revoked: false,
					...(isApiKeyCaller(response) ? { fingerprint: response.locals.apiKeyFingerprint as string } : {}),
				},
				undefined,
				undefined,
				{
					createdAt: 'DESC',
				}
			);
			if (!key) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: 'API key not found',
				});
			}
			return response.status(StatusCodes.OK).json((await maskedView(key)) satisfies APIKeyGetResponseBody);
		} catch (error) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies APIKeyGetUnsuccessfulResponseBody);
		}
	}
}
