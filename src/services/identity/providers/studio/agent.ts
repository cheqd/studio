import {
	createAgent,
	CredentialPayload,
	DIDDocument,
	IAgentPlugin,
	ICreateVerifiableCredentialArgs,
	ICreateVerifiablePresentationArgs,
	IDIDManager,
	IIdentifier,
	IKey,
	IKeyManager,
	IResolver,
	IVerifyResult,
	MinimalImportableIdentifier,
	PresentationPayload,
	TAgent,
	VerifiableCredential,
	VerifiablePresentation,
	W3CVerifiableCredential,
} from '@veramo/core';
import { KeyManager } from '@veramo/key-manager';
import { DIDStore, KeyStore, DataStore, DataStoreORM } from '@veramo/data-store';
import { DIDManager } from '@veramo/did-manager';
import { DIDResolverPlugin, getUniversalResolver as UniversalResolver } from '@veramo/did-resolver';
import { CredentialPlugin } from '@veramo/credential-w3c';
import {
	CredentialIssuerLD,
	LdDefaultContexts,
	VeramoEd25519Signature2018,
	VeramoEd25519Signature2020,
	VeramoJsonWebSignature2020,
} from '@veramo/credential-ld';
import {
	Cheqd,
	getResolver as CheqdDidResolver,
	DefaultResolverUrl,
	setOutboundFetch,
	type ResourcePayload,
	type ICheqdBroadcastStatusListArgs,
	type ICheqdCheckCredentialStatusWithStatusListArgs,
	type ICheqdCreateStatusList2021Args,
	type ICheqdDeactivateIdentifierArgs,
	type ICheqdRevokeBulkCredentialsWithStatusListArgs,
	type ICheqdUpdateIdentifierArgs,
	type ICheqdVerifyCredentialWithStatusListArgs,
	type ICheqdVerifyPresentationWithStatusListArgs,
	type PaymentCondition,
	BitstringStatusListResourceType,
	DefaultStatusList2021StatusPurposeTypes,
	DefaultStatusListEncodings,
	ICheqdSuspendBulkCredentialsWithStatusListArgs,
	ICheqdUnsuspendBulkCredentialsWithStatusListArgs,
	StatusList2021Revocation,
	StatusList2021Suspension,
	DefaultStatusList2021StatusPurposeType,
	TransactionResult,
	BitstringStatusPurposeTypes,
	DefaultStatusList2021ResourceTypes,
} from '@cheqd/did-provider-cheqd';
import { getDidKeyResolver as KeyDidResolver } from '@veramo/did-provider-key';
import { DIDResolutionOptions, DIDResolutionResult, Resolver, ResolverRegistry } from 'did-resolver';
import { DefaultDidUrlPattern, CreateAgentRequest, VeramoAgent } from '../../../../types/shared.js';
import type { VerificationOptions } from '../../../../types/shared.js';
import type {
	CheqdCredentialStatus,
	CreateEncryptedBitstringOptions,
	CreateUnencryptedBitstringOptions,
	FeePaymentOptions,
} from '../../../../types/credential-status.js';
import type { CredentialRequest } from '../../../../types/credential.js';
import { StatusActions, StatusListType } from '../../../../types/credential-status.js';
import type { CheckStatusListOptions } from '../../../../types/credential-status.js';
import type {
	RevocationStatusOptions,
	StatusOptions,
	SuspensionStatusOptions,
} from '../../../../types/credential-status.js';
import type {
	BroadcastStatusListOptions,
	CreateUnencryptedStatusListOptions,
	UpdateUnencryptedStatusListOptions,
	CreateEncryptedStatusListOptions,
	UpdateEncryptedStatusListOptions,
	SearchStatusListResult,
} from '../../../../types/credential-status.js';
import {
	BitstringStatusListEntry,
	MINIMAL_DENOM,
	JWT_PROOF_TYPE,
	StatusList2021Entry,
	VC_PROOF_FORMAT,
	VC_REMOVE_ORIGINAL_FIELDS,
} from '../../../../types/constants.js';
import { toCoin, toDefaultDkg, toMinimalDenom } from '../../../../helpers/helpers.js';
import { guardedFetch } from '../../../../helpers/guarded-fetch.js';
import { LdStatusContexts } from '../../../../helpers/ld-status-contexts.js';
import { withNormalisedBitstringStatusPurpose } from './bitstring-status-purpose.js';
import { withGuardedDocumentLoader } from './guarded-document-loader.js';
import { jwtDecode } from 'jwt-decode';
import type {
	BitstringStatusListEntry as BitstringStatusListEntryType,
	BitstringStatusValue,
	BitstringValidationResult,
	ICheqdBulkUpdateCredentialWithStatusListArgs,
	ICheqdCheckCredentialStatusWithBitstringArgs,
	ICheqdCreateBitstringStatusListArgs,
	ICheqdCreateLinkedResourceArgs,
	ICheqdUpdateCredentialWithStatusListArgs,
	ICheqdVerifyCredentialWithBitstringArgs,
} from '@cheqd/did-provider-cheqd';
import type { TPublicKeyEd25519 } from '@cheqd/did-provider-cheqd';
import { SupportedKeyTypes } from '@veramo/utils';
import { CheqdW3CVerifiableCredential } from '../../../w3c-credential.js';
import {
	credentialContentError,
	presentationContentError,
	presentedCredentials,
	type SignedContentError,
} from '../../../../helpers/signed-content.js';
import { oncePerRequest, resolveOnce } from './resolve-once.js';
import { CheqdNetwork, type DidFeeOptions } from '@cheqd/sdk';
import { countDidVersions, deactivationGasLimit } from '../../engine/deactivation-gas.js';

// dynamic import to avoid circular dependency
const VeridaResolver =
	process.env.ENABLE_VERIDA_CONNECTOR === 'true' ? (await import('@verida/vda-did-resolver')).getResolver : undefined;

// Status list URLs and DIDs come from callers: the cheqd plugin and resolver send every request through the guard
// (patches/@cheqd+did-provider-cheqd)
setOutboundFetch(guardedFetch);

/** Reads a DID document from an endpoint named in a did:vda record (patches/@verida+vda-did-resolver). */
export async function getVeridaDocument(endpoint: string): Promise<{ data: unknown }> {
	const response = await guardedFetch(endpoint);
	if (!response.ok) throw new Error('The DID document could not be fetched');
	return { data: await response.json() };
}

export class Veramo {
	static instance = new Veramo();

	public createVeramoAgent({
		providers,
		kms,
		dbConnection,
		cheqdProviders,
		enableResolver,
		enableCredential,
	}: CreateAgentRequest): VeramoAgent {
		const plugins: IAgentPlugin[] = [];

		if (providers) {
			plugins.push(
				new DIDManager({
					store: new DIDStore(dbConnection),
					defaultProvider: 'did:cheqd:testnet',
					providers,
				})
			);
		}

		if (kms) {
			plugins.push(
				new KeyManager({
					store: new KeyStore(dbConnection),
					kms,
				})
			);
		}

		if (cheqdProviders) {
			plugins.push(
				new Cheqd({
					providers: cheqdProviders,
				})
			);
		}

		if (enableResolver) {
			// construct resolver map
			const resolvers = {
				...(CheqdDidResolver({ url: process.env.RESOLVER_URL }) as ResolverRegistry),
				...KeyDidResolver(),
				...UniversalResolver(),
			};

			// handle optional dependencies
			if (VeridaResolver) {
				const veridaResolver = VeridaResolver({ get: getVeridaDocument } as Parameters<
					typeof VeridaResolver
				>[0]);

				// add verida resolver to resolver map
				Object.assign(resolvers, veridaResolver);
			}

			plugins.push(
				new DIDResolverPlugin({
					resolver: new Resolver(resolvers, { cache: resolveOnce }),
				})
			);
		}

		if (enableCredential) {
			plugins.push(
				new CredentialPlugin(),
				withGuardedDocumentLoader(
					new CredentialIssuerLD({
						// Bundled contexts; status-list contexts are not in Veramo's defaults (U-50)
						contextMaps: [LdDefaultContexts, LdStatusContexts],
						suites: [
							new VeramoJsonWebSignature2020(),
							new VeramoEd25519Signature2018(),
							new VeramoEd25519Signature2020(),
						],
					})
				),
				new DataStore(dbConnection),
				new DataStoreORM(dbConnection)
			);
		}
		return createAgent({ plugins });
	}

	async createKey(agent: TAgent<IKeyManager>, type: SupportedKeyTypes = SupportedKeyTypes.Ed25519) {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();
		return await agent.keyManagerCreate({
			type: type || 'Ed25519',
			kms,
		});
	}

	async importKey(
		agent: TAgent<IKeyManager>,
		type: SupportedKeyTypes = SupportedKeyTypes.Ed25519,
		privateKeyHex: string
	) {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();
		return await agent.keyManagerImport({
			type: type || 'Ed25519',
			kms,
			privateKeyHex,
		});
	}

	async getKey(agent: TAgent<IKeyManager>, kid: string) {
		return await agent.keyManagerGet({ kid });
	}

	async createDid(agent: TAgent<IDIDManager>, network: string, didDocument: DIDDocument): Promise<IIdentifier> {
		try {
			const [kms] = await agent.keyManagerGetKeyManagementSystems();

			const identifier: IIdentifier = await agent.didManagerCreate({
				provider: `did:cheqd:${network}`,
				kms,
				options: {
					document: didDocument,
				},
			});
			return identifier;
		} catch (error) {
			throw new Error(`${error}`);
		}
	}

	async updateDid(
		agent: VeramoAgent,
		didDocument: DIDDocument,
		publicKeyHexs?: TPublicKeyEd25519[]
	): Promise<IIdentifier> {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();

		const result = await agent.cheqdUpdateIdentifier({
			kms,
			document: didDocument,
			keys: publicKeyHexs,
		} satisfies ICheqdUpdateIdentifierArgs);
		return { ...result, provider: 'cheqd' };
	}

	async deactivateDid(agent: VeramoAgent, did: string, publicKeyHexs?: TPublicKeyEd25519[]): Promise<boolean> {
		try {
			const [kms] = await agent.keyManagerGetKeyManagementSystems();
			const didResolutionResult = await this.resolveDid(agent, did);
			const didDocument = didResolutionResult.didDocument;
			const didMetadata = didResolutionResult.didDocumentMetadata;

			if (!didDocument) {
				throw new Error('DID document not found');
			}

			// check if DID is already deactivated. If yes - just return true
			if (didMetadata.deactivated) {
				return true;
			}

			// The ledger rewrites every version on deactivation, so the SDK's fixed gas limit is too low for a DID
			// with history (U-62). The provider builds the fee from `feeOptions` (patches/@cheqd+did-provider-cheqd).
			const gasLimit = deactivationGasLimit({
				didDocument,
				versionCount: await this.didVersionCount(did),
			});
			const args = {
				kms,
				document: didDocument,
				keys: publicKeyHexs,
				feeOptions: { gasLimit },
			} satisfies ICheqdDeactivateIdentifierArgs & { feeOptions: DidFeeOptions };
			return await agent.cheqdDeactivateIdentifier(args);
		} catch (error) {
			throw new Error(`${error}`);
		}
	}

	/** How many versions of the DID document the ledger holds, from the resolver; undefined when it cannot say. */
	async didVersionCount(did: string): Promise<number | undefined> {
		try {
			const response = await this.resolve(`${did}/versions`, true);
			if (!response.ok) return undefined;
			return countDidVersions(await response.json());
		} catch {
			return undefined;
		}
	}

	async listDids(agent: TAgent<IDIDManager>) {
		return (await agent.didManagerFind()).map((res) => res.did);
	}

	async resolveDid(agent: TAgent<IResolver>, did: string, options?: DIDResolutionOptions) {
		if (options?.resourceMetadata != undefined) {
			did = `${did}?resourceMetadata=${options.resourceMetadata}`;
		}
		return await agent.resolveDid({ didUrl: did, options });
	}

	async resolve(didUrl: string, dereferencing: boolean = false): Promise<Response> {
		let header;
		if (dereferencing) {
			header = {
				Accept: 'application/ld+json;profile=https://w3id.org/did-url-dereferencing',
			};
		} else {
			header = { 'Content-Type': '*/*' };
		}

		// TODO replace with CheqdDidResolver.resolve() after new release
		return guardedFetch(`${process.env.RESOLVER_URL || DefaultResolverUrl}/${didUrl}`, {
			headers: header,
			keepalive: true,
		});
	}

	async getDid(agent: TAgent<IDIDManager>, did: string) {
		return await agent.didManagerGet({ did });
	}

	async importDid(
		agent: TAgent<IDIDManager>,
		did: string,
		keys: Pick<IKey, 'privateKeyHex' | 'type'>[],
		controllerKeyId: string | undefined,
		provider?: string
	): Promise<IIdentifier> {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();

		if (!did.match(DefaultDidUrlPattern)) {
			throw new Error('Invalid DID');
		}

		const identifier: IIdentifier = await agent.didManagerImport({
			keys: keys.map((key) => {
				return {
					...key,
					kms,
				};
			}),
			did,
			controllerKeyId,
			provider,
		} as MinimalImportableIdentifier);

		return identifier;
	}

	async createResource(
		agent: VeramoAgent,
		network: string,
		payload: ResourcePayload,
		publicKeyHexs?: TPublicKeyEd25519[]
	) {
		try {
			const [kms] = await agent.keyManagerGetKeyManagementSystems();

			const result: boolean = await agent.cheqdCreateLinkedResource({
				kms,
				payload,
				network: network as CheqdNetwork,
				signInputs: publicKeyHexs,
			} satisfies ICheqdCreateLinkedResourceArgs);
			return result;
		} catch (error) {
			throw new Error(`${error}`);
		}
	}

	async issueCredential(
		agent: VeramoAgent,
		credential: CredentialPayload,
		format: CredentialRequest['format'],
		statusListOptions: StatusOptions | null
	): Promise<VerifiableCredential> {
		const issuanceOptions: ICreateVerifiableCredentialArgs = {
			save: false,
			credential,
			proofFormat: format == 'jsonld' ? 'lds' : VC_PROOF_FORMAT,
			removeOriginalFields: VC_REMOVE_ORIGINAL_FIELDS,
		};
		try {
			let verifiable_credential: VerifiableCredential;
			if (statusListOptions) {
				const { statusListType, ...statusOptions } = statusListOptions;
				if (statusListType == StatusListType.StatusList2021) {
					// TODO: remove this check when we remove StatusList2021
					verifiable_credential =
						statusListOptions.statusPurpose == DefaultStatusList2021StatusPurposeTypes.revocation
							? await agent.cheqdIssueRevocableCredentialWithStatusList2021({
									issuanceOptions,
									statusOptions: statusOptions as RevocationStatusOptions,
								})
							: await agent.cheqdIssueSuspendableCredentialWithStatusList2021({
									issuanceOptions,
									statusOptions: statusOptions as SuspensionStatusOptions,
								});
				} else {
					// Single-purpose lists store `statusPurpose` as a string, which the plugin's purpose check
					// cannot read; see bitstring-status-purpose.ts.
					verifiable_credential = await withNormalisedBitstringStatusPurpose(() =>
						agent.cheqdIssueCredentialWithStatusList({
							issuanceOptions,
							statusOptions: statusOptions,
						})
					);
				}
			} else {
				verifiable_credential = await agent.createVerifiableCredential(issuanceOptions);
			}
			return verifiable_credential;
		} catch (error) {
			throw new Error(`${error}`);
		}
	}

	async verifyCredential(
		agent: VeramoAgent,
		credential: string | VerifiableCredential,
		verificationOptions: VerificationOptions = {}
	): Promise<IVerifyResult> {
		const mismatch = credentialContentError(credential);
		if (mismatch) return { verified: false, error: mismatch };
		let result: IVerifyResult = null as unknown as IVerifyResult;
		if (verificationOptions.verifyStatus) {
			const cred =
				typeof credential === 'string'
					? new CheqdW3CVerifiableCredential(credential)
					: (credential as VerifiableCredential);
			if (cred.credentialStatus) {
				if (cred.credentialStatus.type === StatusList2021Entry) {
					result = await agent.cheqdVerifyCredential({
						credential,
						fetchList: true,
						verificationArgs: {
							...verificationOptions,
						},
					} as ICheqdVerifyCredentialWithStatusListArgs);
				} else {
					result = await agent.cheqdVerifyCredentialWithStatusList({
						credential,
						fetchList: true,
						verificationArgs: {
							...verificationOptions,
						},
					} as ICheqdVerifyCredentialWithBitstringArgs);
				}
			}
		}
		if (!result) {
			// fall back to default verification
			result = await agent.verifyCredential({
				credential,
				...verificationOptions,
				policies: {
					...verificationOptions.policies,
					credentialStatus: false,
				},
			});
		}

		if (result.didResolutionResult) {
			delete result.didResolutionResult;
		}

		if (result.jwt) {
			delete result.jwt;
		}

		if (result.verifiableCredential) {
			delete result.verifiableCredential;
		}

		if (result.payload) {
			delete result.payload;
		}

		return result;
	}

	async createPresentation(
		agent: VeramoAgent,
		presentation: PresentationPayload,
		verificationOptions: VerificationOptions = {}
	): Promise<VerifiablePresentation> {
		const presentationOptions: ICreateVerifiablePresentationArgs = {
			save: false,
			presentation,
			proofFormat: VC_PROOF_FORMAT,
			removeOriginalFields: VC_REMOVE_ORIGINAL_FIELDS,
			domain: verificationOptions.domain,
			// The verifier's challenge becomes the presentation's nonce (JWT `nonce`); without it, verifying with the
			// same challenge fails because the presentation carries none.
			...(verificationOptions.challenge ? { challenge: verificationOptions.challenge } : {}),
		};
		const result = await agent.createVerifiablePresentation(presentationOptions);

		return result;
	}

	/**
	 * Verifies a presentation and each credential in it: the holder's signature first (with the status of the
	 * credentials, on request), then the signature, issuer key and dates of every credential.
	 */
	async verifyPresentation(
		agent: VeramoAgent,
		presentation: VerifiablePresentation | string,
		verificationOptions: VerificationOptions = {}
	): Promise<IVerifyResult> {
		const mismatch = presentationContentError(presentation);
		if (mismatch) return { verified: false, error: mismatch };
		return oncePerRequest(async () => {
			const credentials = presentedCredentials(presentation);
			const result = await this.verifyHolder(agent, presentation, verificationOptions);
			if (!result.verified) return result;
			const error = await this.presentedCredentialError(agent, credentials, verificationOptions.policies);
			return error ? { verified: false, error } : result;
		});
	}

	/** Why one of the credentials of a presentation does not verify, or null. Stops at the first that does not. */
	private async presentedCredentialError(
		agent: VeramoAgent,
		credentials: (string | object)[],
		policies: VerificationOptions['policies']
	): Promise<SignedContentError | null> {
		for (const credential of credentials) {
			let reason: string | undefined;
			try {
				const { verified, error } = await agent.verifyCredential({
					credential: credential as W3CVerifiableCredential,
					// Without them a JSON-LD credential verifies only if all its contexts are bundled
					fetchRemoteContexts: true,
					policies: {
						...policies,
						...(typeof credential === 'string'
							? {}
							: { now: jsonLdVerificationTime(credential, policies) }),
						// The audience is the presentation's, and the status is checked with the presentation
						aud: false,
						audience: false,
						credentialStatus: false,
					},
				});
				if (verified === true) continue;
				reason = error?.message;
			} catch (error) {
				reason = (error as Error)?.message;
			}
			return {
				message: `A credential in the presentation does not verify: ${reason || 'invalid credential'}`,
				errorCode: 'invalid_credential',
			};
		}
		return null;
	}

	/** The presentation's own signature, challenge, domain and dates, and the status of its credentials on request. */
	private async verifyHolder(
		agent: VeramoAgent,
		presentation: VerifiablePresentation | string,
		verificationOptions: VerificationOptions
	): Promise<IVerifyResult> {
		let result: IVerifyResult;
		// Decode presentation if it is a string
		if (typeof presentation === 'string') {
			presentation = jwtDecode(presentation) as VerifiablePresentation;
		}

		// The credentials as presented (compact JWTs stay JWTs), for the status check below
		const presented = presentation.verifiableCredential;
		// decode credentials if they are JWTs
		if (presentation.verifiableCredential) {
			presentation.verifiableCredential = presentation.verifiableCredential.map((credential) => {
				if (typeof credential === 'object') {
					return credential;
				}
				return jwtDecode(credential) as VerifiableCredential;
			});
		}
		// Status is checked only when a credential carries a status entry. The plugin's StatusList2021 check throws
		// on a credential without one (a 500, U-99); like credential verify, such a presentation gets the default check.
		const statusCredentials = verificationOptions.verifyStatus ? credentialsWithStatus(presented) : [];
		if (statusCredentials.length) {
			// The plugin verifies each credential again. Given the compact JWT it checks the signed payload; given
			// Studio's re-shaped object it compares that object to the JWT and fails ("Credential JSON does not match
			// JWT payload") for a valid credential.
			const forStatusCheck = {
				...presentation,
				verifiableCredential: (presented ?? []).map(compactJwtOf),
			} as VerifiablePresentation;
			if (statusCredentials[0].credentialStatus?.type === BitstringStatusListEntry) {
				result = await agent.cheqdVerifyPresentationWithStatusList({
					presentation: forStatusCheck,
					fetchList: true,
					verificationArgs: {
						...verificationOptions,
					},
				} as ICheqdVerifyPresentationWithStatusListArgs);
			} else {
				result = await agent.cheqdVerifyPresentation({
					presentation: forStatusCheck,
					fetchList: true,
					verificationArgs: {
						...verificationOptions,
					},
				} as ICheqdVerifyPresentationWithStatusListArgs);
			}
		} else {
			result = await agent.verifyPresentation({
				presentation,
				...verificationOptions,
				policies: {
					...verificationOptions.policies,
					credentialStatus: true,
				},
			});
		}

		if (result.didResolutionResult) {
			delete result.didResolutionResult;
		}

		if (result.jwt) {
			delete result.jwt;
		}

		if (result.verifiablePresentation) {
			delete result.verifiablePresentation;
		}

		if (result.payload) {
			delete result.payload;
		}

		return result;
	}

	async createUnencryptedStatusList2021(
		agent: VeramoAgent,
		did: string,
		resourceOptions: ResourcePayload,
		statusOptions: CreateUnencryptedStatusListOptions
	) {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();

		if (!resourceOptions.name) {
			throw new Error(`createUnencryptedStatusList2021: status list name is required`);
		}
		return await agent.cheqdCreateStatusList2021({
			kms,
			issuerDid: did,
			statusListName: resourceOptions.name,
			statusPurpose: statusOptions.statusPurpose || DefaultStatusList2021StatusPurposeTypes.revocation,
			statusListEncoding: statusOptions.encoding || DefaultStatusListEncodings.base64url,
			statusListLength: statusOptions.length,
			resourceVersion: resourceOptions.version,
			encrypted: false,
		} satisfies ICheqdCreateStatusList2021Args);
	}
	async createUnencryptedBitstringStatusList(
		agent: VeramoAgent,
		did: string,
		resourceOptions: ResourcePayload,
		statusOptions: CreateUnencryptedBitstringOptions
	) {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();

		if (!resourceOptions.name) {
			throw new Error(`createUnencryptedBitstringStatusList: status list name is required`);
		}
		return await agent.cheqdCreateStatusList({
			kms,
			issuerDid: did,
			statusListName: resourceOptions.name,
			statusPurpose: statusOptions.statusPurpose || BitstringStatusPurposeTypes.message,
			statusSize: statusOptions.size || 1,
			statusMessages: statusOptions.statusMessages,
			ttl: statusOptions.ttl,
			statusListEncoding: statusOptions.encoding || DefaultStatusListEncodings.base64url,
			statusListLength: statusOptions.length,
			resourceVersion: resourceOptions.version,
			alsoKnownAs: resourceOptions.alsoKnownAs,
			encrypted: false,
		} satisfies ICheqdCreateBitstringStatusListArgs);
	}

	async createEncryptedStatusList2021(
		agent: VeramoAgent,
		did: string,
		resourceOptions: ResourcePayload,
		statusOptions: CreateEncryptedStatusListOptions
	) {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();

		if (!resourceOptions.name) {
			throw new Error(`createEncryptedStatusList2021: status list name is required`);
		}

		// construct payment conditions
		const paymentConditions = (
			statusOptions?.paymentConditions
				? statusOptions.paymentConditions.map((condition) => {
						return {
							type: 'timelockPayment',
							feePaymentAddress: condition.feePaymentAddress,
							feePaymentAmount: `${toMinimalDenom(condition.feePaymentAmount)}${MINIMAL_DENOM}`,
							intervalInSeconds: condition.feePaymentWindow * 60,
						};
					})
				: (function () {
						// validate relevant components - case: feePaymentAddress
						if (!statusOptions.feePaymentAddress)
							throw new Error('createEncryptedStatusList2021: feePaymentAddress is required');

						// validate relevant components - case: feePaymentAmount
						if (!statusOptions.feePaymentAmount)
							throw new Error('createEncryptedStatusList2021: feePaymentAmount is required');

						// validate relevant components - case: feePaymentWindow
						if (!statusOptions.feePaymentWindow)
							throw new Error('createEncryptedStatusList2021: feePaymentWindow is required');

						return [
							{
								type: 'timelockPayment',
								feePaymentAddress: statusOptions.feePaymentAddress,
								feePaymentAmount: `${toMinimalDenom(statusOptions.feePaymentAmount)}${MINIMAL_DENOM}`,
								intervalInSeconds: statusOptions.feePaymentWindow * 60,
							},
						];
					})()
		) satisfies PaymentCondition[];

		return await agent.cheqdCreateStatusList2021({
			kms,
			issuerDid: did,
			statusListName: resourceOptions.name,
			statusPurpose: statusOptions.statusPurpose || DefaultStatusList2021StatusPurposeTypes.revocation,
			statusListEncoding: statusOptions.encoding || DefaultStatusListEncodings.base64url,
			statusListLength: statusOptions.length,
			resourceVersion: resourceOptions.version,
			encrypted: true,
			paymentConditions,
			returnSymmetricKey: true,
			dkgOptions: toDefaultDkg(did),
		} satisfies ICheqdCreateStatusList2021Args);
	}
	async createEncryptedBitstringStatusList(
		agent: VeramoAgent,
		did: string,
		resourceOptions: ResourcePayload,
		statusOptions: CreateEncryptedBitstringOptions
	) {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();

		if (!resourceOptions.name) {
			throw new Error(`createEncryptedBitstringStatusList: status list name is required`);
		}
		// construct payment conditions
		const paymentConditions = (
			statusOptions?.paymentConditions
				? statusOptions.paymentConditions.map((condition) => {
						return {
							type: 'timelockPayment',
							feePaymentAddress: condition.feePaymentAddress,
							feePaymentAmount: `${toMinimalDenom(condition.feePaymentAmount)}${MINIMAL_DENOM}`,
							intervalInSeconds: condition.feePaymentWindow * 60,
						};
					})
				: (function () {
						// validate relevant components - case: feePaymentAddress
						if (!statusOptions.feePaymentAddress)
							throw new Error('createEncryptedBitstringStatusList: feePaymentAddress is required');

						// validate relevant components - case: feePaymentAmount
						if (!statusOptions.feePaymentAmount)
							throw new Error('createEncryptedBitstringStatusList: feePaymentAmount is required');

						// validate relevant components - case: feePaymentWindow
						if (!statusOptions.feePaymentWindow)
							throw new Error('createEncryptedBitstringStatusList: feePaymentWindow is required');

						return [
							{
								type: 'timelockPayment',
								feePaymentAddress: statusOptions.feePaymentAddress,
								feePaymentAmount: `${toMinimalDenom(statusOptions.feePaymentAmount)}${MINIMAL_DENOM}`,
								intervalInSeconds: statusOptions.feePaymentWindow * 60,
							},
						];
					})()
		) satisfies PaymentCondition[];
		return await agent.cheqdCreateStatusList({
			kms,
			issuerDid: did,
			statusListName: resourceOptions.name,
			statusPurpose: statusOptions.statusPurpose || BitstringStatusPurposeTypes.message,
			statusSize: statusOptions.size || 1,
			statusMessages: statusOptions.statusMessages,
			ttl: statusOptions.ttl,
			statusListEncoding: statusOptions.encoding || DefaultStatusListEncodings.base64url,
			statusListLength: statusOptions.length,
			resourceVersion: resourceOptions.version,
			alsoKnownAs: resourceOptions.alsoKnownAs,
			encrypted: true,
			paymentConditions,
			returnSymmetricKey: true,
			dkgOptions: toDefaultDkg(did),
		} satisfies ICheqdCreateBitstringStatusListArgs);
	}

	async broadcastStatusList2021(
		agent: VeramoAgent,
		did: string,
		resourceOptions: ResourcePayload,
		statusOptions: BroadcastStatusListOptions
	) {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();

		if (!resourceOptions.data) {
			throw new Error(`StatusList data is required`);
		}

		return await agent.cheqdBroadcastStatusList2021({
			kms,
			payload: {
				...resourceOptions,
				collectionId: did.split(':')[3],
				data: resourceOptions.data,
				resourceType:
					statusOptions.statusPurpose === DefaultStatusList2021StatusPurposeTypes.revocation
						? DefaultStatusList2021ResourceTypes.revocation
						: DefaultStatusList2021ResourceTypes.suspension,
			},
			network: did.split(':')[2] as CheqdNetwork,
		} satisfies ICheqdBroadcastStatusListArgs);
	}

	async broadcastBitstringStatusList(agent: VeramoAgent, did: string, resourceOptions: ResourcePayload) {
		const [kms] = await agent.keyManagerGetKeyManagementSystems();

		if (!resourceOptions.data) {
			throw new Error(`StatusList data is required`);
		}

		return await agent.cheqdBroadcastStatusList({
			kms,
			payload: {
				...resourceOptions,
				collectionId: did.split(':')[3],
				data: resourceOptions.data,
				resourceType: BitstringStatusListResourceType,
			},
			network: did.split(':')[2] as CheqdNetwork,
		} satisfies ICheqdBroadcastStatusListArgs);
	}

	async remunerateStatusList2021(
		agent: VeramoAgent,
		feePaymentOptions: FeePaymentOptions
	): Promise<TransactionResult> {
		return await agent.cheqdTransactSendTokens({
			recipientAddress: feePaymentOptions.feePaymentAddress,
			amount: toCoin(feePaymentOptions.feePaymentAmount),
			network: feePaymentOptions.feePaymentNetwork,
			memo: feePaymentOptions.memo,
			returnTxResponse: true,
		});
	}

	async revokeCredentials(
		agent: VeramoAgent,
		credentials: W3CVerifiableCredential | W3CVerifiableCredential[],
		listType: string,
		publish = true,
		symmetricKey = ''
	) {
		if (listType === StatusListType.Bitstring) {
			if (Array.isArray(credentials)) {
				return await agent.cheqdBulkUpdateCredentialsWithStatusList({
					credentials,
					newStatus: StatusActions.revoke as unknown as BitstringStatusValue,
					fetchList: true,
					publish,
				} satisfies ICheqdBulkUpdateCredentialWithStatusListArgs);
			}
			return await agent.cheqdUpdateCredentialWithStatusList({
				credential: credentials,
				newStatus: StatusActions.revoke as unknown as BitstringStatusValue,
				fetchList: true,
				publish,
				symmetricKey,
				returnStatusListMetadata: true,
				returnUpdatedStatusList: true,
			} satisfies ICheqdUpdateCredentialWithStatusListArgs);
		}
		// default to StatusList2021
		if (Array.isArray(credentials))
			return await agent.cheqdRevokeCredentials({
				credentials,
				fetchList: true,
				publish: true,
			} satisfies ICheqdRevokeBulkCredentialsWithStatusListArgs);
		return await agent.cheqdRevokeCredential({
			credential: credentials,
			fetchList: true,
			publish,
			symmetricKey,
			returnStatusListMetadata: true,
			returnUpdatedStatusList: true,
		});
	}

	async suspendCredentials(
		agent: VeramoAgent,
		credentials: W3CVerifiableCredential | W3CVerifiableCredential[],
		listType: string,
		publish = true,
		symmetricKey = ''
	) {
		if (listType === StatusListType.Bitstring) {
			if (Array.isArray(credentials)) {
				return await agent.cheqdBulkUpdateCredentialsWithStatusList({
					credentials,
					newStatus: StatusActions.suspend as unknown as BitstringStatusValue,
					fetchList: true,
					publish,
				} satisfies ICheqdBulkUpdateCredentialWithStatusListArgs);
			}
			return await agent.cheqdUpdateCredentialWithStatusList({
				credential: credentials,
				newStatus: StatusActions.suspend as unknown as BitstringStatusValue,
				fetchList: true,
				publish,
				symmetricKey,
				returnStatusListMetadata: true,
				returnUpdatedStatusList: true,
			} satisfies ICheqdUpdateCredentialWithStatusListArgs);
		}
		// default to StatusList2021
		if (Array.isArray(credentials))
			return await agent.cheqdSuspendCredentials({ credentials, fetchList: true, publish });
		return await agent.cheqdSuspendCredential({
			credential: credentials,
			fetchList: true,
			publish,
			symmetricKey,
			returnStatusListMetadata: true,
			returnUpdatedStatusList: true,
		});
	}

	async unsuspendCredentials(
		agent: VeramoAgent,
		credentials: W3CVerifiableCredential | W3CVerifiableCredential[],
		listType: string,
		publish = true,
		symmetricKey = ''
	) {
		if (listType === StatusListType.Bitstring) {
			if (Array.isArray(credentials)) {
				return await agent.cheqdBulkUpdateCredentialsWithStatusList({
					credentials,
					newStatus: StatusActions.reinstate as unknown as BitstringStatusValue,
					fetchList: true,
					publish,
				} satisfies ICheqdBulkUpdateCredentialWithStatusListArgs);
			}
			return await agent.cheqdUpdateCredentialWithStatusList({
				credential: credentials,
				newStatus: StatusActions.reinstate as unknown as BitstringStatusValue,
				fetchList: true,
				publish,
				symmetricKey,
				returnStatusListMetadata: true,
				returnUpdatedStatusList: true,
			} satisfies ICheqdUpdateCredentialWithStatusListArgs);
		}
		// default to StatusList2021
		if (Array.isArray(credentials))
			return await agent.cheqdUnsuspendCredentials({ credentials, fetchList: true, publish });
		return await agent.cheqdUnsuspendCredential({
			credential: credentials,
			fetchList: true,
			publish,
			symmetricKey,
			returnStatusListMetadata: true,
			returnUpdatedStatusList: true,
		});
	}

	async updateUnencryptedStatusList(
		agent: VeramoAgent,
		did: string,
		listType: string,
		statusOptions: UpdateUnencryptedStatusListOptions
	) {
		if (listType === StatusListType.Bitstring) {
			return await agent.cheqdBulkUpdateCredentialsWithStatusList({
				newStatus: statusOptions.statusAction,
				updateOptions: {
					issuerDid: did,
					statusListIndices: statusOptions.indices,
					statusListName: statusOptions.statusListName,
					statusListVersion: statusOptions.statusListVersion,
				},
				fetchList: true,
				publish: true,
				publishEncrypted: false,
				returnUpdatedStatusList: true,
				returnStatusListMetadata: true,
			} satisfies ICheqdBulkUpdateCredentialWithStatusListArgs);
		} else {
			switch (statusOptions.statusAction) {
				case StatusActions.revoke:
					return await agent.cheqdRevokeCredentials({
						revocationOptions: {
							issuerDid: did,
							statusListIndices: statusOptions.indices,
							statusListName: statusOptions.statusListName,
							statusListVersion: statusOptions.statusListVersion,
						},
						fetchList: true,
						publish: true,
						publishEncrypted: false,
						returnUpdatedStatusList: true,
						returnStatusListMetadata: true,
					} satisfies ICheqdRevokeBulkCredentialsWithStatusListArgs);
				case StatusActions.suspend:
					return await agent.cheqdSuspendCredentials({
						suspensionOptions: {
							issuerDid: did,
							statusListIndices: statusOptions.indices,
							statusListName: statusOptions.statusListName,
							statusListVersion: statusOptions.statusListVersion,
						},
						fetchList: true,
						publish: true,
						publishEncrypted: false,
						returnUpdatedStatusList: true,
						returnStatusListMetadata: true,
					} satisfies ICheqdSuspendBulkCredentialsWithStatusListArgs);
				case StatusActions.reinstate:
					return await agent.cheqdUnsuspendCredentials({
						unsuspensionOptions: {
							issuerDid: did,
							statusListIndices: statusOptions.indices,
							statusListName: statusOptions.statusListName,
							statusListVersion: statusOptions.statusListVersion,
						},
						fetchList: true,
						publish: true,
						publishEncrypted: false,
						returnUpdatedStatusList: true,
						returnStatusListMetadata: true,
					} satisfies ICheqdUnsuspendBulkCredentialsWithStatusListArgs);
				default:
					throw new Error('Status Action not supported');
			}
		}
	}

	async updateEncryptedStatusList(
		agent: VeramoAgent,
		did: string,
		listType: string,
		statusOptions: UpdateEncryptedStatusListOptions
	) {
		// construct payment conditions
		const paymentConditions = (
			statusOptions?.paymentConditions
				? statusOptions.paymentConditions.map((condition) => {
						return {
							feePaymentAddress: condition.feePaymentAddress,
							feePaymentAmount: `${toMinimalDenom(condition.feePaymentAmount)}${MINIMAL_DENOM}`,
							intervalInSeconds: condition.feePaymentWindow * 60,
							type: 'timelockPayment',
						};
					})
				: (function () {
						// validate relevant components
						if (
							!statusOptions.feePaymentAddress &&
							!statusOptions.feePaymentAmount &&
							!statusOptions.feePaymentWindow
						)
							return undefined;

						// validate relevant components - case: feePaymentAddress
						if (!statusOptions.feePaymentAddress)
							throw new Error('updateEncryptedStatusList: feePaymentAddress is required');

						// validate relevant components - case: feePaymentAmount
						if (!statusOptions.feePaymentAmount)
							throw new Error('updateEncryptedStatusList: feePaymentAmount is required');

						// validate relevant components - case: feePaymentWindow
						if (!statusOptions.feePaymentWindow)
							throw new Error('updateEncryptedStatusList: feePaymentWindow is required');

						return [
							{
								feePaymentAddress: statusOptions.feePaymentAddress,
								feePaymentAmount: `${toMinimalDenom(statusOptions.feePaymentAmount)}${MINIMAL_DENOM}`,
								intervalInSeconds: statusOptions.feePaymentWindow * 60,
								type: 'timelockPayment',
							},
						];
					})()
		) satisfies PaymentCondition[] | undefined;
		if (listType === StatusListType.Bitstring) {
			return await agent.cheqdBulkUpdateCredentialsWithStatusList({
				newStatus: statusOptions.statusAction,
				updateOptions: {
					issuerDid: did,
					statusListIndices: statusOptions.indices,
					statusListName: statusOptions.statusListName,
					statusListVersion: statusOptions.statusListVersion,
				},
				symmetricKey: statusOptions.symmetricKey,
				paymentConditions,
				fetchList: true,
				publish: true,
				publishEncrypted: true,
				returnSymmetricKey: true,
				returnUpdatedStatusList: true,
				returnStatusListMetadata: true,
				dkgOptions: toDefaultDkg(did),
			} satisfies ICheqdBulkUpdateCredentialWithStatusListArgs);
		} else {
			switch (statusOptions.statusAction) {
				case StatusActions.revoke:
					return await agent.cheqdRevokeCredentials({
						revocationOptions: {
							issuerDid: did,
							statusListIndices: statusOptions.indices,
							statusListName: statusOptions.statusListName,
							statusListVersion: statusOptions.statusListVersion,
						},
						symmetricKey: statusOptions.symmetricKey,
						paymentConditions,
						fetchList: true,
						publish: true,
						publishEncrypted: true,
						returnSymmetricKey: true,
						returnUpdatedStatusList: true,
						returnStatusListMetadata: true,
						dkgOptions: toDefaultDkg(did),
					} satisfies ICheqdRevokeBulkCredentialsWithStatusListArgs);
				case StatusActions.suspend:
					return await agent.cheqdSuspendCredentials({
						suspensionOptions: {
							issuerDid: did,
							statusListIndices: statusOptions.indices,
							statusListName: statusOptions.statusListName,
							statusListVersion: statusOptions.statusListVersion,
						},
						symmetricKey: statusOptions.symmetricKey,
						paymentConditions,
						fetchList: true,
						publish: true,
						publishEncrypted: true,
						returnSymmetricKey: true,
						returnUpdatedStatusList: true,
						returnStatusListMetadata: true,
						dkgOptions: toDefaultDkg(did),
					} satisfies ICheqdSuspendBulkCredentialsWithStatusListArgs);
				case StatusActions.reinstate:
					return await agent.cheqdUnsuspendCredentials({
						unsuspensionOptions: {
							issuerDid: did,
							statusListIndices: statusOptions.indices,
							statusListName: statusOptions.statusListName,
							statusListVersion: statusOptions.statusListVersion,
						},
						symmetricKey: statusOptions.symmetricKey,
						paymentConditions,
						fetchList: true,
						publish: true,
						publishEncrypted: true,
						returnSymmetricKey: true,
						returnUpdatedStatusList: true,
						returnStatusListMetadata: true,
						dkgOptions: toDefaultDkg(did),
					} satisfies ICheqdUnsuspendBulkCredentialsWithStatusListArgs);
				default:
					throw new Error('Status Action not supported');
			}
		}
	}

	async checkStatusList2021(agent: VeramoAgent, did: string, statusOptions: CheckStatusListOptions) {
		return await agent.cheqdCheckCredentialStatus({
			statusOptions: {
				issuerDid: did,
				...statusOptions,
			},
			fetchList: true,
			dkgOptions: toDefaultDkg(did),
		} satisfies ICheqdCheckCredentialStatusWithStatusListArgs);
	}

	async checkBitstringStatusList(
		agent: VeramoAgent,
		did: string,
		statusOptions: CheqdCredentialStatus
	): Promise<BitstringValidationResult | BitstringValidationResult[]> {
		const { type, ...rest } = statusOptions;
		// ensure required property statusListCredential is present (use empty string as fallback)
		const formattedStatus: BitstringStatusListEntryType = {
			type: BitstringStatusListEntry,
			...rest,
			statusListCredential: (rest as any).statusListCredential ?? '',
		};
		return await agent.cheqdCheckBitstringStatus({
			credentialStatus: formattedStatus,
			fetchList: true,
			dkgOptions: toDefaultDkg(did),
		} satisfies ICheqdCheckCredentialStatusWithBitstringArgs);
	}

	async searchStatusList(
		did: string,
		statusListName: string,
		listType: string,
		statusPurpose?: DefaultStatusList2021StatusPurposeType
	): Promise<SearchStatusListResult> {
		let resourceType: string;
		if (listType === StatusListType.Bitstring) {
			resourceType = BitstringStatusListResourceType;
		} else {
			if (!statusPurpose) {
				throw new Error('Status Purpose is required');
			}
			resourceType = DefaultStatusList2021ResourceTypes[statusPurpose];
		}
		// construct url
		const url = new URL(
			`${process.env.RESOLVER_URL || DefaultResolverUrl}${did}?resourceName=${encodeURIComponent(statusListName)}&resourceType=${
				resourceType
			}`
		);

		try {
			// fetch resource metadata
			const resourceMetadataVersioned = (await (
				await guardedFetch(url, {
					headers: {
						Accept: 'application/ld+json;profile=https://w3id.org/did-resolution',
					},
				})
			).json()) as DIDResolutionResult;

			// define arbitrary error
			const arbitraryError = resourceMetadataVersioned?.didResolutionMetadata?.error;

			// handle error
			if (arbitraryError) {
				return {
					found: false,
					error: arbitraryError,
				};
			}

			// early return, if no resource metadata
			if (!resourceMetadataVersioned?.didDocumentMetadata?.linkedResourceMetadata)
				return { found: false, error: 'notFound' } satisfies SearchStatusListResult;

			// get latest resource version by nextVersionId null pointer, or by latest created date as fallback
			const resourceMetadata =
				resourceMetadataVersioned.didDocumentMetadata.linkedResourceMetadata.find(
					(resource: any) => !resource.nextVersionId
				) ||
				resourceMetadataVersioned.didDocumentMetadata.linkedResourceMetadata.sort(
					(a: any, b: any) => new Date(b.created).getTime() - new Date(a.created).getTime()
				)[0];

			// unset resourceMetadata
			url.searchParams.delete('resourceMetadata');

			// fetch resource
			const resource = (await (await guardedFetch(url)).json()) as
				| StatusList2021Revocation
				| StatusList2021Suspension;

			// return result
			return {
				found: true,
				resource,
				resourceMetadata,
			} satisfies SearchStatusListResult;
		} catch (error) {
			// silent fail
			console.error(`searchStatusList: fetch: failed: ${error}`);

			// return result
			return {
				found: false,
				error: (error as Record<string, unknown>).toString(),
			} satisfies SearchStatusListResult;
		}
	}

	/**
	 * Check if a DID exists in the agent's identifier store
	 */
	async didExists(agent: VeramoAgent, did: string): Promise<boolean> {
		try {
			await agent.didManagerGet({ did });
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * Save a verifiable credential to Veramo's dataStore
	 * Returns the hash of the saved credential for reference
	 */
	async saveCredentialToDataStore(agent: VeramoAgent, credential: VerifiableCredential): Promise<string> {
		try {
			const saved = await agent.dataStoreSaveVerifiableCredential({
				verifiableCredential: credential,
			});
			return saved;
		} catch (error) {
			throw new Error(`Failed to save credential to dataStore: ${error}`);
		}
	}

	/**
	 * Delete a verifiable credential from Veramo's dataStore
	 * Returns true if deleted successfully
	 */
	async deleteCredentialFromDataStore(agent: VeramoAgent, hash: string): Promise<boolean> {
		try {
			await agent.dataStoreDeleteVerifiableCredential({ hash });
			return true;
		} catch (error) {
			throw new Error(`Failed to delete credential from dataStore: ${error}`);
		}
	}

	async retrieveCredentialFromDataStore(agent: VeramoAgent, hash: string): Promise<VerifiableCredential | null> {
		try {
			const credential = await agent.dataStoreGetVerifiableCredential({ hash });
			return credential || null;
		} catch (error) {
			throw new Error(`Failed to retrieve credential from dataStore: ${error}`);
		}
	}
}

/**
 * The time, in seconds, at which to check the dates of a JSON-LD credential. Its library always checks both dates, so
 * a date that the caller's policies leave out is met by moving the time to it.
 */
export function jsonLdVerificationTime(credential: object, policies: VerificationOptions['policies']): number {
	const { issuanceDate, expirationDate } = credential as { issuanceDate?: string; expirationDate?: string };
	const issued = Math.ceil(Date.parse(issuanceDate ?? '') / 1000);
	const expires = Math.floor(Date.parse(expirationDate ?? '') / 1000);
	let now = typeof policies?.now === 'number' ? policies.now : Date.now() / 1000;
	if (policies?.expirationDate === false && expires < now) now = expires;
	if (policies?.issuanceDate === false && issued > now) now = issued;
	return now;
}

/** A credential as the W3C object Studio works with: a compact JWT is read into one. */
function asCredentialObject(credential: unknown): VerifiableCredential | undefined {
	if (typeof credential === 'string') {
		try {
			return new CheqdW3CVerifiableCredential(credential) as unknown as VerifiableCredential;
		} catch {
			return undefined;
		}
	}
	return credential && typeof credential === 'object' ? (credential as VerifiableCredential) : undefined;
}

/** The credentials (W3C objects or compact JWTs) that carry a `credentialStatus`, in order. */
export function credentialsWithStatus(credentials: unknown[] | undefined): VerifiableCredential[] {
	return (credentials ?? [])
		.map(asCredentialObject)
		.filter((credential): credential is VerifiableCredential => !!credential?.credentialStatus);
}

/** The compact JWT of a JWT credential (`JwtProof2020`); any other credential unchanged. */
export function compactJwtOf<T>(credential: T): T | string {
	if (typeof credential === 'string') return credential;
	const proof = (credential as { proof?: { type?: string; jwt?: unknown } } | undefined)?.proof;
	return proof?.type === JWT_PROOF_TYPE && typeof proof.jwt === 'string' ? proof.jwt : credential;
}
