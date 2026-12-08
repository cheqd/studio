import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from '@jest/globals';
import { credentialContentError, presentationContentError } from '../../../src/helpers/signed-content.js';

/** Credentials and presentations that Studio returned in earlier releases, as recorded for the other suites. */
const read = (path: string) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
/** Put together by hand: its JSON shows a credential that its JWT does not hold. */
const ASSEMBLED = 'verify-negative-object-un-and-encrypted.json';
const E2E_PRESENTATIONS = readdirSync(new URL('../../e2e/payloads/presentation', import.meta.url))
	.filter((name) => name !== ASSEMBLED)
	.sort();

/** A recorded answer with its placeholders filled in and its decoded JWTs encoded again. */
function restore(value: any): any {
	if (value === '<timestamp>') return '2026-01-02T03:04:05.000Z';
	if (value === '<epoch>') return 1767323045;
	if (Array.isArray(value)) return value.map(restore);
	if (!value || typeof value !== 'object') return value;
	if (value.$jwt) {
		const encode = (part: unknown) => Buffer.from(JSON.stringify(restore(part))).toString('base64url');
		return [encode(value.$jwt.header), encode(value.$jwt.payload), 'c2ln'].join('.');
	}
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restore(item)]));
}

describe('objects Studio has returned match their JWT', () => {
	it.each(['e2e/generated/credential/valid_credential.json', 'e2e/payloads/credential/issued-credential-jwt.json'])(
		'%s',
		(path) => {
			expect(credentialContentError(read(path))).toBeNull();
		}
	);

	it.each(E2E_PRESENTATIONS)('e2e/payloads/presentation/%s', (name) => {
		expect(presentationContentError(read(`e2e/payloads/presentation/${name}`).presentation)).toBeNull();
	});

	it('the recorded answers of the contract suite', () => {
		const body = (name: string) => restore(read(`contract/fixtures/${name}.json`).exchange.response.body);
		expect(credentialContentError(body('credential-issue-jwt'))).toBeNull();
		expect(presentationContentError(body('presentation-create'))).toBeNull();
	});

	it('not the recorded objects whose JSON and JWT are different', () => {
		expect(presentationContentError(read(`e2e/payloads/presentation/${ASSEMBLED}`).presentation)).toMatchObject({
			errorCode: 'invalid_presentation',
		});
		expect(credentialContentError(read('e2e/generated/credential/not_valid_credential.json'))).toMatchObject({
			errorCode: 'invalid_credential',
		});
	});
});
