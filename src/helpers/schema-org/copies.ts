import { LdDefaultContexts } from '@veramo/credential-ld';
import savedContext from './context-2026-12-08.json' with { type: 'json' };
import { fieldReadElsewhere, readElsewhereMessage } from './read-fields.js';

/**
 * Verifying JSON-LD documents that use https://schema.org.
 *
 * A JSON-LD signature covers what the terms of a document mean, so it only verifies with the definitions it was made
 * with. schema.org publishes one unversioned address, and what it defines changes: Veramo signs with a copy in its
 * package, where `birthDate` is a date and `url` a link, and the Credo engine with the published one, where both are now
 * plain text. A document that fails with one copy is therefore tried with the next: the saved copy, Veramo's, and the
 * published one.
 *
 * Why this cannot give a document another meaning:
 * - The document is never changed, and one attempt uses one copy for all of it: every nested credential and proof.
 * - Only schema.org's own address gets one of these copies, and each is, or was, what schema.org published there.
 * - The two fixed copies give every term the same identifier (a test checks this), and differ in whether a text is read
 *   as a date, a link or plain text. So a signature that fits cannot have been made for another claim.
 * - A copy that an engine did not use before is accepted only if every claim is part of what is signed (`isCovered`).
 */

export const SCHEMA_ORG = 'https://schema.org';
/** The published context. `SCHEMA_ORG` answers with a web page that links to it. */
export const SCHEMA_ORG_CONTEXT = 'https://schema.org/docs/jsonldcontext.jsonld';
export const PUBLISHED_NOT_READ =
	'The context that schema.org publishes could not be read, so it was not tried: try again later.';
const ADDRESSES = [SCHEMA_ORG, `${SCHEMA_ORG}/`];

export type SchemaOrgCopy = 'saved' | 'veramo' | 'published';

export const savedSchemaOrg: object = savedContext;
export const veramoSchemaOrg = LdDefaultContexts.get(SCHEMA_ORG) as object;

export interface RemoteDocument {
	contextUrl?: string | null;
	documentUrl: string;
	document: unknown;
}
export type DocumentLoader = (url: string) => Promise<RemoteDocument>;

export interface VerifyWithCopies<Result> {
	document: unknown;
	/** The engine's own loader. */
	load: DocumentLoader;
	/** Reads the published context. */
	loadPublished: () => Promise<unknown>;
	/** The copy the engine used before there were several. */
	ownCopy: SchemaOrgCopy;
	/** Verifies the whole document, loading everything through `load`. */
	verify: (load: DocumentLoader) => Promise<Result>;
	isValid: (result: Result) => boolean;
	/** The answer of the JSON-LD library in a result. */
	answerOf: (result: Result) => LibraryAnswer | undefined;
	/** Says in a refusal that the published context could not be read, so that it was not tried. */
	withoutPublished: (result: Result) => Result;
	/** A refusal with this message, as the engine answers a credential that is not valid. */
	refuse: (message: string) => Result;
	/** Whether every value of the document is part of what is signed when it is read with this loader. */
	isCovered: (load: DocumentLoader) => Promise<boolean>;
}

/** What the `vc` libraries of both engines answer for a credential or a presentation. */
export interface LibraryAnswer {
	error?: unknown;
	presentationResult?: { error?: unknown };
	credentialResults?: { error?: unknown }[];
}

/** Raised by the loader to leave the attempts, for a context that takes in others. */
class ImportsContexts extends Error {}

/**
 * Verifies a document, trying each copy of schema.org when it uses schema.org and is refused for a reason that another
 * copy could change. Everything else it loads, DID documents included, is loaded once. A refusal is the one the first
 * copy gave.
 */
export async function verifyWithCopies<Result>(options: VerifyWithCopies<Result>): Promise<Result> {
	const { verify, isValid } = options;
	const load = once(options.load);

	// Before anything is read from it, with the loader verifying uses, each address loaded once. Every copy of schema.org
	// gives the fields here the same IRIs, so the saved one is used where verifying tries the copies.
	const imports = hasImport(options.document);
	let readsElsewhere: string | null = null;
	let unread = false;
	try {
		readsElsewhere = await fieldReadElsewhere(options.document as object, (url) =>
			ADDRESSES.includes(url) && !imports
				? Promise.resolve({ contextUrl: null, documentUrl: url, document: savedSchemaOrg })
				: load(url)
		);
	} catch {
		// A document that cannot be expanded is not verified either; one that is gets no answer from here
		unread = true;
	}
	if (readsElsewhere) return options.refuse(readElsewhereMessage(readsElsewhere));
	const checked = (result: Result) =>
		unread && isValid(result) ? options.refuse(readElsewhereMessage('fields it cannot be read for')) : result;

	// The JSON-LD libraries keep processed contexts between calls, by their content. One that takes in schema.org through
	// `@import` would be kept with whichever copy came first, so such a document is verified as it was before
	if (imports) return checked(await verify(load));
	return checked(await attempts(options, load));
}

async function attempts<Result>(options: VerifyWithCopies<Result>, load: DocumentLoader): Promise<Result> {
	const { verify, isValid, ownCopy } = options;
	const loadOnce = once(async (url) => {
		const loaded = await load(url);
		if (!isDid(url) && hasImport(loaded?.document)) throw new ImportsContexts();
		return loaded;
	});
	let imports = false;
	let refused: Result | undefined;

	for (const copy of ['saved', 'veramo', 'published'] as const) {
		const context = await read(copy, options.loadPublished);
		if (!context) return options.withoutPublished(refused as Result);
		// What the site publishes is usually the saved copy
		if (copy === 'published' && JSON.stringify(context) === savedText()) continue;

		let used = false;
		const loadWithCopy: DocumentLoader = async (url) => {
			if (ADDRESSES.includes(url)) {
				used = true;
				return { contextUrl: null, documentUrl: url, document: context };
			}
			try {
				return await loadOnce(url);
			} catch (error) {
				if (error instanceof ImportsContexts) imports = true;
				throw error;
			}
		};
		const result = await verify(loadWithCopy);
		if (imports) return verify(load);
		if (isValid(result)) {
			// The saved copy gives terms no types, so it covers every claim that the others cover
			if (copy === 'saved' || copy === ownCopy || (await options.isCovered(loadWithCopy))) return result;
		} else if (!used || !dependsOnContext(options.answerOf(result))) {
			return refused ?? result;
		}
		refused ??= result;
	}
	return refused as Result;
}

async function read(copy: SchemaOrgCopy, loadPublished: () => Promise<unknown>): Promise<unknown> {
	if (copy === 'saved') return savedSchemaOrg;
	if (copy === 'veramo') return veramoSchemaOrg;
	// A site that cannot be reached leaves the answers of the two fixed copies
	return loadPublished().catch(() => undefined);
}

let savedAsText: string | undefined;
const savedText = () => (savedAsText ??= JSON.stringify(savedSchemaOrg));

const isDid = (url: string) => url.toLowerCase().startsWith('did:');

/** Loads each address once. DID documents are copied for each reader, as the libraries may edit them. */
function once(load: DocumentLoader): DocumentLoader {
	const loading = new Map<string, Promise<RemoteDocument>>();
	return async (url) => {
		let loaded = loading.get(url);
		if (!loaded) {
			loaded = load(url);
			loading.set(url, loaded);
		}
		return isDid(url) ? structuredClone(await loaded) : loaded;
	};
}

function hasImport(value: unknown): boolean {
	if (typeof value !== 'object' || value === null) return false;
	if (Array.isArray(value)) return value.some(hasImport);
	return '@import' in value || Object.values(value).some(hasImport);
}

/**
 * Whether other definitions could change the outcome: every error is a signature that does not match, a term that is
 * not defined, or one that may not be defined again. An expired or malformed credential beside those fails anyway.
 */
function dependsOnContext(answer: LibraryAnswer | undefined): boolean {
	const all = [answer, answer?.presentationResult, ...(answer?.credentialResults ?? [])]
		.flatMap((part) => part?.error ?? [])
		.flatMap(leaves);
	return all.length > 0 && all.every(isAboutContext);
}

/** The errors that an error wraps, or the error itself. */
function leaves(error: unknown): unknown[] {
	const wrapped = (error as { errors?: unknown } | undefined)?.errors;
	return Array.isArray(wrapped) && wrapped.length > 0 ? wrapped.flatMap(leaves) : [error];
}

function isAboutContext(error: unknown): boolean {
	const { name, message, details } = (error ?? {}) as {
		name?: string;
		message?: string;
		details?: { code?: string };
	};
	return (
		/invalid signature/i.test(message ?? '') ||
		name === 'jsonld.ValidationError' ||
		(name === 'jsonld.SyntaxError' && details?.code === 'protected term redefinition')
	);
}
