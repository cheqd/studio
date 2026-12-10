import type { DocumentLoader } from './copies.js';

/**
 * Studio reads the issuer, holder, dates and status of a JSON-LD credential or presentation by their usual JSON keys,
 * while the signature covers what the document means. A field written under its full IRI, or under a term that an inline
 * context defines for it, means the same and is signed the same, so it must not be left unread. This finds any such
 * field, in the document and in each credential of a presentation.
 */

const CREDENTIALS = 'https://www.w3.org/2018/credentials#';
/** The fields Studio reads, by the key it reads them under. Both versions of the data model use these IRIs. */
export const READ_FIELDS = [
	'issuer',
	'holder',
	'issuanceDate',
	'expirationDate',
	'validFrom',
	'validUntil',
	'credentialStatus',
];
const IRIS = new Set(READ_FIELDS.map((field) => `${CREDENTIALS}${field}`));
const EMBEDDED = `${CREDENTIALS}verifiableCredential`;

type Node = Record<string, unknown>;
const isObject = (value: unknown): value is Node =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** The document without the usual keys, so that what is left of these fields was written some other way. */
function withoutReadFields(document: Node): Node {
	const rest = Object.fromEntries(Object.entries(document).filter(([key]) => !READ_FIELDS.includes(key)));
	if (rest.verifiableCredential === undefined) return rest;
	const embedded = [rest.verifiableCredential].flat();
	return { ...rest, verifiableCredential: embedded.map((item) => (isObject(item) ? withoutReadFields(item) : item)) };
}

/** The nodes of a document and of the credentials in it, in expanded form. */
function credentialNodes(expanded: unknown[]): Node[] {
	return expanded.filter(isObject).flatMap((node) => [
		node,
		...[node[EMBEDDED] ?? []]
			.flat()
			.filter(isObject)
			.flatMap((value) => credentialNodes([value['@graph'] ?? value].flat())),
	]);
}

/**
 * The IRI of a field that the document carries other than under its usual key, or null. Throws when the document cannot
 * be expanded with `documentLoader`, which loads only what verifying the document loads.
 */
export async function fieldReadElsewhere(document: object, documentLoader: DocumentLoader): Promise<string | null> {
	if (!isObject(document)) return null;
	const { vcLibraries } = await import('@credo-ts/core');
	const expanded = (await vcLibraries.jsonld.expand(withoutReadFields(document), {
		documentLoader,
		safe: false,
		base: null,
	})) as unknown[];
	// One credential or presentation is one node: anything beside it is not what Studio reads. Nothing at all is not a
	// credential, which verifying refuses.
	if (expanded.length > 1) return '@graph';
	for (const node of credentialNodes(expanded)) {
		const found = Object.keys(node).find((key) => IRIS.has(key));
		if (found) return found;
	}
	return null;
}

export const readElsewhereMessage = (field: string) =>
	`The document gives ${field} other than under its usual key, which is not supported`;
