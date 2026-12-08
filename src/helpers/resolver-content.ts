import type { Response } from 'express';

/**
 * Sends what the DID resolver returned for a DID URL. The content belongs to whoever controls that DID, so it is served
 * as data, never as a page of Studio's own origin: JSON, tokens, plain text, PDF and bitmap images keep their type, and
 * anything else (HTML, SVG, scripts, styles) becomes a download. The sandbox policy covers a type a browser still opens.
 */
const PASSIVE_TYPES =
	/^(application\/([a-z0-9.-]+\+)?(json|jwt|sd-jwt|cbor|cwt)|application\/(json5|pdf|octet-stream)|text\/plain|image\/(png|jpeg|gif|webp))$/;
const FALLBACK_TYPE = 'application/octet-stream';
/** The passive types that are text. The others are sent byte for byte: decoding them would change them. */
const TEXT_TYPES = /^(application\/([a-z0-9.-]+\+)?(json|jwt|sd-jwt)|application\/json5|text\/plain)$/;
/** `; name=value` parameters as RFC 9110 writes them. Express throws on a header with a malformed one. */
const PARAMETERS = /^(\s*;\s*[\w!#$%&'*+.^`|~-]+=([\w!#$%&'*+.^`|~-]+|"([ !#-[\]-~]|\\[ -~])*"))*\s*$/;

const mediaType = (header: string) => header.split(';')[0].trim().toLowerCase();

export function passiveContentType(header: string | null): string {
	const type = mediaType(header ?? '');
	if (!header || !PASSIVE_TYPES.test(type)) return FALLBACK_TYPE;
	return PARAMETERS.test(header.slice(header.split(';')[0].length)) ? header : type;
}

export async function sendResolverContent(response: Response, resolved: globalThis.Response): Promise<Response> {
	const contentType = passiveContentType(resolved.headers.get('Content-Type'));
	const bytes = Buffer.from(await resolved.arrayBuffer());
	const body = TEXT_TYPES.test(mediaType(contentType)) ? new TextDecoder().decode(bytes) : bytes;

	response.setHeader('Content-Type', contentType);
	response.setHeader('X-Content-Type-Options', 'nosniff');
	response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
	if (contentType === FALLBACK_TYPE) response.setHeader('Content-Disposition', 'attachment');
	return response.status(resolved.status).send(body);
}
