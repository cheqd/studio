import {
	type AgentContext,
	ClaimFormat,
	type DidDocument,
	JsonLdModuleConfig,
	JsonTransformer,
	Jwt,
	RecordNotFoundError,
	W3cCredential,
	W3cCredentialRecord,
	W3cCredentialService,
	W3cJsonLdVerifiableCredential,
	W3cJsonLdVerifiablePresentation,
	W3cJwtVerifiableCredential,
	W3cJwtVerifiablePresentation,
	vcLibraries,
} from '@credo-ts/core';
import { everyClaimIsCovered } from '../../../../helpers/schema-org/coverage.js';
import {
	type DocumentLoader,
	type LibraryAnswer,
	PUBLISHED_NOT_READ,
	SCHEMA_ORG,
	verifyWithCopies,
} from '../../../../helpers/schema-org/copies.js';
import type { JsonObject } from '../types.js';
import type { CredentialSession, CredoVerification, CredoVerificationCheck } from './credential-ports.js';
import { CredoUndefinedTermsError } from './errors.js';
import {
	findSigner,
	hasNoIssuerKey,
	IssuerKeyFinder,
	MAX_CREDENTIALS_LOOKED_AT,
	withStandIns,
} from './jwt-issuer-key.js';
import { withDocumentLoader } from './safe-document-loader.js';

/**
 * The Credo side of credentials, presentations and signing: the one place these operations touch Credo's API. It is
 * a thin adapter; the rules (ownership, key choice, status, formats) are in `credentials.ts` and `signing.ts`.
 *
 * `agent` is a Credo tenant agent. Its API objects are generic over the module set, so they are typed loosely here,
 * as in `credo-runtime.ts`.
 */
// biome-ignore lint/suspicious/noExplicitAny: the Credo API objects are generic over the module set
type TenantAgent = { kms: any; w3cCredentials: any; modules: any; context?: any };

/**
 * When JSON-LD signing failed because the document has a term no `@context` defines, returns `{ term }` with the
 * term jsonld reported (it stops at the first one). Returns undefined for any other failure. jsonld raises this as a
 * `jsonld.ValidationError` ("Safe mode validation error.") with an `invalid property` event; Credo wraps it.
 */
export function undefinedTermFailure(error: unknown): { term?: string } | undefined {
	let current: unknown = error;
	for (let depth = 0; depth < 5 && current; depth++) {
		const candidate = current as {
			name?: unknown;
			details?: { event?: { code?: unknown; details?: { property?: unknown } } };
			cause?: unknown;
		};
		const event = candidate.details?.event;
		if (candidate.name === 'jsonld.ValidationError' && event?.code === 'invalid property') {
			const property = event.details?.property;
			return typeof property === 'string' ? { term: property } : {};
		}
		current = candidate.cause;
	}
	return undefined;
}

/**
 * Every term of the document that no `@context` defines, found by expanding it without jsonld's safe mode and
 * listening for the terms it drops (the same events Credo collects when verifying with `allowUndefinedTerms`).
 */
export async function collectUndefinedTerms(document: JsonObject, documentLoader: DocumentLoader): Promise<string[]> {
	const terms = new Set<string>();
	await vcLibraries.jsonld.expand(document, {
		documentLoader,
		safe: false,
		eventHandler: ({
			event,
			next,
		}: {
			event: { code?: string; details?: { property?: unknown } };
			next: () => void;
		}) => {
			if (event.code === 'invalid property' && typeof event.details?.property === 'string') {
				terms.add(event.details.property);
			}
			next();
		},
	});
	return [...terms];
}

/** The tenant's JSON-LD document loader (Studio's safe loader), or undefined when the agent does not expose it. */
function documentLoaderOf(agent: TenantAgent): DocumentLoader | undefined {
	try {
		const config = agent.context?.resolve?.(JsonLdModuleConfig) as JsonLdModuleConfig | undefined;
		return config ? (config.documentLoader(agent.context) as DocumentLoader) : undefined;
	} catch {
		return undefined;
	}
}

type CredoResult = Parameters<typeof toVerification>[0];

/** Verifies a JSON-LD document with each copy of schema.org that could make it valid (see `schema-org/copies.ts`). */
async function verifyJsonLd(
	agent: TenantAgent,
	document: JsonObject,
	verify: (service: W3cCredentialService, context: AgentContext) => Promise<CredoResult>
): Promise<CredoVerification> {
	const context: AgentContext = agent.context;
	const load = context.resolve(JsonLdModuleConfig).documentLoader(context) as DocumentLoader;
	const result = await verifyWithCopies<CredoResult>({
		document,
		load,
		loadPublished: async () => (await load(SCHEMA_ORG)).document,
		ownCopy: 'published',
		verify: (loader) => verify(context.resolve(W3cCredentialService), withDocumentLoader(context, loader)),
		isValid: ({ isValid }) => isValid,
		refuse: (refusal) => ({ isValid: false, validations: {}, error: new Error(refusal) }),
		answerOf: ({ validations, error }) => (validations as { vcJs?: LibraryAnswer })?.vcJs ?? { error },
		withoutPublished: (refused) => ({
			...refused,
			validations: {},
			error: new Error(`${message(refused.error)} ${PUBLISHED_NOT_READ}`),
		}),
		isCovered: (loader) => everyClaimIsCovered(document, loader),
	});
	return toVerification(result);
}

/** The error's message, with the messages of the errors it wraps (vc.js reports its failures in `errors`). */
function message(error: unknown): string {
	if (!(error instanceof Error)) return String(error);
	const inner = (error as { errors?: unknown }).errors;
	const details = Array.isArray(inner)
		? inner.map((entry) => (entry instanceof Error ? entry.message : String(entry))).filter(Boolean)
		: [];
	return details.length > 0 ? `${error.message} ${details.join('; ')}` : error.message;
}

/** Credo's validations, flattened to `{ name, isValid, error }` (arrays become `name[i]`, nested results `a.b`). */
function flatten(prefix: string, value: unknown, out: CredoVerificationCheck[]): void {
	if (Array.isArray(value)) {
		value.forEach((entry, index) => flatten(`${prefix}[${index}]`, entry, out));
		return;
	}
	if (typeof value !== 'object' || value === null) return;
	const { isValid, error, validations, ...rest } = value as Record<string, unknown>;
	if (typeof isValid === 'boolean' && !validations) {
		out.push({ name: prefix, isValid, ...(error ? { error: message(error) } : {}) });
	}
	if (validations) {
		for (const [name, entry] of Object.entries(validations as Record<string, unknown>)) {
			flatten(prefix ? `${prefix}.${name}` : name, entry, out);
		}
	}
	// Results with no `validations` of their own carry nothing more worth flattening
	void rest;
}

function toVerification(
	result: { isValid: boolean; validations?: object; error?: unknown },
	standIns: DidDocument[] = []
): CredoVerification {
	const validations = (result.validations ?? {}) as Record<string, unknown>;
	const checks: CredoVerificationCheck[] = [];
	for (const [name, entry] of Object.entries(validations)) flatten(name, entry, checks);
	const vcJs = (validations.vcJs ?? {}) as { undefinedTerms?: string[] };
	return {
		isValid: result.isValid,
		checks,
		...(result.error ? { error: message(result.error) } : {}),
		...(vcJs.undefinedTerms?.length ? { undefinedTerms: vcJs.undefinedTerms } : {}),
		...(standIns.length > 0 ? { issuersWithoutAssertionKey: [...new Set(standIns.map(({ id }) => id))] } : {}),
	};
}

/** The verification of a JWT, with the key that signed it when it is valid. One that is not may not even parse. */
async function toJwtVerification(
	context: AgentContext,
	jwt: Jwt | string,
	purpose: 'assertionMethod' | 'authentication',
	result: Parameters<typeof toVerification>[0],
	standIns?: DidDocument[]
): Promise<CredoVerification> {
	const verification = toVerification(result, standIns);
	if (!result.isValid) return verification;
	const parsed = typeof jwt === 'string' ? Jwt.fromSerializedJwt(jwt) : jwt;
	const signer = await findSigner(context, parsed, purpose);
	return signer ? { ...verification, signer } : verification;
}

/**
 * A JWT presentation as Credo takes it. Credo's parser refuses one with no `nonce`, which is what Veramo writes when the
 * holder gave no challenge. When the verifier supplied none either there is nothing to compare, so it is parsed here and
 * Credo runs every other check on it. With a challenge the compact form goes to Credo, which refuses a missing `nonce`.
 */
function jwtPresentation(compact: string, challenge: string | undefined): string | W3cJwtVerifiablePresentation {
	if (challenge !== undefined) return compact;
	const jwt = Jwt.fromSerializedJwt(compact);
	return jwt.payload.additionalClaims.nonce === undefined ? new W3cJwtVerifiablePresentation({ jwt }) : compact;
}

/**
 * Whether finding keys could make a refused JWT presentation valid: the holder signed it, some of its credentials lack
 * only an issuer key, not too many of them, and nothing is wrong with the others.
 */
function worthLookingForKeys(validations: {
	presentationSignature?: { isValid: boolean };
	holderIsSigner?: { isValid: boolean };
	credentials?: Parameters<typeof hasNoIssuerKey>[0][];
}): boolean {
	if (!validations?.presentationSignature?.isValid || !validations.holderIsSigner?.isValid) return false;
	const refused = [validations.credentials ?? []].flat().filter(({ isValid }) => !isValid);
	return refused.length > 0 && refused.length <= MAX_CREDENTIALS_LOOKED_AT && refused.every(hasNoIssuerKey);
}

export function credentialSession(agent: TenantAgent): CredentialSession {
	return {
		async sign({ keyId, alg, data }) {
			const { signature } = await agent.kms.sign({ keyId, algorithm: alg, data });
			return signature as Uint8Array;
		},

		async signJsonLdCredential({ credential, verificationMethod, proofType }) {
			try {
				const signed = await agent.w3cCredentials.signCredential({
					format: ClaimFormat.LdpVc,
					credential: JsonTransformer.fromJSON(credential, W3cCredential),
					verificationMethod,
					proofType,
				});
				return JsonTransformer.toJSON(signed) as JsonObject;
			} catch (error) {
				const failure = undefinedTermFailure(error);
				if (!failure) throw error;
				// jsonld names only the first undefined term; expanding the document once more finds all of them
				const loader = documentLoaderOf(agent);
				const terms = loader ? await collectUndefinedTerms(credential, loader).catch(() => []) : [];
				throw new CredoUndefinedTermsError(terms.length > 0 ? terms : failure.term ? [failure.term] : []);
			}
		},

		async verifyCredential({ credential, allowUndefinedTerms }) {
			try {
				if (typeof credential !== 'string') {
					return await verifyJsonLd(agent, credential, (service, context) =>
						service.verifyCredential(context, {
							credential: JsonTransformer.fromJSON(credential, W3cJsonLdVerifiableCredential),
							verifyCredentialStatus: false,
							allowUndefinedTerms,
						})
					);
				}
				const result = await agent.w3cCredentials.verifyCredential({
					credential,
					verifyCredentialStatus: false,
				});
				if (!hasNoIssuerKey(result)) {
					return await toJwtVerification(agent.context, credential, 'assertionMethod', result);
				}

				const parsed = W3cJwtVerifiableCredential.fromSerializedJwt(credential);
				const finder = new IssuerKeyFinder(agent.context);
				if (!(await finder.find(parsed))) return toVerification(result);
				const context = withStandIns(agent.context, finder.standIns);
				const second = await context
					.resolve(W3cCredentialService)
					.verifyCredential(context, { credential: parsed, verifyCredentialStatus: false });
				return await toJwtVerification(context, parsed.jwt, 'assertionMethod', second, finder.standIns);
			} catch (error) {
				return { isValid: false, checks: [], error: message(error) };
			}
		},

		async verifyPresentation({ presentation, challenge, domain, allowUndefinedTerms }) {
			try {
				if (typeof presentation !== 'string') {
					return await verifyJsonLd(agent, presentation, (service, context) =>
						service.verifyPresentation(context, {
							presentation: JsonTransformer.fromJSON(presentation, W3cJsonLdVerifiablePresentation),
							challenge,
							domain,
							verifyCredentialStatus: false,
							allowUndefinedTerms,
						} as never)
					);
				}
				const options = { challenge, domain, verifyCredentialStatus: false };
				const result = await agent.w3cCredentials.verifyPresentation({
					presentation: jwtPresentation(presentation, challenge),
					...options,
				});
				if (!worthLookingForKeys(result.validations)) {
					return await toJwtVerification(agent.context, presentation, 'authentication', result);
				}

				// Only the credentials are looked at again: the presentation's own key is for Credo to find
				const parsed = new W3cJwtVerifiablePresentation({ jwt: Jwt.fromSerializedJwt(presentation) });
				const credentialResults = [result.validations.credentials].flat();
				const finder = new IssuerKeyFinder(agent.context);
				for (const [index, credential] of [parsed.verifiableCredential].flat().entries()) {
					if (!hasNoIssuerKey(credentialResults[index])) continue;
					// One credential without a key fails the presentation, so the rest need no looking at
					if (!(credential instanceof W3cJwtVerifiableCredential) || !(await finder.find(credential))) {
						return toVerification(result);
					}
				}
				const context = withStandIns(agent.context, finder.standIns);
				const second = await context
					.resolve(W3cCredentialService)
					.verifyPresentation(context, { presentation: parsed, ...options } as never);
				return await toJwtVerification(context, parsed.jwt, 'authentication', second, finder.standIns);
			} catch (error) {
				return { isValid: false, checks: [], error: message(error) };
			}
		},

		async checkLegacyCredentialStatus(credential) {
			return agent.modules.cheqd.checkLegacyCredentialStatus(credential);
		},

		async storeCredential(id, credential) {
			try {
				await agent.w3cCredentials.getById(id);
				return; // the id is the credential's hash, so a record that is already there is the same credential
			} catch (error) {
				if (!(error instanceof RecordNotFoundError)) throw error;
			}
			const record = new W3cCredentialRecord({
				id,
				credentialInstances: [{ credential: credential as string | JsonObject }],
			} as ConstructorParameters<typeof W3cCredentialRecord>[0]);
			await agent.w3cCredentials.store({ record });
		},

		async getStoredCredential(id) {
			try {
				const record = await agent.w3cCredentials.getById(id);
				return record.credentialInstances[0].credential as string | JsonObject;
			} catch (error) {
				if (error instanceof RecordNotFoundError) return null;
				throw error;
			}
		},

		async deleteStoredCredential(id) {
			try {
				await agent.w3cCredentials.getById(id);
			} catch (error) {
				if (error instanceof RecordNotFoundError) return false;
				throw error;
			}
			await agent.w3cCredentials.deleteById(id);
			return true;
		},
	};
}
