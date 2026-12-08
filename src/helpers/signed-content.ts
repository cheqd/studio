import { decodeJwt, issuerId } from '../services/identity/engine/credo/jwt-vc.js';

/**
 * A JWT credential or presentation can be sent as a JSON object that carries its JWT in `proof.jwt`. Only the JWT is
 * signed, so the JSON around it must say what the JWT says before anything reads it. Both engines and every route that
 * takes such an object use this one check.
 *
 * The JSON is compared claim by claim, at every depth, with the signed claims. What may differ is how the same claims
 * are written, because each engine, the stored copies and Studio's own wrappers write them differently:
 * - `issuer` (and `holder`) as a DID or as an object. The DID is always the JWT's `iss`, the party whose key signed;
 * - dates in any ISO 8601 form of the signed second, as a JWT keeps whole seconds;
 * - the order of `type` and of object keys, and one value against an array of one;
 * - claims read from `vc` / `vp`, from the registered claims (`sub`, `jti`, `nbf`, `exp`, `aud`) or from the top level
 *   of the payload, where Veramo puts the properties it does not know;
 * - the fields of `proof` other than `jwt`, which are not claims.
 *
 * A signed field may be missing from the JSON only if it is not in `REQUIRED_*`: those are the fields Studio reads from
 * the object afterwards. The others are dropped by `CheqdW3CVerifiableCredential`, the form imports are stored in, and
 * their values (the expiry, say) are read from the JWT.
 */

export type SignedContentError = { message: string; errorCode: string };

type Json = Record<string, unknown>;

const REQUIRED_IN_CREDENTIAL = [
	'@context',
	'type',
	'issuer',
	'issuanceDate',
	'credentialSubject',
	'credentialStatus',
	'termsOfUse',
];
const REQUIRED_IN_PRESENTATION = ['holder', 'verifiableCredential'];

const isObject = (value: unknown): value is Json =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const asArray = (value: unknown): unknown[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

/** Own properties only: a key such as `constructor` must not find a value that nobody signed. */
const own = (object: unknown, key: string): unknown =>
	isObject(object) && Object.hasOwn(object, key) ? object[key] : undefined;

/** JSON with sorted keys, so that two copies of one value give one string. */
function canonical(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
	if (isObject(value)) {
		const entries = Object.keys(value).sort();
		return `{${entries.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
	}
	return JSON.stringify(value) ?? 'undefined';
}

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** The distinct entries of a `type` or `@context`. Only the order of `@context` has a meaning. */
const entries = (value: unknown, ordered: boolean): string => {
	const distinct = [...new Set(asArray(value).map(canonical))];
	return (ordered ? distinct : distinct.sort()).join();
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const second = (date: unknown): number | undefined => {
	if (typeof date === 'number') return Math.floor(date);
	return typeof date === 'string' && ISO_DATE.test(date) ? Math.floor(Date.parse(date) / 1000) : undefined;
};

/** What was signed: the JWT payload, and the credential (`vc`) or presentation (`vp`) inside it. */
interface Signed {
	payload: Json;
	body: Json;
	wrapper: 'vc' | 'vp';
}

function signedBy(jwt: string, wrapper: Signed['wrapper']): Signed | null {
	const payload = decodeJwt(jwt)?.payload;
	if (!isObject(payload)) return null;
	const body = own(payload, wrapper);
	return { payload, body: isObject(body) ? body : {}, wrapper };
}

const jwtOf = (value: unknown): string | undefined => {
	const jwt = own(own(value, 'proof'), 'jwt');
	return typeof jwt === 'string' ? jwt : undefined;
};

function fieldMatches(field: string, value: unknown, { payload, body, wrapper }: Signed): boolean {
	const sources = [own(payload, field), own(body, field)].filter((source) => source !== undefined);

	const dateMatches = (claim: unknown) =>
		sources.some((source) => same(value, source)) ||
		(typeof value === 'string' && [claim, ...sources].some((source) => (second(value) ?? NaN) === second(source)));

	switch (field) {
		case '@context':
		case 'type': {
			const ordered = field === '@context';
			const given = entries(value, ordered);
			return given === entries(sources.flatMap(asArray), ordered) || given === entries(body[field], ordered);
		}
		case 'issuer':
		case 'holder': {
			// The signer. A different name elsewhere in the payload is only something the signer wrote.
			const signer = own(payload, 'iss') ?? sources.map(issuerId).find(Boolean);
			if (typeof signer !== 'string' || issuerId(value) !== signer) return false;
			return (
				!isObject(value) ||
				Object.keys(value).every(
					(key) =>
						key === 'id' ||
						sources.some((source) => own(source, key) !== undefined && same(value[key], own(source, key)))
				)
			);
		}
		case 'issuanceDate':
			return dateMatches(own(payload, 'nbf') ?? own(payload, 'iat'));
		case 'expirationDate':
			return dateMatches(own(payload, 'exp'));
		case 'id':
			return [own(payload, 'jti'), ...sources].some((source) => source !== undefined && same(value, source));
		case 'credentialSubject': {
			const subject = own(body, field) ?? own(payload, field);
			if (Array.isArray(subject) && Array.isArray(value) && same(value, subject)) return true;
			const subjects = asArray(subject);
			if (subjects.length > 1 || (subjects.length === 1 && !isObject(subjects[0]))) return same(value, subject);
			const sub = own(payload, 'sub') || undefined;
			const topLevel = own(payload, field);
			const claims = {
				...(isObject(topLevel) ? topLevel : {}),
				...(subjects[0] as Json | undefined),
				...(sub === undefined ? {} : { id: sub }),
			};
			return same(asArray(value), [claims]);
		}
		case 'verifier': {
			const audience = [...sources.flatMap(asArray), ...asArray(own(payload, 'aud'))].map(canonical);
			return asArray(value).every((verifier) => audience.includes(canonical(verifier)));
		}
		case wrapper:
			// Veramo leaves the claims it has no other place for where they were
			return (
				isObject(value) &&
				Object.keys(value).every((key) => own(body, key) !== undefined && same(value[key], body[key]))
			);
		case 'credentialStatus':
			return sources.length > 0 && sources.every((source) => same(value, source));
		default:
			return sources.length > 0 && sources.every((source) => same(asArray(value), asArray(source)));
	}
}

/** The first field of the credential that is not as it was signed, or null. */
function credentialMismatch(credential: Json, signed: Signed): string | null {
	for (const field of REQUIRED_IN_CREDENTIAL) {
		if (own(credential, field) !== undefined) continue;
		const { payload, body } = signed;
		const claims =
			field === 'issuer'
				? own(payload, 'iss')
				: field === 'issuanceDate'
					? (own(payload, 'nbf') ?? own(payload, 'iat'))
					: field === 'credentialSubject'
						? own(payload, 'sub') || undefined
						: undefined;
		if ((claims ?? own(body, field)) !== undefined) return field;
	}
	const fields = Object.keys(credential).filter((field) => field !== 'proof');
	return fields.find((field) => !fieldMatches(field, credential[field], signed)) ?? null;
}

/** The same for a credential with its own JWT. Anything else has no JWT to differ from. */
function ownJwtMismatch(credential: unknown): string | null {
	const jwt = jwtOf(credential);
	if (jwt === undefined) return null;
	const signed = signedBy(jwt, 'vc');
	return signed ? credentialMismatch(credential as Json, signed) : 'proof';
}

/** Whether a credential shown in a presentation's JSON is the one in its JWT. */
function isPresentedCredential(shown: unknown, signed: unknown): boolean {
	const signedJwt = typeof signed === 'string' ? signed : jwtOf(signed);
	if (signedJwt !== undefined) {
		return (typeof shown === 'string' ? shown : jwtOf(shown)) === signedJwt && ownJwtMismatch(shown) === null;
	}
	if (!isObject(shown) || !isObject(signed)) return false;
	// A JSON-LD credential: the presentation's JWT holds all of it
	return (
		same(own(shown, 'proof'), own(signed, 'proof')) &&
		credentialMismatch(shown, { payload: {}, body: signed, wrapper: 'vc' }) === null
	);
}

function presentationMismatch(presentation: unknown): string | null {
	const jwt = typeof presentation === 'string' ? presentation : jwtOf(presentation);
	const signed = jwt === undefined ? null : signedBy(jwt, 'vp');
	// The holder signs whatever is embedded, so a credential object in the JWT must match its own JWT as well
	const embedded = signed
		? asArray(own(signed.body, 'verifiableCredential') ?? own(signed.payload, 'verifiableCredential'))
		: asArray(own(presentation, 'verifiableCredential'));
	if (embedded.some((credential) => ownJwtMismatch(credential) !== null)) return 'verifiableCredential';
	if (!isObject(presentation) || jwt === undefined) return null;
	if (!signed) return 'proof';

	const missing = REQUIRED_IN_PRESENTATION.find((field) => own(presentation, field) === undefined);
	if (missing === 'holder' || (missing && embedded.length > 0)) return missing;
	const shown = asArray(own(presentation, 'verifiableCredential'));
	if (
		shown.length !== embedded.length ||
		!shown.every((item, index) => isPresentedCredential(item, embedded[index]))
	) {
		return 'verifiableCredential';
	}
	const fields = Object.keys(presentation).filter((field) => !['proof', 'verifiableCredential'].includes(field));
	return fields.find((field) => !fieldMatches(field, presentation[field], signed)) ?? null;
}

/**
 * The credentials of a presentation as its holder signed them, each once: the compact JWT of a JWT credential, the
 * whole object of any other. Studio's own copy of a presentation leaves out fields that a JSON-LD signature covers.
 */
export function presentedCredentials(presentation: unknown): (string | object)[] {
	const jwt = typeof presentation === 'string' ? presentation : jwtOf(presentation);
	const signed = jwt === undefined ? null : signedBy(jwt, 'vp');
	const holders = signed ? [signed.payload, signed.body] : [presentation];
	const credentials = holders
		.flatMap((holder) => asArray(own(holder, 'verifiableCredential')))
		.map((credential) => jwtOf(credential) ?? credential);
	return [...new Map(credentials.map((credential) => [canonical(credential), credential])).values()] as (
		| string
		| object
	)[];
}

function check(kind: 'credential' | 'presentation', input: unknown, mismatch: (input: unknown) => string | null) {
	let field: string | null;
	try {
		// As it would be sent: without undefined properties or class instances
		field = input === undefined ? null : mismatch(JSON.parse(JSON.stringify(input)));
	} catch {
		field = 'proof';
	}
	if (field === null) return null;
	return {
		message: `The ${kind} JSON does not match its signed JWT (${field.slice(0, 100)})`,
		errorCode: `invalid_${kind}`,
	};
}

/** Why the JSON of a credential cannot be trusted, or null. A compact JWT or a JSON-LD credential gives null. */
export function credentialContentError(credential: unknown): SignedContentError | null {
	return check('credential', credential, ownJwtMismatch);
}

/** The same for a presentation and for each credential in it. */
export function presentationContentError(presentation: unknown): SignedContentError | null {
	return check('presentation', presentation, presentationMismatch);
}
