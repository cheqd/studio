import {
	statusFailureBody,
	statusUpdateConflict,
	statusUpdateFailure,
} from '../../services/api/status-update-outcome.js';
import type { Request, Response } from 'express';
import { issuanceStatus, unsupportedIssuanceStatus } from '../../helpers/issuance-status.js';
import { NOT_FOUND_MESSAGE, OwnershipError } from '../../services/identity/ownership-error.js';
import { StatusCodes } from 'http-status-codes';
import { ledgerFailureResponse } from '../../helpers/ledger-errors.js';

import { check, query } from '../validator/index.js';

import { Credentials } from '../../services/api/credentials.js';
import { validateIssuedCredentialUpdate } from '../../helpers/issued-credential-update.js';
import { IdentityServiceStrategySetup } from '../../services/identity/index.js';
import { statusListArtifactFromCredential } from '../../services/identity/engine/artifact-refs.js';
import { CheqdW3CVerifiableCredential } from '../../services/w3c-credential.js';
import { isCredentialIssuerDidDeactivated } from '../../services/helpers.js';
import { credentialContentError } from '../../helpers/signed-content.js';
import type {
	IssueCredentialRequestBody,
	IssueCredentialResponseBody,
	UpdateCredentialRequestBody,
	UpdateCredentialRequestQuery,
	UpdateIssuedCredentialResponseBody,
	RevokeCredentialResponseBody,
	SuspendCredentialResponseBody,
	UnsuccesfulIssueCredentialResponseBody,
	UnsuccesfulRevokeCredentialResponseBody,
	UnsuccesfulSuspendCredentialResponseBody,
	UnsuccesfulUnsuspendCredentialResponseBody,
	UnsuccesfulVerifyCredentialResponseBody,
	UnsuspendCredentialResponseBody,
	VerifyCredentialRequestBody,
	VerifyCredentialRequestQuery,
	VerifyCredentialResponseBody,
	RetryIssuedCredentialRequestBody,
	CredentialRequest,
} from '../../types/credential.js';
import { VeridaDIDValidator } from '../validator/did.js';
import { Cheqd } from '@cheqd/did-provider-cheqd';
import { OperationCategoryNameEnum, OperationNameEnum } from '../../types/constants.js';
import { eventTracker } from '../../services/track/tracker.js';
import type { ICredentialStatusTrack, ICredentialTrack, ITrackOperation } from '../../types/track.js';
import { validate } from '../validator/decorator.js';
import { StatusListType } from '../../types/credential-status.js';
import { engineErrorResponse } from '../../helpers/engine-errors.js';

export const CREDENTIAL_STATUS_NOT_CHECKED_WARNING =
	'Credential status was not checked: the credential has a credentialStatus but verifyStatus was not set to true, so a revoked or suspended credential can still return verified: true. Set verifyStatus=true to check it.';

export class CredentialController {
	public static issueValidator = [
		check(['subjectDid', 'issuerDid']).exists().withMessage('DID is required').bail().isDID().bail(),
		check('subjectDid')
			.custom((value, { req }) =>
				new VeridaDIDValidator().validate(value).valid ? !!req.body.credentialSchema : true
			)
			.withMessage('credentialSchema is required for a verida DID subject'),
		check('attributes')
			.exists()
			.withMessage('attributes are required')
			.bail()
			.isObject()
			.withMessage('attributes should be an object')
			.bail(),
		check('expirationDate').optional().isISO8601().withMessage('Expect to see ISO8601 date format').bail(),
		check('format').optional().isString().withMessage('Invalid credential format').bail(),
	];
	public static verifyValidator = [
		check('credential')
			.exists()
			.withMessage('W3c verifiable credential was not provided')
			.isW3CCheqdCredential()
			.bail(),
		query('verifyStatus')
			.optional()
			.isBoolean()
			.withMessage('verifyStatus should be a boolean value')
			.toBoolean()
			.bail(),
		query('fetchRemoteContexts')
			.optional()
			.isBoolean()
			.withMessage('fetchRemoteContexts should be a boolean value')
			.toBoolean()
			.bail(),
		query('allowDeactivatedDid')
			.optional()
			.isBoolean()
			.withMessage('allowDeactivatedDid should be a boolean value')
			.toBoolean()
			.bail(),
		query('policies').optional().isObject().withMessage('Verification policies should be an object').bail(),
	];
	public static updateValidator = [
		check('credential')
			.exists()
			.withMessage('W3c verifiable credential was not provided')
			.bail()
			.isW3CCheqdCredential()
			.bail(),
		query('publish').optional().isBoolean().withMessage('publish should be a boolean value').toBoolean().bail(),
		query('listType')
			.exists()
			.withMessage('listType: required')
			.bail()
			.isString()
			.withMessage('listType: should be a string')
			.bail()
			.isIn([StatusListType.Bitstring, StatusListType.StatusList2021])
			.withMessage(
				`listType: invalid listType, should be one of [${Object.values(StatusListType)
					.map((v) => `'${v}'`)
					.join(', ')}]`
			),
	];

	/**
	 * @openapi
	 *
	 * /credential/issue:
	 *   post:
	 *     tags: [ Verifiable Credentials ]
	 *     summary: Issue a Verifiable Credential
	 *     description: "This endpoint issues a Verifiable Credential. As input it takes the list of issuerDid, subjectDid, attributes, and other parameters of the credential to be issued. A `jsonld` credential can only be signed when every attribute is defined by one of its `@context` entries (for example `https://schema.org` for `name`); otherwise the answer is 400 with the code `undefined_terms`, naming the attributes, and nothing is issued. A failed issue does not use up a status list entry."
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialRequest'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialRequest'
	 *     responses:
	 *       200:
	 *         description: The request was successful. The body is the credential. The id of Studio's record of it (the id GET /credentials/issued/{id} and the issued list use) is in the X-Issued-Credential-Id response header.
	 *         headers:
	 *           X-Issued-Credential-Id:
	 *             description: The issuedCredentialId of the tracking record.
	 *             schema:
	 *               type: string
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Credential'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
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
	public async issue(request: Request, response: Response) {
		// Get request body
		const requestBody = request.body as IssueCredentialRequestBody;

		// Handles string input instead of an array
		if (typeof requestBody.type === 'string') {
			requestBody.type = [requestBody.type];
		}
		if (typeof requestBody['@context'] === 'string') {
			requestBody['@context'] = [requestBody['@context']];
		}

		// A Bitstring list named for revocation or suspension is issued against with its messages (U-93)
		if (requestBody.credentialStatus) requestBody.credentialStatus = issuanceStatus(requestBody.credentialStatus);
		// An unsupported status list type and purpose pair is a caller error, found before anything is stored
		const unsupportedStatus = unsupportedIssuanceStatus(requestBody.credentialStatus);
		if (unsupportedStatus) {
			return response.status(StatusCodes.BAD_REQUEST).json({ error: unsupportedStatus, code: 'invalid_request' });
		}

		// Get strategy e.g. postgres or local
		const identityServiceStrategySetup = new IdentityServiceStrategySetup(response.locals.customer.customerId);

		try {
			// resolve issuer DID-Document
			const body = await identityServiceStrategySetup.agent.resolveDid(requestBody.issuerDid, {
				resourceMetadata: false,
				accept: 'application/ld+json;profile=https://w3id.org/did-resolution',
			});

			if (!body?.didDocument) {
				return response.status(StatusCodes.BAD_REQUEST).send({
					error: `DID ${requestBody.issuerDid} is not resolved because of error from resolver: ${body.didResolutionMetadata.error}.`,
				} satisfies UnsuccesfulIssueCredentialResponseBody);
			}
			if (body.didDocumentMetadata.deactivated) {
				return response.status(StatusCodes.BAD_REQUEST).send({
					error: `${requestBody.issuerDid} is deactivated`,
				} satisfies UnsuccesfulIssueCredentialResponseBody);
			}
			// issue credential
			const { credential, issuedCredentialId } = await Credentials.instance.issueWithRecord(
				requestBody,
				response.locals.customer
			);
			// The body is the credential itself, which has no Studio id. The record id goes in a header.
			response.setHeader('X-Issued-Credential-Id', issuedCredentialId);

			// Track operation
			const trackInfo: ITrackOperation<ICredentialTrack> = {
				category: OperationCategoryNameEnum.CREDENTIAL,
				name: OperationNameEnum.CREDENTIAL_ISSUE,
				customer: response.locals.customer,
				user: response.locals.user,
				data: {
					did: requestBody.issuerDid,
				},
			};

			eventTracker.emit('track', trackInfo);

			return response.status(StatusCodes.OK).json(credential satisfies IssueCredentialResponseBody);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			if (error instanceof OwnershipError) {
				return response.status(StatusCodes.NOT_FOUND).json({ error: NOT_FOUND_MESSAGE });
			}
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies UnsuccesfulIssueCredentialResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /credential/verify:
	 *   post:
	 *     tags: [ Verifiable Credentials ]
	 *     summary: Verify a Verifiable Credential.
	 *     description: This endpoint verifies a Verifiable Credential passed to it. As input, it can take the VC-JWT as a string or the entire credential itself. Revocation and suspension are only checked when `verifyStatus=true`. Without it, a revoked or suspended credential can still return `verified true`; the response then includes a `warnings` entry saying the status was not checked. With `verifyStatus=true` the answer for a revoked or suspended credential depends on where its issuer DID was created. Issuer created on the Credo engine (identifiers created after the switch to Credo) returns 400 with `verified false`, and `revoked` or `suspended` set to `true`. Issuer created earlier, or not created in Studio, returns 200 with `verified true` and `revoked` (or `suspended`) set to `true` for a StatusList2021 credential, or `valid` set to `false` with the entry's `message` (for example `revoked`) for a Bitstring credential. Always read `revoked`, `suspended` or `valid`, not only `verified`.
	 *     operationId: verify
	 *     parameters:
	 *       - in: query
	 *         name: verifyStatus
	 *         description: If set to `true` the verification will also check the status of the credential (revocation or suspension). Requires the VC to have a `credentialStatus` property. Defaults to `false`, in which case a revoked or suspended credential can still return `verified true`. Set it to `true` whenever the credential has a `credentialStatus`.
	 *         schema:
	 *           type: boolean
	 *           default: false
	 *       - in: query
	 *         name: fetchRemoteContexts
	 *         description: When dealing with JSON-LD you also MUST provide the proper contexts. Set this to `true` ONLY if you want the `@context` URLs to be fetched in case they are a custom context.
	 *         schema:
	 *           type: boolean
	 *           default: false
	 *       - in: query
	 *         name: allowDeactivatedDid
	 *         description: If set to `true` allow to verify credential which based on deactivated DID.
	 *         schema:
	 *           type: boolean
	 *           default: false
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialVerifyRequest'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialVerifyRequest'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/VerifyCredentialResult'
	 *       400:
	 *         description: The request is invalid, or the credential did not verify. With `verifyStatus=true` this includes a revoked or suspended credential and a status list that cannot be read. On the Credo engine, when the status was read, the body also has `revoked` and `suspended`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 verified:
	 *                   type: boolean
	 *                   example: false
	 *                 error:
	 *                   type: string
	 *                   example: 'verify: {"message":"The credential has been revoked","errorCode":"revoked"}'
	 *                 revoked:
	 *                   type: boolean
	 *                   example: true
	 *                 suspended:
	 *                   type: boolean
	 *                   example: false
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
	public async verify(request: Request, response: Response) {
		// Get params from request
		const { credential, policies } = request.body as VerifyCredentialRequestBody;
		const { verifyStatus, allowDeactivatedDid, fetchRemoteContexts } =
			request.query as VerifyCredentialRequestQuery;

		const mismatch = credentialContentError(credential);
		if (mismatch) {
			return response.status(StatusCodes.BAD_REQUEST).json({
				verified: false,
				error: `verify: ${JSON.stringify(mismatch)}`,
			} satisfies UnsuccesfulVerifyCredentialResponseBody);
		}

		// Create credential object
		const cheqdCredential = new CheqdW3CVerifiableCredential(credential);

		try {
			if (!allowDeactivatedDid && (await isCredentialIssuerDidDeactivated(cheqdCredential))) {
				return response.status(StatusCodes.BAD_REQUEST).json({
					error: `Credential issuer DID is deactivated`,
				} satisfies UnsuccesfulVerifyCredentialResponseBody);
			}
			const verifyResult = await Credentials.instance.verify_credential(
				credential,
				{
					verifyStatus,
					policies,
					fetchRemoteContexts,
				},
				response.locals.customer
			);

			if (verifyResult.error) {
				// A status outcome (revoked or suspended) is reported in these fields as well as in the error
				const { revoked, suspended } = verifyResult as { revoked?: boolean; suspended?: boolean };
				return response.status(StatusCodes.BAD_REQUEST).json({
					verified: verifyResult.verified,
					error: `verify: ${JSON.stringify(verifyResult.error)}`,
					...(typeof revoked === 'boolean' ? { revoked } : {}),
					...(typeof suspended === 'boolean' ? { suspended } : {}),
				} satisfies UnsuccesfulVerifyCredentialResponseBody);
			}

			const did = typeof cheqdCredential.issuer === 'string' ? cheqdCredential.issuer : cheqdCredential.issuer.id;
			// Track operation
			const trackInfo: ITrackOperation<ICredentialTrack> = {
				category: OperationCategoryNameEnum.CREDENTIAL,
				name: OperationNameEnum.CREDENTIAL_VERIFY,
				customer: response.locals.customer,
				user: response.locals.user,
				data: {
					did,
					resource: verifyResult.resourceMetadata,
				},
			};

			eventTracker.emit('track', trackInfo);

			// Status is only checked on request, so flag credentials whose revocation or suspension was not checked
			if (cheqdCredential.credentialStatus && !verifyStatus) {
				return response.status(StatusCodes.OK).json({
					...verifyResult,
					warnings: [CREDENTIAL_STATUS_NOT_CHECKED_WARNING],
				} satisfies VerifyCredentialResponseBody);
			}

			return response.status(StatusCodes.OK).json(verifyResult satisfies VerifyCredentialResponseBody);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies UnsuccesfulVerifyCredentialResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /credential/revoke:
	 *   post:
	 *     tags: [ Verifiable Credentials ]
	 *     summary: Revoke a Verifiable Credential.
	 *     description: This endpoint revokes a given Verifiable Credential. As input, it can take the VC-JWT as a string or the entire credential itself. The StatusList2021 or BitstringStatusList resource should already be setup in the VC and `credentialStatus` property present in the VC.
	 *     operationId: revoke
	 *     parameters:
	 *       - in: query
	 *         name: listType
	 *         description: The type of Status List.
	 *         required: true
	 *         schema:
	 *           type: string
	 *           enum:
	 *             - StatusList2021
	 *             - BitstringStatusList
	 *       - in: query
	 *         name: publish
	 *         description: Set whether the StatusList2021 or BitstringStatusList resource should be published to the ledger or not. If set to `false`, the StatusList2021 or BitstringStatusList publisher should manually publish the resource.
	 *         required: true
	 *         schema:
	 *           type: boolean
	 *           default: true
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialRevokeRequest'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialRevokeRequest'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/RevocationResult'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       404:
	 *         description: The DID, key, status list or credential named is not this account's, or does not exist (the same answer for both).
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/NotFoundError'
	 *       409:
	 *         description: The change would do nothing; see `code`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/StatusUpdateConflict'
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
	public async revoke(request: Request, response: Response) {
		// Get publish flag
		const { publish, listType } = request.query as UpdateCredentialRequestQuery;
		// Get symmetric key
		const { credential, symmetricKey } = request.body as UpdateCredentialRequestBody;
		// The issuer and the status entry are read from the credential below
		const mismatch = credentialContentError(credential);
		if (mismatch) return response.status(StatusCodes.BAD_REQUEST).json({ error: mismatch.message });
		// Get strategy e.g. postgres or local
		const identityServiceStrategySetup = new IdentityServiceStrategySetup(response.locals.customer.customerId);

		try {
			const engine = await identityServiceStrategySetup.routed(
				'status-list',
				await statusListArtifactFromCredential(credential, response.locals.customer.customerId)
			);
			// A change that would do nothing is refused with 409 before anything is written
			const noOp = await statusUpdateConflict(
				'revoke',
				credential,
				listType || StatusListType.Bitstring,
				engine,
				response.locals.customer,
				symmetricKey as string
			);
			if (noOp) return response.status(noOp.statusCode).json(statusFailureBody(noOp));
			const result = await engine.revokeCredentials(
				credential,
				listType || StatusListType.Bitstring,
				publish as boolean,
				response.locals.customer,
				symmetricKey as string
			);

			const failure = statusUpdateFailure('revoke', result as Record<string, unknown>);
			if (failure) return response.status(failure.statusCode).json(statusFailureBody(failure));
			await Credentials.instance.recordStatusChange(credential, 'revoke', response.locals.customer);

			// Track operation if revocation was successful and publish is true
			// Otherwise the StatusList2021 or BitstringStatusList publisher should manually publish the resource
			// and it will be tracked there
			if (!result.error && result.resourceMetadata && publish) {
				// decode credential for getting issuer did
				const credential =
					typeof request.body.credential === 'string'
						? await Cheqd.decodeCredentialJWT(request.body.credential)
						: request.body.credential;
				// get issuer did
				const issuerDid =
					typeof credential.issuer === 'string'
						? credential.issuer
						: (credential.issuer as { id: string }).id;
				const trackInfo: ITrackOperation<ICredentialTrack> = {
					category: OperationCategoryNameEnum.CREDENTIAL,
					name: OperationNameEnum.CREDENTIAL_REVOKE,
					customer: response.locals.customer,
					user: response.locals.user,
					data: {
						did: issuerDid,
						encrypted: result.statusList?.metadata?.encrypted,
						resource: result.resourceMetadata,
						symmetricKey: '',
					},
				};

				// Track operation
				eventTracker.emit('track', trackInfo);
			}
			// Return Ok response
			return response.status(StatusCodes.OK).json(result satisfies RevokeCredentialResponseBody);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			if (error instanceof OwnershipError) {
				return response.status(StatusCodes.NOT_FOUND).json({ error: NOT_FOUND_MESSAGE });
			}
			const ledgerAnswer = ledgerFailureResponse(response, error);
			if (ledgerAnswer) return ledgerAnswer;
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies UnsuccesfulRevokeCredentialResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /credential/suspend:
	 *   post:
	 *     tags: [ Verifiable Credentials ]
	 *     summary: Suspend a Verifiable Credential.
	 *     description: This endpoint suspends a given Verifiable Credential.  As input, it can take the VC-JWT as a string or the entire credential itself.
	 *     operationId: suspend
	 *     parameters:
	 *       - in: query
	 *         name: listType
	 *         description: The type of Status List.
	 *         required: true
	 *         schema:
	 *           type: string
	 *           enum:
	 *             - StatusList2021
	 *             - BitstringStatusList
	 *       - in: query
	 *         name: publish
	 *         description: Set whether the StatusList2021 or BitstringStatusList resource should be published to the ledger or not. If set to `false`, the StatusList2021 or BitstringStatusList publisher should manually publish the resource.
	 *         schema:
	 *           type: boolean
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialRevokeRequest'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialRevokeRequest'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/SuspensionResult'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       404:
	 *         description: The DID, key, status list or credential named is not this account's, or does not exist (the same answer for both).
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/NotFoundError'
	 *       409:
	 *         description: The change would do nothing; see `code`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/StatusUpdateConflict'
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
	public async suspend(request: Request, response: Response) {
		// Get publish flag
		const { publish, listType } = request.query as UpdateCredentialRequestQuery;
		// Get symmetric key
		const { credential, symmetricKey } = request.body as UpdateCredentialRequestBody;
		// The issuer and the status entry are read from the credential below
		const mismatch = credentialContentError(credential);
		if (mismatch) return response.status(StatusCodes.BAD_REQUEST).json({ error: mismatch.message });

		// Get strategy e.g. postgres or local
		const identityServiceStrategySetup = new IdentityServiceStrategySetup(response.locals.customer.customerId);

		try {
			const engine = await identityServiceStrategySetup.routed(
				'status-list',
				await statusListArtifactFromCredential(credential, response.locals.customer.customerId)
			);
			// A change that would do nothing is refused with 409 before anything is written
			const noOp = await statusUpdateConflict(
				'suspend',
				credential,
				listType || StatusListType.Bitstring,
				engine,
				response.locals.customer,
				symmetricKey as string
			);
			if (noOp) return response.status(noOp.statusCode).json(statusFailureBody(noOp));
			const result = await engine.suspendCredentials(
				credential,
				listType || StatusListType.Bitstring,
				publish as boolean,
				response.locals.customer,
				symmetricKey as string
			);

			const failure = statusUpdateFailure('suspend', result as Record<string, unknown>);
			if (failure) return response.status(failure.statusCode).json(statusFailureBody(failure));
			await Credentials.instance.recordStatusChange(credential, 'suspend', response.locals.customer);

			// Track operation if suspension was successful and publish is true
			// Otherwise the StatusList2021 or BitstringStatusList publisher should manually publish the resource
			// and it will be tracked there
			if (!result.error && result.resourceMetadata && publish) {
				// decode credential for getting issuer did
				const credential =
					typeof request.body.credential === 'string'
						? await Cheqd.decodeCredentialJWT(request.body.credential)
						: request.body.credential;
				// get issuer did
				const issuerDid =
					typeof credential.issuer === 'string'
						? credential.issuer
						: (credential.issuer as { id: string }).id;
				const trackInfo: ITrackOperation<ICredentialTrack> = {
					category: OperationCategoryNameEnum.CREDENTIAL,
					name: OperationNameEnum.CREDENTIAL_SUSPEND,
					customer: response.locals.customer,
					user: response.locals.user,
					data: {
						did: issuerDid,
						encrypted: result.statusList?.metadata?.encrypted,
						resource: result.resourceMetadata,
						symmetricKey: '',
					},
				};

				// Track operation
				eventTracker.emit('track', trackInfo);
			}

			return response.status(StatusCodes.OK).json(result satisfies SuspendCredentialResponseBody);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			if (error instanceof OwnershipError) {
				return response.status(StatusCodes.NOT_FOUND).json({ error: NOT_FOUND_MESSAGE });
			}
			const ledgerAnswer = ledgerFailureResponse(response, error);
			if (ledgerAnswer) return ledgerAnswer;
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies UnsuccesfulSuspendCredentialResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /credential/reinstate:
	 *   post:
	 *     tags: [ Verifiable Credentials ]
	 *     summary: Reinstate a suspended Verifiable Credential.
	 *     description: Set whether the StatusList2021 or BitstringStatusList resource should be published to the ledger or not. If set to `false`, the StatusList2021 or BitstringStatusList publisher should manually publish the resource.
	 *     operationId: reinstate
	 *     parameters:
	 *       - in: query
	 *         name: listType
	 *         description: The type of Status List.
	 *         required: true
	 *         schema:
	 *           type: string
	 *           enum:
	 *             - StatusList2021
	 *             - BitstringStatusList
	 *       - in: query
	 *         name: publish
	 *         description: Set whether the StatusList2021 or BitstringStatusList resource should be published to the ledger or not. If set to `false`, the StatusList2021 or BitstringStatusList publisher should manually publish the resource.
	 *         schema:
	 *           type: boolean
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialRevokeRequest'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/CredentialRevokeRequest'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/UnsuspensionResult'
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
	 *       401:
	 *         $ref: '#/components/schemas/UnauthorizedError'
	 *       404:
	 *         description: The DID, key, status list or credential named is not this account's, or does not exist (the same answer for both).
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/NotFoundError'
	 *       409:
	 *         description: The change would do nothing; see `code`.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/StatusUpdateConflict'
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
	public async reinstate(request: Request, response: Response) {
		// Get publish flag
		const { publish, listType } = request.query as UpdateCredentialRequestQuery;
		// Get symmetric key
		const { credential, symmetricKey } = request.body as UpdateCredentialRequestBody;
		// The issuer and the status entry are read from the credential below
		const mismatch = credentialContentError(credential);
		if (mismatch) return response.status(StatusCodes.BAD_REQUEST).json({ error: mismatch.message });
		// Get strategy e.g. postgres or local
		const identityServiceStrategySetup = new IdentityServiceStrategySetup(response.locals.customer.customerId);

		try {
			const engine = await identityServiceStrategySetup.routed(
				'status-list',
				await statusListArtifactFromCredential(credential, response.locals.customer.customerId)
			);
			// A change that would do nothing is refused with 409 before anything is written
			const noOp = await statusUpdateConflict(
				'reinstate',
				credential,
				listType || StatusListType.Bitstring,
				engine,
				response.locals.customer,
				symmetricKey as string
			);
			if (noOp) return response.status(noOp.statusCode).json(statusFailureBody(noOp));
			const result = await engine.reinstateCredentials(
				credential,
				listType || StatusListType.Bitstring,
				publish as boolean,
				response.locals.customer,
				symmetricKey as string
			);

			const failure = statusUpdateFailure('reinstate', result as Record<string, unknown>);
			if (failure) return response.status(failure.statusCode).json(statusFailureBody(failure));
			await Credentials.instance.recordStatusChange(credential, 'reinstate', response.locals.customer);

			// Track operation if the process of reinstantiating was successful and publish is true
			// Otherwise the StatusList2021 or BitstringStatusList publisher should manually publish the resource
			// and it will be tracked there
			if (!result.error && result.resourceMetadata && publish) {
				// decode credential for getting issuer did
				const credential =
					typeof request.body.credential === 'string'
						? await Cheqd.decodeCredentialJWT(request.body.credential)
						: request.body.credential;
				// get issuer did
				const issuerDid =
					typeof credential.issuer === 'string'
						? credential.issuer
						: (credential.issuer as { id: string }).id;
				const trackInfo: ITrackOperation<ICredentialTrack> = {
					category: OperationCategoryNameEnum.CREDENTIAL,
					name: OperationNameEnum.CREDENTIAL_UNSUSPEND,
					customer: response.locals.customer,
					user: response.locals.user,
					data: {
						did: issuerDid,
						encrypted: result.statusList?.metadata?.encrypted || false,
						resource: result.resourceMetadata,
						symmetricKey: '',
					} satisfies ICredentialStatusTrack,
				};

				// Track operation
				eventTracker.emit('track', trackInfo);
			}
			// Return Ok response
			return response.status(StatusCodes.OK).json(result satisfies UnsuspendCredentialResponseBody);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			if (error instanceof OwnershipError) {
				return response.status(StatusCodes.NOT_FOUND).json({ error: NOT_FOUND_MESSAGE });
			}
			const ledgerAnswer = ledgerFailureResponse(response, error);
			if (ledgerAnswer) return ledgerAnswer;
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies UnsuccesfulUnsuspendCredentialResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /credentials/issued:
	 *   get:
	 *     tags: [ Verifiable Credentials ]
	 *     summary: List credentials issued from an associated account.
	 *     description: This endpoint returns the list of issued credentials controlled by the account. It provides a unified view across all providers with filtering and pagination.
	 *     parameters:
	 *       - in: query
	 *         name: page
	 *         description: Page number for pagination.
	 *         schema:
	 *           type: number
	 *           default: 1
	 *         required: false
	 *       - in: query
	 *         name: limit
	 *         description: Number of items per page.
	 *         schema:
	 *           type: number
	 *           default: 10
	 *         required: false
	 *       - in: query
	 *         name: providerId
	 *         description: Filter credentials by provider ID (e.g., 'studio', 'dock').
	 *         schema:
	 *           type: string
	 *         required: false
	 *       - in: query
	 *         name: issuerId
	 *         description: Filter credentials by issuer DID or ID.
	 *         schema:
	 *           type: string
	 *         required: false
	 *       - in: query
	 *         name: subjectId
	 *         description: Filter credentials by subject DID or ID.
	 *         schema:
	 *           type: string
	 *         required: false
	 *       - in: query
	 *         name: status
	 *         description: Filter credentials by status.
	 *         schema:
	 *           type: string
	 *           enum: [issued, suspended, revoked, offered, rejected, unknown, valid]
	 *         required: false
	 *       - in: query
	 *         name: format
	 *         description: Filter credentials by format.
	 *         schema:
	 *           type: string
	 *           enum: [jwt, jsonld, sd-jwt-vc, anoncreds]
	 *         required: false
	 *       - in: query
	 *         name: category
	 *         description: Filter credentials by category.
	 *         schema:
	 *           type: string
	 *           enum: [credential, accreditation]
	 *         required: false
	 *       - in: query
	 *         name: createdAt
	 *         description: Filter credentials created before or on this date.
	 *         schema:
	 *           type: string
	 *           format: date-time
	 *         required: false
	 *       - in: query
	 *         name: credentialType
	 *         description: Filter credentials by type (e.g., 'VerifiableCredential', 'UniversityDegreeCredential').
	 *         schema:
	 *           type: string
	 *         required: false
	 *       - in: query
	 *         name: statusRegistryId
	 *         description: Filter issued credentials using status registry ID.
	 *         schema:
	 *           type: string
	 *         required: false
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/ListCredentialResult'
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
	public async listIssuedCredentials(request: Request, response: Response) {
		const {
			page,
			limit,
			providerId,
			issuerId,
			subjectId,
			status,
			format,
			createdAt,
			category,
			credentialType,
			statusRegistryId,
		} = request.query;

		try {
			const result = await Credentials.instance.list(response.locals.customer, {
				page: page ? Number(page) : 1,
				limit: limit ? Number(limit) : 10,
				providerId: providerId as string | undefined,
				issuerId: issuerId as string | undefined,
				subjectId: subjectId as string | undefined,
				status: status as 'issued' | 'suspended' | 'revoked' | undefined,
				format: format as string | undefined,
				createdAt: createdAt as string | undefined,
				category: category as string | undefined,
				credentialType: credentialType as string | undefined,
				statusRegistryId: statusRegistryId as string | undefined,
			});

			return response.status(StatusCodes.OK).json(result);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			});
		}
	}

	/**
	 * @openapi
	 *
	 * /credentials/issued/{id}:
	 *   get:
	 *     tags: [ Verifiable Credentials ]
	 *     summary: Get a single issued credential by ID.
	 *     description: This endpoint retrieves a single issued credential using multi-strategy lookup. It can search by UUID (issuedCredentialId) or provider-specific credential ID (providerCredentialId).
	 *     parameters:
	 *       - in: path
	 *         name: id
	 *         description: Credential identifier (UUID or provider-specific ID).
	 *         required: true
	 *         schema:
	 *           type: string
	 *       - in: query
	 *         name: includeCredential
	 *         description: If true, fetch and include the full credential payload from the provider.
	 *         schema:
	 *           type: boolean
	 *           default: false
	 *         required: false
	 *       - in: query
	 *         name: syncStatus
	 *         description: If true, synchronize credential status from the provider API before returning.
	 *         schema:
	 *           type: boolean
	 *           default: false
	 *         required: false
	 *       - in: query
	 *         name: providerId
	 *         description: Provider hint to optimize lookup when using provider-specific credential ID.
	 *         schema:
	 *           type: string
	 *         required: false
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/IssuedCredentialResponse'
	 *       404:
	 *         description: Credential not found.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 error:
	 *                   type: string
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
	public async getIssuedCredential(request: Request, response: Response) {
		const id = Array.isArray(request.params.id) ? request.params.id[0] : (request.params.id as string);
		const { includeCredential, syncStatus, providerId } = request.query;

		try {
			const result = await Credentials.instance.get(id, response.locals.customer, {
				includeCredential: includeCredential === 'true',
				syncStatus: syncStatus === 'true',
				providerId: providerId as string | undefined,
			});

			if (!result) {
				return response.status(StatusCodes.NOT_FOUND).json({
					error: `Credential with ID ${id} not found`,
				});
			}

			return response.status(StatusCodes.OK).json(result);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Internal error: ${(error as Error)?.message || error}`,
			});
		}
	}

	/**
	 * @openapi
	 *
	 * /credentials/issued/{id}:
	 *   put:
	 *     tags: [ Verifiable Credentials ]
	 *     summary: Update an issued credential metadata.
	 *     description: This endpoint updates metadata for an issued credential. It allows updating only providerCredentialId, status, and providerMetadata. Any other field is rejected with 400 invalid_request.
	 *     parameters:
	 *       - in: path
	 *         name: id
	 *         description: Credential identifier (issuedCredentialId).
	 *         required: true
	 *         schema:
	 *           type: string
	 *     requestBody:
	 *       content:
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             properties:
	 *               providerCredentialId:
	 *                 type: string
	 *                 description: Provider-specific credential ID (e.g., resource ID for studio provider).
	 *               status:
	 *                 type: string
	 *                 enum: [issued, suspended, revoked]
	 *                 description: Credential status.
	 *               providerMetadata:
	 *                 type: object
	 *                 description: Additional provider-specific metadata.
	 *             additionalProperties: false
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 success:
	 *                   type: boolean
	 *                 data:
	 *                   $ref: '#/components/schemas/IssuedCredentialResponse'
	 *       404:
	 *         description: Credential not found.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 success:
	 *                   type: boolean
	 *                 error:
	 *                   type: string
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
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
	public async updateIssuedCredential(request: Request, response: Response) {
		const id = Array.isArray(request.params.id) ? request.params.id[0] : (request.params.id as string);
		const validated = validateIssuedCredentialUpdate(request.body);
		if (!validated.ok) {
			return response.status(StatusCodes.BAD_REQUEST).json({
				success: false,
				error: validated.error,
				code: 'invalid_request',
			});
		}

		try {
			const result = await Credentials.instance.update(id, validated.value, response.locals.customer);

			if (!result) {
				return response.status(StatusCodes.NOT_FOUND).json({
					success: false,
					error: `Credential with ID ${id} not found`,
				} satisfies UpdateIssuedCredentialResponseBody);
			}

			return response.status(StatusCodes.OK).json({
				success: true,
				data: result,
			} satisfies UpdateIssuedCredentialResponseBody);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				success: false,
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies UpdateIssuedCredentialResponseBody);
		}
	}

	/**
	 * @openapi
	 *
	 * /credentials/issued/{id}/re-issue:
	 *   post:
	 *     tags: [ Verifiable Credentials ]
	 *     summary: Reissue an issued credential with failed state.
	 *     description: This endpoint re-issues the issued credential record in failed state.
	 *     parameters:
	 *       - in: path
	 *         name: id
	 *         description: Credential identifier (issuedCredentialId).
	 *         required: true
	 *         schema:
	 *           type: string
	 *     requestBody:
	 *       content:
	 *         application/x-www-form-urlencoded:
	 *           schema:
	 *             $ref: '#/components/schemas/RetryCredentialRequest'
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/RetryCredentialRequest'
	 *     responses:
	 *       200:
	 *         description: The request was successful.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 success:
	 *                   type: boolean
	 *                 data:
	 *                   $ref: '#/components/schemas/IssuedCredentialResponse'
	 *       404:
	 *         description: Credential not found.
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 success:
	 *                   type: boolean
	 *                 error:
	 *                   type: string
	 *       400:
	 *         $ref: '#/components/schemas/InvalidRequest'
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
	public async retryIssuedCredential(request: Request, response: Response) {
		const id = Array.isArray(request.params.id) ? request.params.id[0] : (request.params.id as string);
		const requestBody = request.body as RetryIssuedCredentialRequestBody;

		// normalize
		if (typeof requestBody.type === 'string') {
			requestBody.type = [requestBody.type];
		}
		if (typeof requestBody['@context'] === 'string') {
			requestBody['@context'] = [requestBody['@context']];
		}

		try {
			const issuedCredential = await Credentials.instance.get(id, response.locals.customer);

			if (!issuedCredential) {
				return response.status(StatusCodes.NOT_FOUND).json({
					success: false,
					error: `Credential with ID ${id} not found`,
				} satisfies UpdateIssuedCredentialResponseBody);
			}

			if (issuedCredential.status !== 'unknown') {
				return response.status(StatusCodes.BAD_REQUEST).json({
					success: false,
					error: `Only credentials in 'unknown' status can be reissued`,
				} satisfies UpdateIssuedCredentialResponseBody);
			}

			// issuerDid, subjectDid, provider are fetched from the existing issued credential record
			const credentialRequest: CredentialRequest = {
				// can be overriden by request body
				type: issuedCredential.type,
				format: issuedCredential.format as any,
				...requestBody,
				issuerDid: issuedCredential.issuerId!,
				subjectDid: issuedCredential.subjectId!,
				category: issuedCredential.category as any,
				providerId: issuedCredential.providerId,
				issuedCredentialId: issuedCredential.issuedCredentialId,
			};

			const result = await Credentials.instance.issue_credential(credentialRequest, response.locals.customer);

			return response.status(StatusCodes.OK).json({
				success: true,
				data: result,
			} satisfies UpdateIssuedCredentialResponseBody);
		} catch (error) {
			const tenantMissing = engineErrorResponse(response, error);
			if (tenantMissing) return tenantMissing;
			if (error instanceof OwnershipError) {
				return response.status(StatusCodes.NOT_FOUND).json({ error: NOT_FOUND_MESSAGE });
			}
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				success: false,
				error: `Internal error: ${(error as Error)?.message || error}`,
			} satisfies UpdateIssuedCredentialResponseBody);
		}
	}
}
