import { IdentifierService } from '../../services/api/identifier.js';
import type { Request, Response } from 'express';
import { NOT_FOUND_MESSAGE, OwnershipError } from '../../services/identity/ownership-error.js';
import { fromString, toString } from 'uint8arrays';
import {
	CheqdNetwork,
	DIDDocument,
	MethodSpecificIdAlgo,
	VerificationMethods,
	createDidVerificationMethod,
} from '@cheqd/sdk';
import { StatusCodes } from 'http-status-codes';
import { IdentityServiceStrategySetup } from '../../services/identity/index.js';
import { decryptPrivateKey, generateDidDoc, getQueryParams } from '../../helpers/helpers.js';
import { bases } from 'multiformats/basics';
import { base64ToBytes } from 'did-jwt';
import type {
	CreateDidRequestBody,
	CreateDidResponseBody,
	DeactivateDidResponseBody,
	ListDidsResponseBody,
	QueryDidResponseBody,
	UnsuccessfulCreateDidResponseBody,
	UnsuccessfulDeactivateDidResponseBody,
	UnsuccessfulGetDidResponseBody,
	UnsuccessfulResolveDidResponseBody,
	UnsuccessfulUpdateDidResponseBody,
	UpdateDidResponseBody,
	UpdateDidRequestBody,
	ImportDidRequestBody,
	DeactivateDIDRequestParams,
	GetDIDRequestParams,
	ResolveDIDRequestParams,
	DeactivateDIDRequestBody,
	ExportDidResponse,
} from '../../types/did.js';
import { check, param } from '../validator/index.js';
import type { IIdentifier, IKey, RequireOnly } from '@veramo/core';
import { SupportedKeyTypes, extractPublicKeyHex } from '@veramo/utils';
import type { KeyImport } from '../../types/key.js';
import { eventTracker } from '../../services/track/tracker.js';
import { OperationCategoryNameEnum, OperationNameEnum } from '../../types/constants.js';
import type { IDIDTrack, ITrackOperation } from '../../types/track.js';
import { arePublicKeyHexsInWallet } from '../../services/helpers.js';
import { CheqdProviderErrorCodes } from '@cheqd/did-provider-cheqd';
import type { CheqdProviderError } from '@cheqd/did-provider-cheqd';
import { validate } from '../validator/decorator.js';
import { query } from 'express-validator';
import { DockIdentityService } from '../../services/identity/providers/index.js';
import { unfundedPayerFailure } from '../../helpers/ledger-errors.js';
import { sendResolverContent } from '../../helpers/resolver-content.js';
import { ledgerErrorCode, recordFailedLedgerWrite } from '../../helpers/ledger-write-failure.js';
import { engineErrorResponse } from '../../helpers/engine-errors.js';
import { StatusListsNotSignedError } from '../../services/identity/engine/errors.js';
import { respondWithEncryptedExport } from '../../helpers/key-export.js';
import {
	ALREADY_DEACTIVATED,
	RESOLUTION_WITH_METADATA,
	isOwnDidAlreadyDeactivated,
} from '../../helpers/did-deactivation.js';

export class DIDController {
	public static createDIDValidator = [
		check('didDocument').optional().isObject().withMessage('Should be JSON object').bail().isDIDDocument(),
		check('verificationMethodType')
			.optional()
			.isString()
			.isIn([VerificationMethods.Ed255192020, VerificationMethods.Ed255192018, VerificationMethods.JWK])
			.withMessage('Unsupported verificationMethod type')
			.bail(),
		check('key')
			.optional()
			.isString()
			.withMessage('key should be a string')
			.bail()
			.custom((key, { req }) => {
				if (key && !req.body.verificationMethodType) {
					throw new Error('If key is provided, verificationMethodType is required');
				}
				return true;
			})
			.bail(),
		check('identifierFormatType')
			.optional()
			.isString()
			.isIn([MethodSpecificIdAlgo.Base58, MethodSpecificIdAlgo.Uuid])
			.withMessage('Invalid identifierFormatType')
			.bail(),
		check('network')
			.optional()
			.isString()
			.isIn([CheqdNetwork.Mainnet, CheqdNetwork.Testnet])
			.withMessage('Invalid network')
			.bail(),
		check('service').optional().isCreateDIDDocumentService().bail(),
		check('options').optional().isObject().withMessage('options should be an object').bail(),
		check('options.verificationMethodType')
			.optional()
			.isString()
			.isIn([VerificationMethods.Ed255192020, VerificationMethods.Ed255192018, VerificationMethods.JWK])
			.withMessage('Unsupported verificationMethod type')
			.bail(),
		check('options.key')
			.optional()
			.isString()
			.withMessage('key should be a string')
			.bail()
			.custom((key, { req }) => {
				if (key && !req.body.options?.verificationMethodType) {
					throw new Error('If key is provided, options.verificationMethodType is required');
				}
				return true;
			})
			.bail(),
		check('providerId').optional().isString().bail(),
	];

	public static updateDIDValidator = [
		check('didDocument').optional().isDIDDocument().bail(),
		check('did').optional().isDID().bail(),
		check('service').optional().isService().bail(),
		check('verificationMethod')
			.optional()
			.isArray()
			.withMessage('VerificationMethod should be an array of objects for updating DID-VerificationMethod')
			.bail()
			.isVerificationMethod()
			.bail(),
		check('authentication')
			.optional()
			.isArray()
			.withMessage('Authentication should be an array of strings for updating DID-Authentication')
			.bail()
			.isDIDArray()
			.bail(),
		check('publicKeyHexs').optional().isArray().withMessage('publicKeyHexs should be an array of strings').bail(),
	];

	public static didPathValidator = [param('did').exists().isString().isDID().bail()];

	public static importDIDValidator = [
		check('did').isDID().bail(),
		check('controllerKeyId').optional().isString().withMessage('controllerKeyId should be a string').bail(),
		check('keys')
			.isArray()
			.withMessage('Keys should be an array of KeyImportRequest objects used in the DID-VerificationMethod')
			.custom((value) => {
				return value.every(
					(item: KeyImport) =>
						item.privateKeyHex &&
						typeof item.encrypted === 'boolean' &&
						(item.encrypted === true ? item.ivHex && item.salt : true) &&
						typeof item.type === 'string' &&
						(item.type === 'Ed25519' || item.type === 'Secp256k1' || item.type === 'Secp256r1')
				);
			})
			.withMessage(
				'KeyImportRequest object is invalid, privateKeyHex is required, Property ivHex, salt is required when encrypted is set to true, property type should be Ed25519, Secp256k1 or Secp256r1'
			)
			.bail(),
	];

	public static listDIDValidator = [
		query('network')
			.optional()
			.isString()
			.isIn([CheqdNetwork.Mainnet, CheqdNetwork.Testnet])
			.withMessage('Invalid network')
			.bail(),
		query('metadata').optional().isBoolean().withMessage('metadata should be a boolean value'),
	];

	/**
	 * @openapi
	 *
	 * /did/create:
	 *   post:
	 *     tags: [ Decentralized Identifiers (DIDs) ]
	 *     summary: Create a DID Document.
	 *     description: This endpoint creates a DID and associated DID Document. As input, it can take the DID Document parameters via a form, or the fully-assembled DID Document itself.
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/DidCreateRequestFormBased'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/DidCreateRequestJson'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/DidResult'
	 *       400:
	 *         description: A problem with the input fields has occurred. Additional state information plus metadata may be available in the response body.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/InvalidRequest'
	 *             example:
	 *               error: InvalidRequest
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       402:
	 *         description: The payer account has no CHEQ, or too little to pay the fee. The message says how to fund it.
	 *       413:
	 *         description: The JSON body is over the size limit.
	 *         content:
	 *           text/html:
	 *             schema:
	 *               $ref: '#/components/schemas/PayloadTooLarge'
	 *       429:
	 *         description: Rate limited; see `Retry-After`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/RateLimited'
	 *       500:
	 *         description: An internal error has occurred. Additional state information plus metadata may be available in the response body.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/InvalidRequest'
	 *             example:
	 *               error: Internal Error
	 *       501:
	 *         description: Not available on the identity engine of this account or artefact.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineNotImplemented'
	 *       503:
	 *         description: Nothing was done; retry after `Retry-After` when it is sent.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineUnavailable'
	 */
	@validate
	public async createDid(request: Request, response: Response) {
		// handle request params
		const { identifierFormatType, network, service, options, providerId } =
			request.body satisfies CreateDidRequestBody;
		let didDocument: DIDDocument;

		const key = options?.key || request.body.key;
		const verificationMethodType = options?.verificationMethodType || request.body.verificationMethodType;
		// Get strategy e.g. postgres or local
		const identityServiceStrategySetup = new IdentityServiceStrategySetup(response.locals.customer.customerId);
		try {
			let did: IIdentifier;
			switch (providerId) {
				case 'dock':
					did = await new DockIdentityService().createDid(network, { id: '' }, response.locals.customer);
					// eslint-disable-next-line no-case-declarations -- existing lexical declaration in case block; not wrapped to avoid code churn
					const { didDocument: didDoc } = await identityServiceStrategySetup.agent.resolveDid(did.did);
					if (didDoc && service) {
						const services = Array.isArray(service) ? service : [service];
						didDoc.service = didDoc.service || [];
						// handle overriding
						const filteredServices = services.filter((s) =>
							didDoc.service?.every((ds) => s.idFragment != ds.id)
						);
						for (const service of filteredServices) {
							didDoc.service.push({
								id: `${didDoc.id}#${service.idFragment}`,
								type: service.type,
								serviceEndpoint: service.serviceEndpoint,
								recipientKeys: service.recipientKeys,
								routingKeys: service.routingKeys,
								priority: service.priority,
								accept: service.accept,
							});
						}
						did = (await (
							await identityServiceStrategySetup.engine('did', { kind: 'did', id: didDoc.id })
						).updateDid(didDoc, response.locals.customer)) as unknown as IIdentifier;
					}
					break;
				case 'studio':
				case undefined:
					if (request.body.didDocument) {
						didDocument = request.body.didDocument;
						if (verificationMethodType) {
							const publicKeyHex =
								key ||
								(
									await (
										await identityServiceStrategySetup.engine('key', undefined, {
											keyType: SupportedKeyTypes.Ed25519,
											creates: true,
										})
									).createKey(SupportedKeyTypes.Ed25519, response.locals.customer)
								).publicKeyHex;

							const pkBase64 = toString(fromString(publicKeyHex, 'hex'), 'base64');
							didDocument.verificationMethod = createDidVerificationMethod(
								[verificationMethodType],
								[
									{
										methodSpecificId: bases['base58btc'].encode(base64ToBytes(pkBase64)),
										didUrl: didDocument.id,
										keyId: `${didDocument.id}#key-1`,
										publicKey: pkBase64,
									},
								]
							);
						} else {
							return response.status(StatusCodes.BAD_REQUEST).json({
								error: 'Provide options section to create a DID',
							} satisfies UnsuccessfulCreateDidResponseBody);
						}
					} else if (verificationMethodType) {
						const publicKeyHex =
							key ||
							(
								await (
									await identityServiceStrategySetup.engine('key', undefined, {
										keyType: SupportedKeyTypes.Ed25519,
										creates: true,
									})
								).createKey(SupportedKeyTypes.Ed25519, response.locals.customer)
							).publicKeyHex;

						didDocument = generateDidDoc({
							verificationMethod: verificationMethodType,
							verificationMethodId: 'key-1',
							methodSpecificIdAlgo: identifierFormatType || MethodSpecificIdAlgo.Uuid,
							network,
							publicKey: publicKeyHex,
						});

						// populate default assertionMethod to support JSON-LD
						didDocument.assertionMethod = didDocument.authentication;

						if (request.body['@context']) {
							didDocument['@context'] = Array.isArray(request.body['@context'])
								? request.body['@context']
								: [request.body['@context']];
						}

						if (service) {
							const services = Array.isArray(service) ? service : [service];
							didDocument.service = services.map((s) => ({
								id: `${didDocument.id}#${s.idFragment}`,
								type: s.type,
								serviceEndpoint: s.serviceEndpoint,
								recipientKeys: s.recipientKeys,
								routingKeys: s.routingKeys,
								priority: s.priority,
								accept: s.accept,
							}));
						}
					} else {
						return response.status(StatusCodes.BAD_REQUEST).json({
							error: 'Provide a DID Document or the VerificationMethodType to create a DID',
						} satisfies UnsuccessfulCreateDidResponseBody);
					}
					did = (await (
						await identityServiceStrategySetup.engine('did', undefined, { creates: true })
					).createDid(
						network || didDocument.id.split(':')[2],
						didDocument,
						response.locals.customer
					)) as unknown as IIdentifier;
					break;
				default:
					return response.status(StatusCodes.BAD_REQUEST).json({
						error: `Unsupported provider: ${providerId}`,
					} satisfies UnsuccessfulCreateDidResponseBody);
			}

			eventTracker.emit('track', {
				category: OperationCategoryNameEnum.DID,
				name: OperationNameEnum.DID_CREATE,
				data: {
					did: did.did,
				},
				customer: response.locals.customer,
				user: response.locals.user,
			} satisfies ITrackOperation<IDIDTrack>);

			return response.status(StatusCodes.OK).json(did satisfies CreateDidResponseBody);
		} catch (error) {
			const ledgerFailure = await recordFailedLedgerWrite(
				{
					category: OperationCategoryNameEnum.DID,
					name: OperationNameEnum.DID_CREATE,
					customer: response.locals.customer,
					network,
				},
				error
			);
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			const unfunded = unfundedPayerFailure(error);
			if (unfunded) {
				return response.status(unfunded.status).json({
					error: unfunded.error,
					code: unfunded.code,
				} satisfies UnsuccessfulCreateDidResponseBody);
			}

			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
				...ledgerErrorCode(ledgerFailure),
			} satisfies UnsuccessfulCreateDidResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /did/update:
	 *   post:
	 *     tags: [ Decentralized Identifiers (DIDs) ]
	 *     summary: Update a DID Document.
	 *     description: This endpoint updates a DID Document. As an input, it can take JUST the sections/parameters that need to be updated in the DID Document (in this scenario, it fetches the current DID Document and applies the updated section). Alternatively, it take the fully-assembled DID Document with updated sections as well as unchanged sections. A fully-assembled document replaces everything in the current one, so base it on the latest version. For a DID that was created before Studio moved to Credo, the current document comes from the DID resolver, which can be a few seconds behind the ledger. Wait for one update to show in `GET /did/search/{did}` before sending the next, or the next can undo it.
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/DidUpdateRequest'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/DidUpdateRequest'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/DidUpdateResponse'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       402:
	 *         description: The payer account has no CHEQ, or too little to pay the fee. The message says how to fund it.
	 *       404:
	 *         description: The DID, key, status list or credential named is not this account's, or does not exist (the same answer for both).
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/NotFoundError'
	 *       409:
	 *         description: "`did_changed`: the DID Document was changed by another request while this one was waiting, and nothing was written. Read the current DID Document and apply the change to it."
	 *       413:
	 *         description: The JSON body is over the size limit.
	 *         content:
	 *           text/html:
	 *             schema:
	 *               $ref: '#/components/schemas/PayloadTooLarge'
	 *       429:
	 *         description: Rate limited; see `Retry-After`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/RateLimited'
	 *       500:
	 *         $ref: '#/components/schemas/InternalError'
	 *       501:
	 *         description: Not available on the identity engine of this account or artefact.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineNotImplemented'
	 *       502:
	 *         description: "`status_lists_not_signed`: the DID Document was updated, but some of the DID's status lists are not yet signed with its current keys. Send the same request again to finish."
	 *       503:
	 *         description: Nothing was done; retry after `Retry-After` when it is sent.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineUnavailable'
	 */
	@validate
	public async updateDid(request: Request, response: Response) {
		// handle request params
		const { did, service, verificationMethod, authentication, publicKeyHexs } =
			request.body as UpdateDidRequestBody;
		const trackUpdate = (updated: string) =>
			eventTracker.emit('track', {
				category: OperationCategoryNameEnum.DID,
				name: OperationNameEnum.DID_UPDATE,
				data: {
					did: updated,
				},
				customer: response.locals.customer,
				user: response.locals.user,
			} satisfies ITrackOperation<IDIDTrack>);
		// Get strategy e.g. postgres or local
		const identityServiceStrategySetup = new IdentityServiceStrategySetup(response.locals.customer.customerId);

		// If list of publicKeyHexs is placed - check that publicKeyHexs are owned by the customer
		if (publicKeyHexs) {
			const areOwned = await arePublicKeyHexsInWallet(publicKeyHexs, response.locals.customer);
			if (!areOwned.status) {
				return response.status(StatusCodes.BAD_REQUEST).json({
					error: areOwned.error as string,
				} satisfies UnsuccessfulUpdateDidResponseBody);
			}
		}

		try {
			let result: IIdentifier;
			if (request.body.didDocument) {
				// Just pass the didDocument from the user as is
				const updatedDocument: DIDDocument = request.body.didDocument;
				result = (await (
					await identityServiceStrategySetup.engine('did', { kind: 'did', id: updatedDocument.id })
				).updateDid(updatedDocument, response.locals.customer, publicKeyHexs)) as unknown as IIdentifier;
			} else if (did && (service || verificationMethod || authentication)) {
				// Resolve DID, with its metadata, so a deactivated DID is seen
				const resolvedResult = await identityServiceStrategySetup.agent.resolveDid(
					did,
					RESOLUTION_WITH_METADATA
				);
				// Check output that DID is not deactivated or exist
				if (!resolvedResult?.didDocument || resolvedResult.didDocumentMetadata.deactivated) {
					return response.status(StatusCodes.BAD_REQUEST).send({
						error: `${did} is either Deactivated or Not found`,
					} satisfies UnsuccessfulUpdateDidResponseBody);
				}
				// The engine puts the updated sections in the document as it is when they are written, which can be later
				// than the copy read here
				const list = <T>(value: T | T[]) => (Array.isArray(value) ? value : [value]);
				const sections = {
					...(service ? { service: list(service) } : {}),
					...(verificationMethod ? { verificationMethod: list(verificationMethod) } : {}),
					...(authentication ? { authentication: list(authentication) } : {}),
				};
				result = (await (
					await identityServiceStrategySetup.engine('did', { kind: 'did', id: did })
				).changeDid(
					did,
					(current) => ({ ...current, ...sections }) as typeof current,
					response.locals.customer,
					publicKeyHexs
				)) as unknown as IIdentifier;
			} else {
				return response.status(StatusCodes.BAD_REQUEST).json({
					error: 'Provide a DID Document or atleast one field to update',
				} satisfies UnsuccessfulUpdateDidResponseBody);
			}

			// Track the operation
			trackUpdate(result.did);

			return response.status(StatusCodes.OK).json(result satisfies UpdateDidResponseBody);
		} catch (error) {
			if (error instanceof StatusListsNotSignedError) {
				// The DID was updated: a ledger write that succeeded, with more left to do
				trackUpdate(error.did);
				return response.status(error.status).json({ error: error.message, code: error.code });
			}
			const ledgerFailure = await recordFailedLedgerWrite(
				{
					category: OperationCategoryNameEnum.DID,
					name: OperationNameEnum.DID_UPDATE,
					customer: response.locals.customer,
					did,
				},
				error
			);
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			if (error instanceof OwnershipError) {
				return response.status(StatusCodes.NOT_FOUND).json({ error: NOT_FOUND_MESSAGE });
			}
			const errorCode = (error as CheqdProviderError).errorCode;
			// Handle specific cases when DID is deactivated or verificationMethod is empty
			if (
				errorCode &&
				(errorCode === CheqdProviderErrorCodes.DeactivatedController ||
					errorCode === CheqdProviderErrorCodes.EmptyVerificationMethod)
			) {
				return response.status(StatusCodes.BAD_REQUEST).json({
					error: `updateDID: error: ${(error as CheqdProviderError).message}`,
				} satisfies UnsuccessfulUpdateDidResponseBody);
			}

			const unfunded = unfundedPayerFailure(error);
			if (unfunded) {
				return response.status(unfunded.status).json({
					error: unfunded.error,
					code: unfunded.code,
				} satisfies UnsuccessfulUpdateDidResponseBody);
			}

			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
				...ledgerErrorCode(ledgerFailure),
			} satisfies UnsuccessfulUpdateDidResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /did/import:
	 *   post:
	 *     tags: [ Decentralized Identifiers (DIDs) ]
	 *     summary: Import a DID Document.
	 *     description: This endpoint imports a decentralized identifier associated with the user's account for custodian-mode clients.
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/DidImportRequest'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/DidImportRequest'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/DidResult'
	 *       400:
	 *         description: A problem with the input fields has occurred. Additional state information plus metadata may be available in the response body.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/InvalidRequest'
	 *             example:
	 *               error: InvalidRequest
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       413:
	 *         description: The JSON body is over the size limit.
	 *         content:
	 *           text/html:
	 *             schema:
	 *               $ref: '#/components/schemas/PayloadTooLarge'
	 *       429:
	 *         description: Rate limited; see `Retry-After`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/RateLimited'
	 *       500:
	 *         description: An internal error has occurred. Additional state information plus metadata may be available in the response body.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/InvalidRequest'
	 *             example:
	 *               error: Internal Error
	 *       501:
	 *         description: Not available on the identity engine of this account or artefact.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineNotImplemented'
	 *       503:
	 *         description: Nothing was done; retry after `Retry-After` when it is sent.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineUnavailable'
	 */
	@validate
	public async importDid(request: Request, response: Response) {
		try {
			// Get the params from body
			const { did, controllerKeyId, keys } = request.body as ImportDidRequestBody;
			// Resolve the didDocument from the ledger
			const { didDocument } = await new IdentityServiceStrategySetup().agent.resolveDid(did);
			// Check if the didDocument is valid
			if (!didDocument || !didDocument.verificationMethod || didDocument.verificationMethod.length === 0) {
				return response.status(StatusCodes.BAD_REQUEST).json({
					error: `Invalid request: Invalid did document for ${did}`,
				});
			}
			const publicKeyHexs: string[] = [
				...new Set(
					didDocument.verificationMethod
						.map((vm) => extractPublicKeyHex(vm).publicKeyHex)
						.filter((pk) => pk) || []
				),
			];

			const keysToImport: RequireOnly<IKey, 'privateKeyHex' | 'type'>[] = [];
			if (keys && keys.length === publicKeyHexs.length) {
				// import keys
				keysToImport.push(
					...(await Promise.all(
						keys.map(async (key: KeyImport) => {
							const { type, encrypted, ivHex, salt } = key;
							let { privateKeyHex } = key;
							if (encrypted) {
								if (ivHex && salt) {
									privateKeyHex = toString(
										await decryptPrivateKey(privateKeyHex, ivHex, salt),
										'hex'
									);
								} else {
									throw new Error(
										`Invalid request: Property ivHex, salt is required when encrypted is set to true`
									);
								}
							}

							return {
								type: type || 'Ed25519',
								privateKeyHex,
							};
						})
					))
				);
			} else if (keys) {
				return response.status(StatusCodes.BAD_REQUEST).json({
					error: `Invalid request: Provide all the required keys`,
				});
			}

			const identifier = await // A new artifact for Studio: no recorded engine yet, so it goes to Credo
			(
				await new IdentityServiceStrategySetup(response.locals.customer.customerId).engine('did', undefined, {
					creates: true,
				})
			).importDid(did, keysToImport, controllerKeyId, response.locals.customer);

			// Track the operation
			eventTracker.emit('track', {
				category: OperationCategoryNameEnum.DID,
				name: OperationNameEnum.DID_IMPORT,
				data: {
					did: identifier.did,
				},
				customer: response.locals.customer,
				user: response.locals.user,
			} satisfies ITrackOperation<IDIDTrack>);

			return response.status(StatusCodes.OK).json(identifier);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			if (error instanceof OwnershipError) {
				return response.status(StatusCodes.NOT_FOUND).json({ error: NOT_FOUND_MESSAGE });
			}
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			});
		}
	}

	/**
	 * @openapi
	 *
	 * /did/deactivate/{did}:
	 *   post:
	 *     tags: [ Decentralized Identifiers (DIDs) ]
	 *     summary: Deactivate a DID Document.
	 *     description: This endpoint deactivates a DID Document by taking the DID identifier as input. Must be called and signed by the DID owner.
	 *     parameters:
	 *       - in: path
	 *         name: did
	 *         description: DID identifier to deactivate.
	 *         schema:
	 *           type: string
	 *         required: true
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/DidDeactivateRequest'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/DidDeactivateRequest'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/DeactivatedDidResolution'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       402:
	 *         description: The payer account has no CHEQ, or too little to pay the fee. The message says how to fund it.
	 *       404:
	 *         description: The DID, key, status list or credential named is not this account's, or does not exist (the same answer for both).
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/NotFoundError'
	 *       409:
	 *         description: Nothing was changed; the DID is already deactivated (code `already_deactivated`).
	 *       413:
	 *         description: The JSON body is over the size limit.
	 *         content:
	 *           text/html:
	 *             schema:
	 *               $ref: '#/components/schemas/PayloadTooLarge'
	 *       429:
	 *         description: Rate limited; see `Retry-After`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/RateLimited'
	 *       500:
	 *         $ref: '#/components/schemas/InternalError'
	 *       501:
	 *         description: Not available on the identity engine of this account or artefact.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineNotImplemented'
	 *       503:
	 *         description: Nothing was done; retry after `Retry-After` when it is sent.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineUnavailable'
	 */
	@validate
	public async deactivateDid(request: Request, response: Response) {
		// Extract did from request params
		const { did } = request.params as DeactivateDIDRequestParams;
		const { publicKeyHexs } = request.body as DeactivateDIDRequestBody;

		// If list of publicKeyHexs is placed - check that publicKeyHexs are owned by the customer
		if (publicKeyHexs) {
			const areOwned = await arePublicKeyHexsInWallet(publicKeyHexs, response.locals.customer);
			if (!areOwned.status) {
				return response.status(StatusCodes.BAD_REQUEST).json({
					error: areOwned.error as string,
				} satisfies UnsuccessfulDeactivateDidResponseBody);
			}
		}

		// Get strategy e.g. postgres or local
		const identityServiceStrategySetup = new IdentityServiceStrategySetup(response.locals.customer.customerId);

		// Already deactivated: say so with 409 instead of writing nothing and answering 200 (U-72)
		if (
			await isOwnDidAlreadyDeactivated({
				isOwned: async () => Boolean(await IdentifierService.instance.get(did, response.locals.customer)),
				resolve: (options) => identityServiceStrategySetup.agent.resolveDid(did, options),
			})
		) {
			return response.status(StatusCodes.CONFLICT).json({
				error: ALREADY_DEACTIVATED.error(did),
				code: ALREADY_DEACTIVATED.code,
			} satisfies UnsuccessfulDeactivateDidResponseBody);
		}

		try {
			// Deactivate DID
			await (
				await identityServiceStrategySetup.engine('did', { kind: 'did', id: did })
			).deactivateDid(did, response.locals.customer, publicKeyHexs);
			// Send the deactivated DID as result
			const result = await identityServiceStrategySetup.agent.resolveDid(did);

			// Track the operation
			eventTracker.emit('track', {
				category: OperationCategoryNameEnum.DID,
				name: OperationNameEnum.DID_DEACTIVATE,
				data: {
					did,
				},
				customer: response.locals.customer,
				user: response.locals.user,
			} satisfies ITrackOperation<IDIDTrack>);

			return response.status(StatusCodes.OK).json(result satisfies DeactivateDidResponseBody);
		} catch (error) {
			const ledgerFailure = await recordFailedLedgerWrite(
				{
					category: OperationCategoryNameEnum.DID,
					name: OperationNameEnum.DID_DEACTIVATE,
					customer: response.locals.customer,
					did,
				},
				error
			);
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			if (error instanceof OwnershipError) {
				return response.status(StatusCodes.NOT_FOUND).json({ error: NOT_FOUND_MESSAGE });
			}
			const unfunded = unfundedPayerFailure(error);
			if (unfunded) {
				return response.status(unfunded.status).json({
					error: unfunded.error,
					code: unfunded.code,
				} satisfies UnsuccessfulDeactivateDidResponseBody);
			}

			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
				...ledgerErrorCode(ledgerFailure),
			} satisfies UnsuccessfulDeactivateDidResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /did/list:
	 *   get:
	 *     tags: [ Decentralized Identifiers (DIDs) ]
	 *     summary: Fetch DIDs associated with an account.
	 *     description: This endpoint returns the list of DIDs controlled by the account. The response also carries `agentDids`, the listed DIDs that were made for an agent (current or deleted), which must not be offered as a principal to act for; with `metadata=true` each item also has `kind` (`agent` or null) and `agentDeletedAt`.
	 *     parameters:
	 *       - in: query
	 *         name: network
	 *         description: Filter DID by the network published.
	 *         schema:
	 *           type: string
	 *           enum:
	 *             - mainnet
	 *             - testnet
	 *         required: false
	 *       - in: query
	 *         name: providerId
	 *         description: Filter DID by the provider.
	 *         schema:
	 *           type: string
	 *         required: false
	 *       - in: query
	 *         name: metadata
	 *         description: Include metadata in response.
	 *         schema:
	 *           type: boolean
	 *         required: false
	 *       - in: query
	 *         name: createdAt
	 *         description: Filter resource by created date
	 *         schema:
	 *           type: string
	 *           format: date
	 *         required: false
	 *       - in: query
	 *         name: page
	 *         description: Page number.
	 *         schema:
	 *           type: number
	 *         required: false
	 *       - in: query
	 *         name: limit
	 *         description: Number of items to be listed in a single page.
	 *         schema:
	 *           type: number
	 *         required: false
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/ListDidResult'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       429:
	 *         description: Rate limited; see `Retry-After`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/RateLimited'
	 *       500:
	 *         $ref: '#/components/schemas/InternalError'
	 *       501:
	 *         description: Not available on the identity engine of this account or artefact.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineNotImplemented'
	 *       503:
	 *         description: Nothing was done; retry after `Retry-After` when it is sent.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineUnavailable'
	 */
	public async getDids(request: Request, response: Response) {
		// Extract did from params
		const { did, network, page, limit, providerId, metadata } = request.query as GetDIDRequestParams;
		// Get strategy e.g. postgres or local
		const identityServiceStrategySetup = response.locals.customer
			? new IdentityServiceStrategySetup(response.locals.customer.customerId)
			: new IdentityServiceStrategySetup();

		try {
			let didDocument: ListDidsResponseBody | QueryDidResponseBody;
			switch (providerId) {
				case 'dock':
					didDocument = await new DockIdentityService().listDids(
						{ network, page, limit },
						response.locals.customer
					);
					break;
				case 'studio':
				default:
					didDocument = did
						? await identityServiceStrategySetup.agent.resolveDid(did)
						: await (
								await identityServiceStrategySetup.engine('did')
							).listDids({ network, page, limit, metadata }, response.locals.customer);
			}
			// Tell the client which listed DIDs were made for an agent (current or deleted), so it does not offer them
			// as a principal to act for. Additive: each item of a `metadata=true` list also carries `kind`.
			if (!did && providerId !== 'dock' && response.locals.customer && 'dids' in didDocument) {
				const listed = (didDocument.dids as (string | { did: string })[]).map((item) =>
					typeof item === 'string' ? item : item.did
				);
				const agentDids = await IdentifierService.instance.agentDidsAmong(
					response.locals.customer.customerId,
					listed
				);
				return response.status(StatusCodes.OK).json({ ...didDocument, agentDids });
			}
			return response
				.status(StatusCodes.OK)
				.json(didDocument satisfies ListDidsResponseBody | QueryDidResponseBody);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies UnsuccessfulGetDidResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /did/search/{did}:
	 *   get:
	 *     tags: [ Decentralized Identifiers (DIDs) ]
	 *     security: []
	 *     summary: Resolve a DID Document.
	 *     description: Resolve a DID Document by DID identifier. Also supports DID Resolution Queries as defined in the <a href="https://w3c-ccg.github.io/did-resolution/">W3C DID Resolution specification</a>. Public. Needs no API key, as it reads public ledger data; limited per IP address like every route.
	 *     parameters:
	 *       - in: path
	 *         name: did
	 *         description: DID identifier to resolve.
	 *         schema:
	 *           type: string
	 *         required: true
	 *         example: did:cheqd:mainnet:7bf81a20-633c-4cc7-bc4a-5a45801005e0
	 *       - in: query
	 *         name: metadata
	 *         description: Return only metadata of DID Document instead of actual DID Document.
	 *         schema:
	 *           type: boolean
	 *       - in: query
	 *         name: versionId
	 *         description: Unique UUID version identifier of DID Document. Allows for fetching a specific version of the DID Document. See <a href="https://docs.cheqd.io/identity/architecture/adr-list/adr-001-cheqd-did-method#did-document-metadata">cheqd DID Method Specification</a> for more details.
	 *         schema:
	 *           type: string
	 *           format: uuid
	 *         example: 3ccde6ba-6ba5-56f2-9f4f-8825561a9860
	 *       - in: query
	 *         name: versionTime
	 *         description: Returns the closest version of the DID Document *at* or *before* specified time. See <a href="https://docs.cheqd.io/identity/architecture/adr-list/adr-005-did-resolution-and-did-url-dereferencing">DID Resolution handling for `did:cheqd`</a> for more details.
	 *         schema:
	 *           type: string
	 *           format: date-time
	 *         example: 1970-01-01T00:00:00Z
	 *       - in: query
	 *         name: transformKeys
	 *         description: This directive transforms the Verification Method key format from the version in the DID Document to the specified format chosen below.
	 *         schema:
	 *           type: string
	 *           enum:
	 *             - Ed25519VerificationKey2018
	 *             - Ed25519VerificationKey2020
	 *             - JsonWebKey2020
	 *       - in: query
	 *         name: service
	 *         description: Query DID Document for a specific Service Endpoint by Service ID (e.g., `service-1` in `did:cheqd:mainnet:7bf81a20-633c-4cc7-bc4a-5a45801005e0#service-1`). This will typically redirect to the Service Endpoint based on <a href="https://w3c-ccg.github.io/did-resolution/#dereferencing">DID Resolution specification</a> algorithm.
	 *         schema:
	 *           type: string
	 *         example: service-1
	 *       - in: query
	 *         name: relativeRef
	 *         description: Relative reference is a query fragment appended to the Service Endpoint URL. **Must** be used along with the `service` query property above. See <a href="https://w3c-ccg.github.io/did-resolution/#dereferencing">DID Resolution specification</a> algorithm for more details.
	 *         schema:
	 *           type: string
	 *         example: /path/to/file
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/DidResolution'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       429:
	 *         description: Rate limited; see `Retry-After`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/RateLimited'
	 *       500:
	 *         $ref: '#/components/schemas/InternalError'
	 *       501:
	 *         description: Not available on the identity engine of this account or artefact.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineNotImplemented'
	 *       503:
	 *         description: Nothing was done; retry after `Retry-After` when it is sent.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineUnavailable'
	 */
	public async resolveDidUrl(request: Request, response: Response) {
		// Get strategy e.g. postgres or local
		const identityServiceStrategySetup = new IdentityServiceStrategySetup();
		// Extract did from params
		const { did } = request.params as ResolveDIDRequestParams;
		try {
			let res: globalThis.Response;
			if (did) {
				res = await identityServiceStrategySetup.agent.resolve(
					request.params.did + getQueryParams(request.query)
				);

				return await sendResolverContent(response, res);
			} else {
				return response.status(StatusCodes.BAD_REQUEST).json({
					error: 'The DIDUrl parameter is empty.',
				} satisfies UnsuccessfulResolveDidResponseBody);
			}
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies UnsuccessfulResolveDidResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /did/export/{did}:
	 *   post:
	 *     tags: [ Decentralized Identifiers (DIDs) ]
	 *     summary: Export a DID Document with its private keys, encrypted with a password.
	 *     description: >-
	 *       Exports a decentralized identifier associated with the user's account together with its custodied
	 *       private keys. The result is never returned in plaintext: it is encrypted on the server with a key derived
	 *       from the supplied `password` (scrypt, then AES-256-GCM) and returned as a versioned
	 *       `cheqd-studio-key-export` envelope (see `EncryptedKeyExport`). Requires a recent portal sign-in,
	 *       within the last `FRESH_SIGNIN_MAX_AGE_SECONDS` seconds (default 300); otherwise a `401` with code
	 *       `REAUTHENTICATION_REQUIRED` is returned. API keys and machine credentials cannot call this route: they
	 *       carry no sign-in time, so they always get that `401`.
	 *     parameters:
	 *       - in: path
	 *         name: did
	 *         description: DID identifier to resolve.
	 *         schema:
	 *           type: string
	 *         required: true
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             type: object
	 *             properties:
	 *               password:
	 *                 type: string
	 *                 minLength: 12
	 *                 description: Required. Encrypts the exported keys; needed to decrypt them. Not stored.
	 *               providerId:
	 *                 type: string
	 *                 required: false
	 *             required: [password]
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             properties:
	 *               password:
	 *                 type: string
	 *                 minLength: 12
	 *                 description: Required. Encrypts the exported keys; needed to decrypt them. Not stored.
	 *               providerId:
	 *                 type: string
	 *                 required: false
	 *             required: [password]
	 *     responses:
	 *       200:
	 *         description: The encrypted export.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EncryptedKeyExport'
	 *       400:
	 *         description: The password is missing (`PASSWORD_REQUIRED`) or too weak (`WEAK_PASSWORD`).
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/KeyExportPasswordError'
	 *       401:
	 *         description: Unauthorised, or `REAUTHENTICATION_REQUIRED` when the sign-in is older than the allowed window.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/ReauthenticationRequiredError'
	 *       404:
	 *         description: The DID, key, status list or credential named is not this account's, or does not exist (the same answer for both).
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/NotFoundError'
	 *       413:
	 *         description: The JSON body is over the size limit.
	 *         content:
	 *           text/html:
	 *             schema:
	 *               $ref: '#/components/schemas/PayloadTooLarge'
	 *       429:
	 *         description: Too many concurrent exports (`EXPORT_BUSY`). Retry after the `Retry-After` interval.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/InvalidRequest'
	 *       500:
	 *         description: An internal error has occurred. Additional state information plus metadata may be available in the response body.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/InvalidRequest'
	 *             example:
	 *               error: Internal Error
	 *       501:
	 *         description: Not available on the identity engine of this account or artefact.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineNotImplemented'
	 *       503:
	 *         description: Nothing was done; retry after `Retry-After` when it is sent.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/EngineUnavailable'
	 */
	@validate
	public async exportDid(request: Request, response: Response) {
		// Get the params from body
		const { did } = request.params as ResolveDIDRequestParams;
		const { providerId, password } = request.body;

		// The key material is encrypted with a key derived from `password` before it leaves the server.
		return respondWithEncryptedExport(request, response, async () => {
			let result: ExportDidResponse;
			switch (providerId) {
				case 'dock':
					result = await new DockIdentityService().exportDid(did, password, response.locals.customer);
					break;
				case 'studio':
				default:
					result = await (
						await new IdentityServiceStrategySetup(response.locals.customer.customerId).engine('did', {
							kind: 'did',
							id: did,
						})
					).exportDid(did, '', response.locals.customer);
			}
			// Track the operation
			eventTracker.emit('track', {
				category: OperationCategoryNameEnum.DID,
				name: OperationNameEnum.DID_EXPORT,
				data: {
					did: did,
				},
				customer: response.locals.customer,
				user: response.locals.user,
			} satisfies ITrackOperation<IDIDTrack>);
			return result;
		});
	}
}
